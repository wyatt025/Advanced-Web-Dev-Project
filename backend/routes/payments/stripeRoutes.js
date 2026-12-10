const crypto = require('crypto');
const express = require('express');
const Stripe = require('stripe');
const { checkOrigin } = require('../../middleware/checkOrigin');
const { authenticate, optionalAuthenticate, requireRole } = require('../../middleware/authentication');
const { HOLD_SECONDS, MAX_CUSTOMER_SEATS } = require('../../helpers/payments/paymentSeats');
const { emailAddress } = require('../../helpers/validation/emailAddress');
const { createReservationPaymentService } = require('../../services/reservationPaymentService');
const { createTicketCheckoutRecoveryService } = require('../../services/ticketCheckoutRecoveryService');
const { selectionFromRequest } = require('../../helpers/payments/selectionRequest');
const { ticketLineItems } = require('../../helpers/payments/ticketPricing');
const { progress } = require('../../helpers/payments/loyalty');
const { sendTicketEmail } = require('../../helpers/payments/receipt');

function createStripeRouter({
    model,
    originCheck = checkOrigin,
    authenticateOptional = optionalAuthenticate,
    stripeClient,
    reservationModel,
    ticketRecoveryModel,
    reservationCheckoutEnabled = () => process.env.RESERVATION_CHECKOUT_ENABLED !== 'false',
} = {}) {
    const router = express.Router();
    let client = stripeClient;
    let activeModel = model;
    let activeReservationModel = reservationModel;
    let activeTicketRecoveryModel = ticketRecoveryModel;

    function getPaymentModel() {
        if (!activeModel) activeModel = require('../../models/payments/paymentModel');
        return activeModel;
    }

    function getStripeClient() {
        if (client) return client;
        if (!process.env.STRIPE_SECRET_KEY) {
            const error = new Error('Stripe is not configured.');
            error.code = 'STRIPE_NOT_CONFIGURED';
            throw error;
        }
        client = new Stripe(process.env.STRIPE_SECRET_KEY);
        return client;
    }
    function getReservationPaymentService() {
        if (!activeReservationModel) activeReservationModel = require('../../models/payments/reservationPaymentModel');
        return createReservationPaymentService({ model: activeReservationModel, stripe: getStripeClient() });
    }
    function getTicketRecoveryModel() {
        if (!activeTicketRecoveryModel) activeTicketRecoveryModel = require('../../models/payments/ticketCheckoutRecoveryModel');
        return activeTicketRecoveryModel;
    }
    function checkoutConfigurationError() {
        return { error: 'Ticket checkout is not configured.' };
    }
    function getPublicOrigin() {
        if (!process.env.PUBLIC_URL) return null;
        let publicUrl;
        try {
            publicUrl = new URL(process.env.PUBLIC_URL);
        } catch {
            return null;
        }
        if (!['http:', 'https:'].includes(publicUrl.protocol) ||
            publicUrl.username || publicUrl.password || publicUrl.pathname !== '/' ||
            publicUrl.search || publicUrl.hash) {
            return null;
        }
        return publicUrl.origin;
    }
    function checkoutPayload(booking, email, origin, checkoutExpiresAt) {
        return {
            mode: 'payment',
            customer_email: email,
            client_reference_id: booking.id,
            line_items: ticketLineItems(booking.title, booking.ticketPrices, booking.childTickets),
            branding_settings: { display_name: 'Rio Cinema' },
            metadata: { bookingId: booking.id, ticketCheckoutRecovery: '1' },
            expires_at: checkoutExpiresAt,
            success_url: `${origin}/success?booking_id=${encodeURIComponent(booking.id)}`,
            cancel_url: `${origin}/cancel?booking_id=${encodeURIComponent(booking.id)}`,
        };
    }

    router.get('/loyalty', authenticate, async (req, res) => {
        try {
            const pools = require('../../config/database');
            const [rows] = await pools.auth.execute(
                'SELECT paid_tickets AS paidTickets FROM customer_loyalty WHERE user_id = ?', [req.user.id]
            );
            return res.json(progress(rows.length ? rows[0].paidTickets : 0));
        } catch (error) {
            console.error('Loyalty lookup failed:', error.code || 'UNKNOWN_ERROR');
            return res.status(500).json({ error: 'Could not load loyalty progress.' });
        }
    });

        router.post('/stripe/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
        if (!process.env.STRIPE_SECRET_KEY || !process.env.STRIPE_WEBHOOK_SECRET) {
            return res.status(503).send('Stripe webhook is not configured.');
        }

        let event;
        try {
            event = getStripeClient().webhooks.constructEvent(
                req.body,
                req.headers['stripe-signature'],
                process.env.STRIPE_WEBHOOK_SECRET
            );
        } catch (error) {
            console.error('Webhook signature check failed:', error.message);
            return res.status(400).send('Invalid signature');
        }

        try {
            const session = event.data && event.data.object;
            const metadata = session && session.metadata;
            const isPaidEvent = [
                'checkout.session.completed',
                'checkout.session.async_payment_succeeded',
            ].includes(event.type);

            if (metadata && metadata.ticketCheckoutRecovery === '1') {
                if (!['checkout.session.completed', 'checkout.session.expired',
                    'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed'].includes(event.type)) {
                    return res.json({ received: true });
                }
                await createTicketCheckoutRecoveryService({
                    model: getTicketRecoveryModel(), stripe: getStripeClient(),
                }).processEvent(event);

                if (isPaidEvent && metadata.bookingId) {
                    const booking = await getPaymentModel().getBooking(metadata.bookingId);
                    if (booking) {
                        // Fall back to Stripe's customer_email if getBooking doesn't include it
                        if (!booking.customerEmail) {
                            booking.customerEmail = session.customer_email || session.customer_details?.email;
                        }
                        if (!booking.customerName) {
                            booking.customerName = session.customer_details?.name || 'Customer';
                        }

                        sendTicketEmail(booking).catch((err) =>
                            console.error('Failed to send ticket email:', metadata.bookingId, err)
                        );
                    }
                }

                return res.json({ received: true });
            }

            if (metadata && metadata.reservationPaymentAttemptId) {
                if (!['checkout.session.completed', 'checkout.session.expired',
                    'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed'].includes(event.type)) {
                    return res.json({ received: true });
                }
                await getReservationPaymentService().processEvent(event);

                if (isPaidEvent && metadata.bookingId) {
                    const booking = await getPaymentModel().getBooking(metadata.bookingId);
                    if (booking) {
                        if (!booking.customerEmail) {
                            booking.customerEmail = session.customer_email || session.customer_details?.email;
                        }
                        if (!booking.customerName) {
                            booking.customerName = session.customer_details?.name || 'Customer';
                        }

                        sendTicketEmail(booking).catch((err) =>
                            console.error('Failed to send reservation ticket email:', metadata.bookingId, err)
                        );
                    }
                }

                return res.json({ received: true });
            }

            const result = await getPaymentModel().processStripeEvent(event);
            return res.json({ received: true, ...(result.duplicate ? { duplicate: true } : {}) });
        } catch (error) {
            console.error('Stripe webhook processing failed:', error.code || error.message);
            return res.status(500).json({ error: 'Could not process Stripe event.' });
        }
    });


    router.post('/checkout-sessions', originCheck, express.json(), authenticateOptional, async (req, res) => {
        const { screeningId, seatIds, childSeatIds } = req.body || {};
        if (!Number.isSafeInteger(screeningId) || screeningId < 1 ||
            !Array.isArray(seatIds) || seatIds.length === 0) {
            return res.status(400).json({ error: 'Choose seats and enter a valid email address.' });
        }
        if (seatIds.length > MAX_CUSTOMER_SEATS) {
            return res.status(400).json({ error: `Choose no more than ${MAX_CUSTOMER_SEATS} seats per checkout.` });
        }
        const userId = req.user ? req.user.id : null;
        if (!userId && (req.body.expectsAuthenticatedSession === true ||
            (req.authExpired && !emailAddress(req.body.email)))) {
            return res.status(401).json({
                error: 'Your session expired. Enter an email to continue as a guest or sign in again.',
            });
        }
        const email = userId
            ? emailAddress(req.user.email)
            : emailAddress(req.body && req.body.email);
        if (!email) {
            return res.status(400).json({
                error: userId
                    ? 'Your account needs a valid email address before tickets can be purchased.'
                    : 'Choose seats and enter a valid email address.',
            });
        }

        let booking;
        try {
            const stripe = getStripeClient();
            const publicOrigin = getPublicOrigin();
            if (!publicOrigin) return res.status(503).json(checkoutConfigurationError());
            const bookingId = crypto.randomUUID();
            const checkoutExpiresAt = Math.floor(Date.now() / 1000) + HOLD_SECONDS;
            const selection = selectionFromRequest(req);
            booking = await getPaymentModel().createPendingBooking({
                id: bookingId,
                screeningId,
                seatIds,
                childSeatIds,
                userId,
                email,
                checkoutExpiresAt,
                selection,
            });

            const checkoutSession = await stripe.checkout.sessions.create(
                checkoutPayload(booking, email, publicOrigin, checkoutExpiresAt),
                { idempotencyKey: booking.id }
            );
            const result = await getTicketRecoveryModel().applySession(booking.id, checkoutSession);
            if (result.outcome !== 'open' || typeof checkoutSession.url !== 'string' || !checkoutSession.url) {
                throw new Error('Stripe did not return a Checkout URL.');
            }
            return res.status(201).json({ url: checkoutSession.url, bookingId: booking.id });
        } catch (error) {
            if (booking) {
                console.error('Ticket checkout requires reconciliation:', booking.id, error.code || 'UNKNOWN_ERROR');
                return res.status(503).json({
                    error: `Checkout could not be confirmed. Contact the cinema with booking reference ${booking.id} before trying again.`,
                    code: 'PAYMENT_RECONCILIATION_REQUIRED',
                    bookingId: booking.id,
                });
            }

            if (error.code === 'SCREENING_UNAVAILABLE') {
                return res.status(404).json({ error: error.message });
            }
            if (error.code === 'SEAT_UNAVAILABLE') {
                return res.status(409).json({ error: error.message });
            }
            if (['SELECTION_UNAVAILABLE', 'SELECTION_EXPIRED', 'SELECTION_CONFLICT'].includes(error.code)) {
                return res.status(409).json({ error: error.message, code: error.code });
            }
            if (error.code === 'ACTIVE_CUSTOMER_BOOKING' || error.code === 'LOYALTY_CONFLICT') {
                return res.status(409).json({ error: error.message, code: error.code });
            }
            if (error.code === 'ACCOUNT_UNAVAILABLE') {
                return res.status(401).json({ error: error.message });
            }
            if (error.code === 'INVALID_SEATS' || error.code === 'INVALID_TICKET_PRICING' || error.code === 'MINIMUM_CHECKOUT_AMOUNT') {
                return res.status(400).json({ error: error.message, code: error.code });
            }
            if (error.code === 'INVALID_PRICE' || error.code === 'INVALID_SEAT_LAYOUT') {
                console.error('Ticket configuration error:', error.code);
                return res.status(500).json({ error: 'Tickets are not configured correctly.' });
            }
            if (error.code === 'STRIPE_NOT_CONFIGURED') {
                return res.status(503).json({ error: 'Ticket checkout is not configured.' });
            }

            console.error(
                'Could not create Checkout Session:',
                error.code || 'UNKNOWN_ERROR',
                error.sqlMessage || error.message
            );
            return res.status(502).json({ error: 'Could not start checkout. Please try again.' });
        }
    });
    router.get('/user/reservation-checkout-availability', authenticate, requireRole('user', 'admin'), (req, res) => {
        return res.json({ enabled: reservationCheckoutEnabled() });
    });

    router.post('/user/reservations/:id/checkout', originCheck, authenticate, requireRole('user', 'admin'), async (req, res) => {
        // Reservation IDs are UUIDs.
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id)) {
            return res.status(404).json({ error: 'Reservation not found.' });
        }
        if (!reservationCheckoutEnabled()) {
            return res.status(503).json({
                error: 'Online payment for existing reservations is temporarily unavailable. Please pay at the cinema.',
            });
        }
        const origin = getPublicOrigin();
        if (!origin) return res.status(503).json({ error: 'Reservation checkout is not configured.' });
        try {
            const result = await getReservationPaymentService().start({
                bookingId: req.params.id, userId: req.user.id, email: req.user.email, origin,
                checkoutExpiresAt: Math.floor(Date.now() / 1000) + HOLD_SECONDS,
            });
            return res.status(201).json(result);
        } catch (error) {
            if (['RESERVATION_CONFLICT', 'ACTIVE_CUSTOMER_BOOKING', 'LOYALTY_CONFLICT', 'INVALID_SEATS'].includes(error.code)) {
                return res.status(409).json({ error: error.message, code: error.code });
            }
            console.error('Reservation checkout could not be started:', error.code || 'UNKNOWN_ERROR');
            return res.status(503).json({
                error: 'Checkout could not be confirmed. Your reservation may be held while staff review the payment. Do not start another payment.',
                code: 'PAYMENT_RECONCILIATION_REQUIRED',
            });
        }
    });

    router.post('/user/reservations/:id/checkout/cancel', originCheck, authenticate, requireRole('user', 'admin'), async (req, res) => {
        // Reservation IDs are UUIDs.
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id)) {
            return res.status(404).json({ error: 'Reservation not found.' });
        }
        try {
            const result = await getReservationPaymentService().cancel(req.params.id, req.user.id);
            if (result.outcome === 'expired' || result.outcome === 'paid') return res.json(result);
            return res.status(409).json({
                error: 'The payment is still being confirmed. Your seats remain held; contact the cinema.',
                code: 'PAYMENT_RECONCILIATION_REQUIRED',
            });
        } catch (error) {
            if (error.code === 'RESERVATION_CONFLICT') return res.status(409).json({ error: error.message });
            console.error('Reservation checkout cancellation could not be confirmed:', error.code || 'UNKNOWN_ERROR');
            return res.status(503).json({
                error: 'Cancellation could not be confirmed. Your seats remain held; contact the cinema.',
                code: 'PAYMENT_RECONCILIATION_REQUIRED',
            });
        }
    });

    router.get('/bookings/:id', async (req, res) => {
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id)) {
            return res.status(404).json({ error: 'Booking not found.' });
        }
        try {
            const booking = await getPaymentModel().getBooking(req.params.id);
            if (!booking) return res.status(404).json({ error: 'Booking not found.' });
            return res.json(booking);
        } catch (error) {
            console.error('Could not load booking:', error.code || 'UNKNOWN_ERROR');
            return res.status(500).json({ error: 'Could not load booking.' });
        }
    });

    return router;
}

const stripeRouter = createStripeRouter();
stripeRouter.createStripeRouter = createStripeRouter;

module.exports = stripeRouter;
