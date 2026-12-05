const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('fresh and migrated taken-seat views retain pending advance seats and employee blocks', () => {
    const root = path.join(__dirname, '..', '..', 'db');
    for (const file of ['init.sql', path.join('migrations', '20261205_reservation_payment_hold.sql')]) {
        const sql = fs.readFileSync(path.join(root, file), 'utf8');
        const view = sql.split('CREATE OR REPLACE VIEW `v_taken_seats` AS')[1].split(';')[0];
        assert.ok(view.includes("b.status = 'pending_payment' AND (b.advance_reservation = TRUE OR b.hold_expires_at > UTC_TIMESTAMP())"));
        assert.ok(view.includes('FROM employee_seat_blocks'));
        assert.ok(view.includes("b.status = 'unpaid'"));
        assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS `reservation_payment_attempts`'));
        assert.ok(sql.includes("GRANT SELECT, INSERT, UPDATE ON riocinemadb.reservation_payment_attempts TO 'role_auth'"));
    }
});
