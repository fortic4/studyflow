-- Database and user initialization script for local development
-- Run this in MariaDB as root user

CREATE DATABASE IF NOT EXISTS `studyflow_db`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

CREATE USER IF NOT EXISTS 'studyflow_user'@'localhost' IDENTIFIED BY 'your_local_password';

GRANT ALL PRIVILEGES ON `studyflow_db`.* TO 'studyflow_user'@'localhost';

FLUSH PRIVILEGES;

SELECT 'Database studyflow_db and user studyflow_user created successfully' AS status;
