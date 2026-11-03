import { query } from "../db/connection";

export interface Teacher {
  id: string;
  full_name: string;
  department: string;
  email?: string | null;
  academic_title?: string | null;
  jetiq_profile_url?: string | null;
  created_at?: Date;
  updated_at?: Date;
}

export interface Lecture {
  id: string;
  course_id: string;
  lecture_number: number;
  title: string;
  summary?: string | null;
  content?: string | null;
  source_url?: string | null;
  created_at?: Date;
  updated_at?: Date;
}

export interface Presentation {
  id: string;
  course_id: string;
  lecture_id?: string | null;
  title: string;
  file_type?: string;
  file_url?: string | null;
  extracted_text?: string | null;
  created_at?: Date;
  updated_at?: Date;
}

export class KnowledgeBaseRepository {
  /**
   * Upsert teacher profile in MariaDB using parameterized query.
   */
  public static async saveTeacher(teacher: Teacher): Promise<void> {
    const sql = `
      INSERT INTO teachers (id, full_name, department, email, academic_title, jetiq_profile_url)
      VALUES (?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        full_name = VALUES(full_name),
        department = VALUES(department),
        email = VALUES(email),
        academic_title = VALUES(academic_title),
        jetiq_profile_url = VALUES(jetiq_profile_url),
        updated_at = CURRENT_TIMESTAMP
    `;
    const params = [
      teacher.id,
      teacher.full_name,
      teacher.department,
      teacher.email || null,
      teacher.academic_title || null,
      teacher.jetiq_profile_url || null,
    ];
    await query(sql, params);
  }

  public static async listTeachers(): Promise<Teacher[]> {
    const sql = `SELECT * FROM teachers ORDER BY full_name ASC`;
    const rows = await query<Teacher[]>(sql);
    return Array.isArray(rows) ? rows : [];
  }

  public static async getTeacherById(id: string): Promise<Teacher | null> {
    const sql = `SELECT * FROM teachers WHERE id = ? LIMIT 1`;
    const rows = await query<Teacher[]>(sql, [id]);
    return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
  }

  /**
   * Upsert lecture in MariaDB.
   */
  public static async saveLecture(lecture: Lecture): Promise<void> {
    const sql = `
      INSERT INTO lectures (id, course_id, lecture_number, title, summary, content, source_url)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        title = VALUES(title),
        summary = VALUES(summary),
        content = VALUES(content),
        source_url = VALUES(source_url),
        updated_at = CURRENT_TIMESTAMP
    `;
    const params = [
      lecture.id,
      lecture.course_id,
      lecture.lecture_number,
      lecture.title,
      lecture.summary || null,
      lecture.content || null,
      lecture.source_url || null,
    ];
    await query(sql, params);
  }

  public static async getLecturesByCourseId(courseId: string): Promise<Lecture[]> {
    try {
      const sql = `
        SELECT * FROM lectures
        WHERE course_id = ?
        ORDER BY lecture_number ASC
      `;
      const rows = await query<Lecture[]>(sql, [courseId]);
      return Array.isArray(rows) ? rows : [];
    } catch {
      return [];
    }
  }

  

  /**
   * Upsert presentation in MariaDB.
   */
  public static async savePresentation(pres: Presentation): Promise<void> {
    const sql = `
      INSERT INTO presentations (id, course_id, lecture_id, title, file_type, file_url, extracted_text)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        title = VALUES(title),
        file_type = VALUES(file_type),
        file_url = VALUES(file_url),
        extracted_text = VALUES(extracted_text),
        updated_at = CURRENT_TIMESTAMP
    `;
    const params = [
      pres.id,
      pres.course_id,
      pres.lecture_id || null,
      pres.title,
      pres.file_type || "pptx",
      pres.file_url || null,
      pres.extracted_text || null,
    ];
    await query(sql, params);
  }

  public static async getPresentationsByCourseId(courseId: string): Promise<Presentation[]> {
    try {
      const sql = `
        SELECT * FROM presentations
        WHERE course_id = ?
        ORDER BY title ASC
      `;
      const rows = await query<Presentation[]>(sql, [courseId]);
      return Array.isArray(rows) ? rows : [];
    } catch {
      return [];
    }
  }

  /**
   * Aggregates complete course context (lectures, presentations, lab details)
   * into a formatted prompt context string for Qwen AI model.
   */
  public static async getAiContextForCourse(courseId: string, labNumber?: number): Promise<string> {
    const lectures = await this.getLecturesByCourseId(courseId);
    const presentations = await this.getPresentationsByCourseId(courseId);

    const parts: string[] = [];

    if (lectures.length > 0) {
      parts.push("=== МАТЕРІАЛИ ЛЕКЦІЙ ===");
      for (const lec of lectures) {
        parts.push(`Лекція №${lec.lecture_number}: "${lec.title}"`);
        if (lec.summary) parts.push(`Короткий опис: ${lec.summary}`);
        if (lec.content) parts.push(`Зміст: ${lec.content.substring(0, 1000)}...`);
      }
    }

    if (presentations.length > 0) {
      parts.push("\n=== МАТЕРІАЛИ ПРЕЗЕНТАЦІЙ / СЛАЙДІВ ===");
      for (const pres of presentations) {
        parts.push(`Презентація: "${pres.title}"`);
        if (pres.extracted_text) parts.push(`Ключові тези: ${pres.extracted_text.substring(0, 800)}...`);
      }
    }

    return parts.join("\n\n");
  }
}
