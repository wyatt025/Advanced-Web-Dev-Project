const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const dbPath = require.resolve('../config/database');
let calls;
let booking;
let attempt;
let seats;
let deadlinePassed;
let loyalty;
const connection = {
    async beginTransaction() { calls.push('begin'); },
    async commit() { calls.push('commit'); },
    async rollback() { calls.push('rollback'); },
    release() { calls.push('release'); },
    async execute(sql, params) {
        calls.push({ sql, params });
        if (sql.startsWith('SELECT status, reserved_seats')) return [[{ ...booking }]];
        if (sql.startsWith('SELECT paid_tickets AS paidTickets')) return [[{ ...loyalty }]];
        if (sql.startsWith('SELECT id, booking_id AS bookingId')) return [[{ ...attempt }]];
        if (sql.startsWith('SELECT seatNumber, isPaid')) return [seats];
        if (sql.startsWith('UPDATE reservations SET isPaid')) return [{ affectedRows: seats.length }];
        if (sql.startsWith('UPDATE ticket_bookings b JOIN')) {
            booking.status = deadlinePassed ? 'expired' : 'unpaid';
            return [{ affectedRows: 1 }];
        }
        return [{ affectedRows: 1 }];
    },
};
require.cache[dbPath] = {
    id: dbPath, filename: dbPath, loaded: true,
    exports: { auth: {
        getConnection: async () => connection,
        execute: async () => [[{ ...attempt }]],
    } },
};
const { applySession } = require('../models/payments/reservationPaymentModel');
const session = {
    id: 'cs_test', mode: 'payment', client_reference_id: 'booking',
    metadata: { bookingId: 'booking', reservationPaymentAttemptId: 'attempt' },
    currency: 'eur', amount_total: 2500, status: 'open', payment_status: 'unpaid',
};
beforeEach(() => {
    calls = [];
    booking = { status: 'pending_payment', reservedSeats: '[1,2]', paymentIntentId: null };
    attempt = { id: 'attempt', bookingId: 'booking', sessionId: null, amountCents: 2500, currency: 'eur', state: 'creating' };
    seats = [{ seatNumber: 1, isPaid: 0 }, { seatNumber: 2, isPaid: 0 }];
    deadlinePassed = false;
    loyalty = { paidTickets: 8, pendingBookingId: 'booking' };
});

test('confirmed reservation payment advances loyalty exactly once', async () => {
    booking.userId = 7; booking.loyaltyTracked = 1; booking.loyaltyDiscount = 1; booking.loyaltyPerTicket = 1;
    await applySession('attempt', { ...session, status: 'complete', payment_status: 'paid', payment_intent: 'pi_test' });
    const update = calls.find((call) => call.sql?.startsWith('UPDATE customer_loyalty SET paid_tickets'));
    assert.deepEqual(update.params, [0, 7]);
    assert.ok(calls.indexOf(update) < calls.indexOf('commit'));
    calls = []; attempt.state = 'paid'; attempt.sessionId = 'cs_test';
    booking.status = 'paid'; booking.paymentIntentId = 'pi_test';
    await applySession('attempt', { ...session, status: 'complete', payment_status: 'paid', payment_intent: 'pi_test' });
    assert.equal(calls.some((call) => call.sql?.startsWith('UPDATE customer_loyalty')), false);
});

test('expired reservation checkout releases the loyalty hold without earning tickets', async () => {
    booking.userId = 7; booking.loyaltyTracked = 1; booking.loyaltyDiscount = 0;
    await applySession('attempt', { ...session, status: 'expired' });
    assert.ok(calls.some((call) => call.sql?.startsWith('UPDATE customer_loyalty SET pending_booking_id = NULL')));
    assert.equal(calls.some((call) => call.sql?.startsWith('UPDATE customer_loyalty SET paid_tickets')), false);
});

test('an old reservation checkout retains its original settlement rules', async () => {
    booking.userId = 7; booking.loyaltyTracked = 1; booking.loyaltyDiscount = 0; booking.loyaltyPerTicket = 0;
    await applySession('attempt', { ...session, status: 'complete', payment_status: 'paid', payment_intent: 'pi_test' });
    const update = calls.find((call) => call.sql?.startsWith('UPDATE customer_loyalty SET paid_tickets'));
    assert.deepEqual(update.params, [9, 7]);
});

