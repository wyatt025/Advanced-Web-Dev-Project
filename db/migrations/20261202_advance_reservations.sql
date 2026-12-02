USE riocinemadb;

ALTER TABLE ticket_bookings
  ADD COLUMN advance_reservation BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN reserved_seats JSON NULL;

CREATE OR REPLACE VIEW v_taken_seats AS
SELECT r.screening_id, r.seatNumber
FROM reservations r
LEFT JOIN ticket_bookings b ON b.id = r.booking_id
LEFT JOIN screenings s ON s.id = r.screening_id
WHERE r.booking_id IS NULL
   OR r.isPaid = TRUE
   OR (b.status = 'unpaid' AND (b.advance_reservation = FALSE OR s.date > DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 HOUR)))
   OR (b.status = 'pending_payment' AND b.hold_expires_at > UTC_TIMESTAMP());
