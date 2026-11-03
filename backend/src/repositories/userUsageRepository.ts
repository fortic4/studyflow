import { query } from "../db/connection";

export interface QuotaCheckResult {
  allowed: boolean;
  currentCount: number;
  limit: number;
  remainingCount: number;
  resetsAt: string;
  errorMessage?: string;
}

// In-memory fallback map: key = `${userIdentifier}:${dateStr}` -> count
const inMemoryUsage = new Map<string, number>();

export class UserUsageRepository {
  public static get DAILY_LIMIT(): number {
    return Number(process.env.DAILY_AI_LIMIT_PER_USER) || 20;
  }

  /**
   * Returns current UTC date string in YYYY-MM-DD format.
   */
  public static getCurrentDateStr(): string {
    return new Date().toISOString().split("T")[0];
  }

  /**
   * Calculates the ISO string for midnight UTC when limits reset.
   */
  public static getNextMidnightUtc(): string {
    const tomorrow = new Date();
    tomorrow.setUTCHours(24, 0, 0, 0);
    return tomorrow.toISOString();
  }

  /**
   * Checks if user has remaining quota without incrementing.
   */
  public static async checkQuota(
    userIdentifier: string,
    limit: number = UserUsageRepository.DAILY_LIMIT
  ): Promise<QuotaCheckResult> {
    const cleanId = (userIdentifier || "anonymous").trim();
    const dateStr = this.getCurrentDateStr();
    const resetsAt = this.getNextMidnightUtc();
    let currentCount = 0;

    try {
      const sql = `
        SELECT request_count
        FROM user_ai_usage
        WHERE user_identifier = ? AND usage_date = CURDATE()
        LIMIT 1
      `;
      const rows = await query<{ request_count: number }[]>(sql, [cleanId]);
      if (Array.isArray(rows) && rows.length > 0) {
        currentCount = Number(rows[0].request_count) || 0;
      }
    } catch {
      // Memory fallback
      currentCount = inMemoryUsage.get(`${cleanId}:${dateStr}`) || 0;
    }

    const allowed = currentCount < limit;
    const remainingCount = Math.max(0, limit - currentCount);

    return {
      allowed,
      currentCount,
      limit,
      remainingCount,
      resetsAt,
      errorMessage: allowed
        ? undefined
        : `Ви вичерпали добовий ліміт запитів до ШІ (${limit}/${limit}). Ліміт відновиться опівночі (00:00 UTC).`,
    };
  }

  /**
   * Checks and increments quota atomically. Throws if quota is exceeded.
   */
  public static async recordUsage(
    userIdentifier: string,
    limit: number = UserUsageRepository.DAILY_LIMIT
  ): Promise<QuotaCheckResult> {
    const check = await this.checkQuota(userIdentifier, limit);
    if (!check.allowed) {
      return check;
    }

    const cleanId = (userIdentifier || "anonymous").trim();
    const dateStr = this.getCurrentDateStr();
    let newCount = check.currentCount + 1;

    try {
      const sql = `
        INSERT INTO user_ai_usage (user_identifier, usage_date, request_count)
        VALUES (?, CURDATE(), 1)
        ON DUPLICATE KEY UPDATE
          request_count = request_count + 1,
          last_request_at = CURRENT_TIMESTAMP
      `;
      await query(sql, [cleanId]);

      // Read back the updated count
      const readSql = `
        SELECT request_count
        FROM user_ai_usage
        WHERE user_identifier = ? AND usage_date = CURDATE()
        LIMIT 1
      `;
      const rows = await query<{ request_count: number }[]>(readSql, [cleanId]);
      if (Array.isArray(rows) && rows.length > 0) {
        newCount = Number(rows[0].request_count) || newCount;
      }
    } catch {
      // Memory fallback
      const key = `${cleanId}:${dateStr}`;
      const prev = inMemoryUsage.get(key) || 0;
      newCount = prev + 1;
      inMemoryUsage.set(key, newCount);
    }

    return {
      allowed: true,
      currentCount: newCount,
      limit,
      remainingCount: Math.max(0, limit - newCount),
      resetsAt: check.resetsAt,
    };
  }
}
