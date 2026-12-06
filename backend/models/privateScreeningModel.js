const pools = require('../config/database');

async function options() {
    const [movies] = await pools.public.execute('SELECT id, title FROM movies ORDER BY title, id');
    const [cinemas] = await pools.public.execute('SELECT id, name FROM cinemas WHERE isOpen = TRUE ORDER BY name, id');
    return { movies, cinemas };
}

async function create(request) {
    const [result] = await pools.public.execute(
        `INSERT INTO private_screening_requests
         (movie_id, movie_title, cinema_id, cinema_name, requested_at, company_name, company_id, phone, email)
         SELECT m.id, m.title, c.id, c.name, ?, ?, ?, ?, ?
         FROM movies m JOIN cinemas c ON c.id = ? AND c.isOpen = TRUE WHERE m.id = ?`,
        [request.requestedAt, request.companyName, request.companyId, request.phone, request.email, request.cinemaId, request.movieId]
    );
    return result.affectedRows === 1;
}

async function list() {
    const [rows] = await pools.admin.execute(
        `SELECT id, movie_title AS movieTitle, cinema_name AS cinemaName,
                DATE_FORMAT(requested_at, '%Y-%m-%dT%H:%i:%s.000Z') AS requestedAt,
                company_name AS companyName, company_id AS companyId, phone, email, status,
                DATE_FORMAT(created_at, '%Y-%m-%dT%H:%i:%s.000Z') AS createdAt
         FROM private_screening_requests ORDER BY created_at DESC, id DESC`
    );
    return rows;
}

async function updateStatus(id, expectedStatus, status) {
    const [result] = await pools.admin.execute(
        'UPDATE private_screening_requests SET status = ? WHERE id = ? AND status = ?',
        [status, id, expectedStatus]
    );
    return result.affectedRows === 1;
}

module.exports = { options, create, list, updateStatus };
