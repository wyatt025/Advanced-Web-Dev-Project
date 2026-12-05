const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const dbPath = require.resolve('../config/database');
let calls;
let taken;
let booking;
let inserted;
let rows;
let activeCheckout;
let activeReservation;
const connection = {
    async beginTransaction() { calls.push('begin'); },
    async commit() { calls.push('commit'); },
    async rollback() { calls.push('rollback'); },
    release() { calls.push('release'); },
    async execute(sql, params) {
        calls.push({ sql, params });
        if (sql.startsWith('SELECT GET_LOCK')) return [[{ acquired: 1 }]];
        if (sql.startsWith('SELECT RELEASE_LOCK')) return [[{ released: 1 }]];
        if (sql.startsWith('SELECT id FROM users')) return [[{ id: 7 }]];
        if (sql.startsWith('SELECT id FROM ticket_bookings')) return [activeCheckout ? [{ id: 'checkout' }] : []];
        if (sql.startsWith('SELECT b.id FROM ticket_bookings')) return [activeReservation ? [{ id: 'reservation' }] : []];
        if (sql.includes('s.auditorium_id AS auditoriumId')) {
            return [[{ id: 8, auditoriumId: 4, seatCapacity: 20, accessibleSeatCount: 2 }]];
        }
        if (sql.startsWith('SELECT seatNumber FROM seat_selection_holds')) return [[{ seatNumber: 1 }, { seatNumber: 2 }]];
        if (sql.startsWith('SELECT seatNumber')) return [taken ? [{ seatNumber: 1 }] : []];
        if (sql.startsWith('SELECT b.status')) return [booking];
        if (sql.startsWith('SELECT screening_id AS screeningId, state')) {
            return [[{ screeningId: 8, state: 'open', active: 1 }]];
        }
        if (sql.startsWith('INSERT INTO ticket_bookings')) return [{ affectedRows: inserted }];
        return [{ affectedRows: 1 }];
    },
};
require.cache[dbPath] = {
    id: dbPath, filename: dbPath, loaded: true,
    exports: { auth: {
        getConnection: async () => connection,
        execute: async (sql, params) => { calls.push({ sql, params }); return [rows]; },
    } },
};
const model = require('../models/user/userReservationsModel');
beforeEach(() => {
    calls = []; taken = false; inserted = 1; rows = []; activeCheckout = false; activeReservation = false;
    booking = [{ status: 'unpaid', beforeDeadline: 1 }];
});

test('six seats are accepted and seven seats are rejected', async () => {
    await model.create({ id: 7, email: 'user@example.com' }, 8, [1, 2, 3, 4, 5, 6]);
    assert.equal(calls.filter((call) => call.sql?.startsWith('INSERT INTO reservations')).length, 6);
    calls = [];
    await assert.rejects(model.create({ id: 7, email: 'user@example.com' }, 8, [1, 2, 3, 4, 5, 6, 7]), { code: 'INVALID_SEATS' });
    assert.equal(calls.length, 0);
});

test('an active checkout or advance reservation blocks a new reservation', async () => {
    for (const blocked of ['checkout', 'reservation']) {
        calls = []; activeCheckout = blocked === 'checkout'; activeReservation = blocked === 'reservation';
        await assert.rejects(model.create({ id: 7, email: 'user@example.com' }, 8, [1]), { code: 'ACTIVE_CUSTOMER_BOOKING' });
        assert.ok(calls.includes('rollback'));
        assert.equal(calls.some((call) => call.sql?.startsWith('INSERT INTO ticket_bookings')), false);
        const userLock = calls.find((call) => call.sql?.startsWith('SELECT id FROM users'));
        assert.ok(userLock.sql.includes('FOR UPDATE'));
    }
});

