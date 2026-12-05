const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const calls = [];
let booking;
let seats;
let loyalty;
const connection = {
    async beginTransaction() { calls.push('begin'); },
    async commit() { calls.push('commit'); },
    async rollback() { calls.push('rollback'); },
    release() { calls.push('release'); },
    async execute(sql, params) {
        calls.push({ sql, params });
        if (sql.includes('SELECT id, status, reserved_seats')) return [booking ? [booking] : []];
        if (sql.startsWith('SELECT paid_tickets AS paidTickets')) return [[{ ...loyalty }]];
        if (sql.startsWith('SELECT seatNumber, isPaid')) return [seats];
        if (sql.startsWith('UPDATE reservations')) return [{ affectedRows: seats.length }];
        return [{ affectedRows: 1 }];
    },
};
const dbPath = require.resolve('../config/database');
require.cache[dbPath] = {
    id: dbPath, filename: dbPath, loaded: true,
    exports: { auth: { getConnection: async () => connection, execute: async () => [[booking]] } },
};
const model = require('../models/payments/ticketCheckoutRecoveryModel');
const { createTicketCheckoutRecoveryService } = require('../services/ticketCheckoutRecoveryService');

function session(overrides = {}) {
    return {
        id: 'cs_test', mode: 'payment', client_reference_id: 'booking',
        metadata: { bookingId: 'booking', ticketCheckoutRecovery: '1' },
        currency: 'eur', amount_total: 2500, status: 'open', payment_status: 'unpaid',
        ...overrides,
    };
}

beforeEach(() => {
    calls.length = 0;
    booking = { id: 'booking', status: 'pending_payment', reservedSeats: '[1,2]', amountCents: 2500, sessionId: null };
    seats = [{ seatNumber: 1, isPaid: 0 }, { seatNumber: 2, isPaid: 0 }];
    loyalty = { paidTickets: 9, pendingBookingId: 'booking' };
});

test('confirmed payment carries loyalty forward atomically and duplicate paid events do not repeat it', async () => {
    booking.userId = 7; booking.loyaltyTracked = 1; booking.loyaltyDiscount = 1; booking.loyaltyPerTicket = 1;
    await model.applySession('booking', session({
        status: 'complete', payment_status: 'paid', payment_intent: 'pi_test',
    }));
    const loyaltyUpdate = calls.find((call) => call.sql?.startsWith('UPDATE customer_loyalty SET paid_tickets'));
    assert.deepEqual(loyaltyUpdate.params, [1, 7]);
    assert.ok(calls.indexOf(loyaltyUpdate) < calls.indexOf('commit'));
    calls.length = 0;
    booking.status = 'paid'; booking.paymentIntentId = 'pi_test'; booking.sessionId = 'cs_test';
    await model.applySession('booking', session({
        status: 'complete', payment_status: 'paid', payment_intent: 'pi_test',
    }));
    assert.equal(calls.some((call) => call.sql?.startsWith('UPDATE customer_loyalty')), false);
});

test('expired checkout releases the reward without changing the paid count', async () => {
    booking.userId = 7; booking.loyaltyTracked = 1; booking.loyaltyDiscount = 1;
    await model.applySession('booking', session({ status: 'expired' }));
    assert.ok(calls.some((call) => call.sql?.startsWith('UPDATE customer_loyalty SET pending_booking_id = NULL')));
    assert.equal(calls.some((call) => call.sql?.startsWith('UPDATE customer_loyalty SET paid_tickets')), false);
});

test('an old whole-order checkout retains its original settlement rules', async () => {
    booking.userId = 7; booking.loyaltyTracked = 1; booking.loyaltyDiscount = 1; booking.loyaltyPerTicket = 0;
    await model.applySession('booking', session({
        status: 'complete', payment_status: 'paid', payment_intent: 'pi_test',
    }));
    const update = calls.find((call) => call.sql?.startsWith('UPDATE customer_loyalty SET paid_tickets'));
    assert.deepEqual(update.params, [0, 7]);
});

