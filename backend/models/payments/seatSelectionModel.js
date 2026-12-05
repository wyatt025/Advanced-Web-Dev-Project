const crypto = require('crypto');
const pools = require('../../config/database');
const { transaction } = require('../../helpers/database/transaction');
const { normalizeSeatIds, validateCustomerSeatCount } = require('../../helpers/payments/paymentSeats');

function selectionError(code, message) {
    const error = new Error(message);
    error.code = code;
    return error;
}

function hashToken(token) {
    if (typeof token !== 'string' || token.length !== 64) {
        throw selectionError('SELECTION_UNAVAILABLE', 'The seat selection session is unavailable.');
    }
    return crypto.createHash('sha256').update(token).digest('hex');
}

async function create(movieId) {
    if (!Number.isSafeInteger(movieId) || movieId < 1) {
        throw selectionError('SELECTION_UNAVAILABLE', 'The movie is unavailable.');
    }
    const id = crypto.randomUUID();
    const token = crypto.randomBytes(32).toString('hex');
    return transaction(pools.auth, 'Seat selection', async (connection) => {
        const [created] = await connection.execute(
            `INSERT INTO seat_selection_sessions (id, token_hash, movie_id, expires_at)
             SELECT ?, ?, id, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 15 MINUTE)
             FROM movies WHERE id = ? AND coming_soon = FALSE`,
            [id, hashToken(token), movieId]
        );
        if (created.affectedRows !== 1) {
            throw selectionError('SELECTION_UNAVAILABLE', 'The movie is unavailable.');
        }
        const [rows] = await connection.execute(
            `SELECT DATE_FORMAT(expires_at, '%Y-%m-%dT%H:%i:%s.000Z') AS expiresAt,
                    DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%s.000Z') AS serverNow
             FROM seat_selection_sessions WHERE id = ?`, [id]
        );
        if (!rows.length) throw selectionError('SELECTION_UNAVAILABLE', 'Could not create a seat selection session.');
        return { id, token, expiresAt: rows[0].expiresAt, serverNow: rows[0].serverNow };
    });
}

async function get({ id, token }) {
    const tokenHash = hashToken(token);
    return transaction(pools.auth, 'Seat selection', async (connection) => {
        const [sessions] = await connection.execute(
            `SELECT movie_id AS movieId, screening_id AS screeningId, state,
                    expires_at > UTC_TIMESTAMP() AS active,
                    DATE_FORMAT(expires_at, '%Y-%m-%dT%H:%i:%s.000Z') AS expiresAt,
                    DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%s.000Z') AS serverNow
             FROM seat_selection_sessions WHERE id = ? AND token_hash = ? FOR UPDATE`,
            [id, tokenHash]
        );
        const session = sessions[0];
        if (!session || session.state !== 'open' || !session.active) {
            throw selectionError('SELECTION_EXPIRED', 'Your seat selection session has expired or is unavailable.');
        }
        const [seats] = await connection.execute(
            'SELECT seatNumber FROM seat_selection_holds WHERE session_id = ? ORDER BY seatNumber',
            [id]
        );
        return {
            movieId: session.movieId, screeningId: session.screeningId,
            expiresAt: session.expiresAt, serverNow: session.serverNow,
            seatIds: seats.map((seat) => seat.seatNumber),
        };
    });
}

