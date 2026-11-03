import { query } from "../db/connection";
import { LectureQuizQuestion } from "../services/aiValidation";

export interface StoredCourseQuiz {
  id: string;
  course_id: string;
  topic: string;
  question_count: number;
  created_at?: Date;
}

export class QuizRepository {
  /**
   * Saves a generated quiz and its individual questions in MariaDB.
   */
  public static async saveCourseQuiz(
    quizId: string,
    courseId: string,
    topic: string,
    questions: LectureQuizQuestion[]
  ): Promise<void> {
    try {
      // 1. Insert parent quiz
      const quizSql = `
        INSERT INTO course_quizzes (id, course_id, topic, question_count)
        VALUES (?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          topic = VALUES(topic),
          question_count = VALUES(question_count)
      `;
      await query(quizSql, [quizId, courseId, topic, questions.length]);

      // 2. Insert individual questions
      const questionSql = `
        INSERT INTO quiz_questions (id, quiz_id, question_text, options_json, correct_option_index, explanation, source_quote, topic)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          question_text = VALUES(question_text),
          options_json = VALUES(options_json),
          correct_option_index = VALUES(correct_option_index),
          explanation = VALUES(explanation),
          source_quote = VALUES(source_quote),
          topic = VALUES(topic)
      `;

      for (const q of questions) {
        const qId = `${quizId}_q${q.id}`;
        await query(questionSql, [
          qId,
          quizId,
          q.question,
          JSON.stringify(q.options),
          q.correctOptionIndex,
          q.explanation,
          q.sourceQuote || "",
          q.topic || topic,
        ]);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[QuizRepository] Notice: could not persist quiz to MariaDB (${msg})`);
    }
  }

  /**
   * Retrieves saved quizzes for a course.
   */
  public static async getQuizzesByCourse(courseId: string): Promise<StoredCourseQuiz[]> {
    try {
      const sql = `
        SELECT id, course_id, topic, question_count, created_at
        FROM course_quizzes
        WHERE course_id = ?
        ORDER BY created_at DESC
      `;
      const rows = await query<StoredCourseQuiz[]>(sql, [courseId]);
      return Array.isArray(rows) ? rows : [];
    } catch {
      return [];
    }
  }
}
