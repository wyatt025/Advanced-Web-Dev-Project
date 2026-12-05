const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const calls = [];
let taken;
let affectedRows;
const connection = {
    async beginTransaction() { calls.push('begin'); },
    async commit() { calls.push('commit'); },
    async rollback() { calls.push('rollback'); },
    release() { calls.push('release'); },
    async execute(sql, params) {
        calls.push({ sql, params });
        if (sql.startsWith('SELECT GET_LOCK')) return [[{ acquired: 1 }]];
        if (sql.startsWith('SELECT RELEASE_LOCK')) return [[{ released: 1 }]];
        if (sql.includes('FROM screenings')) {
            return [[{ id: 8, seatCapacity: 20, accessibleSeatCount: 2 }]];
        }
        if (sql.includes('FROM v_taken_seats')) {
            return [taken ? [{ seatNumber: 14 }] : []];
        }
        if (sql.startsWith('DELETE FROM employee_seat_blocks')) return [{ affectedRows }];
        return [{ affectedRows: 1 }];
    },
};
const employeePool = {
    getConnection: async () => connection,
    execute: async () => [[]],
};
const databasePath = require.resolve('../config/database');
require.cache[databasePath] = {
    id: databasePath, filename: databasePath, loaded: true,
    exports: { employee: employeePool },
};
const employeeModel = require('../models/employee/employeeModel');

beforeEach(() => {
    calls.length = 0;
    taken = false;
    affectedRows = 1;
});

test('employee seat blocks are saved under a locked screening and attributed to the employee', async () => {
    assert.deepEqual(await employeeModel.blockSeat(8, 14, 3), {
        screeningId: 8, seatNumber: 14, taken: true,
    });
    const lock = calls.find((call) => call.sql?.includes('FROM screenings'));
    const advisoryLock = calls.find((call) => call.sql?.startsWith('SELECT GET_LOCK'));
    const insert = calls.find((call) => call.sql?.startsWith('INSERT INTO employee_seat_blocks'));
    assert.ok(lock.sql);
    assert.deepEqual(advisoryLock.params, ['riocinemadb:screening:8']);
    assert.deepEqual(insert.params, [8, 14, 3]);
    assert.ok(calls.includes('commit'));
    assert.ok(calls.includes('release'));
});

test('employees can block a wheelchair space', async () => {
    assert.deepEqual(await employeeModel.blockSeat(8, 20, 3), {
        screeningId: 8, seatNumber: 20, taken: true,
    });
    assert.ok(calls.some((call) => call.sql?.startsWith('INSERT INTO employee_seat_blocks') && call.params[1] === 20));
});

test('employees cannot block an already-taken or non-bookable seat', async () => {
    taken = true;
    await assert.rejects(employeeModel.blockSeat(8, 14, 3), { code: 'RESERVATION_CONFLICT' });
    assert.equal(calls.some((call) => call.sql?.startsWith('INSERT INTO employee_seat_blocks')), false);
    assert.ok(calls.includes('rollback'));

    calls.length = 0;
    await assert.rejects(employeeModel.blockSeat(8, 13, 3), { code: 'INVALID_SEATS' });
    assert.equal(calls.some((call) => call.sql?.includes('FROM v_taken_seats')), false);
});

test('confirms a set of seat changes atomically and rolls the set back on a conflict', async () => {
    const result = await employeeModel.updateSeats(8, [
        { seatNumber: 14, action: 'open' },
        { seatNumber: 15, action: 'block' },
    ], 3);
    assert.deepEqual(result, {
        screeningId: 8,
        changes: [
            { seatNumber: 14, action: 'open' },
            { seatNumber: 15, action: 'block' },
        ],
    });
    assert.ok(calls.some((call) => call.sql?.startsWith('DELETE FROM employee_seat_blocks')));
    assert.ok(calls.some((call) => call.sql?.startsWith('INSERT INTO employee_seat_blocks')));
    assert.ok(calls.includes('commit'));

    calls.length = 0;
    taken = true;
    await assert.rejects(employeeModel.updateSeats(8, [
        { seatNumber: 15, action: 'block' },
        { seatNumber: 14, action: 'block' },
    ], 3), { code: 'RESERVATION_CONFLICT' });
    assert.equal(calls.some((call) => call.sql?.startsWith('INSERT INTO employee_seat_blocks')), true);
    assert.ok(calls.includes('rollback'));
    assert.equal(calls.includes('commit'), false);
});

test('reopening a seat only removes a staff block', async () => {
    assert.equal(await employeeModel.openSeat(8, 14), true);
    assert.ok(calls.some((call) => call.sql?.startsWith('DELETE FROM employee_seat_blocks')));
    assert.ok(calls.includes('commit'));

    calls.length = 0;
    affectedRows = 0;
    assert.equal(await employeeModel.openSeat(8, 14), false);
});
