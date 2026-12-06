CREATE DATABASE IF NOT EXISTS riocinemadb
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE riocinemadb;

-- ============================================================
-- TABLES
-- ============================================================

-- id, username, optional contact details, password, role, created_at
CREATE TABLE IF NOT EXISTS `users` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `username` VARCHAR(255) NOT NULL UNIQUE,
  `name` VARCHAR(255) NULL,
  `password` VARCHAR(255) NOT NULL,              -- store a hash (argon2/bcrypt), never plaintext
  `email` VARCHAR(255) NULL UNIQUE,
  `phone` VARCHAR(50),
  `role` ENUM('user','employee','admin') NOT NULL DEFAULT 'user',
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- id, name, isOpen, address, phone
CREATE TABLE IF NOT EXISTS `cinemas` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `name` VARCHAR(255) NOT NULL UNIQUE,
  `isOpen` BOOL NOT NULL,
  `address` VARCHAR(255),
  `phone` VARCHAR(50)
) ENGINE=InnoDB;

-- id, name, cinema_id, isOpen, maxSeats (total), accessibleSeats (included in total)
CREATE TABLE IF NOT EXISTS `auditoriums` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `name` VARCHAR(255),
  `cinema_id` INT NOT NULL,
  `isOpen` BOOL NOT NULL,
  `maxSeats` INT NOT NULL,
  `accessibleSeats` INT NOT NULL DEFAULT 10,
  CONSTRAINT `chk_aud_seats` CHECK (`maxSeats` > 0),
  CONSTRAINT `fk_aud_cinema` FOREIGN KEY (`cinema_id`)
    REFERENCES `cinemas`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION
) ENGINE=InnoDB;

-- id, price, imdb_id, title, release_year, rated, released_date, runtime_minutes, genre, director, writer, actors, plot, languages, poster_url, rating_imdb, rating_rotten_tomatoes, rating_metacritic
CREATE TABLE IF NOT EXISTS `movies` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `price` DECIMAL(8,2),
  `imdb_id` VARCHAR(20) UNIQUE,
  `title` VARCHAR(255) NOT NULL,
  `release_year` INT,
  `rated` VARCHAR(20),
  `released_date` DATE,
  `runtime_minutes` INT,
  `coming_soon` BOOL NOT NULL DEFAULT FALSE,
  `is_new_movie` BOOL NOT NULL DEFAULT FALSE,
  `genre` VARCHAR(255),
  `director` VARCHAR(255),
  `writer` TEXT,
  `actors` TEXT,
  `plot` TEXT,
  `languages` VARCHAR(255),
  `poster_url` TEXT,
  `rating_imdb` VARCHAR(20),
  `rating_rotten_tomatoes` VARCHAR(20),
  `rating_metacritic` VARCHAR(20)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `private_screening_requests` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `movie_id` INT NOT NULL,
  `movie_title` VARCHAR(255) NOT NULL,
  `cinema_id` INT NOT NULL,
  `cinema_name` VARCHAR(255) NOT NULL,
  `requested_at` DATETIME NOT NULL,
  `company_name` VARCHAR(255) NOT NULL,
  `company_id` VARCHAR(100) NOT NULL,
  `phone` VARCHAR(50) NOT NULL,
  `email` VARCHAR(254) NOT NULL,
  `status` ENUM('pending','confirmed','cancelled') NOT NULL DEFAULT 'pending',
  `created_at` DATETIME NOT NULL DEFAULT (UTC_TIMESTAMP()),
  INDEX `idx_private_requests_created` (`created_at`, `id`)
) ENGINE=InnoDB;

-- id, movie_id, auditorium_id, date
CREATE TABLE IF NOT EXISTS `screenings` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `movie_id` INT NOT NULL,
  `auditorium_id` INT NOT NULL,
  `date` DATETIME NOT NULL,
  CONSTRAINT `fk_scr_movie` FOREIGN KEY (`movie_id`)
    REFERENCES `movies`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT `fk_scr_aud` FOREIGN KEY (`auditorium_id`)
    REFERENCES `auditoriums`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION
) ENGINE=InnoDB;

