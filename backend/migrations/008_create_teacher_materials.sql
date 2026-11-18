-- Migration: 008_create_teacher_materials.sql
-- Description: Authentic teacher materials storage (lectures, presentations, guidelines, syllabi)
-- Connected with JetIQ API and MariaDB for StudyFlow VNTU

CREATE TABLE IF NOT EXISTS `teacher_materials` (
  `id` VARCHAR(64) PRIMARY KEY,
  `discipline_id` VARCHAR(64) NOT NULL,
  `discipline_title` VARCHAR(255) NOT NULL,
  `title` VARCHAR(255) NOT NULL,
  `type` ENUM('lecture', 'presentation', 'guideline', 'syllabus') NOT NULL DEFAULT 'lecture',
  `type_label` VARCHAR(100) NOT NULL DEFAULT 'Конспект лекції',
  `teacher` VARCHAR(150) NOT NULL,
  `semester` VARCHAR(100) NOT NULL,
  `topic` VARCHAR(255) NOT NULL,
  `pages_or_slides` VARCHAR(100) NOT NULL DEFAULT '12 стор.',
  `source_url` VARCHAR(500) NULL,
  `summary` TEXT NOT NULL,
  `content` LONGTEXT NOT NULL,
  `key_points_json` JSON NOT NULL,
  `imported_via` ENUM('jetiq_api', 'manual', 'seed') NOT NULL DEFAULT 'seed',
  `jetiq_card_id` INT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX `idx_tm_disc` (`discipline_id`),
  INDEX `idx_tm_type` (`type`),
  INDEX `idx_tm_teacher` (`teacher`),
  INDEX `idx_tm_imported` (`imported_via`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
