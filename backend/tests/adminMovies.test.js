const { test } = require('node:test');
const assert = require('node:assert/strict');

const dbPath = require.resolve('../config/database');
let conflict = false;
let pendingPayment = false;
let calls = [];
const existing = { id: 3, title: 'Movie', runtime_minutes: 90, coming_soon: 0 };
const connection = {
    async beginTransaction() { calls.push('begin'); },
    async commit() { calls.push('commit'); },
    async rollback() { calls.push('rollback'); },
    release() { calls.push('release'); },
    async execute(sql, params) {
        calls.push({ sql, params });
        if (sql.startsWith('SELECT id, auditorium_id, date')) {
            return [[{ id: 5, auditorium_id: 7, date: '2027-01-15 12:00:00' }]];
        }
        if (sql.startsWith('SELECT * FROM movies')) return [[existing]];
        if (sql.startsWith('SELECT id FROM movies WHERE id')) return [[{ id: 3 }]];
        if (sql.startsWith('SELECT id FROM screenings WHERE movie_id')) return [[{ id: 5 }]];
        if (sql.startsWith('SELECT id FROM ticket_bookings')) return [pendingPayment ? [{ id: 'booking' }] : []];
        if (sql.includes('SELECT s.id FROM screenings')) return [conflict ? [{ id: 6 }] : []];
        return [{ affectedRows: 1 }];
    },
};
require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: { admin: { getConnection: async () => connection } },
};
const adminModel = require('../models/admin/adminManagementModel');
const { validateMovie } = require('../helpers/movies/validateMovie');

test('new movie status is validated separately from coming soon', () => {
    const movie = { title: 'Movie', runtime_minutes: 90, price: '12.50', is_new_movie: true };
    assert.equal(validateMovie(movie).is_new_movie, true);
    assert.equal(validateMovie(movie).coming_soon, false);
    assert.equal(validateMovie({ ...movie, is_new_movie: undefined }).is_new_movie, false);
    assert.throws(() => validateMovie({ ...movie, is_new_movie: 1 }), { name: 'MovieValidationError' });
});

test('admin can update new movie status without changing coming soon', async () => {
    calls = [];
    conflict = false;
    await adminModel.updateMovie(3, { title: 'Movie', runtime_minutes: 90, coming_soon: false, is_new_movie: true });
    const update = calls.find((call) => call.sql?.startsWith('UPDATE movies'));
    assert.ok(update.sql.includes('is_new_movie = ?'));
    assert.equal(update.params[update.params.length - 2], true);
    assert.ok(!update.sql.includes('coming_soon = ?'));
});

test('updating runtime locks auditoriums and checks conflicts using the new runtime', async () => {
    calls = [];
    conflict = false;
    await adminModel.updateMovie(3, { title: 'Movie', runtime_minutes: 120, coming_soon: false });
    const lock = calls.findIndex((call) => call.sql?.includes('FROM auditoriums WHERE id = ? FOR UPDATE'));
    const check = calls.find((call) => call.sql?.includes('SELECT s.id FROM screenings'));
    assert.ok(lock >= 0);
    assert.ok(check.sql.includes('CASE WHEN s.movie_id'));
    assert.deepEqual(check.params, [7, 5, '2027-01-15 12:00:00', 180, 3, 120, '2027-01-15 12:00:00']);
    assert.ok(calls.includes('commit'));
    assert.ok(calls.includes('release'));
});

test('conflicting runtime rolls back without updating the movie', async () => {
    calls = [];
    conflict = true;
    await assert.rejects(
        adminModel.updateMovie(3, { title: 'Movie', runtime_minutes: 120, coming_soon: false }),
        { code: 'SCREENING_CONFLICT' }
    );
    assert.ok(calls.includes('rollback'));
    assert.ok(calls.includes('release'));
    assert.equal(calls.some((call) => call.sql?.startsWith('UPDATE movies')), false);
});

test('rejects coming soon changes when editing details', async () => {
    calls = [];
    conflict = false;
    await assert.rejects(
        adminModel.updateMovie(3, { title: 'Movie', runtime_minutes: 90, coming_soon: true }),
        { name: 'MovieValidationError' }
    );
    assert.ok(calls.includes('rollback'));
    assert.equal(calls.some((call) => call.sql?.startsWith('UPDATE movies')), false);
});

test('movie deletion locks screenings and rejects pending reservation payments', async () => {
    calls = [];
    pendingPayment = true;
    await assert.rejects(adminModel.deleteMovie(3), { code: 'SCREENING_CONFLICT' });
    assert.ok(calls.includes('rollback'));
    assert.equal(calls.some((call) => call.sql?.startsWith('DELETE FROM movies')), false);
    const screeningLock = calls.findIndex((call) => call.sql?.startsWith('SELECT id FROM screenings WHERE movie_id'));
    const pendingCheck = calls.findIndex((call) => call.sql?.startsWith('SELECT id FROM ticket_bookings'));
    assert.ok(screeningLock >= 0 && screeningLock < pendingCheck);
    assert.ok(calls[screeningLock].sql.includes('FOR UPDATE'));
    calls = [];
    pendingPayment = false;
    assert.equal(await adminModel.deleteMovie(3), true);
    assert.ok(calls.includes('commit'));
    assert.ok(calls.some((call) => call.sql?.startsWith('DELETE FROM movies')));
});
