function reconciliationError(message) {
    const error = new Error(message);
    error.code = 'PAYMENT_RECONCILIATION_REQUIRED';
    return error;
}

function classifyReservationSession(attempt, session) {
    // Release decisions must use a freshly retrieved session, not a potentially stale webhook.
    if (!attempt || typeof attempt.id !== 'string' || !attempt.id ||
        typeof attempt.bookingId !== 'string' || !attempt.bookingId ||
        !Number.isSafeInteger(attempt.amountCents) || attempt.amountCents <= 0 ||
        typeof attempt.currency !== 'string' || !attempt.currency ||
        !session || typeof session.id !== 'string' || !session.id ||
        session.mode !== 'payment' || session.client_reference_id !== attempt.bookingId ||
        !session.metadata || session.metadata.bookingId !== attempt.bookingId ||
        session.metadata.reservationPaymentAttemptId !== attempt.id ||
        (attempt.sessionId && session.id !== attempt.sessionId) ||
        session.currency !== attempt.currency || session.amount_total !== attempt.amountCents) {
        throw reconciliationError('Stripe session details do not match the reservation payment attempt.');
    }

    if (session.payment_status === 'paid') {
        if (session.status !== 'complete' || typeof session.payment_intent !== 'string' || !session.payment_intent) {
            throw reconciliationError('The paid Stripe session needs manual review.');
        }
        return { outcome: 'paid', paymentIntentId: session.payment_intent };
    }
    if (session.payment_status !== 'unpaid') {
        return { outcome: 'unresolved' };
    }
    if (session.status === 'open') return { outcome: 'expire' };
    if (session.status === 'expired') return { outcome: 'expired' };
    return { outcome: 'unresolved' };
}

module.exports = { classifyReservationSession };
