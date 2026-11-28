import crypto from "node:crypto";
import { query } from "../db/connection";
import { AiService } from "./aiService";
import { LectureQuizQuestion } from "./aiValidation";
import { TeacherMaterialsRepository } from "../repositories/teacherMaterialsRepository";
import { MaterialAnalysisService } from "./materialAnalysisService";

export interface QuizBankItem {
  id: number | string;
  disciplineId: number | string;
  title: string;
  kind: "quick" | "focus" | "exam" | "teacher";
  scope: "shared" | "personal";
  status: "approved" | "draft" | "hidden" | "stale";
  paramsHash: string;
  variantNo: number;
  timesTaken: number;
  avgPercent?: number;
  ratingUp: number;
  ratingDown: number;
  questions: LectureQuizQuestion[];
  isFromBank: boolean;
}

export interface QuizGenerationParams {
  disciplineId: string;
  disciplineTitle: string;
  kind: "quick" | "focus" | "exam";
  count: number;
  userId: string;
  weakTopics?: string[];
  contentVersionHash?: string;
  skillVersion?: string;
  forceNew?: boolean;
}

// In-memory bank cache for offline / fallback environments
const inMemoryQuizzes: QuizBankItem[] = [];
const inMemoryCompletedQuizIds = new Set<string>(); // "userId:quizId"

export class QuizBankService {
  /**
   * Generates a stable params_hash based on normalized quiz parameters and content version.
   */
  public static computeParamsHash(params: {
    disciplineId: string;
    kind: string;
    count: number;
    contentVersionHash?: string;
    skillVersion?: string;
  }): string {
    const raw = [
      params.disciplineId.trim().toLowerCase(),
      params.kind.trim().toLowerCase(),
      params.count.toString(),
      params.contentVersionHash || "v1",
      params.skillVersion || "1.0",
    ].join(":");

    return crypto.createHash("sha256").update(raw).digest("hex");
  }

  /**
   * Finds an existing approved quiz in the shared bank that the student hasn't taken yet.
   */
  public static async findReusableQuiz(
    disciplineId: string,
    paramsHash: string,
    userId: string
  ): Promise<QuizBankItem | null> {
    // 1. Check in-memory bank
    const memCandidate = inMemoryQuizzes.find(
      (q) =>
        String(q.disciplineId) === String(disciplineId) &&
        q.paramsHash === paramsHash &&
        q.scope === "shared" &&
        q.status === "approved" &&
        !inMemoryCompletedQuizIds.has(`${userId}:${q.id}`)
    );

    if (memCandidate) {
      return { ...memCandidate, isFromBank: true };
    }

    // 2. Query MariaDB
    try {
      const sql = `
        SELECT q.id, q.discipline_id, q.title, q.kind, q.scope, q.status,
               q.params_hash, q.variant_no, q.times_taken, q.avg_percent,
               q.rating_up, q.rating_down
        FROM quizzes q
        WHERE q.discipline_id = ?
          AND q.params_hash = ?
          AND q.scope = 'shared'
          AND q.status = 'approved'
          AND NOT EXISTS (
            SELECT 1 FROM quiz_attempts a
            WHERE a.quiz_id = q.id AND a.user_id = ? AND a.score IS NOT NULL
          )
        ORDER BY (q.rating_up - 2 * q.rating_down) DESC, q.times_taken ASC
        LIMIT 1
      `;
      const rows = await query<any[]>(sql, [disciplineId, paramsHash, userId]);
      if (Array.isArray(rows) && rows.length > 0) {
        const row = rows[0];
        const questions = await this.getQuizQuestions(row.id);
        if (questions.length > 0) {
          return {
            id: row.id,
            disciplineId: row.discipline_id,
            title: row.title,
            kind: row.kind,
            scope: row.scope,
            status: row.status,
            paramsHash: row.params_hash,
            variantNo: row.variant_no,
            timesTaken: row.times_taken,
            avgPercent: row.avg_percent,
            ratingUp: row.rating_up,
            ratingDown: row.rating_down,
            questions,
            isFromBank: true,
          };
        }
      }
    } catch {
      // MariaDB fallback
    }

    return null;
  }

