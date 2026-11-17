import crypto from "node:crypto";
import { query } from "../db/connection";
import { AiService } from "./aiService";
import { LectureQuizQuestion } from "./aiValidation";

export interface QuizBankItem {
  id: number | string;
  disciplineId: number | string;
  title: string;
  kind: "quick" | "focus" | "teacher";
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
  kind: "quick" | "focus";
  count: number;
  userId: string;
  weakTopics?: string[];
  contentVersionHash?: string;
  skillVersion?: string;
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
    kind: "quick" | "focus";
    paramsHash: string;
    variantNo?: number;
    questions: LectureQuizQuestion[];
    ownerUserId?: string;
  }): Promise<QuizBankItem> {
    const { disciplineId, title, kind, paramsHash, questions, ownerUserId } = params;
    const variantNo = params.variantNo || 1;

    let insertedId: number | string = `bank_${Date.now()}_${Math.floor(Math.random() * 1000)}`;

    try {
      const quizSql = `
        INSERT INTO quizzes (discipline_id, title, kind, source, status, scope, owner_user_id, params_hash, variant_no, content_version_hash, created_at)
        VALUES (?, ?, ?, 'ai', 'approved', 'shared', ?, ?, ?, '', NOW())
      `;
      const res = await query<any>(quizSql, [disciplineId, title, kind, ownerUserId || null, paramsHash, variantNo]);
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
   * High-level entry point for "Підготуватися":
   * 1. Checks shared bank first (instant, 0 AI cost, 0 quota used).
   * 2. If absent, generates via Qwen AI and persists to bank.
   */
  public static async prepareQuiz(params: QuizGenerationParams): Promise<QuizBankItem> {
    const paramsHash = this.computeParamsHash({
      disciplineId: params.disciplineId,
      kind: params.kind,
      count: params.count,
      contentVersionHash: params.contentVersionHash,
      skillVersion: params.skillVersion,
    });

    // 1. Search shared bank
    const existing = await this.findReusableQuiz(params.disciplineId, paramsHash, params.userId);
    if (existing) {
      console.log(`[QuizBank] HIT: Found reusable quiz #${existing.id} for user ${params.userId}. Zero AI cost!`);
      return existing;
    }

    // 2. Bank MISS: Generate via AI
    console.log(`[QuizBank] MISS: Generating fresh quiz for ${params.disciplineTitle} (${params.count} questions)...`);
    const aiTopic = params.weakTopics && params.weakTopics.length > 0
      ? `${params.disciplineTitle}: ${params.weakTopics.join(", ")}`
      : params.disciplineTitle;

    const rawQuestions = await AiService.generateQuizQuestions(aiTopic, params.count);
    const questions: LectureQuizQuestion[] = rawQuestions.map((q, idx) => ({
      id: q.id || idx + 1,
      question: q.question,
      options: q.options,
      correctOptionIndex: q.correctOptionIndex,
      explanation: q.explanation,
      sourceQuote: (q as any).sourceQuote || `Матеріали дисципліни ${params.disciplineTitle}`,
      topic: (q as any).topic || params.disciplineTitle,
    }));

    // 3. Save to shared bank
    const saved = await this.saveToBank({
      disciplineId: params.disciplineId,
      title: `${params.disciplineTitle} (${params.kind === "quick" ? "Швидкий квіз" : "Фокус"})`,
      kind: params.kind,
      paramsHash,
      questions,
      ownerUserId: params.userId,
    });

    return saved;
  }

  /**
   * Marks a quiz as completed by a student.
   */
  public static recordCompletion(userId: string, quizId: number | string): void {
    inMemoryCompletedQuizIds.add(`${userId}:${quizId}`);
  }

  /**
   * Resets in-memory storage (for testing).
   */
  public static resetMemory(): void {
    inMemoryQuizzes.length = 0;
    inMemoryCompletedQuizIds.clear();
  }
}
