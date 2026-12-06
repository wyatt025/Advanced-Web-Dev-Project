const pools = require('../../config/database');
const { transaction } = require('../../helpers/database/transaction');
const { normalizeSeatIds, validateCustomerSeatCount } = require('../../helpers/payments/paymentSeats');
const { normalizeChildSeats } = require('../../helpers/payments/ticketPricing');

function conflict(message, code = 'RESERVATION_CONFLICT', extra = {}) {
    return Object.assign(new Error(message), { code }, extra);
}

function sameSeats(first, second) {
    return first.length === second.length && first.every((seat, index) => seat === second[index]);
}

async function findScreening(userId, bookingId) {
    const [rows] = await pools.auth.execute(
        'SELECT screening_id AS screeningId FROM ticket_bookings WHERE id = ? AND user_id = ? AND advance_reservation = TRUE',
        [bookingId, userId]
    );
    return rows[0]?.screeningId || null;
}

async function loadReservation(connection, userId, bookingId, screeningId, lock = false) {
    const [rows] = await connection.execute(
        `SELECT b.status, b.reserved_seats AS reservedSeats, s.auditorium_id AS auditoriumId,
                a.maxSeats AS seatCapacity, a.accessibleSeats AS accessibleSeatCount,
                s.date > DATE_ADD(UTC_TIMESTAMP(), INTERVAL 26 HOUR) AS beforeEditCutoff
         FROM ticket_bookings b JOIN screenings s ON s.id = b.screening_id
         JOIN auditoriums a ON a.id = s.auditorium_id
         WHERE b.id = ? AND b.user_id = ? AND b.advance_reservation = TRUE AND b.screening_id = ?`,
        [bookingId, userId, screeningId]
    );
    if (!rows.length) return null;
    const booking = rows[0];
    if (booking.status !== 'unpaid' || !booking.beforeEditCutoff) {
        throw conflict('Only unpaid reservations can be edited, at least 24 hours before the payment deadline.');
    }
    const [rowsSeats] = await connection.execute(
        `SELECT seatNumber, isPaid, is_child_ticket AS isChildTicket FROM reservations
         WHERE booking_id = ? ORDER BY seatNumber ${lock ? 'FOR UPDATE' : ''}`, [bookingId]
    );
    const seats = rowsSeats.map((seat) => seat.seatNumber);
    const saved = typeof booking.reservedSeats === 'string' ? JSON.parse(booking.reservedSeats) : booking.reservedSeats;
    if (!seats.length || rowsSeats.some((seat) => seat.isPaid) ||
        !Array.isArray(saved) || !sameSeats(seats, saved)) {
        throw conflict('The reservation seats need staff review.');
    }
    return {
        ...booking, seats, childSeatIds: rowsSeats.filter((seat) => seat.isChildTicket).map((seat) => seat.seatNumber),
    };
}

async function get(userId, bookingId) {
    const screeningId = await findScreening(userId, bookingId);
    if (!screeningId) return null;
    const booking = await loadReservation(pools.auth, userId, bookingId, screeningId);
    if (!booking) return null;
    const [taken] = await pools.auth.execute(
        'SELECT seatNumber FROM v_taken_seats WHERE screening_id = ? ORDER BY seatNumber', [screeningId]
    );
    return {
        seatCapacity: booking.seatCapacity, accessibleSeatCount: booking.accessibleSeatCount,
        seats: booking.seats, childSeatIds: booking.childSeatIds, takenSeats: taken.map((row) => row.seatNumber),
    };
}

async function update(userId, bookingId, { seatIds, childSeatIds, expectedSeatIds, expectedChildSeatIds }) {
    validateCustomerSeatCount(seatIds);
    const screeningId = await findScreening(userId, bookingId);
    if (!screeningId) return null;
    return transaction(pools.auth, 'Reservation seat edit', async (connection) => {
        await connection.execute('SELECT id FROM screenings WHERE id = ? FOR UPDATE', [screeningId]);
        // Lock the booking separately: the auth role can read, but cannot lock, auditoriums.
        const [lockedBookings] = await connection.execute(
            `SELECT id FROM ticket_bookings
             WHERE id = ? AND user_id = ? AND advance_reservation = TRUE AND screening_id = ? FOR UPDATE`,
            [bookingId, userId, screeningId]
        );
        if (!lockedBookings.length) return null;
        const booking = await loadReservation(connection, userId, bookingId, screeningId, true);
        if (!booking) return null;
        const seats = normalizeSeatIds(seatIds, booking.seatCapacity, booking.accessibleSeatCount);
        const children = normalizeChildSeats(seats, childSeatIds);
        const expected = normalizeSeatIds(expectedSeatIds, booking.seatCapacity, booking.accessibleSeatCount);
        const expectedChildren = normalizeChildSeats(expected, expectedChildSeatIds);
        if (!sameSeats(booking.seats, expected) || !sameSeats(booking.childSeatIds, expectedChildren)) {
            throw conflict('Your reservation changed. Close the editor and reload your reservation.', 'RESERVATION_CHANGED');
        }
        const added = seats.filter((seat) => !booking.seats.includes(seat));
        if (added.length) {
            const placeholders = added.map(() => '?').join(', ');
            const [taken] = await connection.execute(
                `SELECT seatNumber FROM v_taken_seats WHERE screening_id = ? AND seatNumber IN (${placeholders}) ORDER BY seatNumber`,
                [screeningId, ...added]
            );
            if (taken.length) {
                throw conflict('Some selected seats are no longer available.', 'SEAT_CONFLICT',
                    { seatIds: taken.map((row) => row.seatNumber) });
            }
        }
        if (added.length) {
            await connection.execute(
                `UPDATE ticket_bookings SET status = 'expired'
                 WHERE screening_id = ? AND status = 'pending_payment' AND advance_reservation = FALSE
                   AND stripe_recovery_required = FALSE AND hold_expires_at <= UTC_TIMESTAMP()`, [screeningId]
            );
            await connection.execute(
                `UPDATE ticket_bookings b JOIN screenings s ON s.id = b.screening_id SET b.status = 'expired'
                 WHERE b.screening_id = ? AND b.advance_reservation = TRUE AND b.status = 'unpaid'
                   AND s.date <= DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 HOUR)`, [screeningId]
            );
            await connection.execute(
                `DELETE r FROM reservations r JOIN ticket_bookings b ON b.id = r.booking_id
                 WHERE b.screening_id = ? AND b.status IN ('expired', 'cancelled') AND r.isPaid = FALSE`, [screeningId]
            );
        }
        const removed = booking.seats.filter((seat) => !seats.includes(seat));
        if (removed.length) {
            const placeholders = removed.map(() => '?').join(', ');
            await connection.execute(
                `DELETE FROM reservations WHERE booking_id = ? AND isPaid = FALSE AND seatNumber IN (${placeholders})`,
                [bookingId, ...removed]
            );
        }
        for (const seat of seats) {
            if (added.includes(seat)) {
                await connection.execute(
                    `INSERT INTO reservations (seatNumber, auditorium_id, user_id, screening_id, isPaid, booking_id, is_child_ticket)
                     VALUES (?, ?, ?, ?, FALSE, ?, ?)`,
                    [seat, booking.auditoriumId, userId, screeningId, bookingId, children.includes(seat)]
                );
            } else {
                await connection.execute(
                    'UPDATE reservations SET is_child_ticket = ? WHERE booking_id = ? AND seatNumber = ? AND isPaid = FALSE',
                    [children.includes(seat), bookingId, seat]
                );
            }
        }
        const [result] = await connection.execute(
            `UPDATE ticket_bookings b JOIN screenings s ON s.id = b.screening_id
             SET b.reserved_seats = ?
             WHERE b.id = ? AND b.user_id = ? AND b.status = 'unpaid'
               AND s.date > DATE_ADD(UTC_TIMESTAMP(), INTERVAL 26 HOUR)`,
            [JSON.stringify(seats), bookingId, userId]
        );
        if (result.affectedRows !== 1) throw conflict('The reservation edit deadline has passed or the reservation changed.');
        return { seats, childSeatIds: children };
    }, `riocinemadb:screening:${screeningId}`);
}

module.exports = { get, update };
