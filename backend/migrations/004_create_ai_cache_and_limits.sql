-- Migration: 004_create_ai_cache_and_limits.sql
-- Description: AI response caching, user daily quotas, and lecture quiz storage (TASK-S2-06, TASK-S2-08, TASK-S2-01)

-- 1. AI Cache table (TASK-S2-06)
CREATE TABLE IF NOT EXISTS `ai_cache` (
  `prompt_hash` VARCHAR(64) PRIMARY KEY,
  `skill_name` VARCHAR(50) NOT NULL,
  `skill_version` INT NOT NULL DEFAULT 1,
  `response_text` LONGTEXT NOT NULL,
  `tokens_used` INT DEFAULT 0,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `expires_at` TIMESTAMP NULL,
  INDEX `idx_ai_cache_expires` (`expires_at`),
  INDEX `idx_ai_cache_skill` (`skill_name`, `skill_version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. User AI daily usage quotas (TASK-S2-08)
CREATE TABLE IF NOT EXISTS `user_ai_usage` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `user_identifier` VARCHAR(128) NOT NULL,
  `usage_date` DATE NOT NULL,
  `request_count` INT NOT NULL DEFAULT 1,
  `last_request_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY `uk_user_date` (`user_identifier`, `usage_date`),
  INDEX `idx_usage_date` (`usage_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Course Quizzes generated from lecture materials (TASK-S2-01)
CREATE TABLE IF NOT EXISTS `course_quizzes` (
  `id` VARCHAR(64) PRIMARY KEY,
  `course_id` VARCHAR(64) NOT NULL,
  `topic` VARCHAR(255) NOT NULL,
  `question_count` INT NOT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_quizzes_course` (`course_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Individual Quiz Questions with source quote (TASK-S2-01)
CREATE TABLE IF NOT EXISTS `quiz_questions` (
  `id` VARCHAR(64) PRIMARY KEY,
  `quiz_id` VARCHAR(64) NOT NULL,
  `question_text` TEXT NOT NULL,
  `options_json` JSON NOT NULL,
  `correct_option_index` INT NOT NULL,
  `explanation` TEXT,
  `source_quote` TEXT,
  `topic` VARCHAR(255),
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_qq_quiz` (`quiz_id`),
  CONSTRAINT `fk_qq_quiz` FOREIGN KEY (`quiz_id`) REFERENCES `course_quizzes` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
