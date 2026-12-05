const crypto = require('crypto');
const pools = require('../../config/database');
const { transaction } = require('../../helpers/database/transaction');
const { normalizeSeatIds, validateCustomerSeatCount } = require('../../helpers/payments/paymentSeats');
const { checkCustomerBookingLimits } = require('../../helpers/payments/customerBookingLimits');
const seatSelection = require('../payments/seatSelectionModel');
const { normalizeChildSeats } = require('../../helpers/payments/ticketPricing');
const { updateReservationTicketTypes } = require('../../helpers/payments/reservationTicketTypes');

function conflict(message) {
    const error = new Error(message);
    error.code = 'RESERVATION_CONFLICT';
    return error;
}

async function list(userId) {
    const [rows] = await pools.auth.execute(
        `SELECT b.id,
            IF(b.status = 'unpaid' AND s.date <= DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 HOUR), 'expired', b.status) AS status,
            b.reserved_seats AS seats, m.title AS movieTitle,
            b.total_amount_cents AS totalAmountCents,
            DATE_FORMAT(b.created_at, '%Y-%m-%dT%H:%i:%s.000Z') AS createdAt,
            DATE_FORMAT(b.paid_at, '%Y-%m-%dT%H:%i:%s.000Z') AS paidAt,
            DATE_FORMAT(s.date, '%Y-%m-%dT%H:%i:%s.000Z') AS screeningDate,
            DATE_FORMAT(DATE_SUB(s.date, INTERVAL 2 HOUR), '%Y-%m-%dT%H:%i:%s.000Z') AS deadline,
            c.name AS cinemaName, a.name AS auditoriumName,
            a.maxSeats AS seatCapacity, a.accessibleSeats AS accessibleSeatCount
         FROM ticket_bookings b
         JOIN screenings s ON s.id = b.screening_id
         JOIN movies m ON m.id = s.movie_id
         JOIN auditoriums a ON a.id = s.auditorium_id
         JOIN cinemas c ON c.id = a.cinema_id
         WHERE b.user_id = ? AND b.advance_reservation = TRUE
         ORDER BY s.date DESC, b.created_at DESC`, [userId]
    );
    const [childRows] = await pools.auth.execute(
        `SELECT r.booking_id AS bookingId, r.seatNumber
         FROM reservations r JOIN ticket_bookings b ON b.id = r.booking_id
         WHERE b.user_id = ? AND b.advance_reservation = TRUE AND r.is_child_ticket = TRUE`,
        [userId]
    );
    const childSeats = new Map();
    for (const row of childRows) {
        if (!childSeats.has(row.bookingId)) childSeats.set(row.bookingId, []);
        childSeats.get(row.bookingId).push(row.seatNumber);
    }
    return rows.map((row) => ({
        ...row,
        seats: typeof row.seats === 'string' ? JSON.parse(row.seats) : row.seats,
        childSeatIds: childSeats.get(row.id) || [],
    }));
}

