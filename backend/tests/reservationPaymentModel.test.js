const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const dbPath = require.resolve('../config/database');
let calls;
let bookingStatus;
let beforeDeadline;
let activeCheckout;
let seats;
let savedSeats;
let updateCount;
let insertFails;
let screeningMatches;
let isNewMovie;
let loyaltyPaidTickets;
let loyaltyPendingBooking;
const connection = {
    async beginTransaction() { calls.push('begin'); },
    async commit() { calls.push('commit'); },
    async rollback() { calls.push('rollback'); },
    release() { calls.push('release'); },
    async execute(sql, params) {
        calls.push({ sql, params });
        if (sql.startsWith('SELECT GET_LOCK')) return [[{ acquired: 1 }]];
        if (sql.startsWith('SELECT RELEASE_LOCK')) return [[{ released: 1 }]];
        if (sql.startsWith('SELECT id FROM users')) return [[{ id: 7 }]];
        if (sql.startsWith('SELECT paid_tickets AS paidTickets')) return [[{
            paidTickets: loyaltyPaidTickets, pendingBookingId: loyaltyPendingBooking,
        }]];
        if (sql.startsWith('SELECT id FROM ticket_bookings')) return [activeCheckout ? [{ id: 'existing' }] : []];
        if (sql.startsWith('SELECT id, movie_id AS movieId')) {
            return [beforeDeadline ? [{ id: 8, movieId: 3 }] : []];
        }
        if (sql.startsWith('SELECT id, title, price')) return [[{ id: 3, title: 'Movie', price: '12.50', isNewMovie }]];
        if (sql.startsWith('SELECT status, reserved_seats')) return [[{ status: bookingStatus, reservedSeats: savedSeats }]];
        if (sql.startsWith('SELECT seatNumber, isPaid')) return [seats];
        if (sql.startsWith('UPDATE ticket_bookings')) return [{ affectedRows: updateCount }];
        if (sql.startsWith('INSERT INTO reservation_payment_attempts') && insertFails) throw new Error('insert failed');
        return [{ affectedRows: 1 }];
    },
};
require.cache[dbPath] = {
    id: dbPath, filename: dbPath, loaded: true,
    exports: {
        auth: {
            async getConnection() { return connection; },
            async execute(sql, params) { calls.push({ sql, params }); return [screeningMatches]; },
        },
    },
};
const { claim } = require('../models/payments/reservationPaymentModel');
const input = () => ({
    bookingId: 'booking-id', userId: 7, email: 'user@example.com',
    origin: 'https://rio.example', checkoutExpiresAt: Math.floor(Date.now() / 1000) + 31 * 60,
});

beforeEach(() => {
    calls = [];
    bookingStatus = 'unpaid';
    beforeDeadline = true;
    activeCheckout = false;
    seats = [{ seatNumber: 1, isPaid: 0 }, { seatNumber: 2, isPaid: 0 }];
    savedSeats = '[1,2]';
    updateCount = 1;
    insertFails = false;
    screeningMatches = [{ screeningId: 8, movieId: 3 }];
    isNewMovie = false;
    loyaltyPaidTickets = 0;
    loyaltyPendingBooking = null;
});

test('claims an owned reservation and persists frozen Stripe request before commit', async () => {
    const result = await claim(input());
    assert.equal(result.totalAmountCents, 2500);
    assert.equal(result.request.metadata.reservationPaymentAttemptId, result.attemptId);
    assert.equal(result.request.metadata.bookingId, 'booking-id');
    assert.equal(result.request.line_items[0].quantity, 2);
    const lock = calls.find((call) => call.sql?.startsWith('SELECT GET_LOCK'));
    assert.deepEqual(lock.params, ['riocinemadb:screening:8']);
    const screeningLock = calls.find((call) => call.sql?.startsWith('SELECT id, movie_id AS movieId'));
    const bookingLock = calls.find((call) => call.sql?.startsWith('SELECT status, reserved_seats'));
    assert.ok(screeningLock.sql.includes('FOR UPDATE'));
    assert.ok(bookingLock.sql.includes('FOR UPDATE'));
    assert.ok(calls.indexOf(screeningLock) < calls.indexOf(bookingLock));
    const update = calls.find((call) => call.sql?.startsWith('UPDATE ticket_bookings'));
    const insert = calls.find((call) => call.sql?.startsWith('INSERT INTO reservation_payment_attempts'));
    assert.ok(update.sql.includes("b.status = 'unpaid'"));
    assert.ok(update.sql.includes('INTERVAL 2 HOUR'));
    assert.ok(calls.indexOf(update) < calls.indexOf(insert));
    assert.deepEqual(JSON.parse(insert.params[2]), result.request);
    assert.equal(insert.params[3], 2500);
    assert.ok(calls.indexOf(insert) < calls.indexOf('commit'));
});

test('reservation checkout freezes the current new movie price in Stripe and the attempt', async () => {
    isNewMovie = true;
    const result = await claim(input());
    assert.equal(result.totalAmountCents, 2876);
    assert.equal(result.request.line_items[0].price_data.unit_amount, 1438);
    const insert = calls.find((call) => call.sql?.startsWith('INSERT INTO reservation_payment_attempts'));
    assert.equal(insert.params[3], 2876);
});

test('reservation checkout uses saved child types and current movie price for mixed seats', async () => {
    isNewMovie = true;
    seats[1].isChildTicket = 1;
    const result = await claim(input());
    assert.equal(result.totalAmountCents, 2157);
    assert.deepEqual(result.request.line_items.map((item) => [item.price_data.unit_amount, item.quantity]),
        [[1438, 1], [719, 1]]);
    const insert = calls.find((call) => call.sql?.startsWith('INSERT INTO reservation_payment_attempts'));
    assert.equal(insert.params[3], 2157);
    assert.deepEqual(JSON.parse(insert.params[2]), result.request);
});

test('reservation checkout applies one reward when the order crosses the threshold', async () => {
    loyaltyPaidTickets = 8;
    isNewMovie = true;
    seats[1].isChildTicket = 1;
    const result = await claim(input());
    assert.equal(result.totalAmountCents, 1438);
    assert.deepEqual(result.request.line_items.map((item) => [item.price_data.product_data.name, item.price_data.unit_amount, item.quantity]),
        [['Movie - adult cinema ticket', 719, 1], ['Movie - child cinema ticket', 719, 1]]);
    const update = calls.find((call) => call.sql?.startsWith('UPDATE ticket_bookings'));
    assert.deepEqual(update.params, [1438, true, 'booking-id', 7]);
    assert.ok(calls.some((call) => call.sql?.startsWith('UPDATE customer_loyalty SET pending_booking_id = ?')));
});

test('rejects concurrent checkout, already claimed reservations and a passed deadline', async () => {
    for (const setup of [
        () => { activeCheckout = true; },
        () => { bookingStatus = 'pending_payment'; },
        () => { beforeDeadline = false; },
        () => { updateCount = 0; },
    ]) {
        calls = []; activeCheckout = false; bookingStatus = 'unpaid'; beforeDeadline = true; updateCount = 1;
        setup();
        await assert.rejects(claim(input()));
        assert.ok(calls.includes('rollback'));
        assert.equal(calls.some((call) => call.sql?.startsWith('INSERT INTO reservation_payment_attempts')), false);
    }
});

test('rejects inconsistent or excessive reservation seats', async () => {
    for (const candidate of [
        [{ seatNumber: 1, isPaid: 1 }, { seatNumber: 2, isPaid: 0 }],
        [{ seatNumber: 1, isPaid: 0 }],
        Array.from({ length: 7 }, (_, index) => ({ seatNumber: index + 1, isPaid: 0 })),
    ]) {
        calls = []; seats = candidate;
        await assert.rejects(claim(input()));
        assert.ok(calls.includes('rollback'));
        assert.equal(calls.some((call) => call.sql?.startsWith('UPDATE ticket_bookings')), false);
    }
});

test('rolls back the claim if recording the attempt fails', async () => {
    insertFails = true;
    await assert.rejects(claim(input()), /insert failed/);
    assert.ok(calls.some((call) => call.sql?.startsWith('UPDATE ticket_bookings')));
    assert.ok(calls.includes('rollback'));
    assert.equal(calls.includes('commit'), false);
});

test('rejects unowned reservations and invalid checkout configuration', async () => {
    screeningMatches = [];
    await assert.rejects(claim(input()), { code: 'RESERVATION_CONFLICT' });
    assert.equal(calls.includes('begin'), false);
    calls = [];
    await assert.rejects(claim({ ...input(), origin: 'https://rio.example/path' }), { code: 'RESERVATION_CONFLICT' });
    await assert.rejects(claim({ ...input(), checkoutExpiresAt: 1 }), { code: 'RESERVATION_CONFLICT' });
    assert.equal(calls.length, 0);
});
