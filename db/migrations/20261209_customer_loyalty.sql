USE riocinemadb;

CREATE TABLE customer_loyalty (
  user_id INT PRIMARY KEY,
  paid_tickets TINYINT UNSIGNED NOT NULL DEFAULT 0,
  pending_booking_id CHAR(36) NULL,
  CONSTRAINT fk_loyalty_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

ALTER TABLE ticket_bookings
  ADD COLUMN loyalty_tracked BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN loyalty_discount BOOLEAN NOT NULL DEFAULT FALSE;

GRANT SELECT, INSERT, UPDATE ON riocinemadb.customer_loyalty TO 'role_auth';
GRANT SELECT, INSERT, UPDATE ON riocinemadb.customer_loyalty TO 'role_employee';
GRANT SELECT ON riocinemadb.customer_loyalty TO 'role_registered';
GRANT SELECT (loyalty_tracked, loyalty_discount, stripe_recovery_required),
      INSERT (loyalty_tracked, loyalty_discount),
      UPDATE (loyalty_tracked, loyalty_discount)
  ON riocinemadb.ticket_bookings TO 'role_employee';