  /**
   * Retrieves questions belonging to a bank quiz.
   */
  public static async getQuizQuestions(quizId: number | string): Promise<LectureQuizQuestion[]> {
    try {
      const sql = `
        SELECT id, position, question, options_json, correct_json, explanation, topic, source_quote
        FROM quiz_bank_questions
        WHERE quiz_id = ?
        ORDER BY position ASC
      `;
      const rows = await query<any[]>(sql, [quizId]);
      if (Array.isArray(rows) && rows.length > 0) {
        return rows.map((r) => {
          let options: string[] = [];
          try {
            options = typeof r.options_json === "string" ? JSON.parse(r.options_json) : r.options_json;
          } catch {
            options = ["Варіант 1", "Варіант 2"];
          }
          let correctOptionIndex = 0;
          try {
            const parsed = typeof r.correct_json === "string" ? JSON.parse(r.correct_json) : r.correct_json;
            correctOptionIndex = typeof parsed === "number" ? parsed : 0;
          } catch {
            correctOptionIndex = 0;
          }

          return {
            id: Number(r.position) || 1,
            question: r.question,
            options,
            correctOptionIndex,
            explanation: r.explanation,
            sourceQuote: r.source_quote || "",
            topic: r.topic || "",
          };
        });
      }
    } catch {
      // Fallback
    }

    const inMem = inMemoryQuizzes.find((q) => String(q.id) === String(quizId));
    return inMem ? inMem.questions : [];
  }

  /**
   * Saves a newly generated quiz into the shared bank for all students of this discipline.
   */
  public static async saveToBank(params: {
    disciplineId: string;
    title: string;
    kind: "quick" | "focus" | "exam";
    paramsHash: string;
    variantNo?: number;
    questions: LectureQuizQuestion[];
    ownerUserId?: string;
  }): Promise<QuizBankItem> {
    const { disciplineId, title, kind, paramsHash, questions, ownerUserId } = params;
    const variantNo = params.variantNo || 1;
    // MariaDB ENUM supports ('quick','focus','teacher') — map 'exam' safely to 'focus' in SQL
    const dbKind = kind === "exam" ? "focus" : kind;

    let insertedId: number | string = `bank_${Date.now()}_${Math.floor(Math.random() * 1000)}`;

    try {
      const quizSql = `
        INSERT INTO quizzes (discipline_id, title, kind, source, status, scope, owner_user_id, params_hash, variant_no, content_version_hash, created_at)
        VALUES (?, ?, ?, 'ai', 'approved', 'shared', ?, ?, ?, '', NOW())
      `;
      const res = await query<{ insertId?: number }>(quizSql, [disciplineId, title, dbKind, ownerUserId || null, paramsHash, variantNo]);
      if (res && res.insertId) {
        insertedId = res.insertId;
      }

      for (let i = 0; i < questions.length; i++) {
        const q = questions[i];
        const qSql = `
          INSERT INTO quiz_bank_questions (quiz_id, position, type, question, options_json, correct_json, explanation, topic, source_quote)
          VALUES (?, ?, 'single', ?, ?, ?, ?, ?, ?)
        `;
        await query(qSql, [
          insertedId,
          i + 1,
          q.question,
          JSON.stringify(q.options),
          JSON.stringify(q.correctOptionIndex),
          q.explanation,
          q.topic || "",
          q.sourceQuote || "",
        ]);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[QuizBankService] Could not persist to MariaDB (${msg}); kept in memory.`);
    }

    const item: QuizBankItem = {
      id: insertedId,
      disciplineId,
      title,
      kind,
      scope: "shared",
      status: "approved",
      paramsHash,
      variantNo,
      timesTaken: 0,
      ratingUp: 0,
      ratingDown: 0,
      questions,
      isFromBank: false,
    };

    inMemoryQuizzes.push(item);
    return item;
  }

  /**
   * Builds a compact digest of real teacher materials for AI quiz generation.
   */
  private static async buildMaterialsDigest(disciplineId: string): Promise<string> {
    const materials = await TeacherMaterialsRepository.listMaterials(disciplineId);
    if (materials.length === 0) return "";

    return materials
      .slice(0, 8)
      .map((m) => {
        const kp = m.keyPoints.slice(0, 3).join("; ");
        return `[${m.typeLabel}] ${m.title} (${m.teacher})\nОпис: ${m.summary}\nТези: ${kp}\nФрагмент: ${m.content.slice(0, 320)}`;
      })
      .join("\n---\n");
  }

  /**
   * High-level entry point for generating or retrieving a real interactive quiz:
   * 1. Checks shared bank first (instant, 0 AI cost, 0 quota used) unless forceNew=true.
   * 2. Uses real teacher materials + Qwen/Gemini AI (when configured) with instant NLP/curriculum synthesis fallback.
   */
  public static async prepareQuiz(params: QuizGenerationParams): Promise<QuizBankItem> {
    const paramsHash = this.computeParamsHash({
      disciplineId: params.disciplineId,
      kind: params.kind,
      count: params.count,
      contentVersionHash: params.contentVersionHash || "v2_material_grounded",
      skillVersion: params.skillVersion || "2.0",
    });

    // 1. Search shared bank unless forceNew is explicitly requested
    if (!params.forceNew) {
      const existing = await this.findReusableQuiz(params.disciplineId, paramsHash, params.userId);
      if (existing) {
        console.log(`[QuizBank] HIT: Found reusable quiz #${existing.id} for user ${params.userId}. Zero AI cost!`);
        return existing;
      }
    }

    // 2. Bank MISS (or forceNew): Build real material-grounded questions
    console.log(`[QuizBank] Generating material-grounded quiz for "${params.disciplineTitle}" (${params.count} questions)...`);
    const materialsDigest = await this.buildMaterialsDigest(params.disciplineId);

    let questions: LectureQuizQuestion[] | null = null;
    if (materialsDigest.length > 0) {
      questions = await AiService.generateMaterialGroundedQuiz({
        disciplineTitle: params.disciplineTitle,
        count: params.count,
        weakTopics: params.weakTopics,
        materialsDigest,
        userIdentifier: params.userId,
      });
    }

    if (!questions || questions.length < Math.min(3, params.count)) {
      questions = await MaterialAnalysisService.synthesizeDisciplineQuizPool({
        disciplineId: params.disciplineId,
        disciplineTitle: params.disciplineTitle,
        count: params.count,
        weakTopics: params.weakTopics,
      });
    }

    const kindLabelMap: Record<QuizGenerationParams["kind"], string> = {
      quick: "Швидкий квіз",
      focus: "Фокус-квіз",
      exam: "Екзаменаційний квіз",
    };

    // 3. Save to shared bank
    const saved = await this.saveToBank({
      disciplineId: params.disciplineId,
      title: `${params.disciplineTitle} (${kindLabelMap[params.kind]})`,
      kind: params.kind,
      paramsHash,
      variantNo: params.forceNew ? Math.floor(Date.now() % 1000) : 1,
      questions,
      ownerUserId: params.userId,
    });

    return saved;
  }

