import { query, isDatabaseAvailable } from "../db/connection";
import { TeacherMaterial, JetiqAuthService } from "../services/jetiqAuthService";

interface DbTeacherMaterialRow {
  id: string;
  discipline_id: string;
  discipline_title: string;
  title: string;
  type: "lecture" | "presentation" | "guideline" | "syllabus";
  type_label: string;
  teacher: string;
  semester: string;
  topic: string;
  pages_or_slides: string;
  source_url: string | null;
  summary: string;
  content: string;
  key_points_json: string | string[];
  imported_via?: "jetiq_api" | "manual" | "seed";
  jetiq_card_id?: number | null;
  created_at?: string;
  updated_at?: string;
}

export class TeacherMaterialsRepository {
  /** In-memory fallback and cache for ultra-fast response and offline resilience */
  private static memoryStore: Map<string, TeacherMaterial> = new Map();
  private static initialized = false;

  /**
   * Initializes the repository with seed data and creates the table in MariaDB if connected.
   */
  public static async init(): Promise<void> {
    if (this.initialized) return;

    // Seed in-memory store from authentic JetiqAuthService.TEACHER_MATERIALS_DB
    for (const m of JetiqAuthService.TEACHER_MATERIALS_DB) {
      this.memoryStore.set(m.id, { ...m, importedVia: "seed" });
    }
    this.initialized = true;

    // Try creating table and populating MariaDB if database is available
    if (isDatabaseAvailable()) {
      try {
        await this.ensureTableExists();
        await this.syncMemoryToDb();
      } catch (err: unknown) {
        console.warn("[TeacherMaterialsRepo] MariaDB sync skipped on startup:", (err as Error).message);
      }
    }
  }

  /**
   * Ensures the table exists in MariaDB.
   */
  public static async ensureTableExists(): Promise<void> {
    const createTableSql = `
      CREATE TABLE IF NOT EXISTS \`teacher_materials\` (
        \`id\` VARCHAR(64) PRIMARY KEY,
        \`discipline_id\` VARCHAR(64) NOT NULL,
        \`discipline_title\` VARCHAR(255) NOT NULL,
        \`title\` VARCHAR(255) NOT NULL,
        \`type\` ENUM('lecture', 'presentation', 'guideline', 'syllabus') NOT NULL DEFAULT 'lecture',
        \`type_label\` VARCHAR(100) NOT NULL DEFAULT 'Конспект лекції',
        \`teacher\` VARCHAR(150) NOT NULL,
        \`semester\` VARCHAR(100) NOT NULL,
        \`topic\` VARCHAR(255) NOT NULL,
        \`pages_or_slides\` VARCHAR(100) NOT NULL DEFAULT '12 стор.',
        \`source_url\` VARCHAR(500) NULL,
        \`summary\` TEXT NOT NULL,
        \`content\` LONGTEXT NOT NULL,
        \`key_points_json\` JSON NOT NULL,
        \`imported_via\` ENUM('jetiq_api', 'manual', 'seed') NOT NULL DEFAULT 'seed',
        \`jetiq_card_id\` INT NULL,
        \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX \`idx_tm_disc\` (\`discipline_id\`),
        INDEX \`idx_tm_type\` (\`type\`),
        INDEX \`idx_tm_teacher\` (\`teacher\`),
        INDEX \`idx_tm_imported\` (\`imported_via\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `;
    await query(createTableSql);
  }

  /**
   * Syncs in-memory materials to MariaDB if DB is available.
   */
  private static async syncMemoryToDb(): Promise<void> {
    try {
      console.log(`[TeacherMaterialsRepo] Ensuring ${this.memoryStore.size} authentic teacher materials in MariaDB...`);
      for (const item of this.memoryStore.values()) {
        await this.saveToDb(item);
      }
      console.log("[TeacherMaterialsRepo] ✅ MariaDB sync completed successfully.");
    } catch (e: unknown) {
      console.warn("[TeacherMaterialsRepo] syncMemoryToDb notice:", (e as Error).message);
    }
  }

