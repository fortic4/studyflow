import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { z } from "zod";
import { TeacherMaterial } from "./jetiqAuthService";
import { TeacherMaterialsRepository } from "../repositories/teacherMaterialsRepository";
import { DisciplineKnowledgeAnalyzer, cleanMaterialTopic } from "./disciplineKnowledgeAnalyzer";
import { MaterialAnalysisService } from "./materialAnalysisService";
import { AiService } from "./aiService";

export const CanonicalConceptSchema = z.object({
  id: z.string(),
  term: z.string().min(2),
  definition: z.string().min(5),
  category: z.enum(["term", "formula", "rule", "pitfall"]),
  formulaExpression: z.string().optional(),
});

export const CanonicalQuizItemSchema = z.object({
  id: z.number().int().positive(),
  question: z.string().min(5),
  options: z.array(z.string().min(1)).min(4).max(4),
  correctOptionIndex: z.number().int().min(0).max(3),
  explanation: z.string(),
  sourceQuote: z.string(),
  topic: z.string(),
});

export const CanonicalModuleSchema = z.object({
  moduleId: z.string(),
  index: z.number().int().positive(),
  title: z.string().min(2),
  summary: z.string(),
  estimatedMinutes: z.number().int().positive(),
  concepts: z.array(CanonicalConceptSchema),
  controlQuestions: z.array(
    z.object({
      question: z.string(),
      expectedAnswer: z.string(),
      difficulty: z.enum(["базове", "середнє", "складне"]),
    })
  ),
  quizBank: z.array(CanonicalQuizItemSchema),
});

export const CanonicalLabTemplateSchema = z.object({
  labNumber: z.number().int().positive(),
  theme: z.string(),
  goal: z.string(),
  tasks: z.array(z.string()),
  controlQuestions: z.array(
    z.object({
      question: z.string(),
      answer: z.string(),
    })
  ),
});

export const CanonicalMaterialJsonSchema = z.object({
  schemaVersion: z.literal("2.0"),
  materialId: z.string(),
  compiledAt: z.string(),
  fingerprint: z.string(),
  compilerMode: z.enum(["ai_json", "nlp_structured", "imported_json"]),
  metadata: z.object({
    disciplineId: z.string(),
    disciplineTitle: z.string(),
    title: z.string(),
    cleanTopic: z.string(),
    type: z.enum(["lecture", "presentation", "guideline", "syllabus"]),
    teacher: z.string(),
    semester: z.string(),
    wordCount: z.number().int().nonnegative(),
    estimatedMinutes: z.number().int().positive(),
    difficultyLevel: z.number().int().min(1).max(5),
    readinessScore: z.number().int().min(0).max(100),
  }),
  executiveSummary: z.string(),
  modules: z.array(CanonicalModuleSchema).min(1),
  labTemplate: CanonicalLabTemplateSchema.optional(),
  flashcardSeeds: z.array(
    z.object({
      front: z.string(),
      back: z.string(),
      hint: z.string(),
      explanation: z.string(),
      category: z.string(),
      cardType: z.enum(["term", "formula", "defense", "pitfall"]),
    })
  ),
  stats: z.object({
    modulesCount: z.number().int().nonnegative(),
    conceptsCount: z.number().int().nonnegative(),
    formulasCount: z.number().int().nonnegative(),
    controlQuestionsCount: z.number().int().nonnegative(),
    quizQuestionsCount: z.number().int().nonnegative(),
  }),
});

export type CanonicalMaterialJson = z.infer<typeof CanonicalMaterialJsonSchema>;

const JSON_STORE_DIR = path.resolve(__dirname, "../../data/materials_json");

/**
 * Minimal pure-Node ZIP Archive entry extractor (using built-in zlib)
 * to extract XML text from .docx (word/document.xml) and .pptx (ppt/slides/slide*.xml)
 * without requiring native C++ addons.
 */
