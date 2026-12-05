function createReservationPaymentService({ model, stripe }) {
    async function reconcile(attemptId, sessionId, cancelOpen = false) {
        const attempt = await model.getAttempt(attemptId);
        if (!attempt) {
            const error = new Error('Payment attempt not found; manual reconciliation is required.');
            error.code = 'PAYMENT_RECONCILIATION_REQUIRED';
            throw error;
        }
        const id = sessionId || attempt.sessionId;
        if (!id) {
            const error = new Error('Stripe session is unknown; staff reconciliation is required.');
            error.code = 'PAYMENT_RECONCILIATION_REQUIRED';
            throw error;
        }
        let session = await stripe.checkout.sessions.retrieve(id);
        let result = await model.applySession(attemptId, session);
        if (cancelOpen && result.outcome === 'expire') {
            try {
                await stripe.checkout.sessions.expire(id);
            } catch (error) {
                // Payment may have completed while Stripe was processing the expiry request.
                console.error('Could not expire reservation checkout:', error.code || 'UNKNOWN_ERROR');
            }
            session = await stripe.checkout.sessions.retrieve(id);
            result = await model.applySession(attemptId, session);
        }
        return result;
    }

    async function start(input) {
        const attempt = await model.claim(input);
        try {
            const session = await stripe.checkout.sessions.create(
                attempt.request, { idempotencyKey: attempt.attemptId }
            );
            const result = await model.applySession(attempt.attemptId, session);
            if (result.outcome === 'expire' && typeof session.url === 'string' && session.url) {
                return { url: session.url, bookingId: attempt.bookingId };
            }
            throw new Error('Stripe session is not open or has no checkout URL.');
        } catch (cause) {
            console.error('Reservation payment attempt requires reconciliation:', attempt.attemptId, cause.code || 'UNKNOWN_ERROR');
            const error = new Error('Checkout could not be opened; the payment needs reconciliation.');
            error.code = 'PAYMENT_RECONCILIATION_REQUIRED';
            throw error;
        }
    }

    async function cancel(bookingId, userId) {
        const attempt = await model.getOwnedAttempt(bookingId, userId);
        if (!attempt) {
            const error = new Error('No active reservation payment was found.');
            error.code = 'RESERVATION_CONFLICT';
            throw error;
        }
        return reconcile(attempt.id, null, true);
    }

    async function processEvent(event) {
        const session = event.data && event.data.object;
        const attemptId = session && session.metadata && session.metadata.reservationPaymentAttemptId;
        if (!attemptId || typeof session.id !== 'string' || !session.id) {
            const error = new Error('Reservation payment event is missing its session or attempt reference.');
            error.code = 'PAYMENT_RECONCILIATION_REQUIRED';
            throw error;
        }
        return reconcile(attemptId, session.id);
    }
    return { start, cancel, reconcile, processEvent };
}

module.exports = { createReservationPaymentService };
