USE riocinemadb;

ALTER TABLE private_screening_requests
  MODIFY status ENUM('pending','approved','denied','confirmed','cancelled') NOT NULL DEFAULT 'pending';

UPDATE private_screening_requests SET status = 'confirmed' WHERE status = 'approved';
UPDATE private_screening_requests SET status = 'cancelled' WHERE status = 'denied';

ALTER TABLE private_screening_requests
  MODIFY status ENUM('pending','confirmed','cancelled') NOT NULL DEFAULT 'pending';
