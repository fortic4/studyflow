-- Migration: 007_create_quiz_system_pivot.sql
-- Description: Schema for Quiz System Pivot (StudyFlow Quiz Pivot)
-- SPRINT 4: JetIQ auth, student subjects, shared quiz bank, XP game engine, badges

-- 1. Extend users table for JetIQ mapping
ALTER TABLE `users`
  ADD COLUMN IF NOT EXISTS `jetiq_user_id` VARCHAR(64) NULL AFTER `id`,
  ADD COLUMN IF NOT EXISTS `display_name` VARCHAR(160) NULL AFTER `jetiq_user_id`,
  ADD COLUMN IF NOT EXISTS `group_name` VARCHAR(32) NULL AFTER `display_name`;

-- Index on jetiq_user_id if not existing
-- (handled safely)

-- 2. Disciplines table
CREATE TABLE IF NOT EXISTS `disciplines` (
  `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  `jetiq_discipline_id` VARCHAR(64) NOT NULL UNIQUE,
  `title` VARCHAR(255) NOT NULL,
  `department` VARCHAR(255) NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_disc_jetiq` (`jetiq_discipline_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Student Disciplines & Scores Mapping
CREATE TABLE IF NOT EXISTS `user_disciplines` (
  `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  `user_id` VARCHAR(128) NOT NULL,
  `discipline_id` BIGINT UNSIGNED NOT NULL,
  `semester` VARCHAR(32) NOT NULL DEFAULT 'current',
  `jetiq_score` DECIMAL(5,2) NULL,
  `quiz_avg_score` DECIMAL(5,2) NULL,
  `score_source` ENUM('jetiq','quiz_avg') NOT NULL DEFAULT 'quiz_avg',
  `score_synced_at` DATETIME NULL,
  UNIQUE KEY `uk_user_disc_sem` (`user_id`, `discipline_id`, `semester`),
  INDEX `idx_ud_user` (`user_id`),
  INDEX `idx_ud_disc` (`discipline_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Shared Quiz Bank
CREATE TABLE IF NOT EXISTS `quizzes` (
  `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  `discipline_id` BIGINT UNSIGNED NOT NULL,
  `title` VARCHAR(255) NOT NULL,
  `kind` ENUM('quick','focus','teacher') NOT NULL DEFAULT 'quick',
  `source` ENUM('ai','teacher') NOT NULL DEFAULT 'ai',
  `status` ENUM('draft','approved','hidden','stale') NOT NULL DEFAULT 'approved',
  `scope` ENUM('shared','personal') NOT NULL DEFAULT 'shared',
  `owner_user_id` VARCHAR(128) NULL,
  `params_hash` CHAR(64) NOT NULL,
  `variant_no` INT NOT NULL DEFAULT 1,
  `content_version_hash` CHAR(64) NOT NULL DEFAULT '',
  `times_taken` INT NOT NULL DEFAULT 0,
  `avg_percent` DECIMAL(5,2) NULL,
  `rating_up` INT NOT NULL DEFAULT 0,
  `rating_down` INT NOT NULL DEFAULT 0,
  `last_used_at` DATETIME NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_q_disc_params` (`discipline_id`, `params_hash`, `variant_no`),
  INDEX `idx_q_scope` (`scope`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Quiz Questions
CREATE TABLE IF NOT EXISTS `quiz_bank_questions` (
  `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  `quiz_id` BIGINT UNSIGNED NOT NULL,
  `position` TINYINT NOT NULL DEFAULT 1,
  `type` ENUM('single','multiple','true_false') NOT NULL DEFAULT 'single',
  `question` TEXT NOT NULL,
  `options_json` JSON NOT NULL,
  `correct_json` JSON NOT NULL,
  `explanation` TEXT NOT NULL,
  `topic` VARCHAR(120) NULL,
  `source_quote` TEXT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_qbq_quiz` (`quiz_id`),
  INDEX `idx_qbq_topic` (`topic`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Quiz Generation Requests (Deduplication of parallel requests)
CREATE TABLE IF NOT EXISTS `quiz_generation_requests` (
  `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  `discipline_id` BIGINT UNSIGNED NOT NULL,
  `params_hash` CHAR(64) NOT NULL,
  `status` ENUM('queued','running','done','failed') NOT NULL DEFAULT 'queued',
  `requested_by` VARCHAR(128) NOT NULL,
  `quiz_id` BIGINT UNSIGNED NULL,
  `error` TEXT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `finished_at` DATETIME NULL,
  INDEX `idx_qgr_active` (`discipline_id`, `params_hash`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. User Game Progression (XP, Levels, Streaks)
CREATE TABLE IF NOT EXISTS `user_game` (
  `user_id` VARCHAR(128) PRIMARY KEY,
  `xp_total` INT NOT NULL DEFAULT 0,
  `level` SMALLINT NOT NULL DEFAULT 1,
  `streak_current` SMALLINT NOT NULL DEFAULT 0,
  `streak_best` SMALLINT NOT NULL DEFAULT 0,
  `last_active_date` DATE NULL,
  `quizzes_completed` INT NOT NULL DEFAULT 0,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. XP Transaction Log
CREATE TABLE IF NOT EXISTS `xp_events` (
  `id` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  `user_id` VARCHAR(128) NOT NULL,
  `kind` VARCHAR(32) NOT NULL,
  `xp` INT NOT NULL,
  `attempt_id` INT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_xpe_user_date` (`user_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. Badges Catalog & User Awards
CREATE TABLE IF NOT EXISTS `badges` (
  `code` VARCHAR(32) PRIMARY KEY,
  `title` VARCHAR(80) NOT NULL,
  `description` VARCHAR(255) NOT NULL,
  `icon` VARCHAR(16) NOT NULL DEFAULT '🏅'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `user_badges` (
  `user_id` VARCHAR(128) NOT NULL,
  `badge_code` VARCHAR(32) NOT NULL,
  `awarded_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`user_id`, `badge_code`),
  INDEX `idx_ub_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 10. Populate initial 10 badges
INSERT INTO `badges` (`code`, `title`, `description`, `icon`) VALUES
  ('first_step', 'Перший крок', 'Завершено перший тренувальний квіз', '🎯'),
  ('warm_up', 'Розігрів', 'Успішно пройдено 3 квізи за один день', '🔥'),
  ('flawless', 'Без помилок', '100% правильних відповідей у квізі', '💎'),
  ('streak_3', 'Серія 3 дні', 'Три дні регулярних занять поспіль', '⚡'),
  ('streak_7', 'Серія 7 днів', 'Цілий тиждень щоденного навчання без пропусків', '🏆'),
  ('streak_30', 'Серія 30 днів', 'Місяць щоденного тренування', '👑'),
  ('weak_boost', 'Підтяг слабкого', 'Результат покращено на 10+ п.п. по найслабшому предмету', '🚀'),
  ('full_coverage', 'Усі предмети', 'Пройдено хоча б один тест по кожній дисципліні семестру', '📚'),
  ('pioneer', 'Піонер банку', 'Перший студент, який згенерував новий квіз для курсу', '🌟'),
  ('feedback_master', 'Майстер фідбеку', 'Залишено 5 оцінок або коментарів до питань', '💬')
ON DUPLICATE KEY UPDATE
  `title` = VALUES(`title`),
  `description` = VALUES(`description`),
  `icon` = VALUES(`icon`);
