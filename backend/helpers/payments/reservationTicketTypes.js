const { transaction } = require('../database/transaction');
const { normalizeChildSeats } = require('./ticketPricing');

function conflict(message) {
    const error = new Error(message);
    error.code = 'RESERVATION_CONFLICT';
    return error;
}

async function updateReservationTicketTypes(pool, { bookingId, userId = null, childSeatIds }) {
    return transaction(pool, 'Reservation ticket types', async (connection) => {
        const [bookings] = await connection.execute(
            `SELECT status, user_id AS userId, advance_reservation AS advanceReservation,
                    screening_id AS screeningId
             FROM ticket_bookings WHERE id = ? FOR UPDATE`, [bookingId]
        );
        if (!bookings.length || (userId !== null &&
            (bookings[0].userId !== userId || !bookings[0].advanceReservation))) return false;
        const booking = bookings[0];
        if (booking.status !== 'unpaid') {
            throw conflict('Ticket types can only be changed on an active unpaid reservation.');
        }
        if (booking.advanceReservation) {
            const cutoffHours = userId === null ? 2 : 26;
            const [screenings] = await connection.execute(
                `SELECT date > DATE_ADD(UTC_TIMESTAMP(), INTERVAL ${cutoffHours} HOUR) AS beforeDeadline FROM screenings WHERE id = ?`,
                [booking.screeningId]
            );
            if (!screenings.length || !screenings[0].beforeDeadline) {
                throw conflict(userId === null ? 'The reservation payment deadline has passed.' :
                    'Ticket types can only be changed at least 24 hours before the payment deadline.');
            }
        }
        const [seats] = await connection.execute(
            'SELECT seatNumber, isPaid FROM reservations WHERE booking_id = ? ORDER BY seatNumber FOR UPDATE',
            [bookingId]
        );
        if (!seats.length || seats.some((seat) => seat.isPaid)) {
            throw conflict('The reservation seats need staff review.');
        }
        const children = new Set(normalizeChildSeats(seats.map((seat) => seat.seatNumber), childSeatIds));
        for (const seat of seats) {
            await connection.execute(
                'UPDATE reservations SET is_child_ticket = ? WHERE booking_id = ? AND seatNumber = ? AND isPaid = FALSE',
                [children.has(seat.seatNumber), bookingId, seat.seatNumber]
            );
        }
        return true;
    });
}

module.exports = { updateReservationTicketTypes };
