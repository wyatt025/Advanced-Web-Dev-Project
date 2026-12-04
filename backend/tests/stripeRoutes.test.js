const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const Stripe = require('stripe');
const {
    normalizeSeatIds,
    priceToCents,
    regularSeatNumbers,
} = require('../helpers/payments/paymentSeats');
const { emailAddress } = require('../helpers/validation/emailAddress');

let modelQueryHandler = async () => [[]];
const modelCalls = [];
const modelConnection = {
    async beginTransaction() { modelCalls.push('begin'); },
    async commit() { modelCalls.push('commit'); },
    async rollback() { modelCalls.push('rollback'); },
    release() { modelCalls.push('release'); },
    async execute(sql, params) {
        modelCalls.push({ sql, params });
        if (sql.startsWith('SELECT GET_LOCK')) return [[{ acquired: 1 }]];
        if (sql.startsWith('SELECT RELEASE_LOCK')) return [[{ released: 1 }]];
        return modelQueryHandler(sql, params);
    },
};
const dbPath = require.resolve('../config/database');
require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: {
        auth: {
            async getConnection() { return modelConnection; },
            async execute(sql, params) {
                modelCalls.push({ sql, params });
                if (sql.startsWith('SELECT id, role, email FROM users')) {
                    return [[{ id: 23, role: 'user', email: 'account@example.com' }]];
                }
                return [{ affectedRows: 1 }];
            },
        },
    },
};
const paymentModelDb = require('../models/payments/paymentModel');

process.env.STRIPE_SECRET_KEY = 'sk_test_placeholder';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_placeholder';
process.env.PUBLIC_URL = 'https://rio.example';
process.env.FRONTEND_ORIGIN = 'https://rio.example';
process.env.JWT_SECRET = 'stripe-test-secret';

const signatureStripe = new Stripe(process.env.STRIPE_SECRET_KEY);
const checkoutCalls = [];
const pendingBookings = [];
const processedEvents = [];
let checkoutError;
const paymentModel = {
    async createPendingBooking(booking) {
        if (checkoutError) throw checkoutError;
        pendingBookings.push(booking);
        return {
            id: booking.id,
            title: 'Example Movie',
            seatIds: booking.seatIds,
            amountCents: 1250,
        };
    },
    async attachCheckoutSession(bookingId, sessionId) {
        checkoutCalls.push({ bookingId, sessionId });
    },
    async cancelBooking() {},
    async getBooking(id) {
        return {
            id,
            status: 'paid',
            totalAmountCents: 2500,
            movieTitle: 'Example Movie',
            screeningDate: '2026-12-01T18:30:00.000Z',
            cinemaName: 'Rio Cinema',
            auditoriumName: 'Auditorium 1',
            seatIds: [1, 2],
        };
    },
    async processStripeEvent(event) {
        const duplicate = processedEvents.includes(event.id);
        processedEvents.push(event.id);
        return { duplicate };
    },
};
const stripeClient = {
    checkout: {
        sessions: {
            async create(params) {
                checkoutCalls.push(params);
                return {
                    id: 'cs_test_checkout',
                    status: 'open',
                    url: 'https://checkout.stripe.test/session',
                };
            },
            async expire() {},
        },
    },
    webhooks: {
        constructEvent: (...args) => signatureStripe.webhooks.constructEvent(...args),
    },
};
const stripeRouter = require('../routes/payments/stripeRoutes').createStripeRouter({
    model: paymentModel,
    stripeClient,
});
const app = express();
app.use(cookieParser());
app.use(stripeRouter);
app.use(express.json());
app.post('/other', (req, res) => res.json(req.body));

test('validates seat layout, checkout email, and integer Stripe prices', () => {
    assert.deepEqual(regularSeatNumbers(18, 2), [
        1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 17,
    ]);
    assert.deepEqual(normalizeSeatIds([14, 2], 18, 2), [2, 14]);
    assert.throws(() => normalizeSeatIds([13], 18, 2), { code: 'INVALID_SEATS' });
    assert.throws(() => normalizeSeatIds([2, 2], 18, 2), { code: 'INVALID_SEATS' });
    assert.equal(emailAddress(' buyer@example.com '), 'buyer@example.com');
    assert.equal(emailAddress('invalid'), null);
    assert.equal(priceToCents('12.50'), 1250);
    assert.throws(() => priceToCents('1.234'), { code: 'INVALID_PRICE' });
});

