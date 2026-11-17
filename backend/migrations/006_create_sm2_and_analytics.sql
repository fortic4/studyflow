-- Migration: 006_create_sm2_and_analytics.sql
-- Description: Quiz attempt analytics (TASK-S2-10) and SuperMemo-2 spaced repetition (TASK-S2-11)

-- 1. Quiz Attempts & Results History (TASK-S2-10)
CREATE TABLE IF NOT EXISTS `quiz_attempts` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `user_id` VARCHAR(128) NOT NULL,
  `course_id` VARCHAR(64) NULL,
  `topic` VARCHAR(255) NOT NULL,
  `score` INT NOT NULL,
  `total_questions` INT NOT NULL,
  `percentage` DECIMAL(5,2) NOT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_qa_user` (`user_id`),
  INDEX `idx_qa_topic` (`topic`),
  INDEX `idx_qa_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Spaced Repetition Card Reviews via SM-2 Algorithm (TASK-S2-11)
CREATE TABLE IF NOT EXISTS `card_reviews` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `card_id` VARCHAR(128) NOT NULL,
  `user_id` VARCHAR(128) NOT NULL,
  `course_id` VARCHAR(64) NULL,
  `topic` VARCHAR(255) NULL,
  `repetitions` INT NOT NULL DEFAULT 0,
  `ease_factor` DECIMAL(4,2) NOT NULL DEFAULT 2.50,
  `interval_days` INT NOT NULL DEFAULT 0,
  `next_review_date` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_quality` INT DEFAULT 0,
  `last_reviewed_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY `uk_cr_user_card` (`user_id`, `card_id`),
  INDEX `idx_cr_next_review` (`user_id`, `next_review_date`),
  INDEX `idx_cr_topic` (`topic`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
