const crypto = require('crypto');
const pools = require('../../config/database');
const { transaction } = require('../../helpers/database/transaction');
const { checkCustomerBookingLimits } = require('../../helpers/payments/customerBookingLimits');
const { priceToCents, validateCustomerSeatCount } = require('../../helpers/payments/paymentSeats');
const { emailAddress } = require('../../helpers/validation/emailAddress');
const { classifyReservationSession } = require('../../helpers/payments/reservationStripeSession');

function conflict(message) {
    const error = new Error(message);
    error.code = 'RESERVATION_CONFLICT';
    return error;
}

async function claim({ bookingId, userId, email, origin, checkoutExpiresAt }) {
    const checkoutEmail = emailAddress(email);
    if (!checkoutEmail) throw conflict('Your account needs a valid email address before payment.');
    let publicUrl;
    try {
        publicUrl = new URL(origin);
    } catch {
        throw conflict('Checkout is not configured correctly.');
    }
    if (!['http:', 'https:'].includes(publicUrl.protocol) || publicUrl.origin !== origin ||
        !Number.isSafeInteger(checkoutExpiresAt) || checkoutExpiresAt <= Math.floor(Date.now() / 1000) + 30 * 60) {
        throw conflict('Checkout is not configured correctly.');
    }
    const [matches] = await pools.auth.execute(
        `SELECT b.screening_id AS screeningId, s.movie_id AS movieId
         FROM ticket_bookings b JOIN screenings s ON s.id = b.screening_id
         WHERE b.id = ? AND b.user_id = ? AND b.advance_reservation = TRUE`,
        [bookingId, userId]
    );
    if (!matches.length) throw conflict('Reservation not found.');
    const { screeningId, movieId } = matches[0];
    return transaction(pools.auth, 'Reservation payment', async (connection) => {
        await checkCustomerBookingLimits(connection, userId, false);
        const [screenings] = await connection.execute(
            `SELECT id, movie_id AS movieId FROM screenings
             WHERE id = ? AND date > DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 HOUR) FOR UPDATE`,
            [screeningId]
        );
        if (!screenings.length || screenings[0].movieId !== movieId) {
            throw conflict('The reservation payment deadline has passed or the screening changed.');
        }
        const [movies] = await connection.execute(
            'SELECT id, title, price FROM movies WHERE id = ?', [movieId]
        );
        if (!movies.length) throw conflict('The movie is no longer available.');
        const [bookings] = await connection.execute(
            `SELECT status, reserved_seats AS reservedSeats FROM ticket_bookings
             WHERE id = ? AND user_id = ? AND screening_id = ? AND advance_reservation = TRUE FOR UPDATE`,
            [bookingId, userId, screeningId]
        );
        if (!bookings.length || bookings[0].status !== 'unpaid') {
            throw conflict('This reservation is no longer available for payment.');
        }
        const [seats] = await connection.execute(
            `SELECT seatNumber, isPaid FROM reservations
             WHERE booking_id = ? ORDER BY seatNumber FOR UPDATE`,
            [bookingId]
        );
        const seatIds = seats.map((seat) => seat.seatNumber);
        validateCustomerSeatCount(seatIds);
        const savedSeats = typeof bookings[0].reservedSeats === 'string'
            ? JSON.parse(bookings[0].reservedSeats) : bookings[0].reservedSeats;
        if (seats.some((seat) => seat.isPaid) || !Array.isArray(savedSeats) ||
            savedSeats.length !== seatIds.length ||
            savedSeats.some((seat, index) => seat !== seatIds[index])) {
            throw conflict('The reservation seats need staff review before payment.');
        }
        const amountCents = priceToCents(movies[0].price);
        const totalAmountCents = amountCents * seatIds.length;
        if (!Number.isSafeInteger(totalAmountCents) || totalAmountCents > 2147483647) {
            throw conflict('The total price is too large to record.');
        }
        const attemptId = crypto.randomUUID();
        const request = {
            mode: 'payment',
            customer_email: checkoutEmail,
            client_reference_id: bookingId,
            line_items: [{
                price_data: {
                    currency: 'eur',
                    product_data: { name: `${movies[0].title} - cinema ticket` },
                    unit_amount: amountCents,
                },
                quantity: seatIds.length,
            }],
            branding_settings: { display_name: 'Rio Cinema' },
            metadata: { bookingId, reservationPaymentAttemptId: attemptId },
            expires_at: checkoutExpiresAt,
            success_url: `${origin}/success?booking_id=${encodeURIComponent(bookingId)}`,
            cancel_url: `${origin}/cancel?booking_id=${encodeURIComponent(bookingId)}`,
        };
        const [updated] = await connection.execute(
            `UPDATE ticket_bookings b JOIN screenings s ON s.id = b.screening_id
             SET b.status = 'pending_payment', b.total_amount_cents = ?
             WHERE b.id = ? AND b.status = 'unpaid' AND b.user_id = ?
               AND b.advance_reservation = TRUE
               AND s.date > DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 HOUR)`,
            [totalAmountCents, bookingId, userId]
        );
        if (updated.affectedRows !== 1) throw conflict('The reservation payment deadline has passed.');
        await connection.execute(
            `INSERT INTO reservation_payment_attempts
             (id, booking_id, request_json, amount_cents, currency, state)
             VALUES (?, ?, ?, ?, 'eur', 'creating')`,
            [attemptId, bookingId, JSON.stringify(request), totalAmountCents]
        );
        return { attemptId, bookingId, request, totalAmountCents };
    }, `riocinemadb:screening:${screeningId}`);
}

