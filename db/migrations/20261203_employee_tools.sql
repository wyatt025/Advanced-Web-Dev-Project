USE riocinemadb;

GRANT SELECT (id, screening_id, user_id, email, customer_name, customer_phone,
  advance_reservation, reserved_seats, total_amount_cents, status, hold_expires_at,
  created_at, paid_at, in_person_paid_at)
  ON riocinemadb.ticket_bookings TO 'role_employee';
GRANT INSERT (id, screening_id, user_id, email, customer_name, customer_phone,
  status, hold_expires_at, advance_reservation, reserved_seats)
  ON riocinemadb.ticket_bookings TO 'role_employee';
GRANT UPDATE (status, total_amount_cents, paid_at, in_person_paid_at)
  ON riocinemadb.ticket_bookings TO 'role_employee';
