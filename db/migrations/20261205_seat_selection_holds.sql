USE riocinemadb;

CREATE TABLE IF NOT EXISTS `seat_selection_sessions` (
  `id` CHAR(36) PRIMARY KEY,
  `token_hash` CHAR(64) NOT NULL UNIQUE,
  `movie_id` INT NOT NULL,
  `screening_id` INT NULL,
  `expires_at` DATETIME NOT NULL,
  `state` ENUM('open','consumed','cancelled') NOT NULL DEFAULT 'open',
  CONSTRAINT `fk_selection_movie` FOREIGN KEY (`movie_id`)
    REFERENCES `movies`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_selection_screening` FOREIGN KEY (`screening_id`)
    REFERENCES `screenings`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `seat_selection_holds` (
  `session_id` CHAR(36) NOT NULL,
  `screening_id` INT NOT NULL,
  `seatNumber` INT NOT NULL,
  PRIMARY KEY (`screening_id`, `seatNumber`),
  INDEX `idx_selection_session` (`session_id`),
  CONSTRAINT `fk_selection_hold_session` FOREIGN KEY (`session_id`)
    REFERENCES `seat_selection_sessions`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_selection_hold_screening` FOREIGN KEY (`screening_id`)
    REFERENCES `screenings`(`id`) ON DELETE CASCADE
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
SELECT screening_id, seatNumber FROM employee_seat_blocks
UNION
SELECT h.screening_id, h.seatNumber
FROM seat_selection_holds h
JOIN seat_selection_sessions sh ON sh.id = h.session_id
WHERE sh.state = 'open' AND sh.expires_at > UTC_TIMESTAMP();

GRANT SELECT, INSERT, UPDATE, DELETE ON riocinemadb.seat_selection_sessions TO 'role_auth';
GRANT SELECT, INSERT, DELETE ON riocinemadb.seat_selection_holds TO 'role_auth';
