import { query } from "../db/connection";

export type UserRole = "student" | "teacher" | "admin";

export interface User {
  id: number;
  username: string;
  email: string | null;
  password_hash: string;
  role: UserRole;
  created_at: Date;
  updated_at: Date;
}

export interface CreateUserDto {
  username: string;
  email?: string;
  passwordHash: string;
  role?: UserRole;
}

export class UserRepository {
  /**
   * Create a new user using parameterized SQL query.
   */
  public static async create(data: CreateUserDto): Promise<number> {
    const sql = `
      INSERT INTO users (username, email, password_hash, role)
      VALUES (?, ?, ?, ?)
    `;
    const params = [
      data.username,
      data.email || null,
      data.passwordHash,
      data.role || "student",
    ];

    const result = await query<{ insertId: number }>(sql, params);
    return result.insertId;
  }

  /**
   * Find a user by unique username.
   */
  public static async findByUsername(username: string): Promise<User | null> {
    const sql = `
      SELECT id, username, email, password_hash, role, created_at, updated_at
      FROM users
      WHERE username = ?
      LIMIT 1
    `;
    const rows = await query<User[]>(sql, [username]);
    if (Array.isArray(rows) && rows.length > 0) {
      return rows[0];
    }
    return null;
  }

  /**
   * Find a user by primary ID.
   */
  public static async findById(id: number): Promise<User | null> {
    const sql = `
      SELECT id, username, email, password_hash, role, created_at, updated_at
      FROM users
      WHERE id = ?
      LIMIT 1
    `;
    const rows = await query<User[]>(sql, [id]);
    if (Array.isArray(rows) && rows.length > 0) {
      return rows[0];
    }
    return null;
  }

  /**
   * List users with pagination.
   */
  public static async list(limit: number = 20, offset: number = 0): Promise<User[]> {
    const sql = `
      SELECT id, username, email, password_hash, role, created_at, updated_at
      FROM users
      ORDER BY id ASC
      LIMIT ? OFFSET ?
    `;
    const rows = await query<User[]>(sql, [Number(limit), Number(offset)]);
    return Array.isArray(rows) ? rows : [];
  }
}
