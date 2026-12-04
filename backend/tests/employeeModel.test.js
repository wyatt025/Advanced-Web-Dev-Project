const { test } = require('node:test');
const assert = require('node:assert/strict');

const calls = [];
const executed = [];
let reservationRows = [];
const employeePool = {
    execute: async (sql, params) => {
        executed.push([sql, params]);
        return [[{ id: 7, username: 'customer' }]];
    },
};
const databasePath = require.resolve('../config/database');
require.cache[databasePath] = {
    id: databasePath, filename: databasePath, loaded: true,
    exports: { employee: employeePool },
};

const adminReservationModelPath = require.resolve('../models/admin/adminReservationsModel');
require.cache[adminReservationModelPath] = {
    id: adminReservationModelPath, filename: adminReservationModelPath, loaded: true,
    exports: {
        list: async (pool) => { calls.push(['list', pool]); return reservationRows; },
        searchUsers: async (query, pool) => { calls.push(['searchUsers', query, pool]); return []; },
        create: async (input, pool) => { calls.push(['create', input, pool]); return { id: 'booking' }; },
        markPaid: async (kind, id, amount, pool) => { calls.push(['markPaid', kind, id, amount, pool]); return {}; },
    },
};

const employeeModel = require('../models/employee/employeeModel');

test('employee reservation operations use the employee database pool', async () => {
    reservationRows = [];
    calls.length = 0;
    await employeeModel.listReservations();
    await employeeModel.searchUsers('customer');
    await employeeModel.createReservation({ screeningId: 4 });
    await employeeModel.markPaid('booking', 'booking-id', 1200);
    await employeeModel.searchTickets('ticket');

    assert.deepEqual(calls, [
        ['list', employeePool],
        ['searchUsers', 'customer', employeePool],
        ['create', { screeningId: 4 }, employeePool],
        ['markPaid', 'booking', 'booking-id', 1200, employeePool],
        ['list', employeePool],
    ]);

    const user = await employeeModel.getUserInfo(7);
    assert.deepEqual(user, { id: 7, username: 'customer' });
    assert.match(executed[0][0], /FROM users/);
    assert.deepEqual(executed[0][1], [7]);
});

test('employee lists include only paid ticket records and only registered users', async () => {
    reservationRows = [
        { id: 'paid', status: 'paid' },
        { id: 'unpaid', status: 'unpaid' },
    ];
    assert.deepEqual(await employeeModel.listTickets(), [{ id: 'paid', status: 'paid' }]);
    reservationRows = [];

    const users = await employeeModel.listUsers();
    assert.deepEqual(users, [{ id: 7, username: 'customer' }]);
    assert.match(executed[executed.length - 1][0], /WHERE role = 'user'/);
});
