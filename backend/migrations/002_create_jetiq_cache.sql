-- Migration: 002_create_jetiq_cache.sql
-- Description: Create tables for caching JetIQ VNTU courses, labs, and materials

CREATE TABLE IF NOT EXISTS `courses` (
  `id` VARCHAR(64) PRIMARY KEY,
  `title` VARCHAR(255) NOT NULL,
  `teacher_name` VARCHAR(150),
  `semester` INT,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX `idx_courses_title` (`title`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `labs` (
  `id` VARCHAR(64) PRIMARY KEY,
  `course_id` VARCHAR(64) NOT NULL,
  `lab_number` INT NOT NULL,
  `theme` VARCHAR(255) NOT NULL,
  `goal` TEXT,
  `task_description` LONGTEXT,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX `idx_labs_course` (`course_id`),
  INDEX `idx_labs_number` (`course_id`, `lab_number`),
  CONSTRAINT `fk_labs_course` FOREIGN KEY (`course_id`) REFERENCES `courses` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `materials_cache` (
  `id` VARCHAR(64) PRIMARY KEY,
  `lab_id` VARCHAR(64) NOT NULL,
  `material_type` VARCHAR(50) DEFAULT 'guideline',
  `source_url` VARCHAR(500),
  `raw_content` LONGTEXT,
  `cached_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_materials_lab` (`lab_id`),
  CONSTRAINT `fk_materials_lab` FOREIGN KEY (`lab_id`) REFERENCES `labs` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
