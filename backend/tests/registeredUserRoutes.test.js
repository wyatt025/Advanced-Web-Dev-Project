const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'registered-user-secret';
const dbPath = require.resolve('../config/database');
require.cache[dbPath] = {
    id: dbPath, filename: dbPath, loaded: true,
    exports: { auth: { execute: async (_sql, [id]) => [[{ id, role: 'user', email: 'account@example.com' }]] } },
};

const reservationsPath = require.resolve('../models/user/userReservationsModel');
let createArgs;
require.cache[reservationsPath] = {
    id: reservationsPath, filename: reservationsPath, loaded: true,
    exports: {
        list: async () => [],
        create: async (...args) => { createArgs = args; return { id: 'reservation-id' }; },
        cancel: async () => true,
    },
};
const profilePath = require.resolve('../models/user/registeredUserModel');
require.cache[profilePath] = {
    id: profilePath, filename: profilePath, loaded: true,
    exports: { getRegisteredProfile: async () => ({ id: 1, username: 'customer', tickets: [] }) },
};
const app = express();
app.use(express.json());
app.use(cookieParser());
app.use('/user', require('../routes/user/userRouter'));

test('registered-user routes do not expose ticket refund requests', async (t) => {
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
    const base = `http://127.0.0.1:${server.address().port}/user`;
    const headers = {
        Cookie: `authToken=${jwt.sign({ id: 23 }, process.env.JWT_SECRET)}`,
        'Content-Type': 'application/json',
    };

    const requested = await fetch(`${base}/tickets/a7e4f8e1-0ab3-4f90-b8d2-70a6e45111e8/refund`, {
        method: 'POST',
        headers,
    });

    assert.equal(requested.status, 404);
});

test('reservation creation requires a selection secret when holds are enabled', async (t) => {
    const previous = process.env.SEAT_SELECTION_HOLDS_ENABLED;
    process.env.SEAT_SELECTION_HOLDS_ENABLED = 'true';
    t.after(() => {
        if (previous === undefined) delete process.env.SEAT_SELECTION_HOLDS_ENABLED;
        else process.env.SEAT_SELECTION_HOLDS_ENABLED = previous;
    });
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
    const url = `http://127.0.0.1:${server.address().port}/user/reservations`;
    const headers = { Cookie: `authToken=${jwt.sign({ id: 23 }, process.env.JWT_SECRET)}`, 'Content-Type': 'application/json' };
    const body = JSON.stringify({ screeningId: 8, seatIds: [1, 2] });
    createArgs = null;
    assert.equal((await fetch(url, { method: 'POST', headers, body })).status, 409);
    assert.equal(createArgs, null);
    const selection = { id: 'a7e4f8e1-0ab3-4f90-b8d2-70a6e45111e8', token: 'a'.repeat(64) };
    const response = await fetch(url, { method: 'POST', body, headers: {
        ...headers, 'x-seat-selection-id': selection.id, 'x-seat-selection-token': selection.token,
    } });
    assert.equal(response.status, 201);
    assert.deepEqual(createArgs[3], selection);
});