async function setSeats({ id, token, screeningId, seatIds }) {
    validateCustomerSeatCount(seatIds);
    if (!Number.isSafeInteger(screeningId) || screeningId < 1) {
        throw selectionError('SELECTION_UNAVAILABLE', 'The screening is unavailable.');
    }
    const tokenHash = hashToken(token);
    return transaction(pools.auth, 'Seat selection', async (connection) => {
        const [sessions] = await connection.execute(
            `SELECT movie_id AS movieId, screening_id AS screeningId,
                    state, expires_at > UTC_TIMESTAMP() AS active
             FROM seat_selection_sessions WHERE id = ? AND token_hash = ? FOR UPDATE`,
            [id, tokenHash]
        );
        const session = sessions[0];
        if (!session || session.state !== 'open' || !session.active) {
            throw selectionError('SELECTION_EXPIRED', 'Your seat selection session has expired or is unavailable.');
        }
        if (session.screeningId !== null && session.screeningId !== screeningId) {
            throw selectionError('SELECTION_CONFLICT', 'Clear your current selection before changing screenings.');
        }
        await connection.execute('SELECT id FROM screenings WHERE id = ? FOR UPDATE', [screeningId]);
        const [screenings] = await connection.execute(
            `SELECT s.id, a.maxSeats AS seatCapacity, a.accessibleSeats AS accessibleSeatCount
             FROM screenings s JOIN auditoriums a ON a.id = s.auditorium_id
             JOIN cinemas c ON c.id = a.cinema_id
             WHERE s.id = ? AND s.movie_id = ? AND s.date > UTC_TIMESTAMP()
               AND a.isOpen = TRUE AND c.isOpen = TRUE`,
            [screeningId, session.movieId]
        );
        if (!screenings.length) throw selectionError('SELECTION_UNAVAILABLE', 'The screening is unavailable.');
        const seats = normalizeSeatIds(seatIds, screenings[0].seatCapacity, screenings[0].accessibleSeatCount);
        await connection.execute(
            `DELETE h FROM seat_selection_holds h
             JOIN seat_selection_sessions sh ON sh.id = h.session_id
             WHERE h.screening_id = ? AND (sh.state <> 'open' OR sh.expires_at <= UTC_TIMESTAMP())`,
            [screeningId]
        );
        await connection.execute('DELETE FROM seat_selection_holds WHERE session_id = ?', [id]);
        const placeholders = seats.map(() => '?').join(', ');
        const [taken] = await connection.execute(
            `SELECT seatNumber FROM v_taken_seats WHERE screening_id = ? AND seatNumber IN (${placeholders})`,
            [screeningId, ...seats]
        );
        if (taken.length) throw selectionError('SEAT_UNAVAILABLE', 'One or more selected seats are no longer available.');
        await connection.execute(
            `UPDATE seat_selection_sessions SET screening_id = ?
             WHERE id = ? AND state = 'open' AND expires_at > UTC_TIMESTAMP()`,
            [screeningId, id]
        );
        const [active] = await connection.execute(
            `SELECT id FROM seat_selection_sessions
             WHERE id = ? AND state = 'open' AND screening_id = ? AND expires_at > UTC_TIMESTAMP()`,
            [id, screeningId]
        );
        if (!active.length) throw selectionError('SELECTION_EXPIRED', 'Your seat selection session has expired.');
        for (const seat of seats) {
            await connection.execute(
                'INSERT INTO seat_selection_holds (session_id, screening_id, seatNumber) VALUES (?, ?, ?)',
                [id, screeningId, seat]
            );
        }
        return { screeningId, seatIds: seats };
    }, `riocinemadb:screening:${screeningId}`).catch((error) => {
        if (error.code === 'ER_DUP_ENTRY') {
            throw selectionError('SEAT_UNAVAILABLE', 'One or more selected seats are no longer available.');
        }
        throw error;
    });
}

async function clear({ id, token, cancel = false }) {
    const tokenHash = hashToken(token);
    return transaction(pools.auth, 'Seat selection', async (connection) => {
        const [sessions] = await connection.execute(
            `SELECT state FROM seat_selection_sessions WHERE id = ? AND token_hash = ? FOR UPDATE`,
            [id, tokenHash]
        );
        if (!sessions.length || sessions[0].state !== 'open') {
            throw selectionError('SELECTION_UNAVAILABLE', 'The seat selection session is unavailable.');
        }
        await connection.execute('DELETE FROM seat_selection_holds WHERE session_id = ?', [id]);
        await connection.execute(
            `UPDATE seat_selection_sessions SET screening_id = NULL, state = ?
             WHERE id = ? AND state = 'open'`,
            [cancel ? 'cancelled' : 'open', id]
        );
    });
}

async function consume(connection, { id, token, screeningId, seatIds }) {
    const tokenHash = hashToken(token);
    const [sessions] = await connection.execute(
        `SELECT screening_id AS screeningId, state, expires_at > UTC_TIMESTAMP() AS active
         FROM seat_selection_sessions WHERE id = ? AND token_hash = ? FOR UPDATE`,
        [id, tokenHash]
    );
    const session = sessions[0];
    if (!session || session.state !== 'open' || !session.active || session.screeningId !== screeningId) {
        throw selectionError('SELECTION_EXPIRED', 'Your seat selection session has expired or is unavailable.');
    }
    const [held] = await connection.execute(
        `SELECT seatNumber FROM seat_selection_holds WHERE session_id = ? AND screening_id = ?
         ORDER BY seatNumber FOR UPDATE`,
        [id, screeningId]
    );
    if (held.length !== seatIds.length || held.some((seat, index) => seat.seatNumber !== seatIds[index])) {
        throw selectionError('SELECTION_CONFLICT', 'Your selected seats changed. Please review them and try again.');
    }
    const [updated] = await connection.execute(
        `UPDATE seat_selection_sessions SET state = 'consumed'
         WHERE id = ? AND state = 'open' AND expires_at > UTC_TIMESTAMP()`,
        [id]
    );
    if (updated.affectedRows !== 1) {
        throw selectionError('SELECTION_EXPIRED', 'Your seat selection session has expired.');
    }
    await connection.execute('DELETE FROM seat_selection_holds WHERE session_id = ?', [id]);
}

module.exports = { create, get, setSeats, clear, consume };
