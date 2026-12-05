const crypto = require('crypto');
const pools = require('../../config/database');
const { normalizeSeatIds, priceToCents } = require('../../helpers/payments/paymentSeats');
const { transaction } = require('../../helpers/database/transaction');
const { calculateTicketPrices, normalizeChildSeats } = require('../../helpers/payments/ticketPricing');
const { updateReservationTicketTypes } = require('../../helpers/payments/reservationTicketTypes');
const { lockLoyalty, rewardCount, settleLoyalty } = require('../../helpers/payments/loyalty');

function conflict(message) {
    const error = new Error(message);
    error.code = 'RESERVATION_CONFLICT';
    return error;
}

module.exports = {
    updateTicketTypes(id, childSeatIds, dbPool = pools.admin) {
        return updateReservationTicketTypes(dbPool, { bookingId: id, childSeatIds });
    },
    async list(dbPool = pools.admin) {
        const [rows] = await dbPool.execute(
            `SELECT b.id, 'booking' AS kind,
                IF(b.advance_reservation AND b.status = 'unpaid' AND s.date <= DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 HOUR), 'expired', b.status) AS status,
                b.advance_reservation AS advanceReservation, b.reserved_seats AS reservedSeats,
                CONCAT(DATE_FORMAT(DATE_SUB(s.date, INTERVAL 2 HOUR), '%Y-%m-%dT%H:%i:%s'), 'Z') AS deadline,
                b.email, s.id AS screeningId, b.created_at AS createdAt,
                COALESCE(b.customer_name, u.username) AS customerName,
                COALESCE(b.customer_phone, u.phone) AS customerPhone,
                m.title, m.poster_url AS posterUrl, m.price AS ticketPrice, m.is_new_movie AS isNewMovie,
                b.total_amount_cents AS totalAmountCents, c.name AS cinema, a.name AS auditorium,
                a.maxSeats AS seatCapacity, a.accessibleSeats AS accessibleSeatCount,
                CONCAT(DATE_FORMAT(s.date, '%Y-%m-%dT%H:%i:%s'), 'Z') AS screeningDate,
                r.seatNumber, r.is_child_ticket AS isChildTicket,
                b.user_id AS userId, COALESCE(l.paid_tickets, 0) AS loyaltyPaidTickets,
                l.pending_booking_id AS loyaltyPendingBookingId
             FROM ticket_bookings b
             JOIN screenings s ON s.id = b.screening_id
             JOIN movies m ON m.id = s.movie_id
             JOIN auditoriums a ON a.id = s.auditorium_id
             JOIN cinemas c ON c.id = a.cinema_id
             LEFT JOIN users u ON u.id = b.user_id
             LEFT JOIN customer_loyalty l ON l.user_id = b.user_id
             LEFT JOIN reservations r ON r.booking_id = b.id
             UNION ALL
             SELECT r.id, 'seat', IF(r.isPaid, 'paid', 'unpaid'), FALSE, NULL, NULL, u.email, s.id, r.created_at,
                u.username, u.phone, m.title, m.poster_url, m.price, m.is_new_movie, r.in_person_amount_cents, c.name, a.name,
                a.maxSeats, a.accessibleSeats,
                CONCAT(DATE_FORMAT(s.date, '%Y-%m-%dT%H:%i:%s'), 'Z'), r.seatNumber, r.is_child_ticket,
                r.user_id, COALESCE(l.paid_tickets, 0), l.pending_booking_id
             FROM reservations r
             JOIN screenings s ON s.id = r.screening_id
             JOIN movies m ON m.id = s.movie_id
             JOIN auditoriums a ON a.id = s.auditorium_id
             JOIN cinemas c ON c.id = a.cinema_id
             LEFT JOIN users u ON u.id = r.user_id
             LEFT JOIN customer_loyalty l ON l.user_id = r.user_id
             WHERE r.booking_id IS NULL
             ORDER BY createdAt DESC, kind, id, seatNumber`
        );
        const bookings = new Map();
        for (const row of rows) {
            const key = `${row.kind}:${row.id}`;
            if (!bookings.has(key)) {
                const { seatNumber, isChildTicket, reservedSeats, ...booking } = row;
                const savedSeats = typeof reservedSeats === 'string' ? JSON.parse(reservedSeats) : reservedSeats;
                bookings.set(key, { ...booking, seats: savedSeats || [], childSeatIds: [], usesSavedSeats: Boolean(savedSeats) });
            }
            if (row.seatNumber !== null && !bookings.get(key).usesSavedSeats) bookings.get(key).seats.push(row.seatNumber);
            if (row.seatNumber != null && row.isChildTicket) bookings.get(key).childSeatIds.push(row.seatNumber);
        }
        return [...bookings.values()].map(({ usesSavedSeats, ...booking }) => booking);
    },
    async searchUsers(query, dbPool = pools.admin) {
        const [rows] = await dbPool.execute(
            `SELECT id, username AS name, email, phone FROM users
             WHERE role = 'user' AND (LOCATE(?, username) > 0 OR LOCATE(?, email) > 0)
             ORDER BY username, id LIMIT 20`, [query, query]
        );
        return rows;
    },
    async create(input, dbPool = pools.admin) {
        return transaction(dbPool, 'Reservation', async (connection) => {
            await connection.execute('SELECT id FROM screenings WHERE id = ? LOCK IN SHARE MODE', [input.screeningId]);
            const [screenings] = await connection.execute(
                `SELECT s.id, s.auditorium_id AS auditoriumId, a.maxSeats AS seatCapacity,
                        a.accessibleSeats AS accessibleSeatCount
                 FROM screenings s
                 JOIN auditoriums a ON a.id = s.auditorium_id
                 JOIN cinemas c ON c.id = a.cinema_id
                 WHERE s.id = ? AND s.date > DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? HOUR) AND a.isOpen = TRUE AND c.isOpen = TRUE`,
                [input.screeningId, input.advanceReservation ? 2 : 0]
            );
            if (!screenings.length) throw conflict('That screening is no longer available.');
            const screening = screenings[0];
            const seats = normalizeSeatIds(input.seats, screening.seatCapacity, screening.accessibleSeatCount);
            const childSeats = new Set(normalizeChildSeats(seats, input.childSeatIds === undefined ? [] : input.childSeatIds));
            if (input.userId) {
                const [users] = await connection.execute('SELECT id FROM users WHERE id = ? AND role = ?', [input.userId, 'user']);
                if (!users.length) throw conflict('The selected customer no longer exists.');
            }
            await connection.execute(
                `UPDATE ticket_bookings SET status = 'expired'
                 WHERE screening_id = ? AND status = 'pending_payment' AND advance_reservation = FALSE
                   AND stripe_recovery_required = FALSE
                   AND hold_expires_at <= UTC_TIMESTAMP()`,
                [input.screeningId]
            );
            await connection.execute(
                `UPDATE ticket_bookings b JOIN screenings s ON s.id = b.screening_id
                 SET b.status = 'expired'
                 WHERE b.screening_id = ? AND b.advance_reservation = TRUE AND b.status = 'unpaid'
                   AND s.date <= DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 HOUR)`,
                [input.screeningId]
            );
            await connection.execute(
                `DELETE r FROM reservations r JOIN ticket_bookings b ON b.id = r.booking_id
                 WHERE b.screening_id = ? AND b.status IN ('expired', 'cancelled') AND r.isPaid = FALSE`,
                [input.screeningId]
            );
            const placeholders = seats.map(() => '?').join(', ');
            const [taken] = await connection.execute(
                `SELECT seatNumber FROM v_taken_seats WHERE screening_id = ? AND seatNumber IN (${placeholders})`,
                [input.screeningId, ...seats]
            );
            if (taken.length) throw conflict('One or more selected seats are no longer available.');
            const id = crypto.randomUUID();
            const [created] = await connection.execute(
                `INSERT INTO ticket_bookings
                 (id, screening_id, user_id, email, customer_name, customer_phone, status, hold_expires_at, advance_reservation, reserved_seats)
                 SELECT ?, s.id, ?, ?, ?, ?, 'unpaid', UTC_TIMESTAMP(), ?, ?
                 FROM screenings s WHERE s.id = ?
                   AND s.date > DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? HOUR)`,
                [id, input.userId || null, input.email, input.name, input.phone || null,
                    Boolean(input.advanceReservation), input.advanceReservation ? JSON.stringify(seats) : null,
                    input.screeningId, input.advanceReservation ? 2 : 0]
            );
            if (created.affectedRows !== 1) throw conflict('That screening is no longer available.');
            for (const seat of seats) {
                await connection.execute(
                    `INSERT INTO reservations (seatNumber, auditorium_id, user_id, screening_id, isPaid, booking_id, is_child_ticket)
                     VALUES (?, ?, ?, ?, FALSE, ?, ?)`,
                    [seat, screening.auditoriumId, input.userId || null, input.screeningId, id, childSeats.has(seat)]
                );
            }
            return { id };
        }, `riocinemadb:screening:${input.screeningId}`).catch((error) => {
            if (error.code === 'ER_DUP_ENTRY') throw conflict('One or more selected seats are no longer available.');
            throw error;
        });
    },
    async markPaid(kind, id, expectedAmountCents, dbPool = pools.admin) {
        return transaction(dbPool, 'Reservation', async (connection) => {
            const [rows] = kind === 'booking'
                ? await connection.execute(`SELECT status, screening_id AS screeningId, user_id AS userId,
                    advance_reservation AS advanceReservation
                    FROM ticket_bookings WHERE id = ? FOR UPDATE`, [id])
                : await connection.execute('SELECT isPaid, screening_id AS screeningId, is_child_ticket AS isChildTicket, user_id AS userId FROM reservations WHERE id = ? AND booking_id IS NULL FOR UPDATE', [id]);
            if (!rows.length) return null;
            if (kind === 'booking' ? rows[0].status !== 'unpaid' : Boolean(rows[0].isPaid)) {
                throw conflict('This reservation is no longer unpaid. Reload and review its status.');
            }
            if (kind === 'booking' && rows[0].advanceReservation) {
                const [deadlines] = await connection.execute(
                    `SELECT date <= DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 HOUR) AS deadlinePassed
                     FROM screenings WHERE id = ?`,
                    [rows[0].screeningId]
                );
                if (!deadlines.length || deadlines[0].deadlinePassed) {
                    throw conflict('The reservation payment deadline has passed.');
                }
            }

            let loyaltyPaidTickets = 0;
            if (rows[0].userId) {
                const loyalty = await lockLoyalty(connection, rows[0].userId);
                if (loyalty.pendingBookingId) throw conflict('Resolve the customer’s current checkout before recording payment.');
                const [pending] = await connection.execute(
                    "SELECT id FROM ticket_bookings WHERE user_id = ? AND status = 'pending_payment' LIMIT 1",
                    [rows[0].userId]
                );
                if (pending.length) throw conflict('Resolve the customer’s current checkout before recording payment.');
                loyaltyPaidTickets = loyalty.paidTickets;
            }
            let childTickets = [Boolean(rows[0].isChildTicket)];
            if (kind === 'booking') {
                const [seats] = await connection.execute(
                    'SELECT id, isPaid, is_child_ticket AS isChildTicket FROM reservations WHERE booking_id = ? ORDER BY id FOR UPDATE', [id]
                );
                if (!seats.length || seats.some((seat) => seat.isPaid)) {
                    throw conflict('The booking has no seats or has already-paid seats. Reload and review it.');
                }
                childTickets = seats.map((seat) => Boolean(seat.isChildTicket));
            }
            const loyaltyDiscountCount = rows[0].userId ? rewardCount(loyaltyPaidTickets, childTickets.length) : 0;
            const [prices] = await connection.execute(
                `SELECT m.price, m.is_new_movie AS isNewMovie FROM screenings s JOIN movies m ON m.id = s.movie_id
                 WHERE s.id = ?`, [rows[0].screeningId]
            );
            if (!prices.length) throw conflict('The screening no longer exists.');
            const { totalCents: totalAmountCents } = calculateTicketPrices({
                basePriceCents: priceToCents(prices[0].price),
                isNewMovie: Boolean(prices[0].isNewMovie),
                childTickets,
                loyaltyDiscountCount,
            });
            if (!Number.isSafeInteger(totalAmountCents) || totalAmountCents > 2147483647) {
                throw conflict('The total price is too large to record.');
            }
            if (totalAmountCents !== expectedAmountCents) {
                throw conflict('The price or seat count changed. Reload and review the total before confirming.');
            }
            if (rows[0].userId) {
                await settleLoyalty(connection, {
                    userId: rows[0].userId, bookingId: id,
                    discountApplied: loyaltyDiscountCount > 0, seatCount: childTickets.length, reserved: false,
                });
            }
            if (kind === 'booking') {
                const [updated] = await connection.execute(
                    `UPDATE ticket_bookings b JOIN screenings s ON s.id = b.screening_id
                     SET b.status = 'paid', b.total_amount_cents = ?, b.paid_at = UTC_TIMESTAMP(), b.in_person_paid_at = UTC_TIMESTAMP(),
                         b.loyalty_tracked = ?, b.loyalty_discount = ?, b.loyalty_per_ticket = TRUE
                     WHERE b.id = ? AND (b.advance_reservation = FALSE OR s.date > DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 HOUR))`,
                    [totalAmountCents, Boolean(rows[0].userId), loyaltyDiscountCount > 0, id]
                );
                if (updated.affectedRows !== 1) throw conflict('The reservation payment deadline has passed.');
                await connection.execute('UPDATE reservations SET isPaid = TRUE WHERE booking_id = ?', [id]);
            } else {
                await connection.execute(
                    'UPDATE reservations SET isPaid = TRUE, in_person_amount_cents = ?, in_person_paid_at = UTC_TIMESTAMP() WHERE id = ? AND booking_id IS NULL',
                    [totalAmountCents, id]
                );
            }
            return { totalAmountCents };
        });
    },
    async delete(kind, id, expectedStatus, dbPool = pools.admin) {
        return transaction(dbPool, 'Reservation', async (connection) => {
            if (kind === 'booking') {
                const [rows] = await connection.execute(`SELECT IF(b.advance_reservation AND b.status = 'unpaid'
                    AND s.date <= DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 HOUR), 'expired', b.status) AS status
                    FROM ticket_bookings b JOIN screenings s ON s.id = b.screening_id WHERE b.id = ? FOR UPDATE`, [id]);
                if (!rows.length) return false;
                if (rows[0].status === 'pending_payment') throw conflict('Pending-payment bookings cannot be deleted while checkout may be active.');
                if (rows[0].status !== expectedStatus) throw conflict('The booking status changed. Reload and review it before deleting.');
                await connection.execute('DELETE FROM ticket_bookings WHERE id = ?', [id]);
            } else {
                const [rows] = await connection.execute('SELECT isPaid FROM reservations WHERE id = ? AND booking_id IS NULL FOR UPDATE', [id]);
                if (!rows.length) return false;
                if ((rows[0].isPaid ? 'paid' : 'unpaid') !== expectedStatus) throw conflict('The reservation status changed. Reload and review it before deleting.');
                await connection.execute('DELETE FROM reservations WHERE id = ? AND booking_id IS NULL', [id]);
            }
            return true;
        });
    },
};