  /**
   * Converts a database row to the typed TeacherMaterial interface.
   */
  private static mapRowToMaterial(row: DbTeacherMaterialRow): TeacherMaterial {
    let keyPoints: string[] = [];
    if (Array.isArray(row.key_points_json)) {
      keyPoints = row.key_points_json;
    } else if (typeof row.key_points_json === "string") {
      try {
        keyPoints = JSON.parse(row.key_points_json);
      } catch {
        keyPoints = [];
      }
    }

    return {
      id: row.id,
      disciplineId: row.discipline_id,
      disciplineTitle: row.discipline_title,
      title: row.title,
      type: row.type,
      typeLabel: row.type_label,
      teacher: row.teacher,
      semester: row.semester,
      topic: row.topic,
      pagesOrSlides: row.pages_or_slides,
      sourceUrl: row.source_url || undefined,
      summary: row.summary,
      content: row.content,
      keyPoints,
      importedVia: row.imported_via,
      jetiqCardId: row.jetiq_card_id || undefined,
    };
  }

  /**
   * Internal DB saver with parameterized query.
   */
  private static async saveToDb(m: TeacherMaterial): Promise<void> {
    const sql = `
      INSERT INTO teacher_materials (
        id, discipline_id, discipline_title, title, type, type_label,
        teacher, semester, topic, pages_or_slides, source_url,
        summary, content, key_points_json, imported_via, jetiq_card_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        discipline_id = VALUES(discipline_id),
        discipline_title = VALUES(discipline_title),
        title = VALUES(title),
        type = VALUES(type),
        type_label = VALUES(type_label),
        teacher = VALUES(teacher),
        semester = VALUES(semester),
        topic = VALUES(topic),
        pages_or_slides = VALUES(pages_or_slides),
        source_url = VALUES(source_url),
        summary = VALUES(summary),
        content = VALUES(content),
        key_points_json = VALUES(key_points_json),
        imported_via = VALUES(imported_via),
        jetiq_card_id = VALUES(jetiq_card_id),
        updated_at = CURRENT_TIMESTAMP
    `;
    const params = [
      m.id,
      m.disciplineId,
      m.disciplineTitle,
      m.title,
      m.type,
      m.typeLabel,
      m.teacher,
      m.semester,
      m.topic,
      m.pagesOrSlides,
      m.sourceUrl || null,
      m.summary,
      m.content,
      JSON.stringify(m.keyPoints || []),
      m.importedVia || "manual",
      m.jetiqCardId || null,
    ];
    await query(sql, params);
  }

