const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const Stripe = require('stripe');

process.env.JWT_SECRET = 'reservation-routes-test';
process.env.STRIPE_SECRET_KEY = 'sk_test_placeholder';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_placeholder';
process.env.PUBLIC_URL = 'https://rio.example';
process.env.FRONTEND_ORIGIN = 'https://rio.example';
const dbPath = require.resolve('../config/database');
require.cache[dbPath] = {
    id: dbPath, filename: dbPath, loaded: true,
    exports: { auth: { execute: async (_, [id]) => [[{ id, role: 'user', email: 'user@example.com' }]] } },
};
const { createStripeRouter } = require('../routes/payments/stripeRoutes');
const { classifyReservationSession } = require('../helpers/payments/reservationStripeSession');
const bookingId = 'a7e4f8e1-0ab3-4f90-b8d2-70a6e45111e8';
const attemptId = 'b7e4f8e1-0ab3-4f90-b8d2-70a6e45111e8';
const signer = new Stripe(process.env.STRIPE_SECRET_KEY);
let enabled = false;
let calls = [];
let state;
let session;
const attempt = () => ({ id: attemptId, bookingId, sessionId: state.sessionId, currency: 'eur', amountCents: 2500 });
const reservationModel = {
    async claim(input) {
        calls.push('claim');
        assert.equal(input.userId, 23);
        assert.equal(input.bookingId, bookingId);
        state.status = 'creating';
        return { attemptId, bookingId, request: { metadata: { bookingId, reservationPaymentAttemptId: attemptId } } };
    },
    async getAttempt(id) { return id === attemptId ? attempt() : null; },
    async getOwnedAttempt(id, userId) { return id === bookingId && userId === 23 ? attempt() : null; },
    async applySession(id, value) {
        calls.push('apply');
        assert.equal(id, attemptId);
        const result = classifyReservationSession(attempt(), value);
        state.sessionId = value.id;
        state.status = result.outcome;
        return result;
    },
};
const stripeClient = {
    checkout: { sessions: {
        async create(_, options) { calls.push('create'); assert.equal(options.idempotencyKey, attemptId); return { ...session }; },
        async retrieve() { calls.push('retrieve'); return { ...session }; },
        async expire() { calls.push('expire'); session.status = 'expired'; return { ...session }; },
    } },
    webhooks: { constructEvent: (...args) => signer.webhooks.constructEvent(...args) },
};
const app = express();
app.use(cookieParser());
app.use(createStripeRouter({
    model: { async processStripeEvent() { throw new Error('Legacy handler must not process reservation attempts.'); } },
    reservationModel, stripeClient, reservationCheckoutEnabled: () => enabled,
}));

test('reservation checkout, cancellation, and signed webhooks use the recorded attempt', async (t) => {
    state = { sessionId: null, status: 'unpaid' };
    session = {
        id: 'cs_test', mode: 'payment', client_reference_id: bookingId,
        metadata: { bookingId, reservationPaymentAttemptId: attemptId },
        currency: 'eur', amount_total: 2500, status: 'open', payment_status: 'unpaid',
        url: 'https://checkout.stripe.test/session',
    };
    calls = [];
    enabled = false;
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
    const base = `http://127.0.0.1:${server.address().port}`;
    const headers = { Origin: process.env.FRONTEND_ORIGIN, Cookie: `authToken=${jwt.sign({ id: 23 }, process.env.JWT_SECRET)}` };
    const start = () => fetch(`${base}/user/reservations/${bookingId}/checkout`, { method: 'POST', headers });
    const availability = () => fetch(`${base}/user/reservation-checkout-availability`, { headers });
    assert.deepEqual(await (await availability()).json(), { enabled: false });
    assert.equal((await start()).status, 503);
    assert.deepEqual(calls, []);
    enabled = true;
    assert.deepEqual(await (await availability()).json(), { enabled: true });
    const started = await start();
    assert.equal(started.status, 201);
    assert.deepEqual(await started.json(), { url: session.url, bookingId });
    assert.deepEqual(calls, ['claim', 'create', 'apply']);
    calls = [];
    const payload = JSON.stringify({ id: 'evt_test', type: 'checkout.session.completed', data: { object: session } });
    const signature = signer.webhooks.generateTestHeaderString({ payload, secret: process.env.STRIPE_WEBHOOK_SECRET });
    const webhook = await fetch(`${base}/stripe/webhook`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Stripe-Signature': signature }, body: payload,
    });

    assert.equal(webhook.status, 200);
    assert.deepEqual(calls, ['retrieve', 'apply']);
    calls = [];
    enabled = false;
    const cancelled = await fetch(`${base}/user/reservations/${bookingId}/checkout/cancel`, { method: 'POST', headers });
    assert.equal(cancelled.status, 200);
    assert.deepEqual(await cancelled.json(), { outcome: 'expired' });
    assert.deepEqual(calls, ['retrieve', 'apply', 'expire', 'retrieve', 'apply']);
});

test('checkout is enabled by default and can be disabled with the environment flag', async (t) => {
    const previous = process.env.RESERVATION_CHECKOUT_ENABLED;
    delete process.env.RESERVATION_CHECKOUT_ENABLED;
    t.after(() => {
        if (previous === undefined) delete process.env.RESERVATION_CHECKOUT_ENABLED;
        else process.env.RESERVATION_CHECKOUT_ENABLED = previous;
    });
    state = { sessionId: null, status: 'unpaid' };
    session = {
        id: 'cs_test', mode: 'payment', client_reference_id: bookingId,
        metadata: { bookingId, reservationPaymentAttemptId: attemptId },
        currency: 'eur', amount_total: 2500, status: 'open', payment_status: 'unpaid',
        url: 'https://checkout.stripe.test/session',
    };
    calls = [];
    const defaultApp = express();
    defaultApp.use(cookieParser());
    defaultApp.use(createStripeRouter({ reservationModel, stripeClient }));
    const server = defaultApp.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
    const base = `http://127.0.0.1:${server.address().port}`;
    const headers = { Origin: process.env.FRONTEND_ORIGIN, Cookie: `authToken=${jwt.sign({ id: 23 }, process.env.JWT_SECRET)}` };
    const availability = () => fetch(`${base}/user/reservation-checkout-availability`, { headers });
    const start = () => fetch(`${base}/user/reservations/${bookingId}/checkout`, { method: 'POST', headers });
    assert.deepEqual(await (await availability()).json(), { enabled: true });
    assert.equal((await start()).status, 201);
    assert.deepEqual(calls, ['claim', 'create', 'apply']);
    process.env.RESERVATION_CHECKOUT_ENABLED = 'false';
    calls = [];
    assert.deepEqual(await (await availability()).json(), { enabled: false });
    assert.equal((await start()).status, 503);
    assert.deepEqual(calls, []);
});
