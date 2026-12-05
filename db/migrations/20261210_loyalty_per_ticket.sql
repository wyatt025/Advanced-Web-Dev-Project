USE riocinemadb;

ALTER TABLE ticket_bookings
  ADD COLUMN loyalty_per_ticket BOOLEAN NOT NULL DEFAULT FALSE;

GRANT SELECT (loyalty_per_ticket), INSERT (loyalty_per_ticket), UPDATE (loyalty_per_ticket)
  ON riocinemadb.ticket_bookings TO 'role_employee';
