USE riocinemadb;

ALTER TABLE ticket_bookings
  ADD COLUMN stripe_recovery_required BOOLEAN NOT NULL DEFAULT FALSE;

CREATE OR REPLACE VIEW `v_taken_seats` AS
SELECT r.screening_id, r.seatNumber
FROM reservations r
LEFT JOIN ticket_bookings b ON b.id = r.booking_id
LEFT JOIN screenings s ON s.id = r.screening_id
WHERE r.booking_id IS NULL
   OR r.isPaid = TRUE
   OR (b.status = 'unpaid' AND (b.advance_reservation = FALSE OR s.date > DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 HOUR)))
   OR (b.status = 'pending_payment' AND (b.advance_reservation = TRUE OR b.stripe_recovery_required = TRUE OR b.hold_expires_at > UTC_TIMESTAMP()))
UNION
SELECT screening_id, seatNumber FROM employee_seat_blocks
UNION
SELECT h.screening_id, h.seatNumber
FROM seat_selection_holds h
JOIN seat_selection_sessions sh ON sh.id = h.session_id
WHERE sh.state = 'open' AND sh.expires_at > UTC_TIMESTAMP();
