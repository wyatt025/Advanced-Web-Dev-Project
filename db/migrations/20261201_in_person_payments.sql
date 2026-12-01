USE riocinemadb;

ALTER TABLE ticket_bookings
  ADD COLUMN in_person_paid_at DATETIME NULL;

ALTER TABLE reservations
  ADD COLUMN in_person_amount_cents INT NULL,
  ADD COLUMN in_person_paid_at DATETIME NULL;

GRANT UPDATE (total_amount_cents, paid_at, in_person_paid_at) ON riocinemadb.ticket_bookings TO 'role_admin';
