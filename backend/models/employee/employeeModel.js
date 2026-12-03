const pools = require('../../config/database');
const reservationModel = require('../admin/adminReservationsModel');
const { transaction } = require('../../helpers/database/transaction');

const employeeModel = {
    listReservations() {
        return reservationModel.list(pools.employee);
    },
    searchUsers(query) {
        return reservationModel.searchUsers(query, pools.employee);
    },
    createReservation(input) {
        return reservationModel.create(input, pools.employee);
    },
    markPaid(kind, id, expectedAmountCents) {
        return reservationModel.markPaid(kind, id, expectedAmountCents, pools.employee);
    },
    async searchTickets(query) {
        const tickets = await reservationModel.list(pools.employee);
        const needle = query.toLocaleLowerCase();
        return tickets.filter((ticket) => [
            ticket.id, ticket.email, ticket.customerName, ticket.customerPhone,
            ticket.title, ticket.cinema, ticket.auditorium,
            ticket.seats.join(' '),
        ].some((value) => String(value || '').toLocaleLowerCase().includes(needle)));
    },
    async getUserInfo(userId) {
        const [rows] = await pools.employee.execute(
            `SELECT id, username, name, email, phone, created_at AS createdAt
             FROM users WHERE id = ? AND role = 'user'`,
            [userId]
        );
        return rows[0] || null;
    },
    async listScreenings() {
        const [rows] = await pools.employee.execute(
            `SELECT s.id, s.movie_id AS movieId, s.auditorium_id AS auditoriumId,
                    CONCAT(DATE_FORMAT(s.date, '%Y-%m-%dT%H:%i:%s'), 'Z') AS date,
                    m.title, m.imdb_id AS imdbId, m.poster_url AS posterUrl,
                    m.runtime_minutes AS runtimeMinutes,
                    a.name AS auditorium, a.maxSeats AS seatCapacity,
                    a.accessibleSeats AS accessibleSeatCount,
                    c.id AS cinemaId, c.name AS cinema,
                    (SELECT COUNT(*) FROM v_taken_seats taken WHERE taken.screening_id = s.id) AS reservationCount
             FROM screenings s
             JOIN movies m ON m.id = s.movie_id
             JOIN auditoriums a ON a.id = s.auditorium_id
             JOIN cinemas c ON c.id = a.cinema_id
             WHERE s.date > UTC_TIMESTAMP() AND a.isOpen = TRUE AND c.isOpen = TRUE
             ORDER BY s.date, s.id`
        );
        return rows;
    },
    async getScreening(id) {
        const [rows] = await pools.employee.execute(
            `SELECT s.id, s.movie_id AS movieId, s.auditorium_id AS auditoriumId,
                    CONCAT(DATE_FORMAT(s.date, '%Y-%m-%dT%H:%i:%s'), 'Z') AS date,
                    m.title, m.imdb_id AS imdbId, m.poster_url AS posterUrl,
                    m.runtime_minutes AS runtimeMinutes,
                    a.name AS auditorium, a.maxSeats AS seatCapacity,
                    a.accessibleSeats AS accessibleSeatCount,
                    c.id AS cinemaId, c.name AS cinema,
                    (SELECT COUNT(*) FROM v_taken_seats taken WHERE taken.screening_id = s.id) AS reservationCount
             FROM screenings s
             JOIN movies m ON m.id = s.movie_id
             JOIN auditoriums a ON a.id = s.auditorium_id
             JOIN cinemas c ON c.id = a.cinema_id
             WHERE s.id = ? AND s.date > UTC_TIMESTAMP()
               AND a.isOpen = TRUE AND c.isOpen = TRUE`,
            [id]
        );
        if (!rows.length) return null;
        const [seats] = await pools.employee.execute(
            'SELECT seatNumber FROM v_taken_seats WHERE screening_id = ?',
            [id]
        );
        return { ...rows[0], takenSeats: seats.map((seat) => seat.seatNumber).filter((seat) => seat !== null) };
    },
    async cancel(kind, id) {
        return transaction(pools.employee, 'Employee reservation', async (connection) => {
            if (kind === 'booking') {
                const [rows] = await connection.execute(
                    `SELECT b.status, b.advance_reservation,
                            (b.advance_reservation AND s.date <= DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 HOUR)) AS deadlinePassed
                     FROM ticket_bookings b
                     JOIN screenings s ON s.id = b.screening_id
                     WHERE b.id = ? FOR UPDATE`,
                    [id]
                );
                if (!rows.length) return false;
                if (rows[0].status !== 'unpaid' || rows[0].deadlinePassed) {
                    const error = new Error('Only unpaid reservations can be cancelled.');
                    error.code = 'RESERVATION_CONFLICT';
                    throw error;
                }
                const [updated] = await connection.execute(
                    `UPDATE ticket_bookings SET status = 'cancelled'
                     WHERE id = ? AND status = 'unpaid'`,
                    [id]
                );
                if (updated.affectedRows !== 1) {
                    const error = new Error('The reservation status changed. Reload and try again.');
                    error.code = 'RESERVATION_CONFLICT';
                    throw error;
                }
                await connection.execute(
                    'DELETE FROM reservations WHERE booking_id = ? AND isPaid = FALSE',
                    [id]
                );
                return true;
            }

            const [rows] = await connection.execute(
                'SELECT isPaid FROM reservations WHERE id = ? AND booking_id IS NULL FOR UPDATE',
                [id]
            );
            if (!rows.length) return false;
            if (rows[0].isPaid) {
                const error = new Error('Only unpaid reservations can be cancelled.');
                error.code = 'RESERVATION_CONFLICT';
                throw error;
            }
            await connection.execute(
                'DELETE FROM reservations WHERE id = ? AND booking_id IS NULL AND isPaid = FALSE',
                [id]
            );
            return true;
        });
    },
};

module.exports = employeeModel;
