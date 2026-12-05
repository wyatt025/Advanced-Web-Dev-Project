const pools = require('../../config/database');
const { MovieValidationError } = require('../../helpers/movies/validateMovie');
const { checkScreeningAvailability } = require('../../helpers/screenings/screeningAvailability');
const { transaction } = require('../../helpers/database/transaction');
const { ensureNoPendingReservationPayments } = require('../../helpers/payments/pendingReservationPayments');

const movieFields = [
    'price', 'imdb_id', 'title', 'release_year', 'rated', 'released_date',
    'runtime_minutes', 'coming_soon', 'is_new_movie', 'genre', 'director', 'writer', 'actors', 'plot',
    'languages', 'poster_url', 'rating_imdb', 'rating_rotten_tomatoes',
    'rating_metacritic',
];

async function getMovieById(id) {
    const [rows] = await pools.admin.execute('SELECT * FROM movies WHERE id = ?', [id]);
    return rows[0];
}

const adminModel = {
//----- Cinema/Auditorium Management -----------
    getOpenAuditoriums: async () => {
        const [rows] = await pools.admin.execute(
                `SELECT a.id, a.name, a.maxSeats, a.accessibleSeats,
                c.id AS cinemaId, c.name AS cinemaName
                FROM auditoriums a
                JOIN cinemas c ON c.id = a.cinema_id
                WHERE a.isOpen = TRUE AND c.isOpen = TRUE
                ORDER BY c.name, a.name, a.id`
            );
        return rows;
    },

//----- Movie Management -----------
    getAllMovies: async () => {
        const [rows] = await pools.admin.execute('SELECT * FROM movies ORDER BY id DESC');
        return rows;
    },
    getDashboardMetrics: async () => {
        const [rows] = await pools.admin.execute(
            `SELECT
                (SELECT COUNT(*) FROM movies) AS movies,
                (SELECT COUNT(*) FROM screenings) AS screenings,
                (SELECT COUNT(*) FROM screenings WHERE date >= UTC_TIMESTAMP()) AS upcomingScreenings,
                (SELECT COUNT(*) FROM reservations) AS reservations,
                (SELECT COUNT(*) FROM cinemas) AS cinemas,
                (SELECT COUNT(*) FROM users WHERE role = 'user') AS users,
                (SELECT COUNT(*) FROM users WHERE role = 'employee') AS employees`
        );
        return rows[0];
    },
    getMovieById,
    createMovieWithScreenings: async (movie, screenings) => {
        const connection = await pools.admin.getConnection();
        let transactionStarted = false;

        try {
            await connection.beginTransaction();
            transactionStarted = true;

            const auditoriumIds = [...new Set(screenings.map((s) => s.auditoriumId))]
            .sort((a, b) => a - b);

            for (const id of auditoriumIds) {
            const [rows] = await connection.execute(
                `SELECT a.id
                FROM auditoriums a
                JOIN cinemas c ON c.id = a.cinema_id
                WHERE a.id = ? AND a.isOpen = TRUE AND c.isOpen = TRUE
                FOR UPDATE`,
                [id]
            );
            if (rows.length === 0) {
                throw new MovieValidationError('The selected auditorium is unavailable');
            }
        }

        const fields = movieFields.filter((field) => movie[field] !== undefined);
        const [result] = await connection.execute(
            `INSERT INTO movies (${fields.join(', ')}) VALUES (${fields.map(() => '?').join(', ')})`,
            fields.map((field) => movie[field])
        );

        for (const screening of screenings) {
            const [clock] = await connection.execute(
                'SELECT ? > UTC_TIMESTAMP() AS isFuture', [screening.date]
            );
            if (!clock[0].isFuture) {
                throw new MovieValidationError('Screening time must be in the future');
            }

            await checkScreeningAvailability(connection, screening, movie.runtime_minutes);
            await connection.execute(
                'INSERT INTO screenings (movie_id, auditorium_id, date) VALUES (?, ?, ?)',
                [result.insertId, screening.auditoriumId, screening.date]
            );
        }

        const [movies] = await connection.execute(
            'SELECT * FROM movies WHERE id = ?', [result.insertId]
        );
        await connection.commit();
        transactionStarted = false;
        return movies[0];
        } catch (err) {
            if (transactionStarted) {
                try {
                    await connection.rollback();
                } catch (rollbackError) {
                    console.error('Movie transaction rollback failed:', rollbackError.code || 'UNKNOWN_ERROR');
                }
            }
            throw err;
        } finally {
        connection.release();
        }
    },
    createMovie: async (movie) => {
        const fields = movieFields.filter(field => movie[field] !== undefined);
        const [result] = await pools.admin.execute(
            `INSERT INTO movies (${fields.join(', ')}) VALUES (${fields.map(() => '?').join(', ')})`,
            fields.map(field => movie[field])
        );
        return getMovieById(result.insertId);
    },
    updateMovie: async (id, movie) => {
        const connection = await pools.admin.getConnection();
        let transactionStarted = false;
        try {
            await connection.beginTransaction();
            transactionStarted = true;
            const [screenings] = await connection.execute(
                'SELECT id, auditorium_id, date FROM screenings WHERE movie_id = ? ORDER BY auditorium_id, id',
                [id]
            );
            for (const auditoriumId of [...new Set(screenings.map((item) => item.auditorium_id))]) {
                await connection.execute('SELECT id FROM auditoriums WHERE id = ? FOR UPDATE', [auditoriumId]);
            }
            const [current] = await connection.execute('SELECT * FROM movies WHERE id = ? FOR UPDATE', [id]);
            if (!current.length) {
                await connection.commit();
                transactionStarted = false;
                return undefined;
            }
            if (movie.coming_soon !== Boolean(current[0].coming_soon)) {
                throw new MovieValidationError('Coming soon status cannot be changed here; manage screenings first');
            }
            if (movie.runtime_minutes !== current[0].runtime_minutes) {
                for (const screening of screenings) {
                    const [conflicts] = await connection.execute(
                        `SELECT s.id FROM screenings s
                         JOIN movies m ON m.id = s.movie_id
                         WHERE s.auditorium_id = ? AND s.id <> ?
                           AND s.date < DATE_ADD(?, INTERVAL ? MINUTE)
                           AND (m.runtime_minutes IS NULL OR m.runtime_minutes <= 0
                             OR DATE_ADD(s.date, INTERVAL
                               ((CASE WHEN s.movie_id = ? THEN ? ELSE m.runtime_minutes END) + 60) MINUTE) > ?)
                         LIMIT 1 FOR UPDATE`,
                        [screening.auditorium_id, screening.id, screening.date, movie.runtime_minutes + 60, id, movie.runtime_minutes, screening.date]
                    );
                    if (conflicts.length) {
                        const error = new Error('The new runtime conflicts with another screening in the same auditorium');
                        error.code = 'SCREENING_CONFLICT';
                        throw error;
                    }
                }
            }
            const fields = movieFields.filter((field) => field !== 'coming_soon' && movie[field] !== undefined);
            await connection.execute(
                `UPDATE movies SET ${fields.map((field) => `${field} = ?`).join(', ')} WHERE id = ?`,
                [...fields.map((field) => movie[field]), id]
            );
            const [updated] = await connection.execute('SELECT * FROM movies WHERE id = ?', [id]);
            await connection.commit();
            transactionStarted = false;
            return updated[0];
        } catch (err) {
            if (transactionStarted) {
                try {
                    await connection.rollback();
                } catch (rollbackError) {
                    console.error('Movie update rollback failed:', rollbackError.code || 'UNKNOWN_ERROR');
                }
            }
            throw err;
        } finally {
            connection.release();
        }
    },
    deleteMovie: async (id) => {
        return transaction(pools.admin, 'Movie deletion', async (connection) => {
            const [movies] = await connection.execute('SELECT id FROM movies WHERE id = ? FOR UPDATE', [id]);
            if (!movies.length) return false;
            const [screenings] = await connection.execute(
                'SELECT id FROM screenings WHERE movie_id = ? ORDER BY id FOR UPDATE', [id]
            );
            for (const screening of screenings) {
                await ensureNoPendingReservationPayments(connection, screening.id);
            }
            const [result] = await connection.execute('DELETE FROM movies WHERE id = ?', [id]);
            return result.affectedRows > 0;
        });
    },
};

module.exports = adminModel;
