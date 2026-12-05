const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { progress, rewardCount, reserveLoyalty, settleLoyalty, releaseLoyalty } = require('../helpers/payments/loyalty');

let state;
let calls;
const connection = {
    async execute(sql, params) {
        calls.push({ sql, params });
        if (sql.startsWith('SELECT paid_tickets')) return [[{ ...state }]];
        if (sql.startsWith('UPDATE customer_loyalty SET pending_booking_id = ?')) state.pendingBookingId = params[0];
        if (sql.startsWith('UPDATE customer_loyalty SET pending_booking_id = NULL')) state.pendingBookingId = null;
        if (sql.startsWith('UPDATE customer_loyalty SET paid_tickets')) {
            state.paidTickets = params[0];
            state.pendingBookingId = null;
        }
        return [{ affectedRows: 1 }];
    },
};
beforeEach(() => { state = { paidTickets: 0, pendingBookingId: null }; calls = []; });

test('progress starts at zero and is ready only after nine previously paid tickets', () => {
    assert.deepEqual(progress(0), { paidTickets: 0, ticketsRemaining: 10, discountAvailable: false });
    assert.equal(progress(8).ticketsRemaining, 2);
    assert.equal(progress(9).discountAvailable, true);
    assert.equal(progress(9).ticketsRemaining, 1);
    for (const invalid of [-1, 10, 1.5, '9']) assert.throws(() => progress(invalid), { code: 'LOYALTY_CONFLICT' });
});

test('a multi-ticket order crosses the threshold and carries progress forward', async () => {
    state.paidTickets = 8;
    assert.equal(await reserveLoyalty(connection, 7, 'booking'), 8);
    await settleLoyalty(connection, { userId: 7, bookingId: 'booking', seatCount: 5, discountApplied: true, reserved: true });
    assert.equal(state.paidTickets, 3);
    assert.equal(state.pendingBookingId, null);
});

test('discounted multi-ticket orders carry later tickets forward', async () => {
    state.paidTickets = 9;
    assert.equal(await reserveLoyalty(connection, 7, 'booking'), 9);
    await settleLoyalty(connection, { userId: 7, bookingId: 'booking', seatCount: 6, discountApplied: true, reserved: true });
    assert.equal(state.paidTickets, 5);
    assert.equal(state.pendingBookingId, null);
});

test('unpaid attempts keep progress and block other online and in-person payments until released', async () => {
    state.paidTickets = 9;
    await reserveLoyalty(connection, 7, 'first');
    await assert.rejects(reserveLoyalty(connection, 7, 'second'), { code: 'LOYALTY_CONFLICT' });
    await assert.rejects(settleLoyalty(connection, {
        userId: 7, bookingId: 'staff', seatCount: 1, discountApplied: true, reserved: false,
    }), { code: 'LOYALTY_CONFLICT' });
    await releaseLoyalty(connection, 7, 'first');
    assert.equal(state.paidTickets, 9);
    assert.equal(await reserveLoyalty(connection, 7, 'second'), 9);
});

test('counts every tenth ticket, including multiple rewards in a large order', async () => {
    assert.equal(rewardCount(0, 9), 0);
    assert.equal(rewardCount(0, 10), 1);
    assert.equal(rewardCount(8, 1), 0);
    assert.equal(rewardCount(8, 2), 1);
    assert.equal(rewardCount(9, 21), 3);
    state.paidTickets = 9;
    await settleLoyalty(connection, { userId: 7, bookingId: 'staff', seatCount: 24, discountApplied: true, reserved: false });
    assert.equal(state.paidTickets, 3);
});

test('old pending checkouts retain their original progress semantics', async () => {
    state = { paidTickets: 8, pendingBookingId: 'old' };
    await settleLoyalty(connection, { userId: 7, bookingId: 'old', seatCount: 5, discountApplied: false, reserved: true, perTicket: false });
    assert.equal(state.paidTickets, 9);
    state = { paidTickets: 9, pendingBookingId: 'old' };
    await settleLoyalty(connection, { userId: 7, bookingId: 'old', seatCount: 5, discountApplied: true, reserved: true, perTicket: false });
    assert.equal(state.paidTickets, 0);
});
test('mismatched reservations or reward decisions never change progress', async () => {
    state = { paidTickets: 9, pendingBookingId: 'first' };
    for (const input of [
        { bookingId: 'other', discountApplied: true, seatCount: 1, reserved: true },
        { bookingId: 'first', discountApplied: false, seatCount: 1, reserved: true },
        { bookingId: 'first', discountApplied: true, seatCount: 0, reserved: true },
    ]) {
        await assert.rejects(settleLoyalty(connection, { userId: 7, ...input }), { code: 'LOYALTY_CONFLICT' });
    }
    await assert.rejects(releaseLoyalty(connection, 7, 'other'), { code: 'LOYALTY_CONFLICT' });
    assert.deepEqual(state, { paidTickets: 9, pendingBookingId: 'first' });
    assert.equal(calls.some((call) => call.sql.startsWith('UPDATE customer_loyalty')), false);
});
