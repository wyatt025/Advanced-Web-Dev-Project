const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('fresh and migrated taken-seat views retain pending advance seats and employee blocks', () => {
    const root = path.join(__dirname, '..', '..', 'db');
    for (const file of ['init.sql', path.join('migrations', '20261205_reservation_payment_hold.sql')]) {
        const sql = fs.readFileSync(path.join(root, file), 'utf8');
        const view = sql.split('CREATE OR REPLACE VIEW `v_taken_seats` AS')[1].split(';')[0];
        assert.ok(view.includes("b.status = 'pending_payment' AND (b.advance_reservation = TRUE OR"));
        assert.ok(view.includes('FROM employee_seat_blocks'));
        assert.ok(view.includes("b.status = 'unpaid'"));
        assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS `reservation_payment_attempts`'));
        assert.ok(sql.includes("GRANT SELECT, INSERT, UPDATE ON riocinemadb.reservation_payment_attempts TO 'role_auth'"));
    }
});

test('fresh and migrated seat views include only active selection holds', () => {
    const root = path.join(__dirname, '..', '..', 'db');
    for (const file of ['init.sql', path.join('migrations', '20261205_seat_selection_holds.sql')]) {
        const sql = fs.readFileSync(path.join(root, file), 'utf8');
        const view = sql.split('CREATE OR REPLACE VIEW `v_taken_seats` AS')[1].split(';')[0];
        assert.ok(view.includes('FROM seat_selection_holds h'));
        assert.ok(view.includes("sh.state = 'open' AND sh.expires_at > UTC_TIMESTAMP()"));
        assert.ok(view.includes('FROM employee_seat_blocks'));
        assert.ok(view.includes("b.status = 'pending_payment' AND (b.advance_reservation = TRUE OR"));
        assert.ok(sql.includes('PRIMARY KEY (`screening_id`, `seatNumber`)'));
    }
});

test('fresh and migrated ticket checkout holds remain taken until reconciliation', () => {
    const root = path.join(__dirname, '..', '..', 'db');
    for (const file of ['init.sql', path.join('migrations', '20261206_ticket_checkout_recovery.sql')]) {
        const sql = fs.readFileSync(path.join(root, file), 'utf8');
        const view = sql.split('CREATE OR REPLACE VIEW `v_taken_seats` AS')[1].split(';')[0];
        assert.ok(view.includes('b.stripe_recovery_required = TRUE'));
        assert.ok(view.includes('FROM seat_selection_holds h'));
        assert.ok(sql.includes('stripe_recovery_required'));
    }
});
