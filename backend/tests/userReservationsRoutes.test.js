const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'test-secret';
process.env.SEAT_SELECTION_HOLDS_ENABLED = 'false';
const dbPath = require.resolve('../config/database');
require.cache[dbPath] = {
    id: dbPath, filename: dbPath, loaded: true,
    exports: { auth: { execute: async (_, [id]) => [[{ id, role: 'user', email: 'customer@example.com' }]] } },
};
let received;
let createError;
let editError;
const editModelPath = require.resolve('../models/user/reservationSeatEditModel');
require.cache[editModelPath] = {
    id: editModelPath, filename: editModelPath, loaded: true,
    exports: {
        get: async (userId, id) => { received = { userId, id }; return { seats: [1], childSeatIds: [], takenSeats: [1], seatCapacity: 10, accessibleSeatCount: 0 }; },
        update: async (userId, id, data) => {
            received = { userId, id, data };
            if (editError) throw editError;
            return { seats: data.seatIds, childSeatIds: data.childSeatIds };
        },
    },
};
const modelPath = require.resolve('../models/user/userReservationsModel');
require.cache[modelPath] = {
    id: modelPath, filename: modelPath, loaded: true,
    exports: {
        list: async (id) => [{ id }],
        create: async (user, screeningId, seats) => {
            if (createError) throw createError;
            received = { user, screeningId, seats }; return { id: 'created' };
        },
        cancel: async (userId, id) => { received = { userId, id }; return userId === 7; },
    },
};
const app = express();
app.use(express.json());
app.use(cookieParser());
app.use('/user', require('../routes/user/userRouter'));

test('reservation endpoints require authentication and use the authenticated account', async (t) => {
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
    const base = `http://127.0.0.1:${server.address().port}/user/reservations`;
    const headers = { Cookie: `authToken=${jwt.sign({ id: 7 }, process.env.JWT_SECRET)}`, 'Content-Type': 'application/json' };
    assert.equal((await fetch(base)).status, 401);
    assert.deepEqual(await (await fetch(base, { headers })).json(), [{ id: 7 }]);
    const response = await fetch(base, {
        method: 'POST', headers, body: JSON.stringify({ userId: 99, screeningId: 8, seatIds: [1] }),
    });

    assert.equal(response.status, 201);
    assert.equal(received.user.id, 7);
    assert.deepEqual(received.seats, [1]);
    assert.equal((await fetch(base, { method: 'POST', headers, body: JSON.stringify({ screeningId: 8, seatIds: [] }) })).status, 400);
    assert.equal((await fetch(base, { method: 'POST', headers, body: JSON.stringify({ screeningId: 8, seatIds: [1, 2, 3, 4, 5, 6] }) })).status, 201);
    assert.equal((await fetch(base, { method: 'POST', headers, body: JSON.stringify({ screeningId: 8, seatIds: [1, 2, 3, 4, 5, 6, 7] }) })).status, 400);
    createError = Object.assign(new Error('Pay for or cancel your existing reservation.'), { code: 'ACTIVE_CUSTOMER_BOOKING' });
    t.after(() => { createError = null; });
    const active = await fetch(base, { method: 'POST', headers, body: JSON.stringify({ screeningId: 8, seatIds: [1] }) });
    assert.equal(active.status, 409);
    assert.equal((await active.json()).code, 'ACTIVE_CUSTOMER_BOOKING');
    createError = null;
    const id = '12345678-1234-1234-1234-123456789abc';
    assert.equal((await fetch(`${base}/${id}`, { method: 'DELETE', headers })).status, 200);
    assert.deepEqual(received, { userId: 7, id });
    assert.equal((await fetch(`${base}/invalid`, { method: 'DELETE', headers })).status, 404);
});

test('seat editor routes require authentication and return exact seat conflicts', async (t) => {
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
    const id = '12345678-1234-1234-1234-123456789abc';
    const path = `http://127.0.0.1:${server.address().port}/user/reservations/${id}/seats`;
    const headers = { Cookie: `authToken=${jwt.sign({ id: 7 }, process.env.JWT_SECRET)}`, 'Content-Type': 'application/json' };
    const data = { seatIds: [2], childSeatIds: [], expectedSeatIds: [1], expectedChildSeatIds: [] };
    assert.equal((await fetch(path)).status, 401);
    assert.equal((await fetch(path, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })).status, 401);
    const available = await fetch(path, { headers });
    assert.equal(available.status, 200);
    assert.equal(available.headers.get('cache-control'), 'no-store');
    assert.deepEqual(received, { userId: 7, id });
    const result = await fetch(path, { method: 'PATCH', headers, body: JSON.stringify({ ...data, userId: 99 }) });
    assert.equal(result.status, 200);
    assert.equal(received.userId, 7);
    editError = Object.assign(new Error('Some selected seats are no longer available.'), { code: 'SEAT_CONFLICT', seatIds: [2] });
    t.after(() => { editError = null; });
    const conflict = await fetch(path, { method: 'PATCH', headers, body: JSON.stringify(data) });
    assert.equal(conflict.status, 409);
    assert.deepEqual(await conflict.json(), { error: editError.message, code: 'SEAT_CONFLICT', seatIds: [2] });
});