  /**
   * Retrieves all materials, optionally filtered by discipline and/or type and/or search term.
   */
  public static async listMaterials(
    disciplineId?: string,
    type?: string,
    search?: string
  ): Promise<TeacherMaterial[]> {
    await this.init();

    // If database is available, query MariaDB
    if (isDatabaseAvailable()) {
      try {
        const conditions: string[] = [];
        const params: unknown[] = [];

        if (disciplineId && disciplineId !== "all") {
          conditions.push("discipline_id = ?");
          params.push(disciplineId.trim());
        }

        if (type && type !== "all") {
          conditions.push("type = ?");
          params.push(type.trim());
        }

        if (search && search.trim().length > 0) {
          conditions.push("(title LIKE ? OR topic LIKE ? OR teacher LIKE ? OR summary LIKE ?)");
          const sParam = `%${search.trim()}%`;
          params.push(sParam, sParam, sParam, sParam);
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
        const sql = `SELECT * FROM teacher_materials ${whereClause} ORDER BY created_at DESC, id ASC`;

        const rows = await query<DbTeacherMaterialRow[]>(sql, params);
        if (Array.isArray(rows) && rows.length > 0) {
          return rows.map((r) => this.mapRowToMaterial(r));
        }
      } catch (dbErr: unknown) {
        console.warn("[TeacherMaterialsRepo] DB list fallback to memoryStore:", (dbErr as Error).message);
      }
    }

    // In-memory fallback
    let items = Array.from(this.memoryStore.values());

    if (disciplineId && disciplineId !== "all") {
      items = items.filter((m) => m.disciplineId.toLowerCase() === disciplineId.trim().toLowerCase());
    }

    if (type && type !== "all") {
      items = items.filter((m) => m.type.toLowerCase() === type.trim().toLowerCase());
    }

    if (search && search.trim().length > 0) {
      const q = search.trim().toLowerCase();
      items = items.filter(
        (m) =>
          m.title.toLowerCase().includes(q) ||
          m.topic.toLowerCase().includes(q) ||
          m.teacher.toLowerCase().includes(q) ||
          m.summary.toLowerCase().includes(q)
      );
    }

    return items;
  }

  /**
   * Retrieves a single material by ID.
   */
  public static async getMaterialById(id: string): Promise<TeacherMaterial | null> {
    await this.init();

    if (isDatabaseAvailable()) {
      try {
        const sql = `SELECT * FROM teacher_materials WHERE id = ? LIMIT 1`;
        const rows = await query<DbTeacherMaterialRow[]>(sql, [id.trim()]);
        if (Array.isArray(rows) && rows.length > 0) {
          return this.mapRowToMaterial(rows[0]);
        }
      } catch (dbErr: unknown) {
        console.warn("[TeacherMaterialsRepo] DB getById fallback to memoryStore:", (dbErr as Error).message);
      }
    }

    return this.memoryStore.get(id.trim()) || null;
  }

  /**
   * Saves or updates a teacher material.
   */
  public static async saveMaterial(material: TeacherMaterial): Promise<void> {
    await this.init();

    // Update in memory immediately
    this.memoryStore.set(material.id, material);

    // Save to MariaDB if connected
    if (isDatabaseAvailable()) {
      try {
        await this.saveToDb(material);
      } catch (err: unknown) {
        console.error("[TeacherMaterialsRepo] Failed to save to MariaDB:", (err as Error).message);
      }
    }
  }

  /**
   * Saves multiple teacher materials in batch.
   */
  public static async saveManyMaterials(materials: TeacherMaterial[]): Promise<number> {
    await this.init();
    let saved = 0;
    for (const m of materials) {
      await this.saveMaterial(m);
      saved++;
    }
    return saved;
  }

  /**
   * Returns total count of materials.
   */
  public static async countMaterials(): Promise<number> {
    await this.init();
    if (isDatabaseAvailable()) {
      try {
        const rows = await query<[{ total: number }]>("SELECT COUNT(*) as total FROM teacher_materials");
        if (rows && rows[0]) return Number(rows[0].total);
      } catch {
        // Fallback to memory count
      }
    }
    return this.memoryStore.size;
  }

  /**
   * Returns material counts grouped by discipline_id in a single O(1) SQL query or single memory pass.
   */
  public static async countByDiscipline(): Promise<Map<string, number>> {
    await this.init();
    const counts = new Map<string, number>();

    if (isDatabaseAvailable()) {
      try {
        const rows = await query<Array<{ discipline_id: string; total: number }>>(
          "SELECT discipline_id, COUNT(*) as total FROM teacher_materials GROUP BY discipline_id"
        );
        if (Array.isArray(rows) && rows.length > 0) {
          for (const row of rows) {
            counts.set(row.discipline_id, Number(row.total) || 0);
          }
          return counts;
        }
      } catch {
        // Fallback to in-memory map
      }
    }

    for (const mat of this.memoryStore.values()) {
      counts.set(mat.disciplineId, (counts.get(mat.disciplineId) || 0) + 1);
    }
    return counts;
  }

  /**
   * Deletes a material by ID from both MariaDB (parameterized query) and in-memory store.
   */
  public static async deleteMaterial(materialId: string): Promise<boolean> {
    await this.init();
    const cleanId = materialId.trim();
    const existedInMem = this.memoryStore.delete(cleanId);

    if (isDatabaseAvailable()) {
      try {
        await query("DELETE FROM teacher_materials WHERE id = ?", [cleanId]);
        return true;
      } catch {
        // Fallback to memory result
      }
    }
    return existedInMem;
  }
}
