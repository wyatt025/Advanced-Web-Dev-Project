const pools = require('../../config/database');
const { transaction } = require('../../helpers/database/transaction');
const { HOLD_GRACE_SECONDS, normalizeSeatIds, priceToCents, validateCustomerSeatCount } = require('../../helpers/payments/paymentSeats');
const { checkCustomerBookingLimits } = require('../../helpers/payments/customerBookingLimits');
const { calculateTicketPrices, normalizeChildSeats } = require('../../helpers/payments/ticketPricing');
const { reserveLoyalty, rewardCount } = require('../../helpers/payments/loyalty');
const seatSelection = require('./seatSelectionModel');

async function expireUnpaidReservations(connection, bookingId) {
    await connection.execute(
        `DELETE FROM reservations
         WHERE booking_id = ? AND isPaid = FALSE`,
        [bookingId]
    );
}

async function expireStaleBookings(connection, screeningId) {
    await connection.execute(
        `UPDATE ticket_bookings
         SET status = 'expired'
         WHERE screening_id = ?
           AND status = 'pending_payment'
           AND advance_reservation = FALSE
           AND stripe_recovery_required = FALSE
           AND hold_expires_at <= UTC_TIMESTAMP()`,
        [screeningId]
    );
    await connection.execute(
        `UPDATE ticket_bookings b JOIN screenings s ON s.id = b.screening_id
         SET b.status = 'expired'
         WHERE b.screening_id = ? AND b.advance_reservation = TRUE AND b.status = 'unpaid'
           AND s.date <= DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 HOUR)`,
        [screeningId]
    );
    await connection.execute(
        `DELETE r FROM reservations r
         JOIN ticket_bookings b ON b.id = r.booking_id
         WHERE b.screening_id = ?
           AND b.status IN ('expired', 'cancelled')
           AND r.isPaid = FALSE`,
        [screeningId]
    );
}

function formatUtcDateTime(epochSeconds) {
    return new Date(epochSeconds * 1000).toISOString().slice(0, 19).replace('T', ' ');
}

