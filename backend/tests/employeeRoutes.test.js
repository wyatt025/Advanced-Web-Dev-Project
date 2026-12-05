const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'test-secret';
const dbPath = require.resolve('../config/database');
require.cache[dbPath] = {
    id: dbPath, filename: dbPath, loaded: true,
    exports: {
        auth: {
            execute: async (_, [id]) => [[{
                id,
                role: id === 1 ? 'employee' : id === 2 ? 'user' : 'admin',
            }]],
        },
    },
};

const calls = [];
const employeeModelPath = require.resolve('../models/employee/employeeModel');
require.cache[employeeModelPath] = {
    id: employeeModelPath, filename: employeeModelPath, loaded: true,
    exports: {
        listReservations: async () => [{ id: 'booking' }],
        createReservation: async (input) => { calls.push(input); return { id: 'new-booking' }; },
        searchTickets: async (query) => [{ id: query }],
        listTickets: async () => [{ id: 'all-tickets' }],
        searchUsers: async (query) => [{ id: 8, name: query }],
        listUsers: async () => [{ id: 8, username: 'customer' }],
        getUserInfo: async (id) => id === 8 ? { id, username: 'customer' } : null,
        listScreenings: async () => [{ id: 4 }],
        getScreening: async (id) => id === 4 ? { id, takenSeats: [], staffBlockedSeats: [] } : null,
        updateSeats: async (screeningId, changes, employeeId) => {
            calls.push({ screeningId, changes, employeeId });
            return { screeningId, changes };
        },
        blockSeat: async (screeningId, seatNumber, employeeId) => {
            calls.push({ screeningId, seatNumber, employeeId });
            return { screeningId, seatNumber, taken: true };
        },
        openSeat: async (screeningId, seatNumber) => {
            calls.push({ screeningId, seatNumber });
            return true;
        },
        markPaid: async (kind, id, amount) => ({ kind, id, totalAmountCents: amount }),
        cancel: async (kind, id) => kind === 'booking' && id !== '12345678-1234-1234-1234-123456789abc',
        changePassword: async (id) => {
            calls.push({ passwordChangedFor: id });
            return true;
        },
    },
};

const employeeRouter = require('../routes/employee/employeeRoutes');
const app = express();
app.use(express.json());
app.use(cookieParser());
app.use('/employee', employeeRouter);

test('employee routes are restricted to employee accounts', async (t) => {
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
    const base = `http://127.0.0.1:${server.address().port}/employee`;
    const cookie = (id) => `authToken=${jwt.sign({ id }, process.env.JWT_SECRET)}`;
    assert.equal((await fetch(`${base}/reservations`)).status, 401);
    assert.equal((await fetch(`${base}/reservations`, { headers: { Cookie: cookie(2) } })).status, 403);
    assert.equal((await fetch(`${base}/reservations`, { headers: { Cookie: cookie(3) } })).status, 200);
    assert.deepEqual(await (await fetch(`${base}/reservations`, { headers: { Cookie: cookie(1) } })).json(), [{ id: 'booking' }]);
});

