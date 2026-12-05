USE riocinemadb;

ALTER TABLE reservations
  ADD COLUMN is_child_ticket BOOLEAN NOT NULL DEFAULT FALSE;

GRANT SELECT (is_child_ticket), INSERT (is_child_ticket), UPDATE (is_child_ticket)
  ON riocinemadb.reservations TO 'role_auth';
