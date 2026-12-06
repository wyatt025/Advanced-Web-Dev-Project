const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { updateReservationTicketTypes } = require('../helpers/payments/reservationTicketTypes');

let calls;
let booking;
let seats;
let beforeDeadline;
const connection = {
    async beginTransaction() { calls.push('begin'); },
    async commit() { calls.push('commit'); },
    async rollback() { calls.push('rollback'); },
    release() { calls.push('release'); },
    async execute(sql, params) {
        calls.push({ sql, params });
        if (sql.startsWith('SELECT status, user_id')) return [booking ? [booking] : []];
        if (sql.startsWith('SELECT date >')) return [[{ beforeDeadline }]];
        if (sql.startsWith('SELECT seatNumber, isPaid')) return [seats];
        return [{ affectedRows: 1 }];
    },
};
const pool = { async getConnection() { return connection; } };
const input = { bookingId: 'booking', userId: 7, childSeatIds: [18] };
beforeEach(() => {
    calls = [];
    booking = { status: 'unpaid', userId: 7, advanceReservation: true, screeningId: 5 };
    beforeDeadline = true;
    seats = [{ seatNumber: 1, isPaid: 0 }, { seatNumber: 18, isPaid: 0 }];
});

test('locks an owned unpaid reservation and saves types atomically', async () => {
    assert.equal(await updateReservationTicketTypes(pool, input), true);
    const lock = calls.find((call) => call.sql?.startsWith('SELECT status, user_id'));
    assert.ok(lock.sql.includes('FOR UPDATE'));
    assert.ok(calls.find((call) => call.sql?.startsWith('SELECT date >')).sql.includes('INTERVAL 26 HOUR'));
    const writes = calls.filter((call) => call.sql?.startsWith('UPDATE reservations'));
    assert.deepEqual(writes.map((call) => call.params), [[false, 'booking', 1], [true, 'booking', 18]]);
    assert.ok(calls.indexOf('commit') > calls.indexOf(writes[1]));
});

test('staff retain the existing payment deadline for ticket type changes', async () => {
    assert.equal(await updateReservationTicketTypes(pool, { ...input, userId: null }), true);
    assert.ok(calls.find((call) => call.sql?.startsWith('SELECT date >')).sql.includes('INTERVAL 2 HOUR'));
});

test('does not disclose or change another customer reservation', async () => {
    booking.userId = 8;
    assert.equal(await updateReservationTicketTypes(pool, input), false);
    assert.equal(calls.some((call) => call.sql?.startsWith('UPDATE')), false);
});

test('rejects paid, pending, expired, malformed, or inconsistent reservations', async () => {
    for (const setup of [
        () => { booking.status = 'pending_payment'; },
        () => { booking.status = 'paid'; },
        () => { beforeDeadline = false; },
        () => { seats[0].isPaid = 1; },
        () => { seats = []; },
    ]) {
        calls = []; booking.status = 'unpaid'; beforeDeadline = true;
        seats = [{ seatNumber: 1, isPaid: 0 }, { seatNumber: 18, isPaid: 0 }];
        setup();
        await assert.rejects(updateReservationTicketTypes(pool, input), { code: 'RESERVATION_CONFLICT' });
        assert.ok(calls.includes('rollback'));
        assert.equal(calls.some((call) => call.sql?.startsWith('UPDATE')), false);
    }
    calls = []; seats = [{ seatNumber: 1, isPaid: 0 }];
    await assert.rejects(updateReservationTicketTypes(pool, input), { code: 'INVALID_TICKET_PRICING' });
    assert.ok(calls.includes('rollback'));
    assert.equal(calls.some((call) => call.sql?.startsWith('UPDATE')), false);
});

test('staff may edit an unpaid non-advance booking but customers cannot', async () => {
    booking.advanceReservation = false;
    assert.equal(await updateReservationTicketTypes(pool, input), false);
    calls = [];
    assert.equal(await updateReservationTicketTypes(pool, { ...input, userId: null }), true);
    assert.equal(calls.some((call) => call.sql?.startsWith('SELECT date >')), false);
});
