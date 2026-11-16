import { query, pingDatabase } from "../db/connection";

export interface QuizResultRecord {
  id?: number;
  userId: string;
  discipline?: string | null;
  topic: string;
  score: number;
  totalQuestions: number;
  percentage: number;
  createdAt?: Date;
}

export interface TopicAnalytics {
  topic: string;
  discipline: string | null;
  attemptsCount: number;
  averageScore: number;
  highestScore: number;
  latestScore: number;
  lastAttemptAt: string;
}

export interface UserOverallAnalytics {
  userId: string;
  totalAttempts: number;
  overallAverage: number;
  bestTopic: string | null;
  needsPracticeTopic: string | null;
  topics: TopicAnalytics[];
}

// In-memory fallback in case MariaDB is temporarily offline
const inMemoryStore: QuizResultRecord[] = [];

export class QuizResultsRepository {
  /**
   * Save a single quiz result attempt.
   */
  public static async recordAttempt(data: {
    userId?: string;
    discipline?: string;
    topic: string;
    score: number;
    totalQuestions: number;
  }): Promise<QuizResultRecord> {
    const userId = (data.userId || "student_demo").trim();
    const topic = data.topic.trim();
    const discipline = data.discipline?.trim() || null;
    const score = Math.max(0, data.score);
    const totalQuestions = Math.max(1, data.totalQuestions);
    const percentage = Math.round((score / totalQuestions) * 100);

    const record: QuizResultRecord = {
      userId,
      discipline,
      topic,
      score,
      totalQuestions,
      percentage,
      createdAt: new Date(),
    };

    // Always keep in memory for resilience
    inMemoryStore.push(record);

    try {
      const isDbConnected = await pingDatabase();
      if (isDbConnected) {
        const sql = `
          INSERT INTO quiz_results (user_id, discipline, topic, score, total_questions, percentage)
          VALUES (?, ?, ?, ?, ?, ?)
        `;
        const result = await query<{ insertId: number }>(sql, [
          userId,
          discipline,
          topic,
          score,
          totalQuestions,
          percentage,
        ]);
        record.id = result.insertId;
      }
    } catch (err: unknown) {
      console.warn("[QuizResultsRepository] MariaDB insert skipped, saved in-memory:", err instanceof Error ? err.message : err);
    }

    return record;
  }

  /**
   * Retrieve aggregated analytics grouped by topic for a given user.
   */
  public static async getAnalyticsForUser(userId: string = "student_demo"): Promise<UserOverallAnalytics> {
    const targetUserId = userId.trim() || "student_demo";

    try {
      const isDbConnected = await pingDatabase();
      if (isDbConnected) {
        const sql = `
          SELECT 
            topic,
            discipline,
            COUNT(*) as attempts_count,
            ROUND(AVG(percentage)) as avg_score,
            MAX(percentage) as max_score,
            (SELECT percentage FROM quiz_results r2 WHERE r2.user_id = r1.user_id AND r2.topic = r1.topic ORDER BY r2.created_at DESC LIMIT 1) as latest_score,
            MAX(created_at) as last_attempt_at
          FROM quiz_results r1
          WHERE user_id = ?
          GROUP BY topic, discipline
          ORDER BY avg_score DESC, topic ASC
        `;
        const rows = await query<any[]>(sql, [targetUserId]);

        if (Array.isArray(rows) && rows.length > 0) {
          const topics: TopicAnalytics[] = rows.map((r) => ({
            topic: String(r.topic),
            discipline: r.discipline ? String(r.discipline) : null,
            attemptsCount: Number(r.attempts_count) || 1,
            averageScore: Math.round(Number(r.avg_score) || 0),
            highestScore: Math.round(Number(r.max_score) || 0),
            latestScore: Math.round(Number(r.latest_score) || 0),
            lastAttemptAt: r.last_attempt_at ? new Date(r.last_attempt_at).toISOString() : new Date().toISOString(),
          }));

          return this.computeOverall(targetUserId, topics);
        }
      }
    } catch (err: unknown) {
      console.warn("[QuizResultsRepository] MariaDB query error, falling back to in-memory:", err instanceof Error ? err.message : err);
    }

    // In-memory aggregation fallback
    const userRecords = inMemoryStore.filter((r) => r.userId === targetUserId);
    const topicMap = new Map<string, QuizResultRecord[]>();

    for (const r of userRecords) {
      const list = topicMap.get(r.topic) || [];
      list.push(r);
      topicMap.set(r.topic, list);
    }

    const topics: TopicAnalytics[] = [];
    for (const [topic, records] of topicMap.entries()) {
      const attemptsCount = records.length;
      const sumPercentage = records.reduce((acc, r) => acc + r.percentage, 0);
      const averageScore = Math.round(sumPercentage / attemptsCount);
      const highestScore = Math.max(...records.map((r) => r.percentage));
      const latest = records[records.length - 1];

      topics.push({
        topic,
        discipline: latest.discipline || null,
        attemptsCount,
        averageScore,
        highestScore,
        latestScore: latest.percentage,
        lastAttemptAt: (latest.createdAt || new Date()).toISOString(),
      });
    }

    topics.sort((a, b) => b.averageScore - a.averageScore);
    return this.computeOverall(targetUserId, topics);
  }

  /**
   * Reset / clear results for a user (useful for test resets).
   */
  public static async clearUserResults(userId: string = "student_demo"): Promise<void> {
    const targetUserId = userId.trim() || "student_demo";

    // Clear in-memory
    for (let i = inMemoryStore.length - 1; i >= 0; i--) {
      if (inMemoryStore[i].userId === targetUserId) {
        inMemoryStore.splice(i, 1);
      }
    }

    try {
      const isDbConnected = await pingDatabase();
      if (isDbConnected) {
        await query("DELETE FROM quiz_results WHERE user_id = ?", [targetUserId]);
      }
    } catch (err) {
      console.warn("[QuizResultsRepository] DB clear skipped:", err);
    }
  }

  private static computeOverall(userId: string, topics: TopicAnalytics[]): UserOverallAnalytics {
    if (topics.length === 0) {
      return {
        userId,
        totalAttempts: 0,
        overallAverage: 0,
        bestTopic: null,
        needsPracticeTopic: null,
        topics: [],
      };
    }

    const totalAttempts = topics.reduce((acc, t) => acc + t.attemptsCount, 0);
    const overallAverage = Math.round(
      topics.reduce((acc, t) => acc + t.averageScore * t.attemptsCount, 0) / totalAttempts
    );

    // Topics sorted by averageScore descending
    const bestTopic = topics[0]?.topic || null;
    const needsPracticeTopic = topics[topics.length - 1]?.topic || null;

    return {
      userId,
      totalAttempts,
      overallAverage,
      bestTopic,
      needsPracticeTopic,
      topics,
    };
  }
}
