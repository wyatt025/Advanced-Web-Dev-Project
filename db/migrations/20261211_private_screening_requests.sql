USE riocinemadb;

CREATE TABLE private_screening_requests (
  id INT AUTO_INCREMENT PRIMARY KEY,
  movie_id INT NOT NULL,
  movie_title VARCHAR(255) NOT NULL,
  cinema_id INT NOT NULL,
  cinema_name VARCHAR(255) NOT NULL,
  requested_at DATETIME NOT NULL,
  company_name VARCHAR(255) NOT NULL,
  company_id VARCHAR(100) NOT NULL,
  phone VARCHAR(50) NOT NULL,
  email VARCHAR(254) NOT NULL,
  status ENUM('pending','approved','denied') NOT NULL DEFAULT 'pending',
  created_at DATETIME NOT NULL DEFAULT (UTC_TIMESTAMP()),
  INDEX idx_private_requests_created (created_at, id)
) ENGINE=InnoDB;

GRANT INSERT (movie_id, movie_title, cinema_id, cinema_name, requested_at, company_name, company_id, phone, email)
  ON riocinemadb.private_screening_requests TO 'role_public';
GRANT SELECT, UPDATE (status) ON riocinemadb.private_screening_requests TO 'role_admin';