async function getAttempt(attemptId) {
    const [rows] = await pools.auth.execute(
        `SELECT id, booking_id AS bookingId, amount_cents AS amountCents, currency, state,
                stripe_checkout_session_id AS sessionId
         FROM reservation_payment_attempts WHERE id = ?`, [attemptId]
    );
    return rows[0] || null;
}

async function getOwnedAttempt(bookingId, userId) {
    const [rows] = await pools.auth.execute(
        `SELECT a.id, a.booking_id AS bookingId, a.amount_cents AS amountCents, a.currency, a.state,
                a.stripe_checkout_session_id AS sessionId
         FROM reservation_payment_attempts a JOIN ticket_bookings b ON b.id = a.booking_id
         WHERE b.id = ? AND b.user_id = ? AND b.advance_reservation = TRUE
           AND a.state IN ('creating', 'open')
         ORDER BY a.created_at DESC LIMIT 1`, [bookingId, userId]
    );
    return rows[0] || null;
}

async function listUnresolved() {
    const [rows] = await pools.auth.execute(
        `SELECT id, stripe_checkout_session_id AS sessionId
         FROM reservation_payment_attempts WHERE state IN ('creating', 'open')
         ORDER BY created_at, id`
    );
    return rows;
}

async function applySession(attemptId, session) {
    const attempt = await getAttempt(attemptId);
    if (!attempt) throw conflict('Payment attempt not found; manual reconciliation is required.');
    return transaction(pools.auth, 'Reservation payment reconciliation', async (connection) => {
        const [bookings] = await connection.execute(
            `SELECT status, reserved_seats AS reservedSeats,
                    stripe_payment_intent_id AS paymentIntentId
             FROM ticket_bookings WHERE id = ? AND advance_reservation = TRUE FOR UPDATE`,
            [attempt.bookingId]
        );
        if (!bookings.length) throw conflict('Reservation not found; manual reconciliation is required.');
        const [attempts] = await connection.execute(
            `SELECT id, booking_id AS bookingId, amount_cents AS amountCents, currency, state,
                    stripe_checkout_session_id AS sessionId
             FROM reservation_payment_attempts WHERE id = ? FOR UPDATE`, [attemptId]
        );
        if (!attempts.length || attempts[0].bookingId !== attempt.bookingId) {
            throw conflict('Payment attempt changed; manual reconciliation is required.');
        }
        const current = attempts[0];
        const booking = bookings[0];
        const decision = classifyReservationSession(current, session);
        if (current.state === 'paid') {
            if (booking.status !== 'paid' || decision.outcome !== 'paid' ||
                booking.paymentIntentId !== decision.paymentIntentId) {
                throw conflict('A previously paid attempt changed; manual reconciliation is required.');
            }
            return { outcome: 'paid' };
        }
        if (current.state === 'cancelled') {
            if (decision.outcome !== 'expired') {
                throw conflict('A cancelled payment attempt changed; manual reconciliation is required.');
            }
            return { outcome: 'expired' };
        }
        if (booking.status !== 'pending_payment') {
            throw conflict('Reservation status changed; manual reconciliation is required.');
        }
        await connection.execute(
            `UPDATE reservation_payment_attempts
             SET stripe_checkout_session_id = ?, state = 'open' WHERE id = ?`,
            [session.id, attemptId]
        );
        if (decision.outcome === 'paid') {
            const [seats] = await connection.execute(
                'SELECT seatNumber, isPaid FROM reservations WHERE booking_id = ? ORDER BY seatNumber FOR UPDATE',
                [attempt.bookingId]
            );
            const saved = typeof booking.reservedSeats === 'string'
                ? JSON.parse(booking.reservedSeats) : booking.reservedSeats;
            if (!Array.isArray(saved) || !saved.length || seats.length !== saved.length ||
                seats.some((seat, index) => seat.isPaid || seat.seatNumber !== saved[index])) {
                throw conflict('Paid reservation seats need manual reconciliation.');
            }
            const [paidSeats] = await connection.execute(
                'UPDATE reservations SET isPaid = TRUE WHERE booking_id = ? AND isPaid = FALSE', [attempt.bookingId]
            );
            if (paidSeats.affectedRows !== seats.length) throw conflict('Could not confirm all paid seats.');
            const [paidBooking] = await connection.execute(
                `UPDATE ticket_bookings SET status = 'paid', stripe_checkout_session_id = ?,
                 stripe_payment_intent_id = ?, paid_at = UTC_TIMESTAMP()
                 WHERE id = ? AND status = 'pending_payment'`,
                [session.id, decision.paymentIntentId, attempt.bookingId]
            );
            if (paidBooking.affectedRows !== 1) throw conflict('Could not confirm the paid reservation.');
            await connection.execute("UPDATE reservation_payment_attempts SET state = 'paid' WHERE id = ?", [attemptId]);
        } else if (decision.outcome === 'expired') {
            const [updated] = await connection.execute(
                `UPDATE ticket_bookings b JOIN screenings s ON s.id = b.screening_id
                 SET b.status = IF(s.date > DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 HOUR), 'unpaid', 'expired'),
                     b.total_amount_cents = NULL
                 WHERE b.id = ? AND b.status = 'pending_payment'`, [attempt.bookingId]
            );
            if (updated.affectedRows !== 1) throw conflict('Could not release the completed payment attempt.');
            await connection.execute(
                `DELETE r FROM reservations r JOIN ticket_bookings b ON b.id = r.booking_id
                 WHERE b.id = ? AND b.status = 'expired' AND r.isPaid = FALSE`, [attempt.bookingId]
            );
            await connection.execute("UPDATE reservation_payment_attempts SET state = 'cancelled' WHERE id = ?", [attemptId]);
        }
        return { outcome: decision.outcome };
    });
}

module.exports = { claim, getAttempt, getOwnedAttempt, listUnresolved, applySession };
