const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const dbPath = require.resolve('../config/database');
let calls;
let session;
let taken;
let stillActive;
let heldSeats;
const connection = {
    async beginTransaction() { calls.push('begin'); },
    async commit() { calls.push('commit'); },
    async rollback() { calls.push('rollback'); },
    release() { calls.push('release'); },
    async execute(sql, params) {
        calls.push({ sql, params });
        if (sql.startsWith('SELECT GET_LOCK')) return [[{ acquired: 1 }]];
        if (sql.startsWith('SELECT RELEASE_LOCK')) return [[{ released: 1 }]];
        if (sql.startsWith('SELECT DATE_FORMAT')) return [[{
            expiresAt: '2026-12-05T12:15:00.000Z', serverNow: '2026-12-05T12:00:00.000Z',
        }]];
        if (sql.startsWith('SELECT movie_id AS movieId')) return [session ? [session] : []];
        if (sql.startsWith('SELECT screening_id AS screeningId')) return [session ? [session] : []];
        if (sql.startsWith('SELECT seatNumber FROM seat_selection_holds')) return [heldSeats];
        if (sql.startsWith('SELECT state FROM seat_selection_sessions')) return [session ? [session] : []];
        if (sql.startsWith('SELECT s.id, a.maxSeats')) return [[{ id: 8, seatCapacity: 20, accessibleSeatCount: 2 }]];
        if (sql.startsWith('SELECT seatNumber FROM v_taken_seats')) return [taken ? [{ seatNumber: 1 }] : []];
        if (sql.startsWith('SELECT id FROM seat_selection_sessions')) return [stillActive ? [{ id: 'selection' }] : []];
        return [{ affectedRows: 1 }];
    },
};
require.cache[dbPath] = {
    id: dbPath, filename: dbPath, loaded: true,
    exports: { auth: { getConnection: async () => connection } },
};
const model = require('../models/payments/seatSelectionModel');
const token = 'a'.repeat(64);

beforeEach(() => {
    calls = [];
    session = { movieId: 3, screeningId: null, state: 'open', active: 1 };
    taken = false;
    stillActive = true;
    heldSeats = [{ seatNumber: 1 }, { seatNumber: 2 }];
});

test('creates a server-timed 15 minute session and stores only a hash of the secret', async () => {
    const result = await model.create(3);
    const insert = calls.find((call) => call.sql?.startsWith('INSERT INTO seat_selection_sessions'));
    assert.ok(insert.sql.includes('INTERVAL 15 MINUTE'));
    assert.equal(result.expiresAt, '2026-12-05T12:15:00.000Z');
    assert.equal(result.serverNow, '2026-12-05T12:00:00.000Z');
    assert.equal(insert.params[1], crypto.createHash('sha256').update(result.token).digest('hex'));
    assert.notEqual(insert.params[1], result.token);
    assert.equal(insert.params[2], 3);
    assert.ok(calls.includes('commit'));
});

test('recovers the active session and its held seats using the secret', async () => {
    session = {
        movieId: 3, screeningId: 8, state: 'open', active: 1,
        expiresAt: '2026-12-05T12:15:00.000Z', serverNow: '2026-12-05T12:10:00.000Z',
    };
    const result = await model.get({ id: 'selection', token });
    assert.deepEqual(result, {
        movieId: 3, screeningId: 8, expiresAt: session.expiresAt,
        serverNow: session.serverNow, seatIds: [1, 2],
    });
    const query = calls.find((call) => call.sql?.startsWith('SELECT movie_id AS movieId'));
    assert.equal(query.params[1], crypto.createHash('sha256').update(token).digest('hex'));
    assert.ok(query.sql.includes('FOR UPDATE'));
    session.active = 0;
    await assert.rejects(model.get({ id: 'selection', token }), { code: 'SELECTION_EXPIRED' });
});

test('replaces selected seats under the screening lock and preserves the deadline', async () => {
    assert.deepEqual(await model.setSeats({ id: 'selection', token, screeningId: 8, seatIds: [2, 1] }),
        { screeningId: 8, seatIds: [1, 2] });
    const lock = calls.find((call) => call.sql?.startsWith('SELECT GET_LOCK'));
    assert.deepEqual(lock.params, ['riocinemadb:screening:8']);
    const sessionLock = calls.find((call) => call.sql?.startsWith('SELECT movie_id AS movieId'));
    assert.ok(sessionLock.sql.includes('FOR UPDATE'));
    const removeOld = calls.findIndex((call) => call.sql?.startsWith('DELETE FROM seat_selection_holds'));
    const check = calls.findIndex((call) => call.sql?.startsWith('SELECT seatNumber FROM v_taken_seats'));
    assert.ok(removeOld >= 0 && removeOld < check);
    assert.equal(calls.filter((call) => call.sql?.startsWith('INSERT INTO seat_selection_holds')).length, 2);
    const update = calls.find((call) => call.sql?.startsWith('UPDATE seat_selection_sessions SET screening_id = ?'));
    assert.ok(update.sql.includes('expires_at > UTC_TIMESTAMP()'));
    assert.ok(!update.sql.includes('SET expires_at'));
    assert.ok(calls.includes('commit'));
});

