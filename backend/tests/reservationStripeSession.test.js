const { test } = require('node:test');
const assert = require('node:assert/strict');
const { classifyReservationSession } = require('../helpers/payments/reservationStripeSession');

const attempt = {
    id: 'attempt', bookingId: 'booking', sessionId: 'cs_test',
    amountCents: 2500, currency: 'eur',
};
const session = {
    id: 'cs_test', mode: 'payment', client_reference_id: 'booking',
    metadata: { bookingId: 'booking', reservationPaymentAttemptId: 'attempt' },
    amount_total: 2500, currency: 'eur', payment_status: 'unpaid',
    status: 'open', payment_intent: null,
};

test('only an expired unpaid checkout may be treated as expired', () => {
    assert.deepEqual(classifyReservationSession(attempt, session), { outcome: 'expire' });
    assert.deepEqual(classifyReservationSession(attempt, { ...session, status: 'expired' }), { outcome: 'expired' });
    assert.deepEqual(classifyReservationSession(attempt, { ...session, status: 'complete' }), { outcome: 'unresolved' });
    assert.deepEqual(classifyReservationSession(attempt, { ...session, status: 'unknown' }), { outcome: 'unresolved' });
    assert.deepEqual(classifyReservationSession(attempt, { ...session, status: 'expired', payment_status: 'no_payment_required' }), { outcome: 'unresolved' });
});

test('completed paid checkout requires a payment intent', () => {
    assert.deepEqual(classifyReservationSession(attempt, {
        ...session, status: 'complete', payment_status: 'paid', payment_intent: 'pi_test',
    }), { outcome: 'paid', paymentIntentId: 'pi_test' });
    assert.throws(() => classifyReservationSession(attempt, {
        ...session, status: 'complete', payment_status: 'paid',
    }), { code: 'PAYMENT_RECONCILIATION_REQUIRED' });
    assert.throws(() => classifyReservationSession(attempt, {
        ...session, status: 'expired', payment_status: 'paid', payment_intent: 'pi_test',
    }), { code: 'PAYMENT_RECONCILIATION_REQUIRED' });
});

test('rejects sessions that do not match the frozen payment attempt', () => {
    for (const changed of [
        { id: 'cs_other' },
        { mode: 'setup' },
        { client_reference_id: 'other' },
        { metadata: { bookingId: 'other', reservationPaymentAttemptId: 'attempt' } },
        { metadata: { bookingId: 'booking', reservationPaymentAttemptId: 'other' } },
        { currency: 'usd' },
        { amount_total: 2499 },
    ]) {
        assert.throws(() => classifyReservationSession(attempt, { ...session, ...changed }),
            { code: 'PAYMENT_RECONCILIATION_REQUIRED' });
    }
    assert.throws(() => classifyReservationSession(attempt, null), { code: 'PAYMENT_RECONCILIATION_REQUIRED' });
});

test('allows identification by metadata when a created session was not saved before a crash', () => {
    assert.deepEqual(classifyReservationSession({ ...attempt, sessionId: null }, session), { outcome: 'expire' });
});