test('creates an owned advance reservation under a screening lock', async () => {
    const result = await model.create({ id: 7, email: 'user@example.com' }, 8, [1, 2]);
    assert.ok(result.id);
    assert.ok(calls.some((call) => call.sql?.startsWith('SELECT GET_LOCK')));
    const insert = calls.find((call) => call.sql?.startsWith('INSERT INTO ticket_bookings'));
    assert.deepEqual(insert.params.slice(1), [7, 'user@example.com', '[1,2]', 8]);
    assert.ok(insert.sql.includes('INTERVAL 2 HOUR'));
    const expire = calls.find((call) => call.sql?.startsWith("UPDATE ticket_bookings SET status = 'expired'"));
    assert.ok(expire.sql.includes('advance_reservation = FALSE'));
    assert.equal(calls.filter((call) => call.sql?.startsWith('INSERT INTO reservations')).length, 2);
    assert.ok(calls.includes('commit'));
});

test('saves child types by seat and rejects unselected child seats', async () => {
    await model.create({ id: 7, email: 'user@example.com' }, 8, [2, 1], null, [2]);
    const inserts = calls.filter((call) => call.sql?.startsWith('INSERT INTO reservations'));
    assert.deepEqual(inserts.map((call) => [call.params[0], call.params[5]]), [[1, false], [2, true]]);
    calls = [];
    await assert.rejects(model.create({ id: 7, email: 'user@example.com' }, 8, [1, 2], null, [3]),
        { code: 'INVALID_TICKET_PRICING' });
    assert.equal(calls.length, 0);
});

test('rolls back occupied seats and a deadline crossed during creation', async () => {
    taken = true;
    await assert.rejects(model.create({ id: 7, email: 'user@example.com' }, 8, [1]), { code: 'RESERVATION_CONFLICT' });
    assert.ok(calls.includes('rollback'));
    calls = []; taken = false; inserted = 0;
    await assert.rejects(model.create({ id: 7, email: 'user@example.com' }, 8, [1]), { code: 'RESERVATION_CONFLICT' });
    assert.equal(calls.some((call) => call.sql?.startsWith('INSERT INTO reservations')), false);
    assert.ok(calls.includes('rollback'));
});

test('transfers held seats to a reservation in the same transaction', async () => {
    await model.create({ id: 7, email: 'user@example.com' }, 8, [1, 2], { id: 'selection', token: 'a'.repeat(64) });
    const consume = calls.findIndex((call) => call.sql?.startsWith("UPDATE seat_selection_sessions SET state = 'consumed'"));
    const createBooking = calls.findIndex((call) => call.sql?.startsWith('INSERT INTO ticket_bookings'));
    assert.ok(consume >= 0 && consume < createBooking);
    assert.ok(calls.indexOf('commit') > createBooking);
    calls = [];
    inserted = 0;
    await assert.rejects(model.create({ id: 7, email: 'user@example.com' }, 8, [1, 2],
        { id: 'selection', token: 'a'.repeat(64) }), { code: 'RESERVATION_CONFLICT' });
    assert.ok(calls.some((call) => call.sql?.startsWith("UPDATE seat_selection_sessions SET state = 'consumed'")));
    assert.ok(calls.includes('rollback'));
});

test('lists only the authenticated user and preserves expired seats', async () => {
    rows = [{ id: 'id', status: 'expired', seats: '[1,2]' }];
    assert.deepEqual(await model.list(7), [{ id: 'id', status: 'expired', seats: [1, 2], childSeatIds: [] }]);
    assert.deepEqual(calls[0].params, [7]);
    assert.ok(calls[0].sql.includes('b.user_id = ? AND b.advance_reservation = TRUE'));
});

test('cancellation is owner-scoped and rejects paid or expired reservations', async () => {
    assert.equal(await model.cancel(7, 'id'), true);
    assert.deepEqual(calls[1].params, ['id', 7]);
    assert.ok(calls.some((call) => call.sql?.startsWith('DELETE FROM reservations')));
    for (const candidate of [[{ status: 'paid', beforeDeadline: 1 }], [{ status: 'pending_payment', beforeDeadline: 1 }], [{ status: 'unpaid', beforeDeadline: 0 }]]) {
        calls = []; booking = candidate;
        await assert.rejects(model.cancel(7, 'id'), { code: 'RESERVATION_CONFLICT' });
        assert.ok(calls.includes('rollback'));
        assert.equal(calls.some((call) => call.sql?.startsWith('DELETE FROM reservations')), false);
    }
    calls = []; booking = [];
    assert.equal(await model.cancel(7, 'other-user'), false);
});