test('records a session without releasing seats when it is open or unresolved', async () => {
    for (const candidate of [session, { ...session, status: 'complete' }]) {
        calls = [];
        await applySession('attempt', candidate);
        assert.ok(calls.some((call) => call.sql?.startsWith('UPDATE reservation_payment_attempts')));
        assert.equal(calls.some((call) => call.sql?.startsWith('DELETE')), false);
        assert.equal(calls.some((call) => call.sql?.startsWith('UPDATE ticket_bookings')), false);
        assert.ok(calls.includes('commit'));
    }
});

test('paid session updates seats, payment and attempt in one transaction', async () => {
    assert.deepEqual(await applySession('attempt', {
        ...session, status: 'complete', payment_status: 'paid', payment_intent: 'pi_test',
    }), { outcome: 'paid' });
    const paidSeats = calls.findIndex((call) => call.sql?.startsWith('UPDATE reservations SET isPaid'));
    const paidBooking = calls.findIndex((call) => call.sql?.includes("SET status = 'paid'"));
    const paidAttempt = calls.findIndex((call) => call.sql?.includes("SET state = 'paid'"));
    assert.ok(paidSeats >= 0 && paidSeats < paidBooking && paidBooking < paidAttempt);
    assert.ok(calls.indexOf('commit') > paidAttempt);
});

test('expired session restores the reservation before deadline and expires it afterward', async () => {
    for (const passed of [false, true]) {
        calls = []; deadlinePassed = passed; booking.status = 'pending_payment';
        assert.deepEqual(await applySession('attempt', { ...session, status: 'expired' }), { outcome: 'expired' });
        const release = calls.find((call) => call.sql?.startsWith('DELETE r FROM reservations'));
        assert.ok(release.sql.includes("b.status = 'expired'"));
        assert.equal(booking.status, passed ? 'expired' : 'unpaid');
        assert.ok(calls.some((call) => call.sql?.includes("SET state = 'cancelled'")));
        assert.ok(calls.includes('commit'));
    }
});

test('mismatched payment or missing seats rolls back without committing', async () => {
    await assert.rejects(applySession('attempt', { ...session, amount_total: 1 }), { code: 'PAYMENT_RECONCILIATION_REQUIRED' });
    assert.ok(calls.includes('rollback'));
    calls = [];
    seats = [{ seatNumber: 1, isPaid: 0 }];
    await assert.rejects(applySession('attempt', {
        ...session, status: 'complete', payment_status: 'paid', payment_intent: 'pi_test',
    }), { code: 'RESERVATION_CONFLICT' });
    assert.ok(calls.includes('rollback'));
    assert.equal(calls.some((call) => call.sql?.startsWith('UPDATE reservations SET isPaid')), false);
});

test('late duplicate events do not change another attempt or reservation', async () => {
    attempt.state = 'cancelled'; attempt.sessionId = 'cs_test'; booking.status = 'pending_payment';
    assert.deepEqual(await applySession('attempt', { ...session, status: 'expired' }), { outcome: 'expired' });
    assert.equal(calls.some((call) => call.sql?.startsWith('UPDATE')), false);
    calls = [];
    await assert.rejects(applySession('attempt', {
        ...session, status: 'complete', payment_status: 'paid', payment_intent: 'pi_late',
    }), { code: 'RESERVATION_CONFLICT' });
    assert.ok(calls.includes('rollback'));
});

test('duplicate paid events are idempotent only for the same payment intent', async () => {
    attempt.state = 'paid'; attempt.sessionId = 'cs_test';
    booking.status = 'paid'; booking.paymentIntentId = 'pi_test';
    const paid = { ...session, status: 'complete', payment_status: 'paid', payment_intent: 'pi_test' };
    assert.deepEqual(await applySession('attempt', paid), { outcome: 'paid' });
    assert.equal(calls.some((call) => call.sql?.startsWith('UPDATE')), false);
    calls = [];
    await assert.rejects(applySession('attempt', { ...paid, payment_intent: 'pi_other' }), { code: 'RESERVATION_CONFLICT' });
    assert.ok(calls.includes('rollback'));
});
