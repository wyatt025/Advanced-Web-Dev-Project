const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const createSeatSelectionRouter = require('../routes/payments/seatSelectionRoutes');

const id = 'a7e4f8e1-0ab3-4f90-b8d2-70a6e45111e8';
const token = 'a'.repeat(64);

test('selection API is gated, validates input and passes the secret to the model', async (t) => {
    let enabled = false;
    const calls = [];
    const model = {
        async create(movieId) { calls.push(['create', movieId]); return { id, token, expiresAt: '2026-12-05T12:15:00.000Z' }; },
        async get(input) { calls.push(['get', input]); return { movieId: 3, screeningId: 8, seatIds: [1, 2] }; },
        async setSeats(input) { calls.push(['setSeats', input]); return { screeningId: input.screeningId, seatIds: input.seatIds }; },
        async clear(input) { calls.push(['clear', input]); },
    };
    const app = express();
    app.use(createSeatSelectionRouter({ model, enabled: () => enabled, originCheck: (_req, _res, next) => next() }));
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
    const base = `http://127.0.0.1:${server.address().port}/seat-selection-sessions`;
    const post = (body) => fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const change = (body) => fetch(`${base}/${id}/seats`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json', 'x-seat-selection-token': token },
        body: JSON.stringify(body),
    });
    assert.equal((await post({ movieId: 3 })).status, 503);
    assert.deepEqual(calls, []);
    enabled = true;
    assert.equal((await post({ movieId: '3' })).status, 400);
    const created = await post({ movieId: 3 });
    assert.equal(created.status, 201);
    assert.equal(created.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await created.json(), { id, token, expiresAt: '2026-12-05T12:15:00.000Z' });
    const recovered = await fetch(`${base}/${id}`, { headers: { 'x-seat-selection-token': token } });
    assert.deepEqual(await recovered.json(), { movieId: 3, screeningId: 8, seatIds: [1, 2] });
    assert.deepEqual(calls[1], ['get', { id, token }]);
    assert.equal((await change({ screeningId: 8, seatIds: [1, 2, 3, 4, 5, 6, 7] })).status, 400);
    assert.deepEqual(await (await change({ screeningId: 8, seatIds: [1, 2] })).json(), { screeningId: 8, seatIds: [1, 2] });
    assert.deepEqual(calls[2], ['setSeats', { id, token, screeningId: 8, seatIds: [1, 2] }]);
    assert.deepEqual(await (await change({ screeningId: 8, seatIds: [] })).json(), { screeningId: null, seatIds: [] });
    const deleted = await fetch(`${base}/${id}`, { method: 'DELETE', headers: { 'x-seat-selection-token': token } });
    assert.equal(deleted.status, 200);
    assert.deepEqual(calls[4], ['clear', { id, token, cancel: true }]);
});

test('selection API surfaces expired sessions and rejects invalid identifiers', async (t) => {
    const model = { async clear() { throw Object.assign(new Error('Selection timed out.'), { code: 'SELECTION_EXPIRED' }); } };
    const app = express();
    app.use(createSeatSelectionRouter({ model, enabled: () => true, originCheck: (_req, _res, next) => next() }));
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
    const base = `http://127.0.0.1:${server.address().port}/seat-selection-sessions`;
    assert.equal((await fetch(`${base}/bad`, { method: 'DELETE' })).status, 404);
    const response = await fetch(`${base}/${id}`, { method: 'DELETE', headers: { 'x-seat-selection-token': token } });
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { error: 'Selection timed out.', code: 'SELECTION_EXPIRED' });
});
