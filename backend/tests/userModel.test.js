const { test } = require('node:test');
const assert = require('node:assert/strict');

const calls = [];
const registeredRows = {
    profile: [{ id: 17, username: 'moviegoer', email: 'moviegoer@example.com' }],
    tickets: [
        {
            id: 'booking-1',
            totalAmountCents: 2500,
            paidAt: '2026-11-30T12:00:00.000Z',
            movieTitle: 'Example Movie',
            movieRating: 'K-18',
            screeningDate: '2026-12-01T18:30:00.000Z',
            cinemaName: 'Rio Cinema',
            auditoriumName: 'Auditorium 1',
            seatCapacity: 18, accessibleSeatCount: 2,
            seatNumber: 1,
        },
        {
            id: 'booking-1',
            totalAmountCents: 2500,
            paidAt: '2026-11-30T12:00:00.000Z',
            movieTitle: 'Example Movie',
            movieRating: 'K-18',
            screeningDate: '2026-12-01T18:30:00.000Z',
            cinemaName: 'Rio Cinema',
            auditoriumName: 'Auditorium 1',
            seatCapacity: 18, accessibleSeatCount: 2,
            seatNumber: 2,
        },
    ],
};
const dbPath = require.resolve('../config/database');
require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: {
        registered: {
            async execute(sql, params) {
                calls.push({ sql, params });
                if (sql.includes('FROM customer_loyalty')) return [[{ paidTickets: 8 }]];
                return [sql.includes('FROM ticket_bookings')
                    ? registeredRows.tickets
                    : registeredRows.profile];
            },
        },
    },
};

const userModel = require('../models/user/registeredUserModel');

test("returns the account email and groups only that account's paid ticket seats", async () => {
    calls.length = 0;
    const profile = await userModel.getRegisteredProfile(17);

    assert.deepEqual(profile, {
        id: 17,
        username: 'moviegoer',
        email: 'moviegoer@example.com',
        loyalty: { paidTickets: 8, ticketsRemaining: 2, discountAvailable: false },
        tickets: [{
            id: 'booking-1',
            totalAmountCents: 2500,
            paidAt: '2026-11-30T12:00:00.000Z',
            movieTitle: 'Example Movie',
            movieRating: 'K-18',
            screeningDate: '2026-12-01T18:30:00.000Z',
            cinemaName: 'Rio Cinema',
            auditoriumName: 'Auditorium 1',
            seatCapacity: 18, accessibleSeatCount: 2,
            seatIds: [1, 2],
        }],
    });
    assert.deepEqual(calls.map((call) => call.params), [[17], [17], [17]]);
    assert.ok(calls[2].sql.includes('m.rated AS movieRating'));
    assert.match(calls[2].sql, /b\.user_id = \? AND b\.status = 'paid'/);
    assert.equal(calls[2].sql.includes('ticket_refund_requests'), false);
});

test('returns no profile when the authenticated account is missing', async () => {
    registeredRows.profile = [];
    calls.length = 0;

    assert.equal(await userModel.getRegisteredProfile(17), null);
    assert.equal(calls.length, 1);
});