test('creates a temporary database hold under a screening lock before checkout', async () => {
    modelCalls.length = 0;
    modelQueryHandler = async (sql) => {
        if (sql.startsWith('SELECT id FROM users')) return [[{ id: 23 }]];
        if (sql.startsWith('SELECT id FROM ticket_bookings')) return [[]];
        if (sql.startsWith('SELECT id FROM screenings')) return [[{ id: 8 }]];
        if (sql.includes('SELECT s.id, s.auditorium_id')) {
            return [[{
                id: 8,
                auditoriumId: 4,
                title: 'Example Movie',
                price: '12.50',
                seatCapacity: 18,
                accessibleSeatCount: 2,
            }]];
        }
        if (sql.includes('SELECT seatNumber FROM v_taken_seats')) return [[]];
        return [{ affectedRows: 1 }];
    };

    const booking = await paymentModelDb.createPendingBooking({
        id: 'a7e4f8e1-0ab3-4f90-b8d2-70a6e45111e8',
        screeningId: 8,
        seatIds: [1, 2],
        userId: 23,
        email: 'buyer@example.com',
        checkoutExpiresAt: 1800000000,
    });

    assert.equal(booking.amountCents, 1250);
    assert.equal(booking.totalAmountCents, 2500);
    assert.deepEqual(booking.seatIds, [1, 2]);
    const screeningLock = modelCalls.find((call) => call.sql?.startsWith('SELECT GET_LOCK'));
    const screeningDetails = modelCalls.find((call) => call.sql?.includes('SELECT s.id, s.auditorium_id'));
    const takenSeats = modelCalls.find((call) => call.sql?.includes('SELECT seatNumber FROM v_taken_seats'));
    assert.deepEqual(screeningLock.params, ['riocinemadb:screening:8']);
    assert.equal(screeningDetails.sql.includes('FOR UPDATE'), false);
    assert.equal(takenSeats.sql.includes('FOR UPDATE'), false);
    const expireReservations = modelCalls.findIndex((call) => call.sql?.includes("b.advance_reservation = TRUE AND b.status = 'unpaid'"));
    const checkSeats = modelCalls.findIndex((call) => call.sql?.includes('SELECT seatNumber FROM v_taken_seats'));
    assert.ok(expireReservations >= 0 && expireReservations < checkSeats);
    const bookingInsert = modelCalls.find((call) => call.sql?.includes('INSERT INTO ticket_bookings'));
    assert.equal(bookingInsert.params[2], 23);
    assert.equal(bookingInsert.params[4], 2500);
    const reservationInserts = modelCalls.filter((call) => call.sql?.includes('INSERT INTO reservations'));
    assert.equal(reservationInserts.length, 2);
    assert.equal(reservationInserts[0].params[2], 23);
    assert.ok(modelCalls.includes('commit'));
    assert.ok(modelCalls.includes('release'));
    assert.equal(modelCalls.some((call) => call.sql?.startsWith('SELECT b.id FROM ticket_bookings')), false);
});

test('customer checkouts limit seats and block an active checkout across screenings', async () => {
    assert.throws(() => paymentModelDb.createPendingBooking({
        id: 'id', screeningId: 8, seatIds: [1, 2, 3, 4, 5, 6, 7], email: 'guest@example.com',
    }), { code: 'INVALID_SEATS' });
    modelCalls.length = 0;
    modelQueryHandler = async (sql) => {
        if (sql.startsWith('SELECT id FROM users')) return [[{ id: 23 }]];
        if (sql.startsWith('SELECT id FROM ticket_bookings')) return [[{ id: 'existing' }]];
        return [{ affectedRows: 1 }];
    };
    await assert.rejects(paymentModelDb.createPendingBooking({
        id: 'id', screeningId: 8, seatIds: [1], userId: 23, email: 'user@example.com',
    }), { code: 'ACTIVE_CUSTOMER_BOOKING' });
    const userLock = modelCalls.findIndex((call) => call.sql?.startsWith('SELECT id FROM users'));
    const check = modelCalls.findIndex((call) => call.sql?.startsWith('SELECT id FROM ticket_bookings'));
    assert.ok(userLock < check);
    assert.ok(modelCalls[userLock].sql.includes('FOR UPDATE'));
    assert.ok(!modelCalls[check].sql.includes('screening_id'));
    assert.equal(modelCalls.some((call) => call.sql?.startsWith('INSERT INTO ticket_bookings')), false);
    assert.ok(modelCalls.includes('rollback'));
});

test('rolls back a booking when a requested seat is already reserved', async () => {
    modelCalls.length = 0;
    modelQueryHandler = async (sql) => {
        if (sql.startsWith('SELECT id FROM screenings')) return [[{ id: 8 }]];
        if (sql.includes('SELECT s.id, s.auditorium_id')) {
            return [[{
                id: 8,
                auditoriumId: 4,
                title: 'Example Movie',
                price: '12.50',
                seatCapacity: 18,
                accessibleSeatCount: 2,
            }]];
        }
        if (sql.includes('SELECT seatNumber FROM v_taken_seats')) return [[{ seatNumber: 1 }]];
        return [{ affectedRows: 1 }];
    };

    await assert.rejects(
        paymentModelDb.createPendingBooking({
            id: 'a7e4f8e1-0ab3-4f90-b8d2-70a6e45111e8',
            screeningId: 8,
            seatIds: [1],
            email: 'buyer@example.com',
            checkoutExpiresAt: 1800000000,
        }),
        { code: 'SEAT_UNAVAILABLE' }
    );
    assert.ok(modelCalls.includes('rollback'));
    assert.equal(modelCalls.some((call) => call.sql?.includes('INSERT INTO ticket_bookings')), false);
});

test('returns receipt details and seats for a booking', async () => {
    modelCalls.length = 0;
    modelQueryHandler = async (sql) => {
        if (sql.includes('SELECT b.id, b.status')) {
            return [[
                {
                    id: 'a7e4f8e1-0ab3-4f90-b8d2-70a6e45111e8',
                    status: 'paid',
                    totalAmountCents: 2500,
                    movieTitle: 'Example Movie',
                    screeningDate: '2026-12-01T18:30:00.000Z',
                    cinemaName: 'Rio Cinema',
                    auditoriumName: 'Auditorium 1',
                    seatNumber: 1,
                },
                {
                    id: 'a7e4f8e1-0ab3-4f90-b8d2-70a6e45111e8',
                    status: 'paid',
                    totalAmountCents: 2500,
                    movieTitle: 'Example Movie',
                    screeningDate: '2026-12-01T18:30:00.000Z',
                    cinemaName: 'Rio Cinema',
                    auditoriumName: 'Auditorium 1',
                    seatNumber: 2,
                },
            ]];
        }
        return [{ affectedRows: 0 }];
    };

    const booking = await paymentModelDb.getBooking('a7e4f8e1-0ab3-4f90-b8d2-70a6e45111e8');
    assert.deepEqual(booking, {
        id: 'a7e4f8e1-0ab3-4f90-b8d2-70a6e45111e8',
        status: 'paid',
        totalAmountCents: 2500,
        movieTitle: 'Example Movie',
        screeningDate: '2026-12-01T18:30:00.000Z',
        cinemaName: 'Rio Cinema',
        auditoriumName: 'Auditorium 1',
        seatIds: [1, 2],
    });
});

test('marks reservations paid only while processing a paid webhook event', async () => {
    modelCalls.length = 0;
    modelQueryHandler = async (sql) => {
        if (sql.includes('INSERT IGNORE INTO stripe_webhook_events')) return [{ affectedRows: 1 }];
        if (sql.startsWith('SELECT status FROM ticket_bookings')) return [[{ status: 'pending_payment' }]];
        if (sql.includes('UPDATE reservations SET isPaid')) return [{ affectedRows: 2 }];
        return [{ affectedRows: 1 }];
    };

    const result = await paymentModelDb.processStripeEvent({
        id: 'evt_paid_test',
        type: 'checkout.session.completed',
        data: {
            object: {
                metadata: { bookingId: 'a7e4f8e1-0ab3-4f90-b8d2-70a6e45111e8' },
                payment_status: 'paid',
                payment_intent: 'pi_test',
            },
        },
    });

    assert.deepEqual(result, { duplicate: false });
    assert.ok(modelCalls.some((call) => call.sql?.includes('UPDATE reservations SET isPaid = TRUE')));
    assert.ok(modelCalls.some((call) => call.sql?.includes("status = 'paid'")));
    assert.ok(modelCalls.includes('commit'));
});

test('starts checkout from a real screening id and persists the generated session reference', async (t) => {
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    t.after(() => new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
    }));
    const base = `http://127.0.0.1:${server.address().port}`;

    const invalid = await fetch(`${base}/checkout-sessions`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Origin: process.env.FRONTEND_ORIGIN,
        },
        body: JSON.stringify({ screeningId: 1, seatIds: [], email: 'buyer@example.com' }),
    });

    assert.equal(invalid.status, 400);
    const overLimit = await fetch(`${base}/checkout-sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: process.env.FRONTEND_ORIGIN },
        body: JSON.stringify({ screeningId: 8, seatIds: [1, 2, 3, 4, 5, 6, 7], email: 'buyer@example.com' }),
    });
    assert.equal(overLimit.status, 400);
    assert.ok((await overLimit.json()).error.includes('6'));

    const checkout = await fetch(`${base}/checkout-sessions`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Origin: process.env.FRONTEND_ORIGIN,
        },
        body: JSON.stringify({ screeningId: 8, seatIds: [1, 2], email: 'buyer@example.com' }),
    });
    assert.equal(checkout.status, 201);
    const result = await checkout.json();
    assert.equal(result.url, 'https://checkout.stripe.test/session');
    assert.equal(checkoutCalls[0].line_items[0].price_data.unit_amount, 1250);
    assert.equal(checkoutCalls[0].line_items[0].quantity, 2);
    assert.equal(checkoutCalls[0].branding_settings.display_name, 'Rio Cinema');
    assert.equal(checkoutCalls[0].success_url.startsWith('https://rio.example/success?booking_id='), true);
    assert.equal(pendingBookings[0].userId, null);
    assert.equal(pendingBookings[0].email, 'buyer@example.com');

    const accountCheckout = await fetch(`${base}/checkout-sessions`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Origin: process.env.FRONTEND_ORIGIN,
            Cookie: `authToken=${jwt.sign({ id: 23 }, process.env.JWT_SECRET)}`,
        },
        body: JSON.stringify({ screeningId: 8, seatIds: [3], email: 'wrong@example.com', expectsAuthenticatedSession: true }),
    });
    assert.equal(accountCheckout.status, 201);
    assert.equal(pendingBookings[1].userId, 23);
    assert.equal(pendingBookings[1].email, 'account@example.com');

    const booking = await fetch(`${base}/bookings/${result.bookingId}`);
    assert.deepEqual(await booking.json(), {
        id: result.bookingId,
        status: 'paid',
        totalAmountCents: 2500,
        movieTitle: 'Example Movie',
        screeningDate: '2026-12-01T18:30:00.000Z',
        cinemaName: 'Rio Cinema',
        auditoriumName: 'Auditorium 1',
        seatIds: [1, 2],
    });

    const other = await fetch(`${base}/other`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value: 42 }),
    });
    assert.deepEqual(await other.json(), { value: 42 });
    const sixSeats = await fetch(`${base}/checkout-sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: process.env.FRONTEND_ORIGIN },
        body: JSON.stringify({ screeningId: 8, seatIds: [1, 2, 3, 4, 5, 6], email: 'buyer@example.com' }),
    });
    assert.equal(sixSeats.status, 201);
    assert.equal(pendingBookings[pendingBookings.length - 1].seatIds.length, 6);
    checkoutError = Object.assign(new Error('Complete your current checkout.'), { code: 'ACTIVE_CUSTOMER_BOOKING' });
    t.after(() => { checkoutError = null; });
    const active = await fetch(`${base}/checkout-sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: process.env.FRONTEND_ORIGIN,
            Cookie: `authToken=${jwt.sign({ id: 23 }, process.env.JWT_SECRET)}` },
        body: JSON.stringify({ screeningId: 8, seatIds: [1] }),
    });
    assert.equal(active.status, 409);
    assert.deepEqual(await active.json(), { error: 'Complete your current checkout.', code: 'ACTIVE_CUSTOMER_BOOKING' });
    checkoutError = null;
});

test('expired cookies allow explicit guest checkout and are cleared without silently linking accounts', async (t) => {
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
    const url = `http://127.0.0.1:${server.address().port}/checkout-sessions`;
    const expired = jwt.sign({ id: 23 }, process.env.JWT_SECRET, { expiresIn: -1 });
    const post = (token, body) => fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: process.env.FRONTEND_ORIGIN, Cookie: `authToken=${token}` },
        body: JSON.stringify(body),
    });
    const count = pendingBookings.length;
    const noEmail = await post(expired, { screeningId: 8, seatIds: [1] });
    assert.equal(noEmail.status, 401);
    assert.ok((await noEmail.json()).error.includes('Enter an email'));
    assert.ok(noEmail.headers.get('set-cookie').includes('authToken=;'));
    assert.equal(pendingBookings.length, count);

    const clearedInAnotherTab = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: process.env.FRONTEND_ORIGIN },
        body: JSON.stringify({ screeningId: 8, seatIds: [1], expectsAuthenticatedSession: true }),
    });
    assert.equal(clearedInAnotherTab.status, 401);
    assert.ok((await clearedInAnotherTab.json()).error.includes('Enter an email'));
    assert.equal(pendingBookings.length, count);

    const intendedAccount = await post(expired, {
        screeningId: 8, seatIds: [1], email: 'guest@example.com', expectsAuthenticatedSession: true,
    });
    assert.equal(intendedAccount.status, 401);
    assert.equal(pendingBookings.length, count);

    const guest = await post(expired, { screeningId: 8, seatIds: [1], email: 'guest@example.com' });
    assert.equal(guest.status, 201);
    assert.ok(guest.headers.get('set-cookie').includes('authToken=;'));
    assert.equal(pendingBookings.length, count + 1);
    assert.equal(pendingBookings[count].userId, null);
    assert.equal(pendingBookings[count].email, 'guest@example.com');

    const invalid = await post('invalid', { screeningId: 8, seatIds: [1], email: 'guest@example.com' });
    assert.equal(invalid.status, 401);
    assert.ok(invalid.headers.get('set-cookie').includes('authToken=;'));
    assert.equal(pendingBookings.length, count + 1);
});

test('checkout reports authentication configuration and account lookup failures', async (t) => {
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
    const url = `http://127.0.0.1:${server.address().port}/checkout-sessions`;
    const token = jwt.sign({ id: 23 }, process.env.JWT_SECRET);
    const post = () => fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: process.env.FRONTEND_ORIGIN, Cookie: `authToken=${token}` },
        body: JSON.stringify({ screeningId: 8, seatIds: [1], email: 'guest@example.com' }),
    });
    const count = pendingBookings.length;
    const secret = process.env.JWT_SECRET;
    const authPool = require('../config/database').auth;
    const execute = authPool.execute;
    try {
        delete process.env.JWT_SECRET;
        const missingSecret = await post();
        assert.equal(missingSecret.status, 500);
        assert.equal(missingSecret.headers.get('set-cookie'), null);
        process.env.JWT_SECRET = secret;
        authPool.execute = async () => { throw Object.assign(new Error('database unavailable'), { code: 'DB_DOWN' }); };
        const unavailable = await post();
        assert.equal(unavailable.status, 500);
        assert.equal(unavailable.headers.get('set-cookie'), null);
        assert.equal(pendingBookings.length, count);
    } finally {
        process.env.JWT_SECRET = secret;
        authPool.execute = execute;
    }
});

test('verifies raw webhook signatures and delegates event idempotency', async (t) => {
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    t.after(() => new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
    }));
    const base = `http://127.0.0.1:${server.address().port}`;

    const payload = JSON.stringify({
        id: 'evt_test_checkout',
        type: 'checkout.session.completed',
        data: { object: { metadata: { bookingId: 'booking' }, payment_status: 'paid' } },
    });
    const signature = signatureStripe.webhooks.generateTestHeaderString({
        payload,
        secret: process.env.STRIPE_WEBHOOK_SECRET,
    });
    const sendWebhook = () => fetch(`${base}/stripe/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Stripe-Signature': signature },
        body: payload,
    });

    const webhook = await sendWebhook();
    assert.equal(webhook.status, 200);
    assert.deepEqual(await webhook.json(), { received: true });
    const duplicate = await sendWebhook();
    assert.deepEqual(await duplicate.json(), { received: true, duplicate: true });
});