-- A checkout booking groups its seat reservations and owns the temporary hold.
CREATE TABLE IF NOT EXISTS `ticket_bookings` (
  `id` CHAR(36) PRIMARY KEY,
  `screening_id` INT NOT NULL,
  `user_id` INT NULL,
  `email` VARCHAR(254) NOT NULL,
  `customer_name` VARCHAR(255) NULL,
  `customer_phone` VARCHAR(50) NULL,
  `advance_reservation` BOOLEAN NOT NULL DEFAULT FALSE,
  `reserved_seats` JSON NULL,
  `loyalty_tracked` BOOLEAN NOT NULL DEFAULT FALSE,
  `loyalty_discount` BOOLEAN NOT NULL DEFAULT FALSE,
  `loyalty_per_ticket` BOOLEAN NOT NULL DEFAULT FALSE,
  `total_amount_cents` INT NULL,
  `status` ENUM('pending_payment','paid','expired','cancelled','unpaid') NOT NULL,
  `hold_expires_at` DATETIME NOT NULL,
  `stripe_recovery_required` BOOLEAN NOT NULL DEFAULT FALSE,
  `stripe_checkout_session_id` VARCHAR(255) NULL UNIQUE,
  `stripe_payment_intent_id` VARCHAR(255) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `paid_at` DATETIME NULL,
  `in_person_paid_at` DATETIME NULL,
  INDEX `idx_booking_screening_expiry` (`screening_id`, `status`, `hold_expires_at`),
  CONSTRAINT `fk_ticket_booking_screening` FOREIGN KEY (`screening_id`)
    REFERENCES `screenings`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT `fk_ticket_booking_user` FOREIGN KEY (`user_id`)
    REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `customer_loyalty` (
  `user_id` INT PRIMARY KEY,
  `paid_tickets` TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `pending_booking_id` CHAR(36) NULL,
  CONSTRAINT `fk_loyalty_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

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

CREATE TABLE IF NOT EXISTS `stripe_webhook_events` (
  `event_id` VARCHAR(255) PRIMARY KEY,
  `event_type` VARCHAR(100) NOT NULL,
  `received_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;


-- id, seatNumber, auditorium_id, user_id, screening_id, isPaid, created_at
CREATE TABLE IF NOT EXISTS `reservations` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `seatNumber` INT,
  `auditorium_id` INT NOT NULL,
  `user_id` INT,
  `screening_id` INT NOT NULL,
  `isPaid` BOOL NOT NULL DEFAULT FALSE,
  `is_child_ticket` BOOLEAN NOT NULL DEFAULT FALSE,
  `booking_id` CHAR(36) NULL,
  `in_person_amount_cents` INT NULL,
  `in_person_paid_at` DATETIME NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY `uq_seat_per_screening` (`screening_id`, `seatNumber`),
  KEY `idx_reservation_booking` (`booking_id`),
  CONSTRAINT `fk_res_aud` FOREIGN KEY (`auditorium_id`)
    REFERENCES `auditoriums`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT `fk_res_user` FOREIGN KEY (`user_id`)
    REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT `fk_res_scr` FOREIGN KEY (`screening_id`)
    REFERENCES `screenings`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT `fk_res_booking` FOREIGN KEY (`booking_id`)
    REFERENCES `ticket_bookings`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION
) ENGINE=InnoDB;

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

-- ============================================================
-- VIEWS (public-facing, no user data exposed)
-- ============================================================
CREATE OR REPLACE VIEW `v_public_screenings` AS
SELECT s.id AS screening_id, s.date,
       m.id AS movie_id, m.title, m.price, m.genre, m.runtime_minutes,
       m.rated, m.plot, m.poster_url, m.languages,
       a.id AS auditorium_id, a.name AS auditorium, a.maxSeats,
       c.id AS cinema_id, c.name AS cinema, c.address, c.phone
FROM screenings s
JOIN movies m      ON m.id = s.movie_id
JOIN auditoriums a ON a.id = s.auditorium_id AND a.isOpen
JOIN cinemas c     ON c.id = a.cinema_id     AND c.isOpen;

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
SELECT screening_id, seatNumber
FROM employee_seat_blocks
UNION
SELECT h.screening_id, h.seatNumber
FROM seat_selection_holds h
JOIN seat_selection_sessions sh ON sh.id = h.session_id
WHERE sh.state = 'open' AND sh.expires_at > UTC_TIMESTAMP();

-- ============================================================
-- ROLES 
-- ============================================================
CREATE ROLE IF NOT EXISTS 'role_public', 'role_registered',
                          'role_employee', 'role_admin', 'role_auth';

-- Public: browse only
GRANT SELECT ON riocinemadb.v_public_screenings TO 'role_public';
GRANT SELECT ON riocinemadb.v_taken_seats       TO 'role_public';
GRANT SELECT ON riocinemadb.cinemas             TO 'role_public';
GRANT SELECT ON riocinemadb.auditoriums         TO 'role_public';
GRANT SELECT ON riocinemadb.movies              TO 'role_public';
GRANT SELECT ON riocinemadb.screenings          TO 'role_public';
GRANT INSERT (movie_id, movie_title, cinema_id, cinema_name, requested_at, company_name, company_id, phone, email)
  ON riocinemadb.private_screening_requests TO 'role_public';

-- Registered: all public access plus the account's own identifier (enforced by the API query).
GRANT 'role_public' TO 'role_registered';
GRANT SELECT (id, username, email) ON riocinemadb.users TO 'role_registered';
GRANT SELECT (id, screening_id, user_id, total_amount_cents, status, paid_at)
  ON riocinemadb.ticket_bookings TO 'role_registered';
GRANT SELECT (booking_id, seatNumber, isPaid) ON riocinemadb.reservations TO 'role_registered';
GRANT SELECT ON riocinemadb.customer_loyalty TO 'role_registered';
-- GRANT EXECUTE ON PROCEDURE riocinemadb.sp_get_my_profile        TO 'role_registered';
-- GRANT EXECUTE ON PROCEDURE riocinemadb.sp_update_my_name    TO 'role_registered';
-- GRANT EXECUTE ON PROCEDURE riocinemadb.sp_get_my_reservations   TO 'role_registered';
-- GRANT EXECUTE ON PROCEDURE riocinemadb.sp_create_my_reservation TO 'role_registered';
-- GRANT EXECUTE ON PROCEDURE riocinemadb.sp_cancel_my_reservation TO 'role_registered';

-- Employee: registered + manage reservations, see basic user info (no passwords)
GRANT 'role_registered' TO 'role_employee';
GRANT SELECT, INSERT, UPDATE, DELETE ON riocinemadb.reservations TO 'role_employee';
GRANT SELECT (id, username, name, email, phone, role, created_at) ON riocinemadb.users TO 'role_employee';
GRANT SELECT (id, screening_id, user_id, email, customer_name, customer_phone,
  advance_reservation, reserved_seats, loyalty_tracked, loyalty_discount, loyalty_per_ticket, stripe_recovery_required, total_amount_cents, status, hold_expires_at,
  created_at, paid_at, in_person_paid_at)
  ON riocinemadb.ticket_bookings TO 'role_employee';
GRANT INSERT (id, screening_id, user_id, email, customer_name, customer_phone,
  status, hold_expires_at, advance_reservation, reserved_seats, loyalty_tracked, loyalty_discount, loyalty_per_ticket)
  ON riocinemadb.ticket_bookings TO 'role_employee';
GRANT UPDATE (status, total_amount_cents, paid_at, in_person_paid_at, loyalty_tracked, loyalty_discount, loyalty_per_ticket)
  ON riocinemadb.ticket_bookings TO 'role_employee';
GRANT SELECT, INSERT, UPDATE ON riocinemadb.customer_loyalty TO 'role_employee';
GRANT SELECT, INSERT, DELETE ON riocinemadb.employee_seat_blocks TO 'role_employee';

-- Admin: employee + manage movies/screenings/cinemas/auditoriums
GRANT 'role_employee' TO 'role_admin';
GRANT INSERT, UPDATE, DELETE ON riocinemadb.movies      TO 'role_admin';
GRANT INSERT, UPDATE, DELETE ON riocinemadb.screenings  TO 'role_admin';
GRANT INSERT, UPDATE, DELETE ON riocinemadb.cinemas     TO 'role_admin';
GRANT INSERT, UPDATE, DELETE ON riocinemadb.auditoriums TO 'role_admin';
GRANT SELECT, UPDATE (status) ON riocinemadb.private_screening_requests TO 'role_admin';
GRANT SELECT, INSERT, DELETE ON riocinemadb.ticket_bookings TO 'role_admin';
GRANT UPDATE (status, total_amount_cents, paid_at, in_person_paid_at) ON riocinemadb.ticket_bookings TO 'role_admin';
GRANT SELECT (id, username, email, phone, role, created_at),
  INSERT (username, email, phone, role, password),
  UPDATE (username, email, phone), DELETE ON riocinemadb.users TO 'role_admin';

-- Auth: password lookup, registration, and ticket payment processing.
GRANT 'role_public' TO 'role_auth';
GRANT UPDATE ON riocinemadb.screenings TO 'role_auth';
GRANT SELECT (id, username, password, role, email) ON riocinemadb.users TO 'role_auth';
GRANT INSERT (username, name, password, email, phone, role) ON riocinemadb.users TO 'role_auth';
GRANT UPDATE (password, phone, email, name) ON riocinemadb.users TO 'role_auth';
GRANT SELECT (id, auditorium_id, screening_id, seatNumber, isPaid, is_child_ticket, booking_id)
  ON riocinemadb.reservations TO 'role_auth';
GRANT INSERT (seatNumber, auditorium_id, user_id, screening_id, isPaid, is_child_ticket, booking_id)
  ON riocinemadb.reservations TO 'role_auth';
GRANT UPDATE (isPaid, is_child_ticket) ON riocinemadb.reservations TO 'role_auth';
GRANT DELETE ON riocinemadb.reservations TO 'role_auth';
GRANT SELECT, INSERT, UPDATE ON riocinemadb.ticket_bookings TO 'role_auth';
GRANT SELECT, INSERT, UPDATE ON riocinemadb.customer_loyalty TO 'role_auth';
GRANT SELECT, INSERT, UPDATE ON riocinemadb.reservation_payment_attempts TO 'role_auth';
GRANT SELECT, INSERT, UPDATE, DELETE ON riocinemadb.seat_selection_sessions TO 'role_auth';
GRANT SELECT, INSERT, DELETE ON riocinemadb.seat_selection_holds TO 'role_auth';
GRANT SELECT, INSERT ON riocinemadb.stripe_webhook_events TO 'role_auth';

-- ============================================================
-- ACCOUNTS (change passwords; restrict '%' to your app server's host)
-- ============================================================
CREATE USER IF NOT EXISTS 'app_public'@'%' IDENTIFIED BY '${APP_PUBLIC_PASS}';
CREATE USER IF NOT EXISTS 'app_registered'@'%' IDENTIFIED BY '${APP_REGISTERED_PASS}';
CREATE USER IF NOT EXISTS 'app_employee'@'%' IDENTIFIED BY '${APP_EMPLOYEE_PASS}';
CREATE USER IF NOT EXISTS 'app_admin'@'%' IDENTIFIED BY '${APP_ADMIN_PASS}';
CREATE USER IF NOT EXISTS 'app_auth'@'%' IDENTIFIED BY '${APP_AUTH_PASS}';

GRANT 'role_public'     TO 'app_public'@'%';
GRANT 'role_registered' TO 'app_registered'@'%';
GRANT 'role_employee'   TO 'app_employee'@'%';
GRANT 'role_admin'      TO 'app_admin'@'%';
GRANT 'role_auth'       TO 'app_auth'@'%';

SET DEFAULT ROLE ALL TO
  'app_public'@'%', 'app_registered'@'%', 'app_employee'@'%',
  'app_admin'@'%', 'app_auth'@'%';

FLUSH PRIVILEGES;