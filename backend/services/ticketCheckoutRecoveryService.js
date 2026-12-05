function createTicketCheckoutRecoveryService({ model, stripe }) {
    async function reconcile(bookingId, sessionId, cancelOpen = false) {
        const booking = await model.getBooking(bookingId);
        if (!booking) throw Object.assign(new Error('Ticket booking not found.'), { code: 'PAYMENT_RECONCILIATION_REQUIRED' });
        const id = sessionId || booking.sessionId;
        if (!id) throw Object.assign(new Error('Stripe session is unknown; staff review is required.'), { code: 'PAYMENT_RECONCILIATION_REQUIRED' });
        let session = await stripe.checkout.sessions.retrieve(id);
        let result = await model.applySession(bookingId, session);
        if (cancelOpen && result.outcome === 'open') {
            try {
                await stripe.checkout.sessions.expire(id);
            } catch (error) {
                console.error('Could not expire ticket checkout:', error.code || 'UNKNOWN_ERROR');
            }
            session = await stripe.checkout.sessions.retrieve(id);
            result = await model.applySession(bookingId, session);
        }
        return result;
    }

    async function processEvent(event) {
        const session = event.data?.object;
        const bookingId = session?.metadata?.bookingId;
        if (!bookingId || typeof session.id !== 'string' || !session.id) {
            throw Object.assign(new Error('Ticket payment event is missing its reference.'), { code: 'PAYMENT_RECONCILIATION_REQUIRED' });
        }
        return reconcile(bookingId, session.id);
    }
    return { reconcile, processEvent };
}

module.exports = { createTicketCheckoutRecoveryService };
