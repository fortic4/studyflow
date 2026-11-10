import { query } from "../db/connection";

export interface Course {
  id: string;
  title: string;
  teacher_name?: string | null;
  semester?: number | null;
  created_at?: Date;
  updated_at?: Date;
}

export interface Lab {
  id: string;
  course_id: string;
  lab_number: number;
  theme: string;
  goal?: string | null;
  task_description?: string | null;
  created_at?: Date;
  updated_at?: Date;
}

export interface MaterialCache {
  id: string;
  lab_id: string;
  material_type?: string;
  source_url?: string | null;
  raw_content?: string | null;
  cached_at?: Date;
}

export class JetiqRepository {
  /**
   * Save or update course in MariaDB cache using parameterized query.
   */
  public static async saveCourse(course: Course): Promise<void> {
    const sql = `
      INSERT INTO courses (id, title, teacher_name, semester)
      VALUES (?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        title = VALUES(title),
        teacher_name = VALUES(teacher_name),
        semester = VALUES(semester),
        updated_at = CURRENT_TIMESTAMP
    `;
    const params = [
      course.id,
      course.title,
      course.teacher_name || null,
      course.semester || null,
    ];
    await query(sql, params);
  }

  /**
   * Retrieve all cached courses.
   */
  public static async listCourses(): Promise<Course[]> {
    const sql = `SELECT id, title, teacher_name, semester, created_at, updated_at FROM courses ORDER BY title ASC`;
    const rows = await query<Course[]>(sql);
    return Array.isArray(rows) ? rows : [];
  }

  /**
   * Find course by ID.
   */
  public static async getCourseById(id: string): Promise<Course | null> {
    const sql = `SELECT id, title, teacher_name, semester, created_at, updated_at FROM courses WHERE id = ? LIMIT 1`;
    const rows = await query<Course[]>(sql, [id]);
    return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
  }

  /**
   * Save or update lab in MariaDB cache using parameterized query.
   */
  public static async saveLab(lab: Lab): Promise<void> {
    const sql = `
      INSERT INTO labs (id, course_id, lab_number, theme, goal, task_description)
      VALUES (?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        theme = VALUES(theme),
        goal = VALUES(goal),
        task_description = VALUES(task_description),
        updated_at = CURRENT_TIMESTAMP
    `;
    const params = [
      lab.id,
      lab.course_id,
      lab.lab_number,
      lab.theme,
      lab.goal || null,
      lab.task_description || null,
    ];
    await query(sql, params);
  }

  /**
   * List labs for a specific course.
   */
  public static async getLabsByCourseId(courseId: string): Promise<Lab[]> {
    const sql = `
      SELECT id, course_id, lab_number, theme, goal, task_description, created_at, updated_at
      FROM labs
      WHERE course_id = ?
      ORDER BY lab_number ASC
    `;
    const rows = await query<Lab[]>(sql, [courseId]);
    return Array.isArray(rows) ? rows : [];
  }

  /**
   * Get specific lab by course and lab number.
   */
  public static async getLabByNumber(courseId: string, labNumber: number): Promise<Lab | null> {
    const sql = `
      SELECT id, course_id, lab_number, theme, goal, task_description, created_at, updated_at
      FROM labs
      WHERE course_id = ? AND lab_number = ?
      LIMIT 1
    `;
    const rows = await query<Lab[]>(sql, [courseId, labNumber]);
    return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
  }

  /**
   * Cache lab materials (e.g. guidelines from ir.lib.vntu.edu.ua).
   */

  /**
   * List all labs from MariaDB.
   */
  public static async listAllLabs(): Promise<Array<Lab & { deadline?: string | null }>> {
    try {
      const sql = `
        SELECT id, course_id, lab_number, theme, goal, task_description, created_at, updated_at
        FROM labs
        ORDER BY course_id, lab_number ASC
      `;
      const rows = await query<any[]>(sql, []);
      return Array.isArray(rows) ? rows : [];
    } catch {
      return [];
    }
  }

  public static async saveMaterial(material: MaterialCache): Promise<void> {
    const sql = `
      INSERT INTO materials_cache (id, lab_id, material_type, source_url, raw_content)
      VALUES (?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        source_url = VALUES(source_url),
        raw_content = VALUES(raw_content),
        cached_at = CURRENT_TIMESTAMP
    `;
    const params = [
      material.id,
      material.lab_id,
      material.material_type || "guideline",
      material.source_url || null,
      material.raw_content || null,
    ];
    await query(sql, params);
  }

  /**
   * Get materials for a lab.
   */
  public static async getMaterialsByLabId(labId: string): Promise<MaterialCache[]> {
    const sql = `
      SELECT id, lab_id, material_type, source_url, raw_content, cached_at
      FROM materials_cache
      WHERE lab_id = ?
    `;
    const rows = await query<MaterialCache[]>(sql, [labId]);
    return Array.isArray(rows) ? rows : [];
  }
}