async function create(user, screeningId, seatIds, selection = null, childSeatIds = []) {
    validateCustomerSeatCount(seatIds);
    const childSeats = new Set(normalizeChildSeats(seatIds, childSeatIds));
    return transaction(pools.auth, 'User reservation', async (connection) => {
        await checkCustomerBookingLimits(connection, user.id, true);
        await connection.execute('SELECT id FROM screenings WHERE id = ? FOR UPDATE', [screeningId]);
        const [screenings] = await connection.execute(
            `SELECT s.id, s.auditorium_id AS auditoriumId, a.maxSeats AS seatCapacity,
                    a.accessibleSeats AS accessibleSeatCount
             FROM screenings s JOIN auditoriums a ON a.id = s.auditorium_id
             JOIN cinemas c ON c.id = a.cinema_id
             WHERE s.id = ? AND s.date > DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 HOUR)
               AND a.isOpen = TRUE AND c.isOpen = TRUE`, [screeningId]
        );
        if (!screenings.length) throw conflict('Reservations are no longer available for this screening.');
        const screening = screenings[0];
        const seats = normalizeSeatIds(seatIds, screening.seatCapacity, screening.accessibleSeatCount);
        if (selection) await seatSelection.consume(connection, { ...selection, screeningId, seatIds: seats });
        await connection.execute(
            `UPDATE ticket_bookings SET status = 'expired'
             WHERE screening_id = ? AND status = 'pending_payment' AND advance_reservation = FALSE
               AND stripe_recovery_required = FALSE
               AND hold_expires_at <= UTC_TIMESTAMP()`,
            [screeningId]
        );
        await connection.execute(
            `UPDATE ticket_bookings b JOIN screenings s ON s.id = b.screening_id SET b.status = 'expired'
             WHERE b.screening_id = ? AND b.advance_reservation = TRUE AND b.status = 'unpaid'
               AND s.date <= DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 HOUR)`, [screeningId]
        );
        await connection.execute(
            `DELETE r FROM reservations r JOIN ticket_bookings b ON b.id = r.booking_id
             WHERE b.screening_id = ? AND b.status IN ('expired', 'cancelled') AND r.isPaid = FALSE`,
            [screeningId]
        );
        const placeholders = seats.map(() => '?').join(', ');
        const [taken] = await connection.execute(
            `SELECT seatNumber FROM v_taken_seats WHERE screening_id = ? AND seatNumber IN (${placeholders})`,
            [screeningId, ...seats]
        );
        if (taken.length) throw conflict('One or more selected seats are no longer available.');
        const id = crypto.randomUUID();
        const [inserted] = await connection.execute(
            `INSERT INTO ticket_bookings
               (id, screening_id, user_id, email, status, hold_expires_at, advance_reservation, reserved_seats)
             SELECT ?, s.id, ?, ?, 'unpaid', UTC_TIMESTAMP(), TRUE, ?
             FROM screenings s WHERE s.id = ? AND s.date > DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 HOUR)`,
            [id, user.id, user.email, JSON.stringify(seats), screeningId]
        );
        if (inserted.affectedRows !== 1) throw conflict('The reservation deadline has passed.');
        for (const seat of seats) {
            await connection.execute(
                `INSERT INTO reservations (seatNumber, auditorium_id, user_id, screening_id, isPaid, booking_id, is_child_ticket)
                 VALUES (?, ?, ?, ?, FALSE, ?, ?)`,
                [seat, screening.auditoriumId, user.id, screeningId, id, childSeats.has(seat)]
            );
        }
        return { id };
    }, `riocinemadb:screening:${screeningId}`).catch((error) => {
        if (error.code === 'ER_DUP_ENTRY') throw conflict('One or more selected seats are no longer available.');
        throw error;
    });
}

async function cancel(userId, id) {
    return transaction(pools.auth, 'User reservation', async (connection) => {
        const [rows] = await connection.execute(
            `SELECT b.status, (s.date > DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 HOUR)) AS beforeDeadline
             FROM ticket_bookings b JOIN screenings s ON s.id = b.screening_id
             WHERE b.id = ? AND b.user_id = ? AND b.advance_reservation = TRUE FOR UPDATE`, [id, userId]
        );
        if (!rows.length) return false;
        if (rows[0].status !== 'unpaid' || !rows[0].beforeDeadline) {
            throw conflict('Only an active unpaid reservation can be cancelled.');
        }
        await connection.execute("UPDATE ticket_bookings SET status = 'cancelled' WHERE id = ?", [id]);
        await connection.execute('DELETE FROM reservations WHERE booking_id = ? AND isPaid = FALSE', [id]);
        return true;
    });
}

function updateTicketTypes(userId, bookingId, childSeatIds) {
    return updateReservationTicketTypes(pools.auth, { bookingId, userId, childSeatIds });
}

module.exports = { list, create, cancel, updateTicketTypes };
