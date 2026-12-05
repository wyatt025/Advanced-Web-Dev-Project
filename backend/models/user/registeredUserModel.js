const pools = require('../../config/database');
const { progress } = require('../../helpers/payments/loyalty');

async function getRegisteredProfile(userId) {
    const [rows] = await pools.registered.execute(
        'SELECT id, username, email FROM users WHERE id = ?',
        [userId]
    );
    if (!rows[0]) return null;
    const [loyaltyRows] = await pools.registered.execute(
        'SELECT paid_tickets AS paidTickets FROM customer_loyalty WHERE user_id = ?', [userId]
    );
    const loyalty = progress(loyaltyRows.length ? loyaltyRows[0].paidTickets : 0);

    const [ticketRows] = await pools.registered.execute(
        `SELECT b.id, b.total_amount_cents AS totalAmountCents,
                DATE_FORMAT(b.paid_at, '%Y-%m-%dT%H:%i:%s.000Z') AS paidAt,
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
         LEFT JOIN reservations r ON r.booking_id = b.id AND r.isPaid = TRUE
         WHERE b.user_id = ? AND b.status = 'paid'
         ORDER BY s.date DESC, b.paid_at DESC, b.id, r.seatNumber`,
        [userId]
    );
    const ticketsById = new Map();
    for (const ticketRow of ticketRows) {
        let ticket = ticketsById.get(ticketRow.id);
        if (!ticket) {
            ticket = {
                id: ticketRow.id,
                totalAmountCents: ticketRow.totalAmountCents,
                paidAt: ticketRow.paidAt,
                movieTitle: ticketRow.movieTitle,
                movieRating: ticketRow.movieRating,
                screeningDate: ticketRow.screeningDate,
                cinemaName: ticketRow.cinemaName,
                auditoriumName: ticketRow.auditoriumName,
                seatCapacity: ticketRow.seatCapacity,
                accessibleSeatCount: ticketRow.accessibleSeatCount,
                seatIds: [],
            };
            ticketsById.set(ticket.id, ticket);
        }
        if (ticketRow.seatNumber !== null) ticket.seatIds.push(ticketRow.seatNumber);
    }
    return { ...rows[0], loyalty, tickets: [...ticketsById.values()] };
}

module.exports = { getRegisteredProfile };