test('employee routes validate and handle reservation, ticket, and customer operations', async (t) => {
    calls.length = 0;
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
    const base = `http://127.0.0.1:${server.address().port}/employee`;
    const headers = {
        Cookie: `authToken=${jwt.sign({ id: 1 }, process.env.JWT_SECRET)}`,
        'Content-Type': 'application/json',
    };
    const post = (body) => fetch(`${base}/reservations`, { method: 'POST', headers, body: JSON.stringify(body) });
    assert.equal((await post({ name: 'Guest', email: 'bad', screeningId: 2, seats: [1] })).status, 400);
    const created = await post({ name: ' Guest ', email: 'guest@example.com', screeningId: 2, seats: [1] });
    assert.equal(created.status, 201);
    assert.deepEqual(calls[0], {
        name: 'Guest', email: 'guest@example.com', phone: null, userId: null,
        screeningId: 2, seats: [1], childSeatIds: undefined, advanceReservation: false,
    });
    assert.equal((await post({
        name: 'Guest', email: 'guest@example.com', screeningId: 2, seats: [1], advanceReservation: true,
    })).status, 400);
    const advance = await post({
        name: 'Customer', email: 'customer@example.com', userId: 8, screeningId: 2,
        seats: [1, 2], advanceReservation: true,
    });
    assert.equal(advance.status, 201);
    assert.deepEqual(calls[1], {
        name: 'Customer', email: 'customer@example.com', phone: null, userId: 8,
        screeningId: 2, seats: [1, 2], childSeatIds: undefined, advanceReservation: true,
    });

    assert.equal((await fetch(`${base}/tickets?q=x`, { headers })).status, 400);
    assert.deepEqual(await (await fetch(`${base}/tickets?q=abc`, { headers })).json(), [{ id: 'abc' }]);
    assert.deepEqual(await (await fetch(`${base}/tickets`, { headers })).json(), [{ id: 'all-tickets' }]);
    assert.deepEqual(await (await fetch(`${base}/users?q=ma`, { headers })).json(), [{ id: 8, name: 'ma' }]);
    assert.deepEqual(await (await fetch(`${base}/users`, { headers })).json(), [{ id: 8, username: 'customer' }]);
    assert.equal((await fetch(`${base}/users/8`, { headers })).status, 200);
    assert.equal((await fetch(`${base}/screenings/4`, { headers })).status, 200);
    const updatedSeats = await fetch(`${base}/screenings/4/seats`, {
        method: 'PATCH', headers,
        body: JSON.stringify({ changes: [{ seatNumber: 14, action: 'block' }] }),
    });
    assert.equal(updatedSeats.status, 200);
    assert.deepEqual(calls[calls.length - 1], {
        screeningId: 4, changes: [{ seatNumber: 14, action: 'block' }], employeeId: 1,
    });
    assert.equal((await fetch(`${base}/screenings/4/seats`, {
        method: 'PATCH', headers,
        body: JSON.stringify({ changes: [{ seatNumber: 14, action: 'block' }, { seatNumber: 14, action: 'open' }] }),
    })).status, 400);
    assert.equal((await fetch(`${base}/screenings/4/seats/14`, { method: 'POST', headers })).status, 201);
    assert.deepEqual(calls[calls.length - 1], { screeningId: 4, seatNumber: 14, employeeId: 1 });
    assert.equal((await fetch(`${base}/screenings/4/seats/14`, { method: 'DELETE', headers })).status, 200);
    assert.equal((await fetch(`${base}/reservations/booking/12345678-1234-1234-1234-123456789abc`, {
        method: 'DELETE', headers,
    })).status, 404);
    const paid = await fetch(`${base}/reservations/booking/12345678-1234-1234-1234-123456789abc/paid`, {
        method: 'PATCH', headers, body: JSON.stringify({ expectedAmountCents: 1500 }),
    });
    assert.deepEqual(await paid.json(), {
        kind: 'booking', id: '12345678-1234-1234-1234-123456789abc', totalAmountCents: 1500,
    });
    assert.equal((await fetch(`${base}/password`, {
        method: 'PATCH', headers, body: JSON.stringify({ password: 'short', confirmPassword: 'short' }),
    })).status, 400);
    assert.equal((await fetch(`${base}/password`, {
        method: 'PATCH', headers, body: JSON.stringify({ password: 'long-enough-password', confirmPassword: 'different' }),
    })).status, 400);
    const changed = await fetch(`${base}/password`, {
        method: 'PATCH', headers, body: JSON.stringify({ password: 'long-enough-password', confirmPassword: 'long-enough-password' }),
    });
    assert.equal(changed.status, 200);
    assert.deepEqual(calls[calls.length - 1], { passwordChangedFor: 1 });
});
