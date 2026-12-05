USE riocinemadb;

CREATE TABLE IF NOT EXISTS `reservation_payment_attempts` (
  `id` CHAR(36) PRIMARY KEY,
  `booking_id` CHAR(36) NOT NULL,
  `request_json` JSON NOT NULL,
  `amount_cents` INT NOT NULL,
  `currency` CHAR(3) NOT NULL,
  `state` ENUM('creating','open','paid','cancelled') NOT NULL,
  `stripe_checkout_session_id` VARCHAR(255) NULL UNIQUE,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_reservation_attempt_booking` (`booking_id`, `created_at`),
  CONSTRAINT `fk_reservation_attempt_booking` FOREIGN KEY (`booking_id`)
    REFERENCES `ticket_bookings`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE OR REPLACE VIEW `v_taken_seats` AS
SELECT r.screening_id, r.seatNumber
FROM reservations r
LEFT JOIN ticket_bookings b ON b.id = r.booking_id
LEFT JOIN screenings s ON s.id = r.screening_id
WHERE r.booking_id IS NULL
   OR r.isPaid = TRUE
   OR (b.status = 'unpaid' AND (b.advance_reservation = FALSE OR s.date > DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 HOUR)))
   OR (b.status = 'pending_payment' AND (b.advance_reservation = TRUE OR b.hold_expires_at > UTC_TIMESTAMP()))
UNION
SELECT screening_id, seatNumber
FROM employee_seat_blocks;

GRANT SELECT, INSERT, UPDATE ON riocinemadb.reservation_payment_attempts TO 'role_auth';