test('open and uncertain sessions stay held, including after the local deadline', async () => {
    assert.deepEqual(await model.applySession('booking', session()), { outcome: 'open' });
    assert.ok(calls.some((call) => call.sql?.includes('SET stripe_checkout_session_id = ?')));
    assert.equal(calls.some((call) => call.sql?.startsWith('DELETE FROM reservations')), false);
    calls.length = 0;
    assert.deepEqual(await model.applySession('booking', session({ status: 'complete' })), { outcome: 'unresolved' });
    assert.equal(calls.some((call) => call.sql?.startsWith('DELETE FROM reservations')), false);
});

test('verified payment confirms every seat; expired unpaid checkout releases them', async () => {
    assert.deepEqual(await model.applySession('booking', session({
        status: 'complete', payment_status: 'paid', payment_intent: 'pi_test',
    })), { outcome: 'paid', paymentIntentId: 'pi_test' });
    assert.ok(calls.some((call) => call.sql?.startsWith('UPDATE reservations SET isPaid')));
    assert.ok(calls.includes('commit'));
    calls.length = 0;
    assert.deepEqual(await model.applySession('booking', session({ status: 'expired' })), { outcome: 'expired' });
    assert.ok(calls.some((call) => call.sql?.startsWith('DELETE FROM reservations')));
});

test('rejects mismatched sessions or missing seats without changing the booking', async () => {
    for (const bad of [
        session({ amount_total: 1 }), session({ currency: 'usd' }),
        session({ client_reference_id: 'other' }), session({ metadata: { bookingId: 'booking' } }),
    ]) {
        calls.length = 0;
        await assert.rejects(model.applySession('booking', bad), { code: 'PAYMENT_RECONCILIATION_REQUIRED' });
        assert.ok(calls.includes('rollback'));
        assert.equal(calls.some((call) => call.sql?.startsWith('UPDATE ticket_bookings')), false);
    }
    seats = [{ seatNumber: 1, isPaid: 0 }];
    await assert.rejects(model.applySession('booking', session()), { code: 'PAYMENT_RECONCILIATION_REQUIRED' });
});

test('duplicate terminal results are idempotent and late payment is not ignored', async () => {
    booking.status = 'paid'; booking.sessionId = 'cs_test'; booking.paymentIntentId = 'pi_test';
    const paid = session({ status: 'complete', payment_status: 'paid', payment_intent: 'pi_test' });
    assert.equal((await model.applySession('booking', paid)).outcome, 'paid');
    assert.equal((await model.applySession('booking', session())).outcome, 'paid');
    booking.status = 'expired';
    assert.equal((await model.applySession('booking', session({ status: 'expired' }))).outcome, 'expired');
    await assert.rejects(model.applySession('booking', paid), { code: 'PAYMENT_RECONCILIATION_REQUIRED' });
});

test('recovery retrieves Stripe, verifies before expiring, and rechecks after races', async () => {
    const actions = [];
    let current = session();
    const service = createTicketCheckoutRecoveryService({
        model: {
            async getBooking() { return { id: 'booking', sessionId: 'cs_test' }; },
            async applySession(id, value) { actions.push(['apply', id, value.status]); return model.classify(booking, value); },
        },
        stripe: { checkout: { sessions: {
            async retrieve(id) { actions.push(['retrieve', id]); return current; },
            async expire(id) { actions.push(['expire', id]); current = session({ status: 'complete', payment_status: 'paid', payment_intent: 'pi_test' }); },
        } } },
    });
    assert.equal((await service.reconcile('booking', null, true)).outcome, 'paid');
    assert.deepEqual(actions.map((entry) => entry[0]), ['retrieve', 'apply', 'expire', 'retrieve', 'apply']);
});

test('unknown sessions remain blocked and are not recreated', async () => {
    const service = createTicketCheckoutRecoveryService({
        model: { async getBooking() { return { id: 'booking', sessionId: null }; } },
        stripe: { checkout: { sessions: {} } },
    });
    await assert.rejects(service.reconcile('booking'), { code: 'PAYMENT_RECONCILIATION_REQUIRED' });
});
