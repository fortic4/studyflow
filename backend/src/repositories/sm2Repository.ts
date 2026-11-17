import { query } from "../db/connection";
import { Sm2Service, Sm2CalculationOutput } from "../services/sm2Service";

export interface CardReviewRecord {
  id?: number;
  card_id: string;
  user_id: string;
  course_id?: string | null;
  topic?: string | null;
  repetitions: number;
  ease_factor: number;
  interval_days: number;
  next_review_date: Date;
  last_quality: number;
  last_reviewed_at?: Date;
}

export interface CardReviewStats {
  totalReviewed: number;
  dueToday: number;
  matureCards: number; // interval_days >= 21
  learningCards: number; // interval_days < 21
  averageEaseFactor: number;
}

// In-memory fallback map for offline / non-DB environments
const inMemoryReviews = new Map<string, CardReviewRecord>();

export class Sm2Repository {
  private static getKey(userId: string, cardId: string): string {
    return `${userId}:${cardId}`;
  }

  /**
   * Retrieves an existing review record for a specific card and user.
   */
  public static async getReview(userId: string, cardId: string): Promise<CardReviewRecord | null> {
    const memKey = this.getKey(userId, cardId);

    try {
      const sql = `
        SELECT card_id, user_id, course_id, topic, repetitions, ease_factor, interval_days, next_review_date, last_quality, last_reviewed_at
        FROM card_reviews
        WHERE user_id = ? AND card_id = ?
        LIMIT 1
      `;
      const rows = await query<CardReviewRecord[]>(sql, [userId, cardId]);
      if (Array.isArray(rows) && rows.length > 0) {
        return rows[0];
      }
    } catch {
      // Fallback to memory
    }

    return inMemoryReviews.get(memKey) || null;
  }

  /**
   * Processes an SM-2 rating on a card and saves the new interval and ease factor.
   */
  public static async recordReview(params: {
    userId: string;
    cardId: string;
    quality: number | string;
    topic?: string;
    courseId?: string;
  }): Promise<Sm2CalculationOutput & { intervalFormatted: string }> {
    const { userId, cardId, topic, courseId } = params;
    const qualityNum = Sm2Service.parseQuality(params.quality);

    const existing = await this.getReview(userId, cardId);
    const previousRepetitions = existing ? existing.repetitions : 0;
    const previousEaseFactor = existing ? Number(existing.ease_factor) : Sm2Service.DEFAULT_EASE_FACTOR;
    const previousInterval = existing ? existing.interval_days : 0;

    const calculated = Sm2Service.calculate({
      quality: qualityNum,
      repetitions: previousRepetitions,
      easeFactor: previousEaseFactor,
      intervalDays: previousInterval,
    });

    const record: CardReviewRecord = {
      card_id: cardId,
      user_id: userId,
      course_id: courseId || existing?.course_id || null,
      topic: topic || existing?.topic || null,
      repetitions: calculated.repetitions,
      ease_factor: calculated.easeFactor,
      interval_days: calculated.intervalDays,
      next_review_date: calculated.nextReviewDate,
      last_quality: qualityNum,
      last_reviewed_at: new Date(),
    };

    // Update in-memory fallback
    inMemoryReviews.set(this.getKey(userId, cardId), record);

    // Save to MariaDB
    try {
      const sql = `
        INSERT INTO card_reviews (
          card_id, user_id, course_id, topic, repetitions, ease_factor, interval_days, next_review_date, last_quality, last_reviewed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
        ON DUPLICATE KEY UPDATE
          course_id = COALESCE(VALUES(course_id), course_id),
          topic = COALESCE(VALUES(topic), topic),
          repetitions = VALUES(repetitions),
          ease_factor = VALUES(ease_factor),
          interval_days = VALUES(interval_days),
          next_review_date = VALUES(next_review_date),
          last_quality = VALUES(last_quality),
          last_reviewed_at = NOW()
      `;
      await query(sql, [
        cardId,
        userId,
        record.course_id,
        record.topic,
        record.repetitions,
        record.ease_factor,
        record.interval_days,
        record.next_review_date,
        record.last_quality,
      ]);
    } catch (dbErr: unknown) {
      const msg = dbErr instanceof Error ? dbErr.message : String(dbErr);
      console.warn(`[Sm2Repository] Database save warning (${msg}); kept in memory.`);
    }

    return {
      ...calculated,
      intervalFormatted: Sm2Service.formatInterval(calculated.intervalDays),
    };
  }

  /**
   * Retrieves all cards due for spaced repetition review for a given user.
   */
  public static async getDueCards(userId: string, limit = 20): Promise<CardReviewRecord[]> {
    try {
      const sql = `
        SELECT card_id, user_id, course_id, topic, repetitions, ease_factor, interval_days, next_review_date, last_quality, last_reviewed_at
        FROM card_reviews
        WHERE user_id = ? AND next_review_date <= NOW()
        ORDER BY next_review_date ASC
        LIMIT ?
      `;
      const rows = await query<CardReviewRecord[]>(sql, [userId, limit]);
      if (Array.isArray(rows)) {
        return rows;
      }
    } catch {
      // Fallback to memory
    }

    const now = new Date();
    const dueFromMem: CardReviewRecord[] = [];
    for (const r of inMemoryReviews.values()) {
      if (r.user_id === userId && r.next_review_date <= now) {
        dueFromMem.push(r);
      }
    }
    return dueFromMem.slice(0, limit);
  }

  /**
   * Calculates overall SM-2 learning stats for a user.
   */
  public static async getUserStats(userId: string): Promise<CardReviewStats> {
    try {
      const sql = `
        SELECT
          COUNT(*) as totalReviewed,
          SUM(CASE WHEN next_review_date <= NOW() THEN 1 ELSE 0 END) as dueToday,
          SUM(CASE WHEN interval_days >= 21 THEN 1 ELSE 0 END) as matureCards,
          SUM(CASE WHEN interval_days < 21 THEN 1 ELSE 0 END) as learningCards,
          AVG(ease_factor) as averageEaseFactor
        FROM card_reviews
        WHERE user_id = ?
      `;
      const rows = await query<any[]>(sql, [userId]);
      if (Array.isArray(rows) && rows.length > 0 && rows[0].totalReviewed > 0) {
        const row = rows[0];
        return {
          totalReviewed: Number(row.totalReviewed) || 0,
          dueToday: Number(row.dueToday) || 0,
          matureCards: Number(row.matureCards) || 0,
          learningCards: Number(row.learningCards) || 0,
          averageEaseFactor: Number(Number(row.averageEaseFactor || 2.5).toFixed(2)),
        };
      }
    } catch {
      // Fallback
    }

    const now = new Date();
    let total = 0;
    let due = 0;
    let mature = 0;
    let learning = 0;
    let sumEF = 0;

    for (const r of inMemoryReviews.values()) {
      if (r.user_id === userId) {
        total++;
        if (r.next_review_date <= now) due++;
        if (r.interval_days >= 21) mature++;
        else learning++;
        sumEF += Number(r.ease_factor);
      }
    }

    return {
      totalReviewed: total,
      dueToday: due,
      matureCards: mature,
      learningCards: learning,
      averageEaseFactor: total > 0 ? Number((sumEF / total).toFixed(2)) : Sm2Service.DEFAULT_EASE_FACTOR,
    };
  }

  /**
   * Clear in-memory reviews (primarily for unit tests).
   */
  public static resetMemory(): void {
    inMemoryReviews.clear();
  }
}