function extractXmlFilesFromZipBuffer(zipBuf: Buffer, pathFilter: (entryName: string) => boolean): Array<{ name: string; content: string }> {
  const results: Array<{ name: string; content: string }> = [];
  let eocdOffset = -1;
  const maxCommentSearch = Math.max(0, zipBuf.length - 65557);

  for (let i = zipBuf.length - 22; i >= maxCommentSearch; i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return results;

  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
  const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);
  let ptr = cdOffset;

  for (let idx = 0; idx < totalEntries && ptr + 46 <= zipBuf.length; idx++) {
    if (zipBuf.readUInt32LE(ptr) !== 0x02014b50) break;
    const compressionMethod = zipBuf.readUInt16LE(ptr + 10);
    const compressedSize = zipBuf.readUInt32LE(ptr + 20);
    const fileNameLen = zipBuf.readUInt16LE(ptr + 28);
    const extraLen = zipBuf.readUInt16LE(ptr + 30);
    const commentLen = zipBuf.readUInt16LE(ptr + 32);
    const localHeaderOffset = zipBuf.readUInt32LE(ptr + 42);
    const entryName = zipBuf.subarray(ptr + 46, ptr + 46 + fileNameLen).toString("utf-8");

    if (pathFilter(entryName) && localHeaderOffset + 30 <= zipBuf.length) {
      const localNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
      const localExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const dataEnd = dataStart + compressedSize;
      if (dataEnd <= zipBuf.length) {
        const slice = zipBuf.subarray(dataStart, dataEnd);
        try {
          const rawBuf =
            compressionMethod === 0
              ? slice
              : compressionMethod === 8
                ? zlib.inflateRawSync(slice)
                : null;
          if (rawBuf) {
            results.push({ name: entryName, content: rawBuf.toString("utf-8") });
          }
        } catch {
          // Skip malformed compressed entry
        }
      }
    }

    ptr += 46 + fileNameLen + extraLen + commentLen;
  }

  return results;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

export class MaterialJsonCompilerService {
  private static memoryCache = new Map<string, CanonicalMaterialJson>();

  private static ensureStoreDir(): void {
    try {
      if (!fs.existsSync(JSON_STORE_DIR)) {
        fs.mkdirSync(JSON_STORE_DIR, { recursive: true });
      }
    } catch {
      // Read-only cloud FS fallback: memoryCache still works seamlessly
    }
  }

  private static safeFileKey(materialId: string): string {
    return materialId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
  }

  private static computeFingerprint(material: TeacherMaterial): string {
    return crypto
      .createHash("sha256")
      .update(`${material.id}:${material.title}:${(material.content || "").length}:${material.summary || ""}`)
      .digest("hex")
      .slice(0, 16);
  }

  /**
   * Extracts clean structured plain text (or pre-formatted JSON) from an uploaded teacher file
   * (.docx, .pptx, .txt, .md, .json).
   */
  public static extractContentFromUploadedFile(params: {
    fileName: string;
    dataBase64: string;
  }): {
    extractedText: string;
    detectedType: "lecture" | "presentation" | "guideline" | "syllabus";
    preParsedJson?: Record<string, unknown>;
    pagesOrSlidesLabel: string;
  } {
    const cleanBase64 = params.dataBase64.includes(",")
      ? params.dataBase64.split(",")[1]
      : params.dataBase64;
    const buffer = Buffer.from(cleanBase64, "base64");
    const ext = path.extname(params.fileName || "").toLowerCase();

    // 1. JSON file upload
    if (ext === ".json") {
      const rawJsonText = buffer.toString("utf-8").replace(/^\uFEFF/, "");
      const parsed = JSON.parse(rawJsonText) as Record<string, unknown>;
      const lines: string[] = [];
      if (typeof parsed.executiveSummary === "string") lines.push(parsed.executiveSummary);
      if (typeof parsed.summary === "string") lines.push(parsed.summary);
      if (typeof parsed.content === "string") lines.push(parsed.content);
      if (Array.isArray(parsed.modules)) {
        for (const mod of parsed.modules as Array<Record<string, unknown>>) {
          if (typeof mod.title === "string") lines.push(`## ${mod.title}`);
          if (typeof mod.summary === "string") lines.push(mod.summary);
          if (Array.isArray(mod.concepts)) {
            for (const c of mod.concepts as Array<Record<string, unknown>>) {
              if (c.term && c.definition) lines.push(`${String(c.term)} — ${String(c.definition)}`);
            }
          }
        }
      }
      if (Array.isArray(parsed.glossary)) {
        for (const g of parsed.glossary as Array<Record<string, unknown>>) {
          if (g.term && g.definition) lines.push(`${String(g.term)} — ${String(g.definition)}`);
        }
      }
      const combined = lines.join("\n").trim() || rawJsonText.slice(0, 4000);
      return {
        extractedText: combined,
        detectedType: "lecture",
        preParsedJson: parsed,
        pagesOrSlidesLabel: "JSON-модель",
      };
    }

    // 2. Microsoft Word .docx upload
    if (ext === ".docx") {
      const xmlEntries = extractXmlFilesFromZipBuffer(buffer, (name) => name === "word/document.xml");
      if (xmlEntries.length > 0) {
        const xml = xmlEntries[0].content;
        const paragraphs = xml
          .split(/<\/w:p>/g)
          .map((p) => {
            const runs = Array.from(p.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)).map((m) =>
              decodeXmlEntities(m[1])
            );
            return runs.join("").trim();
          })
          .filter((line) => line.length > 0);
        const fullText = paragraphs.join("\n");
        const isGuideline = /лабораторн|методичн|варіант|хід роботи/i.test(
          `${params.fileName} ${fullText.slice(0, 600)}`
        );
        const approxPages = Math.max(1, Math.ceil(fullText.length / 1800));
        return {
          extractedText: fullText,
          detectedType: isGuideline ? "guideline" : "lecture",
          pagesOrSlidesLabel: `${approxPages} стор. DOCX`,
        };
      }
    }

    // 3. Microsoft PowerPoint .pptx upload
    if (ext === ".pptx") {
      const slideEntries = extractXmlFilesFromZipBuffer(buffer, (name) =>
        /^ppt\/slides\/slide\d+\.xml$/i.test(name)
      ).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

      if (slideEntries.length > 0) {
        const slideBlocks = slideEntries.map((entry, idx) => {
          const texts = Array.from(entry.content.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g))
            .map((m) => decodeXmlEntities(m[1]).trim())
            .filter(Boolean);
          const heading = texts[0] || `Слайд ${idx + 1}`;
          const body = texts.slice(1).join("\n");
          return `## Слайд ${idx + 1}. ${heading}\n${body}`;
        });
        return {
          extractedText: slideBlocks.join("\n\n"),
          detectedType: "presentation",
          pagesOrSlidesLabel: `${slideEntries.length} слайдів PPTX`,
        };
      }
    }

    // 4. Plain text / Markdown / CSV fallback
    const text = buffer.toString("utf-8").replace(/^\uFEFF/, "").trim();
    const isLab = /лабораторн|методичн|хід роботи/i.test(`${params.fileName} ${text.slice(0, 500)}`);
    const approxPages = Math.max(1, Math.ceil(text.length / 1800));
    return {
      extractedText: text,
      detectedType: isLab ? "guideline" : "lecture",
      pagesOrSlidesLabel: `${approxPages} стор.`,
    };
  }

  /**
   * Compiles any TeacherMaterial into a strict, Zod-validated CanonicalMaterialJson v2.0 object,
   * persisting it to disk (backend/data/materials_json/<id>.json) and in-memory cache.
   */
  public static async compileMaterialToJson(
    materialIdOrObj: string | TeacherMaterial,
    forceRefresh = false
  ): Promise<CanonicalMaterialJson | null> {
    const material =
      typeof materialIdOrObj === "string"
        ? await TeacherMaterialsRepository.getMaterialById(materialIdOrObj)
        : materialIdOrObj;

    if (!material) return null;

    const fp = this.computeFingerprint(material);
    const cacheKey = `${material.id}:${fp}`;

    if (!forceRefresh) {
      const mem = this.memoryCache.get(cacheKey);
      if (mem) return mem;

      // Check persisted JSON file on disk
      try {
        const diskPath = path.join(JSON_STORE_DIR, `${this.safeFileKey(material.id)}.json`);
        if (fs.existsSync(diskPath)) {
          const parsed = JSON.parse(fs.readFileSync(diskPath, "utf-8"));
          const validated = CanonicalMaterialJsonSchema.safeParse(parsed);
          if (validated.success && validated.data.fingerprint === fp) {
            this.memoryCache.set(cacheKey, validated.data);
            return validated.data;
          }
        }
      } catch {
        // Ignore stale disk cache
      }
    }

    // Run deep analysis + macro-block topic segmentation in parallel
    const [analysis, deckRes] = await Promise.all([
      MaterialAnalysisService.analyzeMaterial(material.id, forceRefresh),
      DisciplineKnowledgeAnalyzer.generateMaterialFlashcards(material.id),
    ]);

    const segments = DisciplineKnowledgeAnalyzer.segmentMaterialIntoTopics(material);
    const cleanTopic = cleanMaterialTopic(material.topic || material.title, material.disciplineTitle);

    // Optional AI JSON enrichment if live LLM API key is configured
    let compilerMode: "ai_json" | "nlp_structured" | "imported_json" = "nlp_structured";
    try {
      const aiStatus = await AiService.getServiceStatus("json_compiler");
      if (aiStatus.configured && !aiStatus.isMockMode && (material.content || "").length > 160) {
        compilerMode = "ai_json";
      }
    } catch {
      compilerMode = "nlp_structured";
    }

    // Build structured modules (each macro-block gets its own concepts, control Q&A, and 4-option quiz items)
    const modules = await Promise.all(
      segments.map(async (seg, idx) => {
        const pack = await DisciplineKnowledgeAnalyzer.generateTopicFocusedPack({
          disciplineId: material.disciplineId,
          disciplineTitle: material.disciplineTitle,
          topicTitle: seg.title,
          sourceExcerpt: seg.sourceExcerpt || material.content,
          materialTitle: material.title,
          teacher: material.teacher,
          count: 10,
        });

        const concepts = pack.flashcards.slice(0, 8).map((fc, cIdx) => {
          const cat: "term" | "formula" | "rule" | "pitfall" =
            fc.cardType === "formula"
              ? "formula"
              : fc.cardType === "pitfall"
                ? "pitfall"
                : fc.cardType === "defense"
                  ? "rule"
                  : "term";
          const formulaMatch = fc.back.match(/[A-Za-zА-Яа-я0-9_()+\-*/^]+\s*[=≠≈⇔≤≥]\s*[^.;]+/);
          return {
            id: `${seg.segmentId}_c${cIdx + 1}`,
            term: fc.front,
            definition: fc.back,
            category: cat,
            ...(formulaMatch ? { formulaExpression: formulaMatch[0].trim() } : {}),
          };
        });

        const controlQuestions = (analysis?.defenseQuestions || []).slice(0, 3).map((dq) => ({
          question: dq.question,
          expectedAnswer: dq.expectedAnswer,
          difficulty: dq.difficulty,
        }));

        const quizBank = pack.questions.map((q, qIdx) => {
          const paddedOpts = [...q.options];
          while (paddedOpts.length < 4) paddedOpts.push(`Варіант ${paddedOpts.length + 1}`);
          return {
            id: qIdx + 1,
            question: q.question,
            options: paddedOpts.slice(0, 4),
            correctOptionIndex: Math.min(3, Math.max(0, q.correctOptionIndex)),
            explanation: q.explanation,
            sourceQuote: q.sourceQuote || `${material.title} (${material.teacher})`,
            topic: seg.title,
          };
        });

        return {
          moduleId: seg.segmentId,
          index: idx + 1,
          title: seg.title,
          summary: seg.summary,
          estimatedMinutes: seg.estimatedMinutes,
          concepts,
          controlQuestions,
          quizBank,
        };
      })
    );

    // Build Lab Template automatically if guideline / lab keywords detected (or adaptable for any course lab)
    const rawContent = material.content || "";
    const isLabRelated =
      material.type === "guideline" || /лабораторн|практичн|методичн|хід роботи/i.test(`${material.title} ${rawContent.slice(0, 600)}`);

    const labNumMatch = material.title.match(/№\s*(\d+)/) || rawContent.match(/лабораторна робота\s*№?\s*(\d+)/i);
    const detectedLabNo = labNumMatch ? Math.max(1, Number(labNumMatch[1])) : 1;

    const goalLineMatch = rawContent.match(/мета(?:\s+роботи)?\s*[:—–-]\s*([^\n.]{15,240}\.?)/i);
    const extractedGoal = goalLineMatch
      ? goalLineMatch[1].trim()
      : `Опанувати теоретичні положення та набути практичних навичок із теми «${cleanTopic}» у межах дисципліни «${material.disciplineTitle}».`;

    const extractedTasks = Array.from(
      rawContent.matchAll(/(?:завдання|крок|етап)\s*\d*[.:)—–-]\s*([^\n]{12,200})/gi)
    )
      .map((m) => m[1].trim())
      .slice(0, 5);

    const labTemplate = isLabRelated
      ? {
          labNumber: detectedLabNo,
          theme: cleanTopic,
          goal: extractedGoal,
          tasks:
            extractedTasks.length > 0
              ? extractedTasks
              : [
                  `Дослідити теоретичні відомості та архітектуру за темою «${cleanTopic}».`,
                  "Реалізувати програмний / розрахунковий модуль згідно з індивідуальним варіантом.",
                  "Провести верифікацію результатів на тестових вхідних даних та оформити скріншоти.",
                ],
          controlQuestions: (analysis?.defenseQuestions || []).slice(0, 4).map((dq) => ({
            question: dq.question,
            answer: dq.expectedAnswer,
          })),
        }
      : undefined;

    const flashcardsList = deckRes?.flashcards || [];
    const flashcardSeeds = flashcardsList.slice(0, 18).map((fc) => ({
      front: fc.front,
      back: fc.back,
      hint: fc.hint,
      explanation: fc.explanation,
      category: fc.category,
      cardType: fc.cardType,
    }));

    const allConcepts = modules.flatMap((m) => m.concepts);
    const allQuizItems = modules.flatMap((m) => m.quizBank);
    const formulasCount = allConcepts.filter((c) => c.category === "formula").length;
    const wordCount = rawContent.split(/\s+/).filter(Boolean).length;

    const candidate: CanonicalMaterialJson = {
      schemaVersion: "2.0",
      materialId: material.id,
      compiledAt: new Date().toISOString(),
      fingerprint: fp,
      compilerMode,
      metadata: {
        disciplineId: material.disciplineId,
        disciplineTitle: material.disciplineTitle,
        title: material.title,
        cleanTopic,
        type: material.type,
        teacher: material.teacher,
        semester: material.semester || "Поточний семестр",
        wordCount,
        estimatedMinutes: analysis?.estimatedMinutes || Math.max(10, modules.reduce((s, m) => s + m.estimatedMinutes, 0)),
        difficultyLevel: analysis?.difficultyLevel || 3,
        readinessScore: analysis?.readinessScore || 92,
      },
      executiveSummary: analysis?.executiveSummary || material.summary || material.title,
      modules,
      ...(labTemplate ? { labTemplate } : {}),
      flashcardSeeds,
      stats: {
        modulesCount: modules.length,
        conceptsCount: allConcepts.length,
        formulasCount,
        controlQuestionsCount: (analysis?.defenseQuestions || []).length,
        quizQuestionsCount: allQuizItems.length,
      },
    };

    const validated = CanonicalMaterialJsonSchema.parse(candidate);
    this.memoryCache.set(cacheKey, validated);

    // Persist compiled JSON to disk store
    this.ensureStoreDir();
    try {
      const diskPath = path.join(JSON_STORE_DIR, `${this.safeFileKey(material.id)}.json`);
      fs.writeFileSync(diskPath, JSON.stringify(validated, null, 2), "utf-8");
    } catch {
      // Safe fallback on read-only environments
    }

    return validated;
  }

  /**
   * Batch-compiles all teacher materials of a discipline (or entire repository) into structured JSON
   * and returns a consolidated summary + compiled array.
   */
  public static async compileDisciplineMaterialsBatch(disciplineId?: string): Promise<{
    compiledCount: number;
    disciplineId: string;
    totalModules: number;
    totalConcepts: number;
    totalQuizQuestions: number;
    items: Array<{
      materialId: string;
      title: string;
      cleanTopic: string;
      modulesCount: number;
      conceptsCount: number;
      quizQuestionsCount: number;
      hasLabTemplate: boolean;
      compiledAt: string;
    }>;
  }> {
    const materials = await TeacherMaterialsRepository.listMaterials(
      disciplineId && disciplineId !== "all" ? disciplineId : undefined
    );
    const compiledList: CanonicalMaterialJson[] = [];

    for (const mat of materials) {
      const jsonDoc = await this.compileMaterialToJson(mat, false);
      if (jsonDoc) compiledList.push(jsonDoc);
    }

    return {
      compiledCount: compiledList.length,
      disciplineId: disciplineId || "all",
      totalModules: compiledList.reduce((s, d) => s + d.stats.modulesCount, 0),
      totalConcepts: compiledList.reduce((s, d) => s + d.stats.conceptsCount, 0),
      totalQuizQuestions: compiledList.reduce((s, d) => s + d.stats.quizQuestionsCount, 0),
      items: compiledList.map((d) => ({
        materialId: d.materialId,
        title: d.metadata.title,
        cleanTopic: d.metadata.cleanTopic,
        modulesCount: d.stats.modulesCount,
        conceptsCount: d.stats.conceptsCount,
        quizQuestionsCount: d.stats.quizQuestionsCount,
        hasLabTemplate: Boolean(d.labTemplate),
        compiledAt: d.compiledAt,
      })),
    };
  }
}
