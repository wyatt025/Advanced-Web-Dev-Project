const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

let calls;
let booking;
let originalSeats;
let taken;
let owned;
let finalUpdate;
let lockBookingExists;
const connection = {
    async beginTransaction() { calls.push('begin'); },
    async commit() { calls.push('commit'); },
    async rollback() { calls.push('rollback'); },
    release() { calls.push('release'); },
    async execute(sql, params) {
        calls.push({ sql, params });
        if (sql.startsWith('SELECT GET_LOCK')) return [[{ acquired: 1 }]];
        if (sql.startsWith('SELECT RELEASE_LOCK')) return [[{ released: 1 }]];
        if (sql.startsWith('SELECT id FROM ticket_bookings')) return [lockBookingExists ? [{ id: 'booking' }] : []];
        if (sql.startsWith('SELECT b.status')) return [owned ? [{ ...booking }] : []];
        if (sql.startsWith('SELECT seatNumber, isPaid')) return [originalSeats];
        if (sql.startsWith('SELECT seatNumber FROM v_taken_seats')) return [taken.map((seatNumber) => ({ seatNumber }))];
        if (sql.startsWith('UPDATE ticket_bookings b JOIN screenings s ON s.id = b.screening_id\n             SET b.reserved_seats')) {
            return [{ affectedRows: finalUpdate }];
        }
        return [{ affectedRows: 1 }];
    },
};
const dbPath = require.resolve('../config/database');
require.cache[dbPath] = {
    id: dbPath, filename: dbPath, loaded: true,
    exports: { auth: {
        async getConnection() { return connection; },
        async execute(sql, params) {
            calls.push({ sql, params });
            if (sql.startsWith('SELECT screening_id')) return [owned ? [{ screeningId: 8 }] : []];
            return connection.execute(sql, params);
        },
    } },
};
const model = require('../models/user/reservationSeatEditModel');
const input = () => ({ seatIds: [2, 3], childSeatIds: [2], expectedSeatIds: [1, 2], expectedChildSeatIds: [2] });
beforeEach(() => {
    calls = []; owned = true; taken = []; finalUpdate = 1; lockBookingExists = true;
    booking = { status: 'unpaid', reservedSeats: '[1,2]', auditoriumId: 4, seatCapacity: 20, accessibleSeatCount: 2, beforeEditCutoff: 1 };
    originalSeats = [{ seatNumber: 1, isPaid: 0, isChildTicket: 0 }, { seatNumber: 2, isPaid: 0, isChildTicket: 1 }];
});

test('loads only the owner’s current seats and screening availability', async () => {
    taken = [1, 2, 5];
    assert.deepEqual(await model.get(7, 'booking'), {
        seatCapacity: 20, accessibleSeatCount: 2, seats: [1, 2], childSeatIds: [2], takenSeats: [1, 2, 5],
    });
    assert.deepEqual(calls[0].params, ['booking', 7]);
    owned = false;
    assert.equal(await model.get(7, 'booking'), null);
});

test('atomically replaces seats and records child types under the screening lock', async () => {
    assert.deepEqual(await model.update(7, 'booking', input()), { seats: [2, 3], childSeatIds: [2] });
    const lock = calls.find((call) => call.sql?.startsWith('SELECT GET_LOCK'));
    assert.deepEqual(lock.params, ['riocinemadb:screening:8']);
    const screeningLock = calls.find((call) => call.sql?.startsWith('SELECT id FROM screenings'));
    const bookingLock = calls.find((call) => call.sql?.startsWith('SELECT id FROM ticket_bookings'));
    const bookingRead = calls.find((call) => call.sql?.startsWith('SELECT b.status'));
    const seatLock = calls.find((call) => call.sql?.startsWith('SELECT seatNumber, isPaid'));
    assert.ok(bookingLock.sql.includes('FOR UPDATE'));
    assert.deepEqual(bookingLock.params, ['booking', 7, 8]);
    assert.ok(!bookingLock.sql.includes('JOIN'));
    assert.ok(!bookingRead.sql.includes('FOR UPDATE'));
    assert.ok(bookingRead.sql.includes('INTERVAL 26 HOUR'));
    assert.ok(seatLock.sql.includes('FOR UPDATE'));
    assert.ok(calls.indexOf(screeningLock) < calls.indexOf(bookingLock));
    assert.ok(calls.indexOf(bookingLock) < calls.indexOf(bookingRead));
    assert.ok(calls.indexOf(bookingRead) < calls.indexOf(seatLock));
    const deletion = calls.find((call) => call.sql?.startsWith('DELETE FROM reservations WHERE booking_id'));
    assert.deepEqual(deletion.params, ['booking', 1]);
    const insertion = calls.find((call) => call.sql?.startsWith('INSERT INTO reservations'));
    assert.deepEqual(insertion.params, [3, 4, 7, 8, 'booking', false]);
    const types = calls.find((call) => call.sql?.startsWith('UPDATE reservations SET is_child_ticket'));
    assert.deepEqual(types.params, [true, 'booking', 2]);
    const update = calls.find((call) => call.sql?.includes('SET b.reserved_seats'));
    assert.deepEqual(update.params, ['[2,3]', 'booking', 7]);
    assert.ok(calls.indexOf('commit') > calls.indexOf(update));
});

