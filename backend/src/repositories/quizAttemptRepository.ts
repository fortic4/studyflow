import { query } from "../db/connection";

export interface QuizAttemptRecord {
  id?: number;
  user_id: string;
  course_id?: string | null;
  topic: string;
  score: number;
  total_questions: number;
  percentage: number;
  created_at: Date;
}

export interface TopicAnalyticsItem {
  topic: string;
  attempts: number;
  averageScore: number;
  bestScore: number;
  lastAttemptAt: string;
  status: "mastered" | "good" | "needs_practice";
  color: string;
}

export interface UserAnalyticsSummary {
  hasData: boolean;
  userId: string;
  totalQuizzes: number;
  totalQuestionsAnswered: number;
  averageScore: number;
  bestScore: number;
  streakDays: number;
  topics: TopicAnalyticsItem[];
  recentAttempts: Array<{
    id: number | string;
    topic: string;
    score: number;
    totalQuestions: number;
    percentage: number;
    date: string;
  }>;
}

// In-memory fallback map for offline / non-DB environments
const inMemoryAttempts: QuizAttemptRecord[] = [];

export class QuizAttemptRepository {
  /**
   * Records a completed quiz attempt.
   */
  public static async recordAttempt(params: {
    userId: string;
    topic: string;
    score: number;
    totalQuestions: number;
    courseId?: string;
  }): Promise<QuizAttemptRecord> {
    const { userId, topic, score, totalQuestions, courseId } = params;
    const safeTotal = Math.max(1, totalQuestions);
    const safeScore = Math.max(0, Math.min(safeTotal, score));
    const percentage = Number(((safeScore / safeTotal) * 100).toFixed(1));
    const now = new Date();

    const record: QuizAttemptRecord = {
      user_id: userId,
      topic: topic.trim(),
      score: safeScore,
      total_questions: safeTotal,
      percentage,
      course_id: courseId || null,
      created_at: now,
    };

    // Save in memory
    inMemoryAttempts.push(record);

    // Save to MariaDB
    try {
      const sql = `
        INSERT INTO quiz_attempts (user_id, course_id, topic, score, total_questions, percentage, created_at)
        VALUES (?, ?, ?, ?, ?, ?, NOW())
      `;
      const res = await query<any>(sql, [
        userId,
        record.course_id,
        record.topic,
        record.score,
        record.total_questions,
        record.percentage,
      ]);
      if (res && res.insertId) {
        record.id = res.insertId;
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[QuizAttemptRepository] Notice: could not persist to MariaDB (${msg}); kept in memory.`);
    }

    return record;
  }

  /**
   * Retrieves all quiz attempts for a user.
   */
  public static async getUserAttempts(userId: string): Promise<QuizAttemptRecord[]> {
    try {
      const sql = `
        SELECT id, user_id, course_id, topic, score, total_questions, percentage, created_at
        FROM quiz_attempts
        WHERE user_id = ?
        ORDER BY created_at DESC
      `;
      const rows = await query<any[]>(sql, [userId]);
      if (Array.isArray(rows) && rows.length > 0) {
        return rows.map((r) => ({
          id: r.id,
          user_id: r.user_id,
          course_id: r.course_id,
          topic: r.topic,
          score: Number(r.score),
          total_questions: Number(r.total_questions),
          percentage: Number(r.percentage),
          created_at: new Date(r.created_at),
        }));
      }
    } catch {
      // Fallback to memory
    }

    return inMemoryAttempts
      .filter((a) => a.user_id === userId)
      .sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
  }

  /**
   * Calculates comprehensive analytics and per-topic averages for user charts.
   */
  public static async getUserAnalytics(userId: string): Promise<UserAnalyticsSummary> {
    const attempts = await this.getUserAttempts(userId);

    if (attempts.length === 0) {
      return {
        hasData: false,
        userId,
        totalQuizzes: 0,
        totalQuestionsAnswered: 0,
        averageScore: 0,
        bestScore: 0,
        streakDays: 0,
        topics: [],
        recentAttempts: [],
      };
    }

    let totalScoreSum = 0;
    let totalQuestions = 0;
    let maxScorePercent = 0;

    // Group by topic
    const topicMap = new Map<
      string,
      {
        attempts: number;
        sumPercentage: number;
        bestScore: number;
        lastDate: Date;
      }
    >();

    for (const a of attempts) {
      totalScoreSum += a.percentage;
      totalQuestions += a.total_questions;
      if (a.percentage > maxScorePercent) {
        maxScorePercent = a.percentage;
      }

      const existing = topicMap.get(a.topic) || {
        attempts: 0,
        sumPercentage: 0,
        bestScore: 0,
        lastDate: a.created_at,
      };

      existing.attempts += 1;
      existing.sumPercentage += a.percentage;
      if (a.percentage > existing.bestScore) {
        existing.bestScore = a.percentage;
      }
      if (a.created_at > existing.lastDate) {
        existing.lastDate = a.created_at;
      }

      topicMap.set(a.topic, existing);
    }

    const overallAvg = Number((totalScoreSum / attempts.length).toFixed(1));

    // Palette for charts
    const colors = [
      "#0071E3", // Apple / VNTU Blue
      "#34C759", // Green
      "#FF9500", // Orange
      "#AF52DE", // Purple
      "#FF2D55", // Pink/Red
      "#5856D6", // Indigo
      "#5AC8FA", // Sky
    ];

    const topics: TopicAnalyticsItem[] = [];
    let colorIdx = 0;
    for (const [topic, stat] of topicMap.entries()) {
      const avg = Number((stat.sumPercentage / stat.attempts).toFixed(1));
      let status: "mastered" | "good" | "needs_practice" = "needs_practice";
      if (avg >= 85) status = "mastered";
      else if (avg >= 60) status = "good";

      topics.push({
        topic,
        attempts: stat.attempts,
        averageScore: avg,
        bestScore: stat.bestScore,
        lastAttemptAt: stat.lastDate.toISOString(),
        status,
        color: colors[colorIdx % colors.length],
      });
      colorIdx++;
    }

    // Sort topics by attempts descending
    topics.sort((a, b) => b.attempts - a.attempts);

    // Calculate approximate streak (unique consecutive calendar days)
    const uniqueDays = new Set<string>();
    for (const a of attempts) {
      uniqueDays.add(a.created_at.toISOString().split("T")[0]);
    }

    return {
      hasData: true,
      userId,
      totalQuizzes: attempts.length,
      totalQuestionsAnswered: totalQuestions,
      averageScore: overallAvg,
      bestScore: maxScorePercent,
      streakDays: uniqueDays.size,
      topics,
      recentAttempts: attempts.slice(0, 10).map((a, i) => ({
        id: a.id || `attempt_${i}`,
        topic: a.topic,
        score: a.score,
        totalQuestions: a.total_questions,
        percentage: a.percentage,
        date: a.created_at.toISOString(),
      })),
    };
  }

  /**
   * Reset in-memory attempts (for unit tests).
   */
  public static resetMemory(): void {
    inMemoryAttempts.length = 0;
  }
}