const paymentModel = {
    createPendingBooking({ id, screeningId, seatIds, childSeatIds = [], userId = null, email, checkoutExpiresAt, selection = null }) {
        validateCustomerSeatCount(seatIds);
        const childSeats = new Set(normalizeChildSeats(seatIds, childSeatIds));
        return transaction(pools.auth, 'Payment', async (connection) => {
            if (userId) await checkCustomerBookingLimits(connection, userId, false);
            const loyaltyPaidTickets = userId ? await reserveLoyalty(connection, userId, id) : 0;
            const loyaltyDiscountCount = userId ? rewardCount(loyaltyPaidTickets, seatIds.length) : 0;
            const [lockedScreenings] = await connection.execute(
                `SELECT id FROM screenings
                 WHERE id = ? AND date > UTC_TIMESTAMP() FOR UPDATE`,
                [screeningId]
            );
            if (!lockedScreenings.length) {
                const error = new Error('That screening is no longer available.');
                error.code = 'SCREENING_UNAVAILABLE';
                throw error;
            }

            const [screenings] = await connection.execute(
                `SELECT s.id, s.auditorium_id AS auditoriumId, m.title, m.price, m.is_new_movie AS isNewMovie,
                        a.maxSeats AS seatCapacity, a.accessibleSeats AS accessibleSeatCount
                 FROM screenings s
                 JOIN movies m ON m.id = s.movie_id
                 JOIN auditoriums a ON a.id = s.auditorium_id
                 JOIN cinemas c ON c.id = a.cinema_id
                 WHERE s.id = ?
                   AND s.date > UTC_TIMESTAMP()
                   AND a.isOpen = TRUE
                   AND c.isOpen = TRUE`,
                [screeningId]
            );
            if (!screenings.length) {
                const error = new Error('That screening is no longer available.');
                error.code = 'SCREENING_UNAVAILABLE';
                throw error;
            }

            const screening = screenings[0];
            const seats = normalizeSeatIds(seatIds, screening.seatCapacity, screening.accessibleSeatCount);
            const { prices, totalCents: totalAmountCents } = calculateTicketPrices({
                basePriceCents: priceToCents(screening.price),
                isNewMovie: Boolean(screening.isNewMovie),
                childTickets: seats.map((seat) => childSeats.has(seat)),
                loyaltyDiscountCount,
            });
            const amountCents = prices[0];
            if (totalAmountCents < 50) {
                const error = new Error('Online payments must be at least €0.50. Please pay at the cinema.');
                error.code = 'MINIMUM_CHECKOUT_AMOUNT';
                throw error;
            }
            if (totalAmountCents > 2147483647) {
                const error = new Error('The total price is too large to record.');
                error.code = 'INVALID_PRICE';
                throw error;
            }

            if (selection) await seatSelection.consume(connection, { ...selection, screeningId, seatIds: seats });
            await expireStaleBookings(connection, screeningId);

            const placeholders = seats.map(() => '?').join(', ');
            const [takenSeats] = await connection.execute(
                `SELECT seatNumber FROM v_taken_seats
                 WHERE screening_id = ? AND seatNumber IN (${placeholders})`,
                [screeningId, ...seats]
            );
            if (takenSeats.length) {
                const error = new Error('One or more selected seats are no longer available.');
                error.code = 'SEAT_UNAVAILABLE';
                throw error;
            }

            const holdExpiresAt = checkoutExpiresAt + HOLD_GRACE_SECONDS;
            await connection.execute(
                `INSERT INTO ticket_bookings
                    (id, screening_id, user_id, email, total_amount_cents, status, hold_expires_at,
                     stripe_recovery_required, reserved_seats, loyalty_tracked, loyalty_discount, loyalty_per_ticket)
                 VALUES (?, ?, ?, ?, ?, 'pending_payment', ?, TRUE, ?, ?, ?, TRUE)`,
                [id, screeningId, userId, email, totalAmountCents, formatUtcDateTime(holdExpiresAt),
                    JSON.stringify(seats), Boolean(userId), loyaltyDiscountCount > 0]
            );

            for (const seatNumber of seats) {
                await connection.execute(
                    `INSERT INTO reservations
                        (seatNumber, auditorium_id, user_id, screening_id, isPaid, booking_id, is_child_ticket)
                     VALUES (?, ?, ?, ?, FALSE, ?, ?)`,
                    [seatNumber, screening.auditoriumId, userId, screeningId, id, childSeats.has(seatNumber)]
                );
            }

            return {
                id,
                title: screening.title,
                seatIds: seats,
                amountCents,
                ticketPrices: prices,
                childTickets: seats.map((seat) => childSeats.has(seat)),
                totalAmountCents,
            };
        }, `riocinemadb:screening:${screeningId}`).catch((error) => {
            if (error.code === 'ER_DUP_ENTRY') {
                error.code = 'SEAT_UNAVAILABLE';
                error.message = 'One or more selected seats are no longer available.';
            }
            throw error;
        });
    },

    async attachCheckoutSession(bookingId, sessionId) {
        const [result] = await pools.auth.execute(
            'UPDATE ticket_bookings SET stripe_checkout_session_id = ? WHERE id = ?',
            [sessionId, bookingId]
        );
        if (result.affectedRows !== 1) {
            throw new Error('Could not link the Stripe session to its booking.');
        }
    },

    cancelBooking(bookingId) {
        return transaction(pools.auth, 'Payment', async (connection) => {
            const [updated] = await connection.execute(
                `UPDATE ticket_bookings SET status = 'cancelled'
                 WHERE id = ? AND status = 'pending_payment' AND advance_reservation = FALSE
                   AND stripe_recovery_required = FALSE`,
                [bookingId]
            );
            if (updated.affectedRows === 1) await expireUnpaidReservations(connection, bookingId);
        });
    },

    getBooking(id) {
        return transaction(pools.auth, 'Payment', async (connection) => {
            await connection.execute(
                `UPDATE ticket_bookings
                 SET status = 'expired'
                 WHERE id = ?
                   AND status = 'pending_payment'
                   AND advance_reservation = FALSE
                   AND stripe_recovery_required = FALSE
                   AND hold_expires_at <= UTC_TIMESTAMP()`,
                [id]
            );
            await connection.execute(
                `DELETE FROM reservations
                 WHERE booking_id = ?
                   AND isPaid = FALSE
                   AND EXISTS (
                       SELECT 1 FROM ticket_bookings
                       WHERE id = ? AND status IN ('expired', 'cancelled')
                   )`,
                [id, id]
            );

            const [rows] = await connection.execute(
                `SELECT b.id, b.status, b.total_amount_cents AS totalAmountCents,
                        m.title AS movieTitle, m.rated AS movieRating,
                        DATE_FORMAT(s.date, '%Y-%m-%dT%H:%i:%s.000Z') AS screeningDate,
                        c.name AS cinemaName, a.name AS auditoriumName,
                        a.maxSeats AS seatCapacity, a.accessibleSeats AS accessibleSeatCount,
                        r.seatNumber
                 FROM ticket_bookings b
                 JOIN screenings s ON s.id = b.screening_id
                 JOIN movies m ON m.id = s.movie_id
                 JOIN auditoriums a ON a.id = s.auditorium_id
                 JOIN cinemas c ON c.id = a.cinema_id
                 LEFT JOIN reservations r ON r.booking_id = b.id
                 WHERE b.id = ?
                 ORDER BY r.seatNumber`,
                [id]
            );
            if (!rows.length) return null;
            return {
                id: rows[0].id,
                status: rows[0].status,
                totalAmountCents: rows[0].totalAmountCents,
                movieTitle: rows[0].movieTitle,
                movieRating: rows[0].movieRating,
                screeningDate: rows[0].screeningDate,
                cinemaName: rows[0].cinemaName,
                auditoriumName: rows[0].auditoriumName,
                seatCapacity: rows[0].seatCapacity,
                accessibleSeatCount: rows[0].accessibleSeatCount,
                seatIds: rows.filter((row) => row.seatNumber !== null).map((row) => row.seatNumber),
            };
        });
    },

    processStripeEvent(event) {
        return transaction(pools.auth, 'Payment', async (connection) => {
            const [inserted] = await connection.execute(
                `INSERT IGNORE INTO stripe_webhook_events (event_id, event_type)
                 VALUES (?, ?)`,
                [event.id, event.type]
            );
            if (inserted.affectedRows === 0) return { duplicate: true };

            const session = event.data && event.data.object;
            const bookingId = session && session.metadata && session.metadata.bookingId;
            if (!bookingId) return { duplicate: false };

            const [bookings] = await connection.execute(
                `SELECT status, advance_reservation AS advanceReservation,
                        stripe_payment_intent_id AS paymentIntentId,
                        stripe_recovery_required AS recoveryRequired
                 FROM ticket_bookings WHERE id = ? FOR UPDATE`,
                [bookingId]
            );
            const isPaidEvent = (event.type === 'checkout.session.completed' &&
                session.payment_status === 'paid') ||
                event.type === 'checkout.session.async_payment_succeeded';
            if (!bookings.length) {
                if (isPaidEvent) throw new Error('Paid booking not found; manual payment reconciliation is required.');
                return { duplicate: false };
            }
            if (bookings[0].recoveryRequired) {
                throw new Error('Ticket payment requires verified Stripe reconciliation.');
            }

            if (isPaidEvent) {
                const paymentIntentId = typeof session.payment_intent === 'string' ? session.payment_intent : null;
                if (bookings[0].advanceReservation && bookings[0].status === 'pending_payment') {
                    throw new Error('Unmatched reservation payment requires manual payment reconciliation.');
                }
                if (bookings[0].advanceReservation &&
                    !['pending_payment', 'unpaid', 'paid'].includes(bookings[0].status)) {
                    throw new Error('Paid reservation is no longer active; manual payment reconciliation is required.');
                }
                if (bookings[0].advanceReservation && bookings[0].status === 'paid' &&
                    (!paymentIntentId || !bookings[0].paymentIntentId ||
                        paymentIntentId !== bookings[0].paymentIntentId)) {
                    throw new Error('An additional reservation payment requires manual payment reconciliation.');
                }
                if (bookings[0].status === 'pending_payment' ||
                    (bookings[0].status === 'unpaid' && bookings[0].advanceReservation)) {
                    const [reservations] = await connection.execute(
                        `UPDATE reservations SET isPaid = TRUE
                         WHERE booking_id = ? AND isPaid = FALSE`,
                        [bookingId]
                    );
                    if (reservations.affectedRows === 0) {
                        throw new Error('Paid booking has no pending seat reservations.');
                    }
                    await connection.execute(
                        `UPDATE ticket_bookings
                             SET status = 'paid', stripe_payment_intent_id = ?, paid_at = UTC_TIMESTAMP()
                         WHERE id = ? AND (status = 'pending_payment' OR
                             (status = 'unpaid' AND advance_reservation = TRUE))`,
                        [paymentIntentId, bookingId]
                    );
                }
            } else if (event.type === 'checkout.session.expired' ||
                event.type === 'checkout.session.async_payment_failed') {
                if (bookings[0].status === 'pending_payment' && !bookings[0].advanceReservation) {
                    await connection.execute(
                        `UPDATE ticket_bookings SET status = 'expired'
                         WHERE id = ? AND status = 'pending_payment'`,
                        [bookingId]
                    );
                    await expireUnpaidReservations(connection, bookingId);
                }
            }

            return { duplicate: false };
        });
    },
};

module.exports = paymentModel;