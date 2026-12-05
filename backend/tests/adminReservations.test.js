const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const dbPath = require.resolve('../config/database');
let calls;
let bookingStatus;
let taken;
let listRows;
let paymentRows;
let paymentSeats;
let paymentPrice;
let paymentIsNewMovie;
let failPaymentUpdate;
let paymentDeadlineElapsed;
let creationDeadlineElapsed;
let loyaltyState;
let pendingCheckout;
const connection = {
    async beginTransaction() { calls.push('begin'); },
    async commit() { calls.push('commit'); },
    async rollback() { calls.push('rollback'); },
    release() { calls.push('release'); },
    async execute(sql, params) {
        calls.push({ sql, params });
        if (sql.startsWith('SELECT GET_LOCK')) return [[{ acquired: 1 }]];
        if (sql.startsWith('SELECT RELEASE_LOCK')) return [[{ released: 1 }]];
        if (sql.startsWith('SELECT paid_tickets AS paidTickets')) return [[{ ...loyaltyState }]];
        if (sql.startsWith("SELECT id FROM ticket_bookings WHERE user_id")) return [pendingCheckout ? [{ id: 'pending' }] : []];
        if (sql.startsWith('SELECT status, screening_id')) return [paymentRows];
        if (sql.startsWith('SELECT date <= DATE_ADD')) {
            return [[{ deadlinePassed: paymentRows[0]?.deadlinePassed || 0 }]];
        }
        if (sql.startsWith('SELECT status, advance_reservation')) {
            return [[{ status: bookingStatus, advanceReservation: 0, screeningId: 5 }]];
        }
        if (sql.startsWith('SELECT IF(b.advance_reservation')) return [[{ status: bookingStatus }]];
        if (sql.startsWith('SELECT isPaid, screening_id')) return [paymentRows];
        if (sql.startsWith('SELECT id, isPaid, is_child_ticket')) return [paymentSeats];
        if (sql.startsWith('SELECT m.price')) return [[{ price: paymentPrice, isNewMovie: paymentIsNewMovie }]];
        if (failPaymentUpdate && sql.startsWith('UPDATE reservations SET isPaid')) throw new Error('update failed');
        if (paymentDeadlineElapsed && sql.startsWith('UPDATE ticket_bookings b JOIN')) return [{ affectedRows: 0 }];
        if (creationDeadlineElapsed && sql.startsWith('INSERT INTO ticket_bookings')) return [{ affectedRows: 0 }];
        if (sql.includes('s.auditorium_id AS auditoriumId')) return [[{ id: 5, auditoriumId: 7, seatCapacity: 20, accessibleSeatCount: 2 }]];
        if (sql.startsWith('SELECT seatNumber FROM v_taken_seats')) return [taken ? [{ seatNumber: 1 }] : []];
        if (sql.startsWith('SELECT status FROM ticket_bookings')) return [[{ status: bookingStatus }]];
        if (sql.startsWith('SELECT id FROM users')) return [[{ id: 2 }]];
        return [{ affectedRows: 1 }];
    },
};
require.cache[dbPath] = {
    id: dbPath, filename: dbPath, loaded: true,
    exports: { admin: { getConnection: async () => connection, execute: async (sql, params) => { calls.push({ sql, params }); return [listRows]; } } },
};
const model = require('../models/admin/adminReservationsModel');
beforeEach(() => {
    calls = []; bookingStatus = 'unpaid'; taken = false; listRows = [];
    paymentRows = [{ status: 'unpaid', screeningId: 5 }];
    paymentSeats = [{ id: 1, isPaid: 0 }, { id: 2, isPaid: 0 }];
    paymentPrice = '12.50'; failPaymentUpdate = false; paymentDeadlineElapsed = false; creationDeadlineElapsed = false;
    paymentIsNewMovie = false;
    loyaltyState = { paidTickets: 0, pendingBookingId: null };
    pendingCheckout = false;
});
const input = { name: 'Customer', email: 'customer@example.com', phone: null, userId: 2, screeningId: 5, seats: [1, 2] };

test('creates an unpaid booking and its seats under a screening lock', async () => {
    const result = await model.create(input);
    assert.ok(result.id);
    const screeningLock = calls.find((call) => call.sql?.startsWith('SELECT GET_LOCK'));
    assert.deepEqual(screeningLock.params, ['riocinemadb:screening:5']);
    assert.equal(calls.filter((call) => call.sql?.startsWith('INSERT INTO reservations')).length, 2);
    assert.ok(calls.some((call) => call.sql?.includes("'unpaid'")));
    const expire = calls.find((call) => call.sql?.includes("status = 'pending_payment'"));
    assert.ok(expire.sql.includes('advance_reservation = FALSE'));
    assert.ok(calls.includes('commit'));
    assert.ok(calls.includes('release'));
});

test('admin-created bookings are not restricted to six seats', async () => {
    await model.create({ ...input, seats: [1, 2, 3, 4, 5, 6, 7] });
    assert.equal(calls.filter((call) => call.sql?.startsWith('INSERT INTO reservations')).length, 7);
    assert.ok(calls.includes('commit'));
});

test('rolls back when a seat is taken or invalid', async () => {
    taken = true;
    await assert.rejects(model.create(input), { code: 'RESERVATION_CONFLICT' });
    assert.ok(calls.includes('rollback'));
    assert.equal(calls.some((call) => call.sql?.startsWith('INSERT INTO ticket_bookings')), false);
    calls = [];
    await assert.rejects(model.create({ ...input, seats: [13] }), { code: 'INVALID_SEATS' });
    assert.ok(calls.includes('rollback'));
});

test('blocks pending payment and changed statuses before deletion', async () => {
    bookingStatus = 'pending_payment';
    await assert.rejects(model.delete('booking', 'id', 'pending_payment'), { code: 'RESERVATION_CONFLICT' });
    assert.equal(calls.some((call) => call.sql?.startsWith('DELETE FROM ticket_bookings')), false);
    calls = [];
    bookingStatus = 'paid';
    await assert.rejects(model.delete('booking', 'id', 'unpaid'), { code: 'RESERVATION_CONFLICT' });
    assert.ok(calls.includes('rollback'));
    calls = [];
    assert.equal(await model.delete('booking', 'id', 'paid'), true);
    assert.ok(calls.some((call) => call.sql?.startsWith('DELETE FROM ticket_bookings')));
});

test('marks an unpaid booking and its seats paid atomically at the current price', async () => {
    assert.deepEqual(await model.markPaid('booking', 'booking-id', 2500), { totalAmountCents: 2500 });
    const bookingUpdate = calls.find((call) => call.sql?.startsWith('UPDATE ticket_bookings b JOIN'));
    assert.deepEqual(bookingUpdate.params, [2500, false, false, 'booking-id']);
    assert.ok(bookingUpdate.sql.includes('b.paid_at = UTC_TIMESTAMP()'));
    assert.ok(bookingUpdate.sql.includes('b.in_person_paid_at = UTC_TIMESTAMP()'));
    assert.ok(calls.some((call) => call.sql?.includes('WHERE booking_id = ? ORDER BY id FOR UPDATE')));
    assert.ok(calls.some((call) => call.sql?.startsWith('UPDATE reservations SET isPaid')));
    assert.ok(calls.includes('commit'));
    assert.ok(calls.includes('release'));
});

test('in-person payment includes the new movie increase and rejects an old total', async () => {
    paymentIsNewMovie = true;
    await assert.rejects(model.markPaid('booking', 'booking-id', 2500), { code: 'RESERVATION_CONFLICT' });
    assert.equal(calls.some((call) => call.sql?.startsWith('UPDATE reservations SET isPaid')), false);
    calls = [];
    assert.deepEqual(await model.markPaid('booking', 'booking-id', 2876), { totalAmountCents: 2876 });
    assert.ok(calls.some((call) => call.sql?.startsWith('UPDATE ticket_bookings b JOIN') && call.params[0] === 2876));
});

test('staff creation and payment save and use child tickets', async () => {
    await model.create({ ...input, childSeatIds: [2] });
    const inserts = calls.filter((call) => call.sql?.startsWith('INSERT INTO reservations'));
    assert.deepEqual(inserts.map((call) => [call.params[0], call.params[5]]), [[1, false], [2, true]]);
    calls = [];
    paymentIsNewMovie = true;
    paymentSeats[1].isChildTicket = 1;
    assert.deepEqual(await model.markPaid('booking', 'booking-id', 2157), { totalAmountCents: 2157 });
    calls = [];
    await assert.rejects(model.markPaid('booking', 'booking-id', 2876), { code: 'RESERVATION_CONFLICT' });
    assert.equal(calls.some((call) => call.sql?.startsWith('UPDATE reservations SET isPaid')), false);
});

test('staff payment discounts one ticket and carries progress atomically', async () => {
    paymentRows = [{ status: 'unpaid', screeningId: 5, userId: 7 }];
    loyaltyState.paidTickets = 9;
    paymentIsNewMovie = true;
    paymentSeats[1].isChildTicket = 1;
    assert.deepEqual(await model.markPaid('booking', 'booking-id', 1438), { totalAmountCents: 1438 });
    const loyaltyUpdate = calls.find((call) => call.sql?.startsWith('UPDATE customer_loyalty SET paid_tickets'));
    assert.deepEqual(loyaltyUpdate.params, [1, 7]);
    const bookingUpdate = calls.find((call) => call.sql?.startsWith('UPDATE ticket_bookings b JOIN'));
    assert.deepEqual(bookingUpdate.params, [1438, true, true, 'booking-id']);
    assert.ok(calls.indexOf(loyaltyUpdate) < calls.indexOf('commit'));
});

test('staff payment applies multiple rewards in a large registered booking', async () => {
    paymentRows = [{ status: 'unpaid', screeningId: 5, userId: 7 }];
    loyaltyState.paidTickets = 9;
    paymentPrice = '10.00';
    paymentSeats = Array.from({ length: 24 }, (_, index) => ({ id: index + 1, isPaid: 0 }));
    assert.deepEqual(await model.markPaid('booking', 'booking-id', 22500), { totalAmountCents: 22500 });
    const loyaltyUpdate = calls.find((call) => call.sql?.startsWith('UPDATE customer_loyalty SET paid_tickets'));
    assert.deepEqual(loyaltyUpdate.params, [3, 7]);
    assert.ok(calls.indexOf(loyaltyUpdate) < calls.indexOf('commit'));
});

test('staff cannot change loyalty while any registered customer checkout is pending', async () => {
    paymentRows = [{ status: 'unpaid', screeningId: 5, userId: 7 }];
    for (const mode of ['held', 'legacy']) {
        calls = [];
        loyaltyState.pendingBookingId = mode === 'held' ? 'pending' : null;
        pendingCheckout = mode === 'legacy';
        await assert.rejects(model.markPaid('booking', 'booking-id', 2500), { code: 'RESERVATION_CONFLICT' });
        assert.ok(calls.includes('rollback'));
        assert.equal(calls.some((call) => call.sql?.startsWith('UPDATE customer_loyalty SET paid_tickets')), false);
    }
});

test('advance reservations require a two-hour lead and save seat history', async () => {
    await model.create({ ...input, advanceReservation: true });
    const screening = calls.find((call) => call.sql?.includes('s.auditorium_id AS auditoriumId'));
    assert.deepEqual(screening.params, [5, 2]);
    const insert = calls.find((call) => call.sql?.startsWith('INSERT INTO ticket_bookings'));
    assert.deepEqual(insert.params.slice(-4), [true, '[1,2]', 5, 2]);
    assert.ok(calls.some((call) => call.sql?.includes("b.advance_reservation = TRUE AND b.status = 'unpaid'")));
    calls = [];
    creationDeadlineElapsed = true;
    await assert.rejects(model.create({ ...input, advanceReservation: true }), { code: 'RESERVATION_CONFLICT' });
    assert.ok(calls.includes('rollback'));
    assert.equal(calls.some((call) => call.sql?.startsWith('INSERT INTO reservations')), false);
});

test('rejects in-person payment at or after the reservation deadline', async () => {
    paymentRows = [{ status: 'unpaid', screeningId: 5, advanceReservation: 1, deadlinePassed: 1 }];
    await assert.rejects(model.markPaid('booking', 'booking-id', 2500), { code: 'RESERVATION_CONFLICT' });
    assert.equal(calls.some((call) => call.sql?.startsWith('UPDATE ')), false);
    calls = [];
    paymentRows = [{ status: 'unpaid', screeningId: 5, advanceReservation: 1, deadlinePassed: 0 }];
    paymentDeadlineElapsed = true;
    await assert.rejects(model.markPaid('booking', 'booking-id', 2500), { code: 'RESERVATION_CONFLICT' });
    assert.ok(calls.includes('rollback'));
    assert.equal(calls.some((call) => call.sql?.startsWith('UPDATE reservations SET isPaid')), false);
});

test('preserves the original seats when an expired reservation releases its seats', async () => {
    listRows = [{ id: 'expired', kind: 'booking', status: 'expired', advanceReservation: 1,
        reservedSeats: '[1,2]', seatNumber: null }];
    assert.deepEqual(await model.list(), [
        { id: 'expired', kind: 'booking', status: 'expired', advanceReservation: 1, seats: [1, 2], childSeatIds: [] },
    ]);
});

test('reservation list retains receipt totals and movie posters for paid tickets', async () => {
    listRows = [{
        id: 'paid', kind: 'booking', status: 'paid', reservedSeats: '[1,2]',
        totalAmountCents: 2500, posterUrl: 'poster.jpg', seatNumber: null,
    }];
    const [ticket] = await model.list();
    assert.equal(ticket.totalAmountCents, 2500);
    assert.equal(ticket.posterUrl, 'poster.jpg');
    assert.deepEqual(ticket.seats, [1, 2]);
});

test('marks a standalone unpaid seat paid and records its amount and time', async () => {
    paymentRows = [{ isPaid: 0, screeningId: 5 }];
    assert.deepEqual(await model.markPaid('seat', '9', 1250), { totalAmountCents: 1250 });
    const update = calls.find((call) => call.sql?.startsWith('UPDATE reservations SET isPaid'));
    assert.deepEqual(update.params, [1250, '9']);
    assert.ok(update.sql.includes('in_person_paid_at = UTC_TIMESTAMP()'));
    assert.ok(calls.includes('commit'));
});

