import mariadb, { Pool, PoolConfig } from "mariadb";
import dotenv from "dotenv";

dotenv.config();

const isCloudWithoutDb =
  process.env.DB_DISABLED === "true" ||
  (Boolean(process.env.RENDER || process.env.KOYEB_SERVICE_NAME) && !process.env.DB_HOST);

const poolConfig: PoolConfig = {
  host: process.env.DB_HOST || "localhost",
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || "studyflow_user",
  password: process.env.DB_PASSWORD || "your_local_password",
  database: process.env.DB_NAME || "studyflow_db",
  connectionLimit: Number(process.env.DB_CONNECTION_LIMIT) || 10,
  connectTimeout: 4000,
  multipleStatements: true,
  ...(process.env.DB_SSL === "true" ? { ssl: { rejectUnauthorized: false } } : {}),
};

// Lazy-initialized or eagerly created pool
let pool: Pool | null = null;

export const getDbPool = (): Pool => {
  if (!pool) {
    pool = mariadb.createPool(poolConfig);
  }
  return pool;
};

/**
 * Execute a parameterized SQL query safely against MariaDB.
 * Direct string interpolation in SQL is strictly forbidden.
 */
let lastFailureTimestamp = 0;
const FAILURE_BACKOFF_MS = 15000;

export const query = async <T = unknown>(
  sql: string,
  params?: readonly unknown[] | unknown[]
): Promise<T> => {
  if (isCloudWithoutDb) {
    throw new Error("In-memory mode enabled (DB_DISABLED or cloud deployment without DB_HOST)");
  }
  if (Date.now() - lastFailureTimestamp < FAILURE_BACKOFF_MS) {
    throw new Error("MariaDB connection temporarily unreachable (circuit breaker fast-fail)");
  }
  const currentPool = getDbPool();
  let conn;
  try {
    conn = await currentPool.getConnection();
    const result = await conn.query(sql, params);
    return result as T;
  } catch (error: unknown) {
    lastFailureTimestamp = Date.now();
    const errorMsg = error instanceof Error ? error.message : "Unknown database error";
    console.error(`[MariaDB Error] Query failed: "${sql}". Reason: ${errorMsg}`);
    throw error;
  } finally {
    if (conn) {
      conn.release();
    }
  }
};

/**
 * Test connectivity to MariaDB instance.
 */
export const pingDatabase = async (): Promise<boolean> => {
  if (isCloudWithoutDb) {
    return false;
  }
  try {
    const result = await query<[{ ping: number }]>("SELECT 1 AS ping");
    return Array.isArray(result) && result.length > 0 && result[0].ping === 1;
  } catch (error: unknown) {
    const errorMsg = error instanceof Error ? error.message : "Connection refused";
    console.warn(`[MariaDB Warning] Database ping failed: ${errorMsg}`);
    return false;
  }
};

/**
 * Gracefully close the pool during shutdown.
 */
export const closeDatabase = async (): Promise<void> => {
  if (pool) {
    await pool.end();
    pool = null;
    console.log("[MariaDB] Connection pool successfully closed.");
  }
};

export const isDatabaseAvailable = (): boolean => Date.now() - lastFailureTimestamp >= FAILURE_BACKOFF_MS;
