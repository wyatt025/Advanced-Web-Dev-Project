const pools = require('../../config/database');
const reservationModel = require('../admin/adminReservationsModel');
const { transaction } = require('../../helpers/database/transaction');
const { regularSeatNumbers, accessibleSeatNumbers } = require('../../helpers/payments/paymentSeats');
const { updateAccountPassword } = require('../authModel');

function reservationConflict(message) {
    const error = new Error(message);
    error.code = 'RESERVATION_CONFLICT';
    return error;
}

async function getBookableSeats(connection, screeningId) {
    await connection.execute('SELECT id FROM screenings WHERE id = ? LOCK IN SHARE MODE', [screeningId]);
    const [rows] = await connection.execute(
        `SELECT s.id, a.maxSeats AS seatCapacity, a.accessibleSeats AS accessibleSeatCount
         FROM screenings s
         JOIN auditoriums a ON a.id = s.auditorium_id
         JOIN cinemas c ON c.id = a.cinema_id
         WHERE s.id = ? AND s.date > UTC_TIMESTAMP() AND a.isOpen = TRUE AND c.isOpen = TRUE`,
        [screeningId]
    );
    if (!rows.length) throw reservationConflict('That screening is no longer available.');
    return new Set([
        ...regularSeatNumbers(rows[0].seatCapacity, rows[0].accessibleSeatCount),
        ...accessibleSeatNumbers(rows[0].seatCapacity, rows[0].accessibleSeatCount),
    ]);
}

const employeeModel = {
    listReservations() {
        return reservationModel.list(pools.employee);
    },
    searchUsers(query) {
        return reservationModel.searchUsers(query, pools.employee);
    },
    async listUsers() {
        const [rows] = await pools.employee.execute(
            `SELECT id, username, email, phone, created_at AS createdAt
             FROM users WHERE role = 'user'
             ORDER BY username, id`
        );
        return rows;
    },
    createReservation(input) {
        return reservationModel.create(input, pools.employee);
    },
    markPaid(kind, id, expectedAmountCents) {
        return reservationModel.markPaid(kind, id, expectedAmountCents, pools.employee);
    },
    updateTicketTypes(id, childSeatIds) {
        return reservationModel.updateTicketTypes(id, childSeatIds, pools.employee);
    },
    async searchTickets(query) {
        const tickets = await this.listTickets();
        const needle = query.toLocaleLowerCase();
        return tickets.filter((ticket) => [
            ticket.id, ticket.email, ticket.customerName, ticket.customerPhone,
            ticket.title, ticket.cinema, ticket.auditorium,
            ticket.seats.join(' '),
        ].some((value) => String(value || '').toLocaleLowerCase().includes(needle)));
    },
    async listTickets() {
        const reservations = await reservationModel.list(pools.employee);
        return reservations.filter((reservation) => reservation.status === 'paid');
    },
    async getUserInfo(userId) {
        const [rows] = await pools.employee.execute(
            `SELECT id, username, email, phone, created_at AS createdAt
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
        const [blockedSeats] = await pools.employee.execute(
            'SELECT seatNumber FROM employee_seat_blocks WHERE screening_id = ?',
            [id]
        );
        return {
            ...rows[0],
            takenSeats: seats.map((seat) => seat.seatNumber).filter((seat) => seat !== null),
            staffBlockedSeats: blockedSeats.map((seat) => seat.seatNumber),
        };
    },
    async updateSeats(screeningId, changes, employeeId) {
        if (!Array.isArray(changes) || changes.length === 0 ||
            changes.some((change) => !change || !Number.isSafeInteger(change.seatNumber) ||
                change.seatNumber < 1 || !['block', 'open'].includes(change.action)) ||
            new Set(changes.map(({ seatNumber }) => seatNumber)).size !== changes.length) {
            const error = new Error('Seat changes are invalid.');
            error.code = 'INVALID_SEATS';
            throw error;
        }
        return transaction(pools.employee, 'Employee seat update', async (connection) => {
            const availableSeats = await getBookableSeats(connection, screeningId);
            if (changes.some(({ seatNumber }) => !availableSeats.has(seatNumber))) {
                const error = new Error('One or more selected seats are not part of this screening layout.');
                error.code = 'INVALID_SEATS';
                throw error;
            }
            const seatNumbers = changes.map(({ seatNumber }) => seatNumber);
            const placeholders = seatNumbers.map(() => '?').join(', ');
            const [takenRows] = await connection.execute(
                `SELECT seatNumber FROM v_taken_seats
                 WHERE screening_id = ? AND seatNumber IN (${placeholders})`,
                [screeningId, ...seatNumbers]
            );
            const takenSeats = new Set(takenRows.map(({ seatNumber }) => seatNumber));
            for (const change of changes) {
                if (change.action === 'block') {
                    if (takenSeats.has(change.seatNumber)) {
                        throw reservationConflict(`Seat ${change.seatNumber} is already taken.`);
                    }
                    await connection.execute(
                        `INSERT INTO employee_seat_blocks (screening_id, seatNumber, created_by)
                         VALUES (?, ?, ?)`,
                        [screeningId, change.seatNumber, employeeId]
                    );
                } else {
                    const [result] = await connection.execute(
                        'DELETE FROM employee_seat_blocks WHERE screening_id = ? AND seatNumber = ?',
                        [screeningId, change.seatNumber]
                    );
                    if (result.affectedRows !== 1) {
                        const error = reservationConflict(`Seat ${change.seatNumber} cannot be reopened.`);
                        error.code = 'SEAT_NOT_BLOCKED';
                        throw error;
                    }
                }
            }
            return { screeningId, changes };
        }, `riocinemadb:screening:${screeningId}`).catch((error) => {
            if (error.code === 'ER_DUP_ENTRY') {
                throw reservationConflict('That seat is already blocked.');
            }
            throw error;
        });
    },
    async blockSeat(screeningId, seatNumber, employeeId) {
        await this.updateSeats(screeningId, [{ seatNumber, action: 'block' }], employeeId);
        return { screeningId, seatNumber, taken: true };
    },
    async openSeat(screeningId, seatNumber) {
        try {
            await this.updateSeats(screeningId, [{ seatNumber, action: 'open' }], null);
            return true;
        } catch (error) {
            if (error.code === 'SEAT_NOT_BLOCKED') return false;
            throw error;
        }
    },
    async cancel(kind, id) {
        return transaction(pools.employee, 'Employee reservation', async (connection) => {
            if (kind === 'booking') {
                const [rows] = await connection.execute(
                    `SELECT status, advance_reservation, screening_id AS screeningId
                     FROM ticket_bookings WHERE id = ? FOR UPDATE`,
                    [id]
                );
                if (!rows.length) return false;
                let deadlinePassed = false;
                if (rows[0].advance_reservation && rows[0].status === 'unpaid') {
                    const [deadlines] = await connection.execute(
                        `SELECT date <= DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 HOUR) AS deadlinePassed
                         FROM screenings WHERE id = ?`,
                        [rows[0].screeningId]
                    );
                    deadlinePassed = !deadlines.length || Boolean(deadlines[0].deadlinePassed);
                }
                if (rows[0].status !== 'unpaid' || deadlinePassed) {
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
    changePassword(userId, passwordHash) {
        return updateAccountPassword(userId, passwordHash);
    },
};

module.exports = employeeModel;