test('rejects stale totals, non-unpaid bookings and inconsistent seats without updates', async () => {
    for (const status of ['pending_payment', 'paid', 'cancelled', 'expired']) {
        calls = []; paymentRows = [{ status, screeningId: 5 }];
        await assert.rejects(model.markPaid('booking', 'booking-id', 2500), { code: 'RESERVATION_CONFLICT' });
        assert.ok(calls.includes('rollback'));
        assert.equal(calls.some((call) => call.sql?.startsWith('UPDATE ')), false);
    }
    paymentRows = [{ status: 'unpaid', screeningId: 5 }];
    for (const seats of [[], [{ id: 1, isPaid: 1 }]]) {
        calls = []; paymentSeats = seats;
        await assert.rejects(model.markPaid('booking', 'booking-id', 2500), { code: 'RESERVATION_CONFLICT' });
        assert.equal(calls.some((call) => call.sql?.startsWith('UPDATE ')), false);
    }
    calls = []; paymentSeats = [{ id: 1, isPaid: 0 }];
    await assert.rejects(model.markPaid('booking', 'booking-id', 2500), { code: 'RESERVATION_CONFLICT' });
    assert.equal(calls.some((call) => call.sql?.startsWith('UPDATE ')), false);
    calls = []; paymentRows = [{ isPaid: 1, screeningId: 5 }];
    await assert.rejects(model.markPaid('seat', '9', 1250), { code: 'RESERVATION_CONFLICT' });
    assert.equal(calls.some((call) => call.sql?.startsWith('UPDATE ')), false);
});

test('handles missing reservations, invalid prices and update failures', async () => {
    paymentRows = [];
    assert.equal(await model.markPaid('booking', 'missing', 2500), null);
    assert.ok(calls.includes('commit'));
    calls = []; paymentRows = [{ status: 'unpaid', screeningId: 5 }]; paymentPrice = null;
    await assert.rejects(model.markPaid('booking', 'booking-id', 2500), { code: 'INVALID_PRICE' });
    assert.ok(calls.includes('rollback'));
    calls = []; paymentPrice = '12.50'; failPaymentUpdate = true;
    await assert.rejects(model.markPaid('booking', 'booking-id', 2500), { message: 'update failed' });
    assert.ok(calls.includes('rollback'));
    assert.ok(calls.includes('release'));
    assert.equal(calls.includes('commit'), false);
});

test('groups seats by booking while preserving standalone reservations', async () => {
    listRows = [
        { id: 'abc', kind: 'booking', status: 'paid', seatNumber: 1 },
        { id: 'abc', kind: 'booking', status: 'paid', seatNumber: 2 },
        { id: '4', kind: 'seat', status: 'unpaid', seatNumber: 5 },
        { id: 'expired', kind: 'booking', status: 'expired', seatNumber: null },
    ];
    assert.deepEqual(await model.list(), [
        { id: 'abc', kind: 'booking', status: 'paid', seats: [1, 2], childSeatIds: [] },
        { id: '4', kind: 'seat', status: 'unpaid', seats: [5], childSeatIds: [] },
        { id: 'expired', kind: 'booking', status: 'expired', seats: [], childSeatIds: [] },
    ]);
    assert.ok(calls[0].sql.includes('COALESCE(b.customer_name, u.username) AS customerName'));
    assert.ok(calls[0].sql.includes('u.username, u.phone'));
});

test('searches registered customers by username and returns it as name', async () => {
    listRows = [{ id: 2, name: 'customer', email: 'customer@example.com', phone: null }];
    assert.deepEqual(await model.searchUsers('customer'), listRows);
    assert.ok(calls[0].sql.includes('username AS name'));
    assert.ok(calls[0].sql.includes('LOCATE(?, username)'));
    assert.ok(calls[0].sql.includes('ORDER BY username, id'));
    assert.deepEqual(calls[0].params, ['customer', 'customer']);
});

test('orders bookings and standalone reservations by creation time, newest first', async () => {
    listRows = [
        { id: 'new', kind: 'booking', createdAt: '2026-11-26 12:00:00', seatNumber: 1 },
        { id: 'old', kind: 'seat', createdAt: '2026-11-25 12:00:00', seatNumber: 2 },
    ];
    const result = await model.list();
    assert.deepEqual(result.map((item) => item.id), ['new', 'old']);
    assert.match(calls[0].sql, /b\.created_at AS createdAt/);
    assert.match(calls[0].sql, /u\.email, s\.id, r\.created_at/);
    assert.match(calls[0].sql, /ORDER BY createdAt DESC, kind, id, seatNumber/);
});
