import { query, isDatabaseAvailable } from "../db/connection";

export interface QuestionFeedbackRecord {
  id?: number;
  questionId: string;
  userId: string;
  rating: "like" | "dislike";
  createdAt?: Date;
}

export interface FeedbackSummary {
  questionId: string;
  likes: number;
  dislikes: number;
  isFlagged: boolean;
}

// In-memory fallback map for test environments and DB circuit breaker
const memoryFeedbackStore = new Map<string, Map<string, "like" | "dislike">>();
const memoryFlaggedSet = new Set<string>();

export class QuestionFeedbackRepository {
  public static readonly DISLIKE_FLAG_THRESHOLD = 3;

  /**
   * Records or updates a user's feedback for an AI-generated question.
   * If dislikes reach 3 from distinct users, flags the question as defective.
   */
  public static async recordFeedback(
    questionId: string,
    userId: string,
    rating: "like" | "dislike"
  ): Promise<{ feedbackRecorded: boolean; isFlagged: boolean; dislikes: number }> {
    const normalizedQId = questionId.trim();
    const normalizedUId = userId.trim() || "anonymous";

    // 1. Update In-Memory Store
    if (!memoryFeedbackStore.has(normalizedQId)) {
      memoryFeedbackStore.set(normalizedQId, new Map());
    }
    const qMap = memoryFeedbackStore.get(normalizedQId)!;
    qMap.set(normalizedUId, rating);

    let memoryDislikes = 0;
    for (const val of qMap.values()) {
      if (val === "dislike") memoryDislikes++;
    }

    let memoryFlagged = memoryFlaggedSet.has(normalizedQId);
    if (memoryDislikes >= this.DISLIKE_FLAG_THRESHOLD) {
      memoryFlagged = true;
      memoryFlaggedSet.add(normalizedQId);
    }

    // 2. Persist to MariaDB if available
    let dbFlagged = memoryFlagged;
    let dbDislikes = memoryDislikes;

    if (isDatabaseAvailable()) {
      try {
        const sql = `
          INSERT INTO question_feedback (question_id, user_id, rating)
          VALUES (?, ?, ?)
          ON DUPLICATE KEY UPDATE rating = VALUES(rating), created_at = CURRENT_TIMESTAMP
        `;
        await query(sql, [normalizedQId, normalizedUId, rating]);

        // Count distinct dislikes
        const countSql = `
          SELECT COUNT(DISTINCT user_id) as dislike_count
          FROM question_feedback
          WHERE question_id = ? AND rating = 'dislike'
        `;
        const countRows = await query<any[]>(countSql, [normalizedQId]);
        const count = countRows[0]?.dislike_count ?? 0;
        dbDislikes = Number(count);

        if (dbDislikes >= this.DISLIKE_FLAG_THRESHOLD) {
          dbFlagged = true;
          memoryFlaggedSet.add(normalizedQId);
          try {
            await query(`UPDATE quiz_questions SET is_flagged = 1 WHERE id = ?`, [normalizedQId]);
          } catch {
            // column might not exist if migration was skipped
          }
        }
      } catch (err) {
        console.warn("[QuestionFeedbackRepository] Fallback to memory store:", (err as Error).message);
      }
    }

    return {
      feedbackRecorded: true,
      isFlagged: dbFlagged,
      dislikes: dbDislikes,
    };
  }

  /**
   * Checks whether a question is flagged as defective.
   */
  public static async isQuestionFlagged(questionId: string): Promise<boolean> {
    const normalizedQId = questionId.trim();
    if (memoryFlaggedSet.has(normalizedQId)) {
      return true;
    }

    if (isDatabaseAvailable()) {
      try {
        const rows = await query<any[]>(
          `SELECT is_flagged FROM quiz_questions WHERE id = ? LIMIT 1`,
          [normalizedQId]
        );
        if (rows.length > 0 && rows[0].is_flagged === 1) {
          return true;
        }

        const countRows = await query<any[]>(
          `SELECT COUNT(DISTINCT user_id) as dislike_count FROM question_feedback WHERE question_id = ? AND rating = 'dislike'`,
          [normalizedQId]
        );
        if (Number(countRows[0]?.dislike_count ?? 0) >= this.DISLIKE_FLAG_THRESHOLD) {
          memoryFlaggedSet.add(normalizedQId);
          return true;
        }
      } catch {
        // Fall back to memory
      }
    }

    return false;
  }

  /**
   * Gets aggregated feedback summary for a question.
   */
  public static async getSummary(questionId: string): Promise<FeedbackSummary> {
    const normalizedQId = questionId.trim();
    let likes = 0;
    let dislikes = 0;

    const qMap = memoryFeedbackStore.get(normalizedQId);
    if (qMap) {
      for (const val of qMap.values()) {
        if (val === "like") likes++;
        if (val === "dislike") dislikes++;
      }
    }

    let isFlagged = dislikes >= this.DISLIKE_FLAG_THRESHOLD || memoryFlaggedSet.has(normalizedQId);

    if (isDatabaseAvailable()) {
      try {
        const rows = await query<any[]>(
          `SELECT rating, COUNT(*) as count FROM question_feedback WHERE question_id = ? GROUP BY rating`,
          [normalizedQId]
        );
        for (const row of rows) {
          if (row.rating === "like") likes = Number(row.count);
          if (row.rating === "dislike") dislikes = Number(row.count);
        }
        isFlagged = dislikes >= this.DISLIKE_FLAG_THRESHOLD;
      } catch {
        // use memory values
      }
    }

    return {
      questionId: normalizedQId,
      likes,
      dislikes,
      isFlagged,
    };
  }

  /**
   * Reset in-memory store (useful in tests).
   */
  public static clearMemoryStore(): void {
    memoryFeedbackStore.clear();
    memoryFlaggedSet.clear();
  }

  public static getAdminFeedbackOverview(): {
    totalRatedQuestions: number;
    flaggedCount: number;
    items: Array<{ questionId: string; likes: number; dislikes: number; isFlagged: boolean }>;
  } {
    const items: Array<{ questionId: string; likes: number; dislikes: number; isFlagged: boolean }> = [];
    for (const [qId, map] of memoryFeedbackStore.entries()) {
      let likes = 0;
      let dislikes = 0;
      for (const r of map.values()) {
        if (r === "like") likes += 1;
        else dislikes += 1;
      }
      items.push({
        questionId: qId,
        likes,
        dislikes,
        isFlagged: memoryFlaggedSet.has(qId) || dislikes >= this.DISLIKE_FLAG_THRESHOLD,
      });
    }
    return {
      totalRatedQuestions: items.length,
      flaggedCount: items.filter((x) => x.isFlagged).length,
      items: items.sort((a, b) => b.dislikes - a.dislikes),
    };
  }
}
