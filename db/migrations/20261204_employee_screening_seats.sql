USE riocinemadb;

CREATE TABLE IF NOT EXISTS `employee_seat_blocks` (
  `screening_id` INT NOT NULL,
  `seatNumber` INT NOT NULL,
  `created_by` INT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`screening_id`, `seatNumber`),
  CONSTRAINT `fk_employee_seat_block_screening` FOREIGN KEY (`screening_id`)
    REFERENCES `screenings`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT `fk_employee_seat_block_user` FOREIGN KEY (`created_by`)
    REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION
) ENGINE=InnoDB;

CREATE OR REPLACE VIEW `v_taken_seats` AS
SELECT r.screening_id, r.seatNumber
FROM reservations r
LEFT JOIN ticket_bookings b ON b.id = r.booking_id
LEFT JOIN screenings s ON s.id = r.screening_id
WHERE r.booking_id IS NULL
   OR r.isPaid = TRUE
   OR (b.status = 'unpaid' AND (b.advance_reservation = FALSE OR s.date > DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 HOUR)))
   OR (b.status = 'pending_payment' AND b.hold_expires_at > UTC_TIMESTAMP())
UNION
SELECT screening_id, seatNumber
FROM employee_seat_blocks;

GRANT SELECT, INSERT, DELETE ON riocinemadb.employee_seat_blocks TO 'role_employee';
