const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'test-secret';
const dbPath = require.resolve('../config/database');
require.cache[dbPath] = {
    id: dbPath, filename: dbPath, loaded: true,
    exports: { auth: { execute: async (_, [id]) => [[{ id, role: id === 1 ? 'admin' : id === 2 ? 'user' : 'employee' }]] } },
};
let received;
let paymentError;
const modelPath = require.resolve('../models/admin/adminReservationsModel');
require.cache[modelPath] = {
    id: modelPath, filename: modelPath, loaded: true,
    exports: {
        list: async () => [],
        create: async (value) => { received = value; return { id: 'booking' }; },
        markPaid: async (kind, id, amount) => {
            received = { kind, id, amount };
            if (paymentError) throw paymentError;
            return id === '99' ? null : { totalAmountCents: amount };
        },
    },
};
const { adminRouter } = require('../routes/admin/adminRouter');
const app = express();
app.use(express.json());
app.use(cookieParser());
app.use('/admin', adminRouter);

test('reservation routes require admin and validate booking inputs', async (t) => {
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
    const base = `http://127.0.0.1:${server.address().port}/admin/reservations`;
    const cookie = (id) => `authToken=${jwt.sign({ id }, process.env.JWT_SECRET)}`;
    assert.equal((await fetch(base)).status, 401);
    assert.equal((await fetch(base, { headers: { Cookie: cookie(2) } })).status, 403);
    assert.deepEqual(await (await fetch(base, { headers: { Cookie: cookie(1) } })).json(), []);
    const post = (body) => fetch(base, {
        method: 'POST', headers: { Cookie: cookie(1), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    assert.equal((await post({ name: '', email: 'bad', screeningId: 1, seats: [] })).status, 400);
    const response = await post({ name: ' Guest ', email: 'guest@example.com', screeningId: 1, seats: [1] });
    assert.equal(response.status, 201);
    assert.deepEqual(received, { name: 'Guest', email: 'guest@example.com', phone: null, userId: null, screeningId: 1, seats: [1], childSeatIds: undefined, advanceReservation: false });
    assert.equal((await post({ name: 'Guest', email: 'guest@example.com', screeningId: 1, seats: [1], advanceReservation: true })).status, 400);
    assert.equal((await post({ name: 'Customer', email: 'customer@example.com', userId: 2, screeningId: 1, seats: [1], advanceReservation: true })).status, 201);
    assert.equal(received.advanceReservation, true);
});

test('mark paid requires admin access and validates reservations and amounts', async (t) => {
    paymentError = null;
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
    const base = `http://127.0.0.1:${server.address().port}/admin/reservations`;
    const cookie = (id) => `authToken=${jwt.sign({ id }, process.env.JWT_SECRET)}`;
    const patch = (path, id, amount = 1250) => fetch(base + path, {
        method: 'PATCH',
        headers: { ...(id ? { Cookie: cookie(id) } : {}), 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedAmountCents: amount }),
    });
    assert.equal((await patch('/seat/9/paid', null)).status, 401);
    for (const id of [2, 3]) assert.equal((await patch('/seat/9/paid', id)).status, 403);
    for (const [path, amount] of [['/seat/0/paid', 1250], ['/booking/no/paid', 1250], ['/seat/9/paid', -1], ['/seat/9/paid', 1.5]]) {
        assert.equal((await patch(path, 1, amount)).status, 400);
    }
    assert.equal((await patch('/seat/9/paid', 1, 0)).status, 200);
    let response = await patch('/seat/9/paid', 1);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { totalAmountCents: 1250 });
    assert.deepEqual(received, { kind: 'seat', id: '9', amount: 1250 });
    assert.equal((await patch('/seat/99/paid', 1)).status, 404);
    paymentError = Object.assign(new Error('Status changed'), { code: 'RESERVATION_CONFLICT' });
    response = await patch('/booking/12345678-1234-1234-1234-123456789abc/paid', 1, 2500);
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { error: 'Status changed' });
});