  /**
   * Optimized single-pass pack generator for /api/subjects/:id/prepare:
   * Prepares ONE master 25-question pool (cached in shared bank) and slices Quick (10), Focus (15), and Exam (25)
   * so every quiz tier is substantial.
   */
  public static async prepareDisciplineQuizPack(params: {
    disciplineId: string;
    disciplineTitle: string;
    userId: string;
    weakTopics?: string[];
    forceNew?: boolean;
  }): Promise<{
    quick: QuizBankItem;
    focus: QuizBankItem;
    exam: QuizBankItem;
    masterQuestions: LectureQuizQuestion[];
  }> {
    const masterExam = await this.prepareQuiz({
      disciplineId: params.disciplineId,
      disciplineTitle: params.disciplineTitle,
      kind: "exam",
      count: 25,
      userId: params.userId,
      weakTopics: params.weakTopics,
      forceNew: params.forceNew,
    });

    const masterQuestions = masterExam.questions;

    const quickQuestions = masterQuestions.slice(0, 10).map((q, idx) => ({ ...q, id: idx + 1 }));
    const focusQuestions = masterQuestions.slice(0, 15).map((q, idx) => ({ ...q, id: idx + 1 }));

    const quick: QuizBankItem = {
      ...masterExam,
      id: `${masterExam.id}_quick`,
      title: `${params.disciplineTitle} (Базовий блок — 10 питань)`,
      kind: "quick",
      questions: quickQuestions,
    };

    const focus: QuizBankItem = {
      ...masterExam,
      id: `${masterExam.id}_focus`,
      title: `${params.disciplineTitle} (Фокус-модуль — 15 питань)`,
      kind: "focus",
      questions: focusQuestions,
    };

    return {
      quick,
      focus,
      exam: masterExam,
      masterQuestions,
    };
  }

  /**
   * Marks a quiz as completed by a student.
   */
  public static recordCompletion(userId: string, quizId: number | string): void {
    inMemoryCompletedQuizIds.add(`${userId}:${quizId}`);
  }

  /**
   * Resets in-memory storage (for testing / admin cache refresh).
   */
  public static resetMemory(): void {
    inMemoryQuizzes.length = 0;
    inMemoryCompletedQuizIds.clear();
  }

  public static getAdminBankSummary(): {
    totalBankQuizzes: number;
    completedAttemptsInMemory: number;
    items: Array<{
      id: number | string;
      disciplineId: number | string;
      title: string;
      kind: string;
      questionsCount: number;
      timesTaken: number;
    }>;
  } {
    return {
      totalBankQuizzes: inMemoryQuizzes.length,
      completedAttemptsInMemory: inMemoryCompletedQuizIds.size,
      items: inMemoryQuizzes.slice(-30).reverse().map((q) => ({
        id: q.id,
        disciplineId: q.disciplineId,
        title: q.title,
        kind: q.kind,
        questionsCount: q.questions.length,
        timesTaken: q.timesTaken,
      })),
    };
  }
}
