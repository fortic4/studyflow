import crypto from "node:crypto";
import { query } from "../db/connection";

export interface AiCacheRecord {
  prompt_hash: string;
  skill_name: string;
  skill_version: number;
  response_text: string;
  tokens_used: number;
  created_at: Date;
  expires_at: Date | null;
}

// In-memory fallback map for environments without an active MariaDB connection
const inMemoryCache = new Map<string, { response: string; expiresAt: number; skillName: string }>();

export class AiCacheRepository {
  public static readonly DEFAULT_TTL_HOURS = Number(process.env.AI_CACHE_TTL_HOURS) || 72;

  /**
   * Generates a stable SHA-256 hash key based on skill name, skill version, and normalized payload.
   */
  public static generateHash(skillName: string, skillVersion: number, payload: string): string {
    const normalizedPayload = payload.trim().replace(/\r\n/g, "\n");
    const rawKey = `${skillName.trim()}:v${skillVersion}:${normalizedPayload}`;
    return crypto.createHash("sha256").update(rawKey, "utf-8").digest("hex");
  }

  /**
   * Retrieves cached response for a given hash. Returns null on cache miss or expiration.
   */
  public static async get(promptHash: string): Promise<string | null> {
    try {
      const sql = `
        SELECT response_text, expires_at
        FROM ai_cache
        WHERE prompt_hash = ? AND (expires_at IS NULL OR expires_at > NOW())
        LIMIT 1
      `;
      const rows = await query<{ response_text: string; expires_at: Date | null }[]>(sql, [promptHash]);

      if (Array.isArray(rows) && rows.length > 0) {
        console.log(`[AI Cache] HIT: ${promptHash}`);
        return rows[0].response_text;
      }
    } catch (dbErr) {
      // In-memory fallback if MariaDB query fails
      const fallback = inMemoryCache.get(promptHash);
      if (fallback && fallback.expiresAt > Date.now()) {
        console.log(`[AI Cache (Memory)] HIT: ${promptHash}`);
        return fallback.response;
      }
    }

    // Cache Miss
    console.log(`[AI Cache] MISS: ${promptHash}`);
    return null;
  }

  /**
   * Stores an AI response in cache with specified or default TTL.
   */
  public static async set(
    promptHash: string,
    skillName: string,
    skillVersion: number,
    responseText: string,
    tokensUsed: number = 0,
    ttlHours: number = AiCacheRepository.DEFAULT_TTL_HOURS
  ): Promise<void> {
    const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

    // Save in in-memory fallback
    inMemoryCache.set(promptHash, {
      response: responseText,
      expiresAt: expiresAt.getTime(),
      skillName,
    });

    try {
      const sql = `
        INSERT INTO ai_cache (prompt_hash, skill_name, skill_version, response_text, tokens_used, expires_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          response_text = VALUES(response_text),
          tokens_used = VALUES(tokens_used),
          expires_at = VALUES(expires_at),
          created_at = CURRENT_TIMESTAMP
      `;
      const params = [
        promptHash,
        skillName,
        skillVersion,
        responseText,
        tokensUsed,
        expiresAt,
      ];
      await query(sql, params);
    } catch (dbErr: unknown) {
      const msg = dbErr instanceof Error ? dbErr.message : String(dbErr);
      console.warn(`[AI Cache] Warning: could not persist to MariaDB, cached in memory only (${msg})`);
    }
  }

  /**
   * Clears expired records or invalidates by skill name.
   */
  public static async clearCache(skillName?: string): Promise<number> {
    let deletedCount = 0;

    // Clear in-memory
    if (skillName) {
      for (const [key, val] of inMemoryCache.entries()) {
        if (val.skillName === skillName) inMemoryCache.delete(key);
      }
    } else {
      inMemoryCache.clear();
    }

    try {
      if (skillName) {
        const sql = `DELETE FROM ai_cache WHERE skill_name = ?`;
        const result: any = await query(sql, [skillName]);
        deletedCount = result?.affectedRows || 0;
      } else {
        const sql = `DELETE FROM ai_cache WHERE expires_at IS NOT NULL AND expires_at <= NOW()`;
        const result: any = await query(sql);
        deletedCount = result?.affectedRows || 0;
      }
    } catch {
      // Ignored for offline mode
    }

    return deletedCount;
  }
}