test('does not edit a reservation that disappears before its booking row is locked', async () => {
    lockBookingExists = false;
    assert.equal(await model.update(7, 'booking', input()), null);
    assert.equal(calls.some((call) => call.sql?.startsWith('SELECT b.status')), false);
    assert.equal(calls.some((call) => call.sql?.startsWith('DELETE FROM reservations')), false);
    assert.equal(calls.some((call) => call.sql?.startsWith('INSERT INTO reservations')), false);
});

test('conflicts leave original seats untouched and return the taken seat numbers', async () => {
    taken = [3];
    await assert.rejects(model.update(7, 'booking', input()), { code: 'SEAT_CONFLICT', seatIds: [3] });
    assert.ok(calls.includes('rollback'));
    assert.equal(calls.some((call) => call.sql?.startsWith('DELETE FROM reservations WHERE booking_id')), false);
    assert.equal(calls.some((call) => call.sql?.startsWith('INSERT INTO reservations')), false);
});

test('child-only updates keep the original seats and wheelchair seats can be added', async () => {
    assert.deepEqual(await model.update(7, 'booking', {
        seatIds: [1, 2], childSeatIds: [1], expectedSeatIds: [1, 2], expectedChildSeatIds: [2],
    }), { seats: [1, 2], childSeatIds: [1] });
    assert.equal(calls.some((call) => call.sql?.startsWith('INSERT INTO reservations')), false);
    assert.equal(calls.some((call) => call.sql?.startsWith('DELETE FROM reservations WHERE booking_id')), false);
    assert.deepEqual(calls.filter((call) => call.sql?.startsWith('UPDATE reservations SET is_child_ticket'))
        .map((call) => call.params), [[true, 'booking', 1], [false, 'booking', 2]]);
    calls = [];
    assert.deepEqual(await model.update(7, 'booking', {
        seatIds: [2, 20], childSeatIds: [20], expectedSeatIds: [1, 2], expectedChildSeatIds: [2],
    }), { seats: [2, 20], childSeatIds: [20] });
    const insert = calls.find((call) => call.sql?.startsWith('INSERT INTO reservations'));
    assert.deepEqual(insert.params, [20, 4, 7, 8, 'booking', true]);
});

test('checks owner, deadline, unpaid status, stale state and valid seats', async () => {
    for (const change of [
        () => { booking.status = 'paid'; }, () => { booking.status = 'pending_payment'; },
        () => { booking.beforeEditCutoff = 0; }, () => { originalSeats[0].isPaid = 1; },
        () => { booking.reservedSeats = '[2,3]'; },
    ]) {
        calls = []; booking = { status: 'unpaid', reservedSeats: '[1,2]', auditoriumId: 4, seatCapacity: 20, accessibleSeatCount: 2, beforeEditCutoff: 1 };
        originalSeats = [{ seatNumber: 1, isPaid: 0, isChildTicket: 0 }, { seatNumber: 2, isPaid: 0, isChildTicket: 1 }];
        change();
        await assert.rejects(model.update(7, 'booking', input()), { code: 'RESERVATION_CONFLICT' });
        assert.ok(calls.includes('rollback'));
    }
    booking = { status: 'unpaid', reservedSeats: '[1,2]', auditoriumId: 4, seatCapacity: 20, accessibleSeatCount: 2, beforeEditCutoff: 1 };
    originalSeats = [{ seatNumber: 1, isPaid: 0, isChildTicket: 0 }, { seatNumber: 2, isPaid: 0, isChildTicket: 1 }];
    await assert.rejects(model.update(7, 'booking', { ...input(), expectedChildSeatIds: [] }), { code: 'RESERVATION_CHANGED' });
    await assert.rejects(model.update(7, 'booking', { ...input(), seatIds: [] }), { code: 'INVALID_SEATS' });
    await assert.rejects(model.update(7, 'booking', { ...input(), seatIds: [1, 2, 3, 4, 5, 6, 7] }), { code: 'INVALID_SEATS' });
    await assert.rejects(model.update(7, 'booking', { ...input(), seatIds: [13] }), { code: 'INVALID_SEATS' });
    await assert.rejects(model.update(7, 'booking', { ...input(), childSeatIds: [1] }), { code: 'INVALID_TICKET_PRICING' });
    owned = false;
    assert.equal(await model.update(7, 'booking', input()), null);
});

test('rolls back all seat changes if the edit cutoff passes before confirmation', async () => {
    finalUpdate = 0;
    await assert.rejects(model.update(7, 'booking', input()), { code: 'RESERVATION_CONFLICT' });
    assert.ok(calls.some((call) => call.sql?.startsWith('DELETE FROM reservations WHERE booking_id')));
    assert.ok(calls.includes('rollback'));
    assert.ok(!calls.includes('commit'));
});
