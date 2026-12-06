const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'test-secret';
const dbPath = require.resolve('../config/database');
let calls = [];
let createAvailable = true;
let updateAvailable = true;
let failDatabase = false;
require.cache[dbPath] = {
    id: dbPath, filename: dbPath, loaded: true,
    exports: {
        auth: { execute: async (_, [id]) => [[{ id, role: id === 1 ? 'admin' : id === 2 ? 'user' : 'employee' }]] },
        public: { execute: async (sql, params) => {
            calls.push({ pool: 'public', sql, params });
            if (failDatabase) throw new Error('database unavailable');
            if (sql.startsWith('SELECT id, title')) return [[{ id: 8, title: 'Movie' }]];
            if (sql.startsWith('SELECT id, name')) return [[{ id: 3, name: 'Oulu' }]];
            return [{ affectedRows: createAvailable ? 1 : 0 }];
        } },
        admin: { execute: async (sql, params) => {
            calls.push({ pool: 'admin', sql, params });
            if (failDatabase) throw new Error('database unavailable');
            if (sql.startsWith('SELECT')) return [[{ id: 5, companyName: 'Business', status: 'pending' }]];
            return [{ affectedRows: updateAvailable ? 1 : 0 }];
        } },
    },
};

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use('/user', require('../routes/user/userRouter'));
app.use('/admin', require('../routes/admin/adminRouter').adminRouter);
const valid = {
    movieId: 8, cinemaId: 3, localStart: '2099-01-15T12:30',
    companyName: ' Business ', companyId: ' 1234567-8 ',
    phone: ' +358 123 ', email: ' contact@example.com ',
};
async function serverFor(t) {
    calls = []; createAvailable = true; updateAvailable = true; failDatabase = false;
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
    return `http://127.0.0.1:${server.address().port}`;
}
const cookie = (id) => `authToken=${jwt.sign({ id }, process.env.JWT_SECRET)}`;
const json = (body, id, method = 'POST') => ({
    method, headers: { 'Content-Type': 'application/json', ...(id ? { Cookie: cookie(id) } : {}) },
    body: JSON.stringify(body),
});

test('public options and guest submission save snapshots and Finnish time in UTC', async (t) => {
    const base = await serverFor(t);
    const options = await fetch(`${base}/user/private-screening-requests/options`);
    assert.deepEqual(await options.json(), { movies: [{ id: 8, title: 'Movie' }], cinemas: [{ id: 3, name: 'Oulu' }] });
    const response = await fetch(`${base}/user/private-screening-requests`, json(valid));
    assert.equal(response.status, 201);
    const insert = calls.find((call) => call.sql.startsWith('INSERT INTO private_screening_requests'));
    assert.equal(insert.pool, 'public');
    assert.ok(insert.sql.includes('m.title, c.id, c.name'));
    assert.ok(insert.sql.includes('c.isOpen = TRUE'));
    assert.deepEqual(insert.params, ['2099-01-15 10:30:00', 'Business', '1234567-8', '+358 123', 'contact@example.com', 3, 8]);
    createAvailable = false;
    assert.equal((await fetch(`${base}/user/private-screening-requests`, json(valid))).status, 409);
});

test('rejects invalid details, past and daylight-saving transition times before inserting', async (t) => {
    const base = await serverFor(t);
    for (const change of [
        { movieId: 0 }, { movieId: '8' }, { cinemaId: 0 }, { localStart: '2020-01-01T10:00' },
        { localStart: '2030-03-31T03:30' }, { localStart: '2030-10-27T03:30' },
        { localStart: '2099-02-30T12:00' }, { companyName: ' ' }, { companyId: 'x'.repeat(101) },
        { phone: '' }, { email: 'bad' },
    ]) {
        const response = await fetch(`${base}/user/private-screening-requests`, json({ ...valid, ...change }));
        assert.equal(response.status, 400, JSON.stringify(change));
    }
    assert.equal(calls.some((call) => call.sql.startsWith('INSERT')), false);
});

test('only admins may list and change status, with stale updates rejected', async (t) => {
    const base = await serverFor(t);
    const path = `${base}/admin/company-booking-requests`;
    assert.equal((await fetch(path)).status, 401);
    for (const id of [2, 3]) {
        assert.equal((await fetch(path, { headers: { Cookie: cookie(id) } })).status, 403);
        assert.equal((await fetch(`${path}/5`, json({ status: 'confirmed', expectedStatus: 'pending' }, id, 'PATCH'))).status, 403);
    }
    assert.equal((await fetch(`${base}/user/private-screening-requests`)).status, 401);
    const list = await fetch(path, { headers: { Cookie: cookie(1) } });
    assert.equal(list.status, 200);
    assert.equal(list.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await list.json(), [{ id: 5, companyName: 'Business', status: 'pending' }]);
    assert.equal((await fetch(`${path}/5`, json({ status: 'confirmed', expectedStatus: 'pending' }, 1, 'PATCH'))).status, 200);
    const update = calls.find((call) => call.sql.startsWith('UPDATE private_screening_requests'));
    assert.deepEqual(update.params, ['confirmed', 5, 'pending']);
    assert.equal(update.pool, 'admin');
    assert.equal((await fetch(`${path}/5`, json({ status: 'cancelled', expectedStatus: 'confirmed' }, 1, 'PATCH'))).status, 200);
    assert.deepEqual(calls.filter((call) => call.sql.startsWith('UPDATE private_screening_requests')).at(-1).params,
        ['cancelled', 5, 'confirmed']);
    assert.equal((await fetch(`${path}/5`, json({ status: 'pending', expectedStatus: 'cancelled' }, 1, 'PATCH'))).status, 200);
    for (const body of [
        { status: 'other', expectedStatus: 'pending' }, { status: 'pending', expectedStatus: 'pending' },
        { status: 'confirmed' }, { status: 'approved', expectedStatus: 'pending' }, { status: 'denied', expectedStatus: 'pending' },
    ]) {
        assert.equal((await fetch(`${path}/5`, json(body, 1, 'PATCH'))).status, 400);
    }
    updateAvailable = false;
    assert.equal((await fetch(`${path}/5`, json({ status: 'cancelled', expectedStatus: 'pending' }, 1, 'PATCH'))).status, 409);
});

test('database failures are reported without claiming success', async (t) => {
    const base = await serverFor(t);
    failDatabase = true;
    assert.equal((await fetch(`${base}/user/private-screening-requests`, json(valid))).status, 500);
    assert.equal((await fetch(`${base}/admin/company-booking-requests`, { headers: { Cookie: cookie(1) } })).status, 500);
});
