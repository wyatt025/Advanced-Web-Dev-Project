const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createReservationPaymentService } = require('../services/reservationPaymentService');
const { classifyReservationSession } = require('../helpers/payments/reservationStripeSession');

function setup() {
    const calls = [];
    const attempt = { id: 'attempt', bookingId: 'booking', sessionId: null, amountCents: 2500, currency: 'eur', state: 'creating' };
    let session = {
        id: 'cs_test', mode: 'payment', client_reference_id: 'booking',
        metadata: { bookingId: 'booking', reservationPaymentAttemptId: 'attempt' },
        currency: 'eur', amount_total: 2500, status: 'open', payment_status: 'unpaid',
        url: 'https://checkout.stripe.test/session',
    };
    let createError;
    let expireError;
    const model = {
        async claim(input) {
            calls.push(['claim', input]);
            return { attemptId: attempt.id, bookingId: attempt.bookingId, request: { metadata: session.metadata } };
        },
        async getAttempt(id) { return id === attempt.id ? { ...attempt } : null; },
        async getOwnedAttempt(booking, user) {
            return booking === attempt.bookingId && user === 7 ? { ...attempt } : null;
        },
        async applySession(id, value) {
            calls.push(['apply', id, value.status]);
            const result = classifyReservationSession(attempt, value);
            attempt.sessionId = value.id;
            attempt.state = result.outcome === 'paid' ? 'paid' : result.outcome === 'expired' ? 'cancelled' : 'open';
            return result;
        },
    };
    const stripe = { checkout: { sessions: {
        async create(request, options) {
            calls.push(['create', request, options]);
            if (createError) throw createError;
            return { ...session };
        },
        async retrieve(id) { calls.push(['retrieve', id]); return { ...session }; },
        async expire(id) {
            calls.push(['expire', id]);
            if (expireError) throw expireError;
            session = { ...session, status: 'expired', url: null };
            return { ...session };
        },
    } } };
    return {
        service: createReservationPaymentService({ model, stripe }), calls, attempt,
        setSession(value) { session = { ...session, ...value }; },
        setCreateError(error) { createError = error; },
        setExpireError(error) { expireError = error; },
    };
}

test('claims before Stripe create and sends a stable attempt idempotency key', async () => {
    const mock = setup();
    const result = await mock.service.start({ userId: 7 });
    assert.deepEqual(mock.calls.map((call) => call[0]), ['claim', 'create', 'apply']);
    assert.deepEqual(mock.calls[1][2], { idempotencyKey: 'attempt' });
    assert.deepEqual(result, { url: 'https://checkout.stripe.test/session', bookingId: 'booking' });
});

test('ambiguous session creation leaves the claim unresolved', async () => {
    const mock = setup();
    mock.setCreateError(new Error('network timeout'));
    await assert.rejects(mock.service.start({ userId: 7 }), { code: 'PAYMENT_RECONCILIATION_REQUIRED' });
    assert.deepEqual(mock.calls.map((call) => call[0]), ['claim', 'create']);
    assert.equal(mock.attempt.state, 'creating');
    await assert.rejects(mock.service.cancel('booking', 7), { code: 'PAYMENT_RECONCILIATION_REQUIRED' });
});

test('cancellation retrieves, expires and rechecks instead of trusting the expire response', async () => {
    const mock = setup();
    await mock.service.start({ userId: 7 });
    mock.calls.length = 0;
    assert.deepEqual(await mock.service.cancel('booking', 7), { outcome: 'expired' });
    assert.deepEqual(mock.calls.map((call) => call[0]), ['retrieve', 'apply', 'expire', 'retrieve', 'apply']);
});

test('an expiration failure does not release an open session', async () => {
    const mock = setup();
    await mock.service.start({ userId: 7 });
    mock.setExpireError(Object.assign(new Error('timeout'), { code: 'TIMEOUT' }));
    assert.deepEqual(await mock.service.cancel('booking', 7), { outcome: 'expire' });
    assert.equal(mock.attempt.state, 'open');
});

test('payment completed during cancellation is recorded rather than released', async () => {
    const mock = setup();
    await mock.service.start({ userId: 7 });
    mock.setSession({ status: 'complete', payment_status: 'paid', payment_intent: 'pi_test' });
    assert.deepEqual(await mock.service.cancel('booking', 7), { outcome: 'paid', paymentIntentId: 'pi_test' });
    assert.equal(mock.calls.some((call) => call[0] === 'expire'), false);
});

test('webhook and recovery can identify a session missing from the database after a crash', async () => {
    const mock = setup();
    assert.deepEqual(await mock.service.processEvent({
        data: { object: { id: 'cs_test', metadata: { reservationPaymentAttemptId: 'attempt' } } },
    }), { outcome: 'expire' });
    assert.equal(mock.attempt.sessionId, 'cs_test');
    assert.deepEqual(await mock.service.reconcile('attempt', null, true), { outcome: 'expired' });
});

test('mismatched sessions and non-owner cancellation cannot change an attempt', async () => {
    const mock = setup();
    await assert.rejects(mock.service.cancel('booking', 8), { code: 'RESERVATION_CONFLICT' });
    mock.setSession({ amount_total: 1 });
    await assert.rejects(mock.service.reconcile('attempt', 'cs_test', true), { code: 'PAYMENT_RECONCILIATION_REQUIRED' });
    assert.equal(mock.attempt.state, 'creating');
    assert.equal(mock.calls.some((call) => call[0] === 'expire'), false);
});