test('holds wheelchair spaces using the same screening lock and availability check', async () => {
    assert.deepEqual(await model.setSeats({ id: 'selection', token, screeningId: 8, seatIds: [20, 1] }),
        { screeningId: 8, seatIds: [1, 20] });
    assert.ok(calls.some((call) => call.sql?.startsWith('SELECT id FROM screenings') && call.sql.includes('FOR UPDATE')));
    const inserts = calls.filter((call) => call.sql?.startsWith('INSERT INTO seat_selection_holds'));
    assert.deepEqual(inserts.map((call) => call.params[2]), [1, 20]);
    calls = []; taken = true;
    await assert.rejects(model.setSeats({ id: 'selection', token, screeningId: 8, seatIds: [20] }),
        { code: 'SEAT_UNAVAILABLE' });
    assert.ok(calls.includes('rollback'));
});

test('rejects expired, consumed, cross-screening and unavailable seat changes', async () => {
    for (const candidate of [
        { movieId: 3, screeningId: null, state: 'open', active: 0 },
        { movieId: 3, screeningId: null, state: 'consumed', active: 1 },
        { movieId: 3, screeningId: 9, state: 'open', active: 1 },
        null,
    ]) {
        calls = []; session = candidate;
        await assert.rejects(model.setSeats({ id: 'selection', token, screeningId: 8, seatIds: [1] }));
        assert.ok(calls.includes('rollback'));
        assert.equal(calls.some((call) => call.sql?.startsWith('INSERT INTO seat_selection_holds')), false);
    }
    calls = []; session = { movieId: 3, screeningId: null, state: 'open', active: 1 }; taken = true;
    await assert.rejects(model.setSeats({ id: 'selection', token, screeningId: 8, seatIds: [1] }), { code: 'SEAT_UNAVAILABLE' });
    assert.ok(calls.includes('rollback'));
});

test('rechecks the deadline before writing selected seats', async () => {
    stillActive = false;
    await assert.rejects(model.setSeats({ id: 'selection', token, screeningId: 8, seatIds: [1] }), { code: 'SELECTION_EXPIRED' });
    assert.ok(calls.includes('rollback'));
    assert.equal(calls.some((call) => call.sql?.startsWith('INSERT INTO seat_selection_holds')), false);
});

test('clearing and cancellation require the selection secret and lock the session', async () => {
    await model.clear({ id: 'selection', token, cancel: true });
    const lock = calls.find((call) => call.sql?.startsWith('SELECT state FROM seat_selection_sessions'));
    assert.ok(lock.sql.includes('FOR UPDATE'));
    assert.equal(lock.params[1], crypto.createHash('sha256').update(token).digest('hex'));
    assert.ok(calls.some((call) => call.sql?.startsWith('DELETE FROM seat_selection_holds')));
    assert.deepEqual(calls.find((call) => call.sql?.startsWith('UPDATE seat_selection_sessions')).params, ['cancelled', 'selection']);
    calls = [];
    await assert.rejects(model.clear({ id: 'selection', token: 'bad' }), { code: 'SELECTION_UNAVAILABLE' });
    assert.equal(calls.length, 0);
});

test('consumes exactly the held seats while the session is locked', async () => {
    session.screeningId = 8;
    await model.consume(connection, { id: 'selection', token, screeningId: 8, seatIds: [1, 2] });
    const lock = calls.find((call) => call.sql?.startsWith('SELECT screening_id AS screeningId'));
    assert.ok(lock.sql.includes('FOR UPDATE'));
    const seats = calls.find((call) => call.sql?.startsWith('SELECT seatNumber FROM seat_selection_holds'));
    assert.ok(seats.sql.includes('FOR UPDATE'));
    const update = calls.find((call) => call.sql?.startsWith("UPDATE seat_selection_sessions SET state = 'consumed'"));
    assert.ok(update.sql.includes('expires_at > UTC_TIMESTAMP()'));
    assert.ok(calls.indexOf(update) < calls.findIndex((call) => call.sql?.startsWith('DELETE FROM seat_selection_holds')));
});

test('consumption rejects changed seats, screening and expired sessions before releasing any holds', async () => {
    for (const candidate of [
        { movieId: 3, screeningId: 8, state: 'open', active: 0 },
        { movieId: 3, screeningId: 9, state: 'open', active: 1 },
        { movieId: 3, screeningId: 8, state: 'consumed', active: 1 },
    ]) {
        calls = []; session = candidate;
        await assert.rejects(model.consume(connection, { id: 'selection', token, screeningId: 8, seatIds: [1, 2] }));
        assert.equal(calls.some((call) => call.sql?.startsWith('DELETE FROM seat_selection_holds')), false);
    }
    calls = []; session = { screeningId: 8, state: 'open', active: 1 };
    await assert.rejects(model.consume(connection, { id: 'selection', token, screeningId: 8, seatIds: [1, 3] }),
        { code: 'SELECTION_CONFLICT' });
    assert.equal(calls.some((call) => call.sql?.startsWith('DELETE FROM seat_selection_holds')), false);
});
