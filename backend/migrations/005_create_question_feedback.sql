-- Migration: 005_create_question_feedback.sql
-- Description: User question feedback (like/dislike) and auto-flagging of defective AI questions (TASK-S2-07)

CREATE TABLE IF NOT EXISTS `question_feedback` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `question_id` VARCHAR(64) NOT NULL,
  `user_id` VARCHAR(128) NOT NULL,
  `rating` ENUM('like', 'dislike') NOT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_qf_question` (`question_id`),
  INDEX `idx_qf_user` (`user_id`),
  UNIQUE KEY `uk_qf_user_question` (`question_id`, `user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Optional column for flagging defective questions (if table exists)
-- Managed gracefully in repository
