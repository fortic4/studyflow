import http, { IncomingMessage, ServerResponse } from "node:http";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import dotenv from "dotenv";
import { pingDatabase, closeDatabase } from "./db/connection";
import { JetiqClient } from "./services/jetiqClient";
import {
  bindRequestToResponse,
  clearSessionCookie,
  parseCookies,
  parseJsonBody,
  sendJsonResponse,
  SESSION_COOKIE_NAME,
  setCorsHeaders,
  setSessionCookie,
} from "./utils/http";
import { AiService, AiRateLimitError, AiServiceError } from "./services/aiService";
import { buildLabReportDocxBuffer } from "./services/docxService";
import { buildLabReportPdfBuffer } from "./services/pdfService";
import { AnkiService } from "./services/ankiService";
import { QuestionFeedbackRepository } from "./repositories/questionFeedbackRepository";
import { JetiqRepository } from "./repositories/jetiqRepository";
import { KnowledgeBaseRepository } from "./repositories/knowledgeBaseRepository";
import { UserUsageRepository } from "./repositories/userUsageRepository";
import { AiCacheRepository } from "./repositories/aiCacheRepository";
import { JetiqAuthService } from "./services/jetiqAuthService";
import { JetIQApiService } from "./services/jetiqApiService";
import { QuizBankService } from "./services/quizBankService";
import { GamificationService } from "./services/gamificationService";
import { QuizAttemptRepository } from "./repositories/quizAttemptRepository";
import { Sm2Service } from "./services/sm2Service";
import { Sm2Repository } from "./repositories/sm2Repository";
import { JetiqScraper } from "./services/jetiqScraper";
import { TeacherMaterialsRepository } from "./repositories/teacherMaterialsRepository";
import { JetIqMaterialSyncService } from "./services/jetiqMaterialSyncService";
import { MaterialAnalysisService } from "./services/materialAnalysisService";
import { DisciplineKnowledgeAnalyzer } from "./services/disciplineKnowledgeAnalyzer";
import { MaterialJsonCompilerService } from "./services/materialJsonCompilerService";
import { AdminService } from "./services/adminService";
import { AccountStateService } from "./services/accountStateService";
import { startTelegramBot, stopTelegramBot } from "./bot/telegramBot";

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const jetiqClient = new JetiqClient();
const FRONTEND_DIR = path.resolve(__dirname, "../../frontend");

export interface StudentResultRecord {
  id: string;
  studentId?: string;
  date: string;
  subjectTitle: string;
  quizTitle: string;
  score: number;
  total: number;
  percentage: number;
  xpEarned: number;
  status: "passed" | "needs_work";
}

export interface StudentGameState {
  totalXp: number;
  streakDays: number;
  lastActiveDate: string;
  todayXpEarned: number;
  completedQuizzesCount: number;
  badges: string[];
  level: number;
}

function extractAdminToken(req: IncomingMessage): string | undefined {
  if (typeof req.headers["x-studyflow-admin-token"] === "string" && req.headers["x-studyflow-admin-token"].trim()) {
    return req.headers["x-studyflow-admin-token"].trim();
  }
  if (typeof req.headers.authorization === "string" && req.headers.authorization.trim()) {
    return req.headers.authorization.trim();
  }
  return undefined;
}

function extractSessionToken(req: IncomingMessage): { token?: string; source: "cookie" | "header" | "none" } {
  const cookies = parseCookies(req);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken && cookieToken.trim()) {
    return { token: cookieToken.trim(), source: "cookie" };
  }
  if (typeof req.headers["x-studyflow-session"] === "string" && req.headers["x-studyflow-session"].trim()) {
    return { token: req.headers["x-studyflow-session"].trim(), source: "header" };
  }
  return { token: undefined, source: "none" };
}

export const createServer = () => {
  return http.createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const reqStartMs = Date.now();
    bindRequestToResponse(req, res);
    try {
      const { url = "/", method = "GET" } = req;
      const cleanUrl = url.split("?")[0].replace(/\/+$/, "") || "/";
      const reqUrl = new URL(url || "/", `http://localhost:${PORT}`);

      res.once("finish", () => {
        AdminService.recordApiHit({
          method,
          path: cleanUrl,
          status: res.statusCode || 200,
          durationMs: Date.now() - reqStartMs,
          actor: req.socket.remoteAddress || "client",
        });
      });

      // Preflight CORS request
      if (method === "OPTIONS") {
        setCorsHeaders(res, req);
        res.writeHead(204);
        res.end();
        return;
      }

      // TASK-Q-02: Resolve validated session early (httpOnly cookie -> X-StudyFlow-Session header -> fallback)
      const sessionMeta = extractSessionToken(req);
      const reqSessionToken = sessionMeta.token;
      const activeSession = JetiqAuthService.resolveSession(reqSessionToken);

      // Health check endpoint (/health and /api/health for Render & GitHub Pages frontend)
      if (method === "GET" && (cleanUrl === "/health" || cleanUrl === "/api/health")) {
        const isDbConnected = await pingDatabase();
        sendJsonResponse(res, 200, {
          status: "ok",
          version: "1.0.0",
          release: "production",
          mode: isDbConnected ? "mariadb" : "in-memory",
          service: "studyflow-backend",
          database: isDbConnected ? "connected" : "disconnected",
          timestamp: new Date().toISOString(),
        }, req);
        return;
      }

      // Serve static frontend assets (HTML/CSS/JS) if requested and present
      if (method === "GET" && !cleanUrl.startsWith("/api") && cleanUrl !== "/health") {
        const relativePath = cleanUrl === "/" ? "index.html" : cleanUrl.replace(/^\/+/, "");
        const filePath = path.join(FRONTEND_DIR, relativePath);
        if (filePath.startsWith(FRONTEND_DIR) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
          const ext = path.extname(filePath).toLowerCase();
          const mimeTypes: Record<string, string> = {
            ".html": "text/html; charset=utf-8",
            ".css": "text/css; charset=utf-8",
            ".js": "application/javascript; charset=utf-8",
            ".json": "application/json; charset=utf-8",
            ".svg": "image/svg+xml",
            ".png": "image/png",
            ".jpg": "image/jpeg",
            ".ico": "image/x-icon",
          };
          const stat = fs.statSync(filePath);
          const etag = `W/"${stat.size}-${Math.floor(stat.mtimeMs)}"`;
          if (req.headers["if-none-match"] === etag) {
            setCorsHeaders(res);
            res.writeHead(304, { ETag: etag, "Cache-Control": "no-cache" });
            res.end();
            return;
          }

          const content = fs.readFileSync(filePath);
          const acceptEncoding = typeof req.headers["accept-encoding"] === "string" ? req.headers["accept-encoding"] : "";
          const isCompressible = [".html", ".css", ".js", ".json", ".svg"].includes(ext) && content.length > 1024;

          setCorsHeaders(res);
          if (isCompressible && acceptEncoding.includes("gzip")) {
            const compressed = zlib.gzipSync(content);
            res.writeHead(200, {
              "Content-Type": mimeTypes[ext] || "application/octet-stream",
              "Content-Encoding": "gzip",
              "Content-Length": compressed.length,
              ETag: etag,
              "Cache-Control": "no-cache",
              Vary: "Accept-Encoding",
            });
            res.end(compressed);
            return;
          }

          res.writeHead(200, {
            "Content-Type": mimeTypes[ext] || "application/octet-stream",
            "Content-Length": content.length,
            ETag: etag,
            "Cache-Control": "no-cache",
          });
          res.end(content);
          return;
        }
      }

      // Base information endpoint
      if (method === "GET" && cleanUrl === "/") {
        sendJsonResponse(res, 200, {
          message: "StudyFlow API Gateway is operational",
          version: "1.0.0",
          release: "production",
          endpoints: [
            "GET  /health",
            "GET  /api/courses",
            "GET  /api/courses/:id/labs",
            "GET  /api/teachers",
            "GET  /api/courses/:id/lectures",
            "GET  /api/courses/:id/presentations",
            "GET  /api/courses/:id/ai-context",
            "POST /api/reports/generate-docx",
            "POST /api/prep/quiz",
            "POST /api/prep/flashcards",
            "GET  /api/prep/cards/:courseId/export-anki-csv",
            "POST /api/prep/cards/export-anki-csv",
          ],
        });
        return;
      }

      // TASK-S1-04: JetIQ Courses list endpoint
      if (method === "GET" && cleanUrl === "/api/courses") {
        const forceRefresh = reqUrl.searchParams.get("refresh") === "true";
        const result = await jetiqClient.getCourses(forceRefresh);
        sendJsonResponse(res, 200, {
          courses: result.data,
          fromCache: result.fromCache,
          warning: result.warning,
        });
        return;
      }

      // TASK-S1-04: JetIQ Course labs endpoint
      const labsMatch = cleanUrl.match(/^\/api\/courses\/([^/]+)\/labs$/);
      if (method === "GET" && labsMatch) {
        const courseId = decodeURIComponent(labsMatch[1]);
        const forceRefresh = reqUrl.searchParams.get("refresh") === "true";
        const result = await jetiqClient.getCourseLabs(courseId, forceRefresh);
        sendJsonResponse(res, 200, {
          courseId,
          labs: result.data,
          fromCache: result.fromCache,
          warning: result.warning,
        });
        return;
      }

      // JetIQ Sync status check endpoint
      if (method === "GET" && cleanUrl === "/api/jetiq/status") {
        const scraper = new JetiqScraper();
        const status = await scraper.validateSession();
        sendJsonResponse(res, 200, {
          status: status.isValid ? "authenticated" : "unauthenticated",
          userName: status.userName,
          message: status.message,
        });
        return;
      }

      // JetIQ Synchronize materials endpoint
      if (method === "POST" && cleanUrl === "/api/jetiq/sync") {
        const body = await parseJsonBody<{ cookie?: unknown }>(req);
        const cookie = typeof body.cookie === "string" ? body.cookie.trim() : undefined;
        const scraper = new JetiqScraper({ cookie });
        const syncResult = await scraper.syncAll();
        sendJsonResponse(res, syncResult.success ? 200 : 400, syncResult);
        return;
      }

      // TASK-S1-08: Teachers list endpoint
      if (method === "GET" && cleanUrl === "/api/teachers") {
        const teachers = await KnowledgeBaseRepository.listTeachers();
        sendJsonResponse(res, 200, {
          count: teachers.length,
          teachers,
        });
        return;
      }

      // TASK-S1-08: Course lectures endpoint
      const lecturesMatch = cleanUrl.match(/^\/api\/courses\/([^/]+)\/lectures$/);
      if (method === "GET" && lecturesMatch) {
        const courseId = decodeURIComponent(lecturesMatch[1]);
        const lectures = await KnowledgeBaseRepository.getLecturesByCourseId(courseId);
        sendJsonResponse(res, 200, {
          courseId,
          count: lectures.length,
          lectures,
        });
        return;
      }

      // TASK-S1-08: Course presentations endpoint
      const presentationsMatch = cleanUrl.match(/^\/api\/courses\/([^/]+)\/presentations$/);
      if (method === "GET" && presentationsMatch) {
        const courseId = decodeURIComponent(presentationsMatch[1]);
        const presentations = await KnowledgeBaseRepository.getPresentationsByCourseId(courseId);
        sendJsonResponse(res, 200, {
          courseId,
          count: presentations.length,
          presentations,
        });
        return;
      }

      // TASK-S1-08: Course unified AI context for Qwen
      const aiContextMatch = cleanUrl.match(/^\/api\/courses\/([^/]+)\/ai-context$/);
      if (method === "GET" && aiContextMatch) {
        const courseId = decodeURIComponent(aiContextMatch[1]);
        const context = await KnowledgeBaseRepository.getAiContextForCourse(courseId);
        sendJsonResponse(res, 200, {
          courseId,
          contextLength: context.length,
          context,
        });
        return;
      }

      // TASK-S1-02: Lab Report DOCX generation endpoint
      if (method === "POST" && cleanUrl === "/api/reports/generate-docx") {
        const body = await parseJsonBody<Record<string, unknown>>(req);

        // Required fields validation
        const missingFields: string[] = [];
        if (!body.discipline || typeof body.discipline !== "string" || !body.discipline.trim()) {
          missingFields.push("discipline");
        }
        const parsedLabNumber = Number(body.labNumber);
        if (body.labNumber === undefined || Number.isNaN(parsedLabNumber) || parsedLabNumber < 1) {
          missingFields.push("labNumber");
        }
        if (!body.theme || typeof body.theme !== "string" || !body.theme.trim()) {
          missingFields.push("theme");
        }
        if (!body.goal || typeof body.goal !== "string" || !body.goal.trim()) {
          missingFields.push("goal");
        }
        if (!body.studentName || typeof body.studentName !== "string" || !body.studentName.trim()) {
          missingFields.push("studentName");
        }
        if (!body.groupName || typeof body.groupName !== "string" || !body.groupName.trim()) {
          missingFields.push("groupName");
        }

        if (missingFields.length > 0) {
          sendJsonResponse(res, 400, {
            error: "Bad Request",
            message: "Помилка валідації: відсутні або некоректні обов'язкові поля",
            missingFields,
          });
          return;
        }

        try {
          const labNum = Math.floor(parsedLabNumber);
          const buffer = await buildLabReportDocxBuffer({
            discipline: (body.discipline as string).trim(),
            labNumber: labNum,
            theme: (body.theme as string).trim(),
            goal: (body.goal as string).trim(),
            studentName: (body.studentName as string).trim(),
            groupName: (body.groupName as string).trim(),
            ministry: typeof body.ministry === "string" ? body.ministry : undefined,
            universityName: typeof body.universityName === "string" ? body.universityName : undefined,
            faculty: typeof body.faculty === "string" ? body.faculty : undefined,
            department: typeof body.department === "string" ? body.department : undefined,
            variant: body.variant !== undefined ? String(body.variant) : undefined,
            studentRole: typeof body.studentRole === "string" ? body.studentRole : undefined,
            studentGender: body.studentGender === "female" || body.studentGender === "male" ? body.studentGender : undefined,
            teacherTitle: typeof body.teacherTitle === "string" ? body.teacherTitle : undefined,
            teacherName: typeof body.teacherName === "string" ? body.teacherName : undefined,
            cityAndYear: typeof body.cityAndYear === "string" ? body.cityAndYear : undefined,
            reportContent: typeof body.reportContent === "string" ? body.reportContent : undefined,
            controlQuestions: typeof body.controlQuestions === "string" ? body.controlQuestions : undefined,
            conclusion: typeof body.conclusion === "string" ? body.conclusion : undefined,
            attachments: Array.isArray(body.attachments) ? (body.attachments as any) : undefined,
          });

          const filename = `report-lab${labNum}.docx`;
          const docAccount = JetiqAuthService.resolveAccount(reqSessionToken);
          AccountStateService.recordResultAndXp(docAccount, {
            xpDelta: 45,
            resultRecord: {
              id: `rep_${Date.now().toString().slice(-4)}`,
              studentId: docAccount.accountId,
              date: new Date().toISOString().slice(0, 16).replace("T", " "),
              subjectTitle: (body.discipline as string).trim(),
              quizTitle: `Звіт ЛР №${labNum}: ${(body.theme as string).trim().slice(0, 48)} (.DOCX)`,
              score: 1,
              total: 1,
              percentage: 100,
              xpEarned: 45,
              status: "passed",
            },
          });
          setCorsHeaders(res, req);
          res.writeHead(200, {
            "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "Content-Disposition": `attachment; filename="${filename}"`,
            "Content-Length": buffer.length,
          });
          res.end(buffer);
          return;
        } catch (docxErr: unknown) {
          const errMessage = docxErr instanceof Error ? docxErr.message : "Document generation error";
          console.error(`[DOCX Generation Error] ${errMessage}`);
          sendJsonResponse(res, 500, {
            error: "Internal Server Error",
            message: `Не вдалося згенерувати DOCX документ: ${errMessage}`,
          });
          return;
        }
      }

      
      // TASK-S2-05: Lab Report PDF generation endpoint
      if (method === "POST" && cleanUrl === "/api/reports/generate-pdf") {
        const body = await parseJsonBody<Record<string, unknown>>(req);

        // Required fields validation
        const missingFields: string[] = [];
        if (!body.discipline || typeof body.discipline !== "string" || !body.discipline.trim()) {
          missingFields.push("discipline");
        }
        const parsedLabNumber = Number(body.labNumber);
        if (body.labNumber === undefined || Number.isNaN(parsedLabNumber) || parsedLabNumber < 1) {
          missingFields.push("labNumber");
        }
        if (!body.theme || typeof body.theme !== "string" || !body.theme.trim()) {
          missingFields.push("theme");
        }
        if (!body.goal || typeof body.goal !== "string" || !body.goal.trim()) {
          missingFields.push("goal");
        }
        if (!body.studentName || typeof body.studentName !== "string" || !body.studentName.trim()) {
          missingFields.push("studentName");
        }
        if (!body.groupName || typeof body.groupName !== "string" || !body.groupName.trim()) {
          missingFields.push("groupName");
        }

        if (missingFields.length > 0) {
          sendJsonResponse(res, 400, {
            error: "Bad Request",
            message: "Помилка валідації: відсутні або некоректні обов'язкові поля",
            missingFields,
          });
          return;
        }

        try {
          const labNum = Math.floor(parsedLabNumber);
          const buffer = await buildLabReportPdfBuffer({
            discipline: (body.discipline as string).trim(),
            labNumber: labNum,
            theme: (body.theme as string).trim(),
            goal: (body.goal as string).trim(),
            studentName: (body.studentName as string).trim(),
            groupName: (body.groupName as string).trim(),
            ministry: typeof body.ministry === "string" ? body.ministry : undefined,
            universityName: typeof body.universityName === "string" ? body.universityName : undefined,
            faculty: typeof body.faculty === "string" ? body.faculty : undefined,
            department: typeof body.department === "string" ? body.department : undefined,
            variant: body.variant !== undefined ? String(body.variant) : undefined,
            studentRole: typeof body.studentRole === "string" ? body.studentRole : undefined,
            studentGender: body.studentGender === "female" || body.studentGender === "male" ? body.studentGender : undefined,
            teacherTitle: typeof body.teacherTitle === "string" ? body.teacherTitle : undefined,
            teacherName: typeof body.teacherName === "string" ? body.teacherName : undefined,
            cityAndYear: typeof body.cityAndYear === "string" ? body.cityAndYear : undefined,
            reportContent: typeof body.reportContent === "string" ? body.reportContent : undefined,
            controlQuestions: typeof body.controlQuestions === "string" ? body.controlQuestions : undefined,
            conclusion: typeof body.conclusion === "string" ? body.conclusion : undefined,
            attachments: Array.isArray(body.attachments)
              ? (body.attachments as Array<{ caption: string; dataBase64: string }>)
              : undefined,
          });

          const pdfAccount = JetiqAuthService.resolveAccount(reqSessionToken);
          AccountStateService.recordResultAndXp(pdfAccount, {
            xpDelta: 45,
            resultRecord: {
              id: `pdf_${Date.now().toString().slice(-4)}`,
              studentId: pdfAccount.accountId,
              date: new Date().toISOString().slice(0, 16).replace("T", " "),
              subjectTitle: (body.discipline as string).trim(),
              quizTitle: `Звіт ЛР №${labNum}: ${(body.theme as string).trim().slice(0, 48)} (.PDF)`,
              score: 1,
              total: 1,
              percentage: 100,
              xpEarned: 45,
              status: "passed",
            },
          });
          setCorsHeaders(res, req);
          res.writeHead(200, {
            "Content-Type": "application/pdf",
            "Content-Disposition": 'attachment; filename="report-lab' + labNum + '.pdf"',
            "Content-Length": buffer.length,
          });
          res.end(buffer);
          return;
        } catch (error: unknown) {
          const errMessage = error instanceof Error ? error.message : "Unknown error";
          console.error('[PDF Generation Error]', errMessage);
          sendJsonResponse(res, 500, {
            error: "Internal Server Error",
            message: 'Не вдалося згенерувати PDF документ: ' + errMessage,
          });
          return;
        }
      }

      // TASK-S1-03: Quiz questions generation endpoint via Qwen AI
      if (method === "POST" && cleanUrl === "/api/prep/quiz") {
        const body = await parseJsonBody<{ topic?: unknown; count?: unknown }>(req);

        if (typeof body.topic !== "string" || !body.topic.trim()) {
          sendJsonResponse(res, 400, {
            error: "Bad Request",
            message: "Параметр 'topic' є обов'язковим непорожнім рядком",
          });
          return;
        }

        let count = 10;
        if (body.count !== undefined) {
          const parsedCount = Number(body.count);
          if (Number.isNaN(parsedCount) || parsedCount < 1 || parsedCount > 25) {
            sendJsonResponse(res, 400, {
              error: "Bad Request",
              message: "Параметр 'count' повинен бути числом від 1 до 25",
            });
            return;
          }
          count = Math.floor(parsedCount);
        }

        try {
          const questions = await AiService.generateQuizQuestions(body.topic, count);
          sendJsonResponse(res, 200, {
            success: true,
            topic: body.topic.trim(),
            count: questions.length,
            questions,
          });
          return;
        } catch (err: unknown) {
          if (err instanceof AiRateLimitError) {
            sendJsonResponse(res, 429, {
              error: "Too Many Requests",
              message: err.message,
              retryAfterSeconds: err.retryAfterSeconds,
            });
            return;
          }
          if (err instanceof AiServiceError) {
            sendJsonResponse(res, err.statusCode, {
              error: "AI Service Error",
              message: err.message,
            });
            return;
          }
          throw err;
        }
      }

      // TASK-S1-03: Flashcards generation endpoint via Qwen AI
      if (method === "POST" && cleanUrl === "/api/prep/flashcards") {
        const body = await parseJsonBody<{ topic?: unknown; count?: unknown }>(req);

        if (typeof body.topic !== "string" || !body.topic.trim()) {
          sendJsonResponse(res, 400, {
            error: "Bad Request",
            message: "Параметр 'topic' є обов'язковим непорожнім рядком",
          });
          return;
        }

        let count = 10;
        if (body.count !== undefined) {
          const parsedCount = Number(body.count);
          if (Number.isNaN(parsedCount) || parsedCount < 1 || parsedCount > 25) {
            sendJsonResponse(res, 400, {
              error: "Bad Request",
              message: "Параметр 'count' повинен бути числом від 1 до 25",
            });
            return;
          }
          count = Math.floor(parsedCount);
        }

        try {
          const cards = await AiService.generateFlashcards(body.topic, count);
          sendJsonResponse(res, 200, {
            success: true,
            topic: body.topic.trim(),
            count: cards.length,
            cards,
          });
          return;
        } catch (err: unknown) {
          if (err instanceof AiRateLimitError) {
            sendJsonResponse(res, 429, {
              error: "Too Many Requests",
              message: err.message,
              retryAfterSeconds: err.retryAfterSeconds,
            });
            return;
          }
          if (err instanceof AiServiceError) {
            sendJsonResponse(res, err.statusCode, {
              error: "AI Service Error",
              message: err.message,
            });
            return;
          }
          throw err;
        }
      }

      // TASK-S2-09: Export flashcards to Anki CSV/TSV format (GET /api/prep/cards/:courseId/export-anki-csv)
      const ankiGetMatch = cleanUrl.match(/^\/api\/prep\/cards\/([^/]+)\/export-anki-csv$/);
      if (method === "GET" && ankiGetMatch) {
        const rawCourseId = decodeURIComponent(ankiGetMatch[1]);
        const topicParam = reqUrl.searchParams.get("topic") || undefined;
        const countParam = Number(reqUrl.searchParams.get("count")) || 12;
        const isTsv = reqUrl.searchParams.get("format") === "tsv";
        const userId = reqUrl.searchParams.get("userId") || req.socket.remoteAddress || "anonymous";

        try {
          const matchedDisc = JetiqAuthService.getDisciplineById(rawCourseId);
          let cardsToExport: import("./services/ankiService").AnkiFlashcardItem[] = [];
          let resolvedTitle = matchedDisc?.title || topicParam || rawCourseId;

          if (matchedDisc) {
            const pack = await DisciplineKnowledgeAnalyzer.generateDisciplineFlashcards({
              disciplineId: matchedDisc.id,
              disciplineTitle: matchedDisc.title,
              weakTopics: matchedDisc.weakTopics,
              count: countParam,
              topicFilter: topicParam,
            });
            cardsToExport = pack.flashcards.map((c) => ({
              front: c.front,
              back: c.back,
              explanation: c.explanation,
              hint: c.hint,
              sourceQuote: c.sourceQuote,
              cardType: c.cardType,
              cardTypeLabel: c.cardTypeLabel,
              difficulty: c.difficulty,
              topic: c.category,
            }));
          } else {
            const result = await AiService.getOrGenerateCourseFlashcards({
              courseId: rawCourseId,
              topic: topicParam,
              count: countParam,
              userIdentifier: userId,
            });
            resolvedTitle = result.courseTitle || resolvedTitle;
            cardsToExport = result.cards;
          }

          const ext: "csv" | "txt" = isTsv ? "txt" : "csv";
          const csvBuffer = AnkiService.exportToAnkiCsvBuffer(cardsToExport, {
            delimiter: isTsv ? "\t" : ";",
            courseId: rawCourseId,
            courseTitle: resolvedTitle,
            defaultTags: ["StudyFlow", "ВНТУ", rawCourseId],
          });

          setCorsHeaders(res);
          res.setHeader("Content-Type", isTsv ? "text/tab-separated-values; charset=utf-8" : "text/csv; charset=utf-8");
          res.setHeader("Content-Disposition", AnkiService.buildContentDisposition(resolvedTitle, ext));
          res.setHeader("Content-Length", Buffer.byteLength(csvBuffer));
          res.writeHead(200);
          res.end(csvBuffer);
          return;
        } catch (err: unknown) {
          if (err instanceof AiRateLimitError) {
            sendJsonResponse(res, 429, {
              error: "Too Many Requests",
              message: err.message,
              retryAfterSeconds: err.retryAfterSeconds,
            });
            return;
          }
          if (err instanceof AiServiceError) {
            sendJsonResponse(res, err.statusCode, {
              error: "AI Service Error",
              message: err.message,
            });
            return;
          }
          throw err;
        }
      }

      // TASK-S2-09: Direct POST export of in-memory flashcards to Anki CSV / TSV
      if (method === "POST" && cleanUrl === "/api/prep/cards/export-anki-csv") {
        const body = await parseJsonBody<{
          cards?: unknown;
          courseId?: unknown;
          courseTitle?: unknown;
          topic?: unknown;
          format?: unknown;
          includeHints?: unknown;
          includeExplanations?: unknown;
        }>(req);

        let cardsToExport: import("./services/ankiService").AnkiFlashcardItem[] = [];

        if (Array.isArray(body.cards) && body.cards.length > 0) {
          cardsToExport = body.cards
            .filter(
              (c): c is Record<string, unknown> =>
                typeof c === "object" &&
                c !== null &&
                typeof (c as Record<string, unknown>).front === "string" &&
                typeof (c as Record<string, unknown>).back === "string"
            )
            .map((c) => ({
              front: String(c.front),
              back: String(c.back),
              explanation: typeof c.explanation === "string" ? c.explanation : undefined,
              hint: typeof c.hint === "string" ? c.hint : undefined,
              sourceQuote: typeof c.sourceQuote === "string" ? c.sourceQuote : undefined,
              cardType: typeof c.cardType === "string" ? c.cardType : undefined,
              cardTypeLabel: typeof c.cardTypeLabel === "string" ? c.cardTypeLabel : undefined,
              difficulty: typeof c.difficulty === "string" ? c.difficulty : undefined,
              topic:
                typeof c.topic === "string"
                  ? c.topic
                  : typeof body.topic === "string"
                  ? body.topic
                  : undefined,
            }));
        }

        const courseIdStr =
          typeof body.courseId === "string" && body.courseId.trim()
            ? body.courseId.trim()
            : "flashcards";
        const courseTitleStr = typeof body.courseTitle === "string" ? body.courseTitle : undefined;
        const isTsv = body.format === "tsv";

        if (cardsToExport.length === 0) {
          try {
            const topicStr = typeof body.topic === "string" ? body.topic : undefined;
            const result = await AiService.getOrGenerateCourseFlashcards({
              courseId: courseIdStr,
              topic: topicStr,
              count: 5,
            });
            cardsToExport = result.cards;
          } catch (err: unknown) {
            if (err instanceof AiServiceError) {
              sendJsonResponse(res, err.statusCode, {
                error: "AI Service Error",
                message: err.message,
              });
              return;
            }
            throw err;
          }
        }

        const ext: "csv" | "txt" = isTsv ? "txt" : "csv";
        const csvBuffer = AnkiService.exportToAnkiCsvBuffer(cardsToExport, {
          delimiter: isTsv ? "\t" : ";",
          includeHints: body.includeHints !== false,
          includeExplanations: body.includeExplanations !== false,
          courseId: courseIdStr,
          courseTitle: courseTitleStr,
          defaultTags: ["StudyFlow", "ВНТУ", courseIdStr],
        });

        setCorsHeaders(res);
        res.setHeader("Content-Type", isTsv ? "text/tab-separated-values; charset=utf-8" : "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", AnkiService.buildContentDisposition(courseTitleStr || courseIdStr, ext));
        res.setHeader("Content-Length", Buffer.byteLength(csvBuffer));
        res.writeHead(200);
        res.end(csvBuffer);
        return;
      }

      // TASK-S2-08 / TASK-Q-02: Check user AI quota endpoint (uses validated session when present)
      if (method === "GET" && cleanUrl === "/api/prep/quota") {
        const userId = activeSession.isExplicitSession
          ? activeSession.profile.id
          : (reqUrl.searchParams.get("userId") || req.socket.remoteAddress || "anonymous");
        const quota = await UserUsageRepository.checkQuota(userId);
        sendJsonResponse(res, 200, quota, req);
        return;
      }

      // TASK-S2-06: Cache clear endpoint (admin-only)
      if (method === "POST" && cleanUrl === "/api/admin/cache/clear") {
        const cacheAdminToken =
          (typeof req.headers["x-studyflow-admin-token"] === "string" && req.headers["x-studyflow-admin-token"]) ||
          (typeof req.headers.authorization === "string" && req.headers.authorization) ||
          undefined;
        if (!AdminService.verifyToken(cacheAdminToken)) {
          sendJsonResponse(res, 401, {
            success: false,
            error: "UNAUTHORIZED_ADMIN",
            message: "Необхідна авторизація адміністратора системи",
          });
          return;
        }
        const body = await parseJsonBody<{ skillName?: unknown }>(req);
        const skill = typeof body.skillName === "string" ? body.skillName : undefined;
        const cleared = await AiCacheRepository.clearCache(skill);
        sendJsonResponse(res, 200, {
          success: true,
          clearedRecords: cleared,
          skillName: skill || "all_expired",
        });
        return;
      }

      // TASK-S2-01: Generate quiz questions strictly from lecturer materials
      if (method === "POST" && cleanUrl === "/api/prep/course-quiz") {
        const body = await parseJsonBody<{
          courseId?: unknown;
          topic?: unknown;
          count?: unknown;
          userId?: unknown;
        }>(req);

        if (typeof body.courseId !== "string" || !body.courseId.trim()) {
          sendJsonResponse(res, 400, {
            error: "Bad Request",
            message: "Параметр 'courseId' є обов'язковим непорожнім рядком",
          });
          return;
        }

        let count = 10;
        if (body.count !== undefined) {
          const parsedCount = Number(body.count);
          if (Number.isNaN(parsedCount) || parsedCount < 1 || parsedCount > 25) {
            sendJsonResponse(res, 400, {
              error: "Bad Request",
              message: "Параметр 'count' повинен бути числом від 1 до 25",
            });
            return;
          }
          count = Math.floor(parsedCount);
        }

        const topic = typeof body.topic === "string" ? body.topic : undefined;
        const userId = activeSession.isExplicitSession
          ? activeSession.profile.id
          : (typeof body.userId === "string" && body.userId.trim()
            ? body.userId.trim()
            : req.socket.remoteAddress || "anonymous");

        try {
          const result = await AiService.generateLectureQuizQuestions({
            courseId: body.courseId.trim(),
            topic,
            count,
            userIdentifier: userId,
          });

          sendJsonResponse(res, 200, {
            success: true,
            courseId: result.courseId,
            topic: result.topic,
            count: result.questions.length,
            fromCache: result.fromCache,
            quizId: result.quizId,
            questions: result.questions,
          });
          return;
        } catch (err: unknown) {
          if (err instanceof AiRateLimitError) {
            sendJsonResponse(res, 429, {
              error: "Too Many Requests",
              message: err.message,
              retryAfterSeconds: err.retryAfterSeconds,
            });
            return;
          }
          if (err instanceof AiServiceError) {
            sendJsonResponse(res, err.statusCode, {
              error: "AI Service Error",
              message: err.message,
            });
            return;
          }
          throw err;
        }
      }

      // AI Service status & quota diagnostic endpoint
      if (method === "GET" && cleanUrl === "/api/ai/status") {
        const userId = activeSession.isExplicitSession
          ? activeSession.profile.id
          : (reqUrl.searchParams.get("userId") || req.socket.remoteAddress || "anonymous");
        const status = await AiService.getServiceStatus(userId);
        sendJsonResponse(res, 200, status, req);
        return;
      }

      // JetIQ API readiness status endpoint
      if (method === "GET" && cleanUrl === "/api/jetiq/provider-status") {
        const status = jetiqClient.getProviderStatus();
        sendJsonResponse(res, 200, status);
        return;
      }

      // TASK-S2-04: Auto-fill lab report draft using AI
      if (method === "POST" && cleanUrl === "/api/reports/ai-draft") {
        const body = await parseJsonBody<{
          discipline?: unknown;
          labNumber?: unknown;
          theme?: unknown;
          goal?: unknown;
          notes?: unknown;
          userId?: unknown;
        }>(req);

        if (!body.discipline || typeof body.discipline !== "string" || !body.discipline.trim()) {
          sendJsonResponse(res, 400, {
            error: "Bad Request",
            message: "Параметр 'discipline' є обов'язковим для генерації чернетки",
          });
          return;
        }

        if (!body.theme || typeof body.theme !== "string" || !body.theme.trim()) {
          sendJsonResponse(res, 400, {
            error: "Bad Request",
            message: "Параметр 'theme' є обов'язковим для генерації чернетки",
          });
          return;
        }

        const labNum = Number(body.labNumber) || 1;
        const userId = activeSession.isExplicitSession
          ? activeSession.profile.id
          : (typeof body.userId === "string" && body.userId.trim()
            ? body.userId.trim()
            : req.socket.remoteAddress || "anonymous");

        try {
          const draft = await AiService.generateLabReportDraft({
            discipline: (body.discipline as string).trim(),
            labNumber: labNum,
            theme: (body.theme as string).trim(),
            goal: typeof body.goal === "string" ? body.goal.trim() : undefined,
            notes: typeof body.notes === "string" ? body.notes.trim() : undefined,
            userIdentifier: userId,
          });

          sendJsonResponse(res, 200, {
            success: true,
            draft,
          });
          return;
        } catch (err: unknown) {
          if (err instanceof AiRateLimitError) {
            sendJsonResponse(res, 429, {
              error: "Too Many Requests",
              message: err.message,
              retryAfterSeconds: err.retryAfterSeconds,
            });
            return;
          }
          if (err instanceof AiServiceError) {
            sendJsonResponse(res, err.statusCode, {
              error: "AI Service Error",
              message: err.message,
            });
            return;
          }
          throw err;
        }
      }

      // TASK-S2-07: Record question feedback (thumbs up / down)
      if (method === "POST" && cleanUrl === "/api/prep/feedback") {
        const body = await parseJsonBody<{ questionId?: unknown; rating?: unknown; userId?: unknown }>(req);
        if (typeof body.questionId !== "string" || !body.questionId.trim()) {
          sendJsonResponse(res, 400, { error: "Bad Request", message: "questionId є обов'язковим" });
          return;
        }
        if (body.rating !== "like" && body.rating !== "dislike") {
          sendJsonResponse(res, 400, { error: "Bad Request", message: "rating має бути 'like' або 'dislike'" });
          return;
        }
        const userId = activeSession.isExplicitSession
          ? activeSession.profile.id
          : (typeof body.userId === "string" && body.userId.trim()
            ? body.userId.trim()
            : (req.socket.remoteAddress || "anonymous"));
        const result = await QuestionFeedbackRepository.recordFeedback(body.questionId.trim(), userId, body.rating);
        sendJsonResponse(res, 200, { success: true, ...result }, req);
        return;
      }

      // TASK-S2-07: Get feedback summary for a question
      const feedbackMatch = cleanUrl.match(/^\/api\/prep\/feedback\/([^\/]+)$/);
      if (method === "GET" && feedbackMatch) {
        const questionId = decodeURIComponent(feedbackMatch[1]);
        const summary = await QuestionFeedbackRepository.getSummary(questionId);
        sendJsonResponse(res, 200, summary);
        return;
      }

      // TASK-S2-03: Deadlines endpoint
      if (method === "GET" && cleanUrl === "/api/deadlines") {
        const labs = await JetiqRepository.listAllLabs();
        const activeDeadlines = labs.filter((l) => Boolean(l.deadline));
        sendJsonResponse(res, 200, {
          count: activeDeadlines.length,
          deadlines: activeDeadlines.length > 0 ? activeDeadlines : [],
          message: activeDeadlines.length === 0 ? "На найближчий час активних дедлайнів не знайдено 📅" : undefined,
        });
        return;
      }

      /* ==========================================================================
         QUIZ SYSTEM PIVOT (SPRINT 4): Auth, Subjects, Bank, Quiz Runner, Gamification
         ========================================================================== */

      // Authenticated student profile & session check (httpOnly cookie + header + AccountStateService)
      if (method === "GET" && cleanUrl === "/api/auth/me") {
        if (sessionMeta.source !== "none" && !activeSession.isExplicitSession) {
          sendJsonResponse(res, 401, {
            authenticated: false,
            error: "SESSION_EXPIRED",
            message: "Сесія завершена або недійсна. Будь ласка, увійдіть в акаунт.",
          }, req);
          return;
        }
        const account = JetiqAuthService.resolveAccount(reqSessionToken);
        const levelInfo = GamificationService.getLevelInfo(account.game.totalXp);
        sendJsonResponse(res, 200, {
          authenticated: true,
          role: activeSession.role,
          sessionSource: activeSession.isExplicitSession ? sessionMeta.source : "default",
          syncRevision: account.syncRevision,
          updatedAt: account.updatedAt,
          student: account.profile,
          game: {
            ...account.game,
            levelInfo,
          },
          preferences: account.preferences,
        }, req);
        return;
      }

      // Full Per-Account Cloud Synchronization Endpoints (GET & PUT /api/account/sync)
      if (cleanUrl === "/api/account/sync") {
        if (sessionMeta.source !== "none" && !activeSession.isExplicitSession) {
          sendJsonResponse(res, 401, {
            authenticated: false,
            error: "SESSION_EXPIRED",
            message: "Сесія завершена",
          }, req);
          return;
        }

        const account = JetiqAuthService.resolveAccount(reqSessionToken);

        if (method === "PUT" || method === "POST") {
          const body = await parseJsonBody<{
            displayName?: string;
            groupName?: string;
            labDraft?: Record<string, string> | null;
            preferences?: { subgroup?: string; theme?: "light" | "dark"; cramMode?: boolean };
            sm2Cards?: Record<string, any>;
          }>(req);

          AccountStateService.applyClientSyncPatch(account, {
            displayName: body.displayName,
            groupName: body.groupName,
            labDraft: body.labDraft,
            preferences: body.preferences,
            sm2Cards: body.sm2Cards,
          });
        }

        const levelInfo = GamificationService.getLevelInfo(account.game.totalXp);
        sendJsonResponse(
          res,
          200,
          {
            success: true,
            authenticated: true,
            role: activeSession.role,
            accountId: account.accountId,
            syncRevision: account.syncRevision,
            updatedAt: account.updatedAt,
            student: account.profile,
            game: {
              ...account.game,
              levelInfo,
            },
            results: account.resultsHistory,
            sm2Cards: account.sm2Cards,
            labDraft: account.labDraft,
            preferences: account.preferences,
          },
          req
        );
        return;
      }

      // JetIQ Login — real API or SSO account resolution + httpOnly session cookie
      if (method === "POST" && cleanUrl === "/api/auth/jetiq") {
        const body = await parseJsonBody<{
          login?: string;
          password?: string;
          studentId?: string;
          name?: string;
          groupName?: string;
        }>(req);

        try {
          let profile: import("./services/jetiqAuthService").StudentProfile;

          const loginVal = typeof body.login === "string" ? body.login.trim() : "";
          const passwordVal = typeof body.password === "string" ? body.password.trim() : "";

          if (!loginVal || !passwordVal) {
            sendJsonResponse(res, 400, {
              success: false,
              error: "MISSING_CREDENTIALS",
              message: "Вкажіть номер заліковки та пароль JetIQ",
            }, req);
            return;
          }

          if (loginVal) {
            console.log(`[Auth] JetIQ API login for student: ${loginVal}`);
            profile = await JetiqAuthService.loginWithJetIQ(loginVal, passwordVal);
            if (typeof body.name === "string" && body.name.trim()) {
              profile.displayName = body.name.trim();
            }
            if (typeof body.groupName === "string" && body.groupName.trim()) {
              profile.groupName = body.groupName.trim();
            }

            // Auto-sync materials for student's real disciplines after successful login
            if (profile.isRealAuth && profile.disciplines.length > 0) {
              const session = JetIQApiService.getSessionForStudent(profile);
              if (session) {
                try {
                  const syncRes = await JetIqMaterialSyncService.syncFromJetIQ(session.sessionToken, profile);
                  console.log(
                    `[Auth] 📚 Auto-sync completed: ${syncRes.totalMaterials} materials available for ${profile.displayName}`
                  );
                  const countsByDisc = await TeacherMaterialsRepository.countByDiscipline();
                  for (const disc of profile.disciplines) {
                    disc.materialsCount = countsByDisc.get(disc.id) || 0;
                  }
                } catch (e: unknown) {
                  const msg = e instanceof Error ? e.message : String(e);
                  console.warn(`[Auth] Auto-sync warning: ${msg}`);
                }
              }
            }
          } else {
            throw new Error("Вкажіть номер заліковки та пароль JetIQ");
          }

          const explicitName = Boolean(typeof body.name === "string" && body.name.trim());
          const explicitGroup = Boolean(typeof body.groupName === "string" && body.groupName.trim());
          const { token: sessionToken, account } = AccountStateService.issueSessionToken(profile, {
            explicitName,
            explicitGroup,
          });
          setSessionCookie(res, req, sessionToken);
          const levelInfo = GamificationService.getLevelInfo(account.game.totalXp);
          sendJsonResponse(res, 200, {
            success: true,
            role: profile.role || "student",
            sessionToken,
            syncRevision: account.syncRevision,
            updatedAt: account.updatedAt,
            student: account.profile,
            game: {
              ...account.game,
              levelInfo,
            },
            results: account.resultsHistory,
            sm2Cards: account.sm2Cards,
            labDraft: account.labDraft,
            preferences: account.preferences,
          }, req);
        } catch (error: unknown) {
          const rawMsg = error instanceof Error ? error.message : "Невідома помилка автентифікації";
          const loginVal = body.login?.trim() || "";
          let userFriendlyMsg = rawMsg;

          if (rawMsg.includes("Невірний логін або пароль") || rawMsg.includes("wrong")) {
            userFriendlyMsg = "Невірний номер заліковки або пароль JetIQ. Перевірте дані та спробуйте ще раз.";
          }

          const isBadCredentials = rawMsg.includes("Невірний логін або пароль") || rawMsg.includes("wrong");
          sendJsonResponse(res, isBadCredentials ? 401 : 502, {
            success: false,
            error: isBadCredentials ? "AUTH_FAILED" : "JETIQ_UNAVAILABLE",
            message: userFriendlyMsg,
          }, req);
        }
        return;
      }

      // Logout (revokes session token, clears caller JetIQ memory session & clears httpOnly cookie)
      if (method === "POST" && cleanUrl === "/api/auth/logout") {
        if (activeSession.isExplicitSession) {
          JetIQApiService.logout(activeSession.profile.id);
        }
        JetiqAuthService.revokeToken(reqSessionToken);
        clearSessionCookie(res, req);
        sendJsonResponse(res, 200, { success: true, message: "Сесію завершено" }, req);
        return;
      }

      // Google OAuth Login (@vntu.edu.ua) + httpOnly session cookie
      if (method === "POST" && cleanUrl === "/api/auth/google") {
        // Login is JetIQ-only (student number + password). Google sign-in stays disabled unless explicitly enabled.
        if (process.env.ALLOW_GOOGLE_LOGIN !== "true") {
          sendJsonResponse(res, 410, {
            success: false,
            error: "GOOGLE_LOGIN_DISABLED",
            message: "Вхід через пошту вимкнено. Використовуйте номер заліковки та пароль JetIQ.",
          }, req);
          return;
        }
        const body = await parseJsonBody<{
          email?: string;
          name?: string;
          groupName?: string;
          photoUrl?: string;
          credential?: string;
        }>(req);

        try {
          if (!body.email || typeof body.email !== "string" || !body.email.trim()) {
            sendJsonResponse(res, 400, {
              success: false,
              error: "MISSING_EMAIL",
              message: "Потрібно вказати корпоративну пошту @vntu.edu.ua",
            }, req);
            return;
          }

          const profile = JetiqAuthService.loginWithGoogle(
            body.email.trim(),
            body.name,
            body.photoUrl,
            body.groupName
          );

          const explicitName = Boolean(typeof body.name === "string" && body.name.trim());
          const explicitGroup = Boolean(typeof body.groupName === "string" && body.groupName.trim());
          const { token: sessionToken, account } = AccountStateService.issueSessionToken(profile, {
            explicitName,
            explicitGroup,
          });
          setSessionCookie(res, req, sessionToken);
          const levelInfo = GamificationService.getLevelInfo(account.game.totalXp);
          sendJsonResponse(res, 200, {
            success: true,
            authMethod: "google",
            role: profile.role || "student",
            sessionToken,
            syncRevision: account.syncRevision,
            updatedAt: account.updatedAt,
            student: account.profile,
            game: {
              ...account.game,
              levelInfo,
            },
            results: account.resultsHistory,
            sm2Cards: account.sm2Cards,
            labDraft: account.labDraft,
            preferences: account.preferences,
          }, req);
        } catch (error: unknown) {
          const msg = error instanceof Error ? error.message : "Помилка авторизації через Google";
          sendJsonResponse(res, 403, {
            success: false,
            error: "GOOGLE_AUTH_FORBIDDEN",
            message: msg,
          }, req);
        }
        return;
      }

      // Get subjects sorted from lowest score first (per-account!)
      if (method === "GET" && cleanUrl === "/api/subjects") {
        const profile = activeSession.profile;
        sendJsonResponse(res, 200, {
          semester: profile.semester,
          groupName: profile.groupName,
          totalCount: profile.disciplines.length,
          weakCount: profile.disciplines.filter((d) => d.isWeak).length,
          subjects: profile.disciplines,
        }, req);
        return;
      }

      // JetIQ API Per-Student Group Schedule & Next-Class Intelligence (api.php?view=g)
      if (method === "GET" && cleanUrl === "/api/schedule") {
        const profile = activeSession.profile;
        const activeJetiqSession = activeSession.isExplicitSession
          ? JetIQApiService.getSessionForStudent(profile)
          : null;

        const groupId =
          reqUrl.searchParams.get("groupId") ||
          reqUrl.searchParams.get("group_id") ||
          activeJetiqSession?.groupId ||
          profile.groupId ||
          "11457";
        const facultyId =
          reqUrl.searchParams.get("facultyId") ||
          reqUrl.searchParams.get("f_id") ||
          activeJetiqSession?.facultyId ||
          profile.facultyId ||
          "206";
        const explicitSpring = reqUrl.searchParams.get("spring");
        const isSpring =
          explicitSpring !== null
            ? explicitSpring === "1"
            : activeJetiqSession
            ? activeJetiqSession.isSpring
            : Boolean(profile.isSpring);
        const days = Number(reqUrl.searchParams.get("days")) || 10;
        const subgroupFilter = reqUrl.searchParams.get("subgroup") || undefined;
        const forceRefresh = reqUrl.searchParams.get("refresh") === "true";

        const enriched = await JetIQApiService.getEnrichedStudentSchedule({
          groupId: String(groupId),
          groupName: activeJetiqSession?.groupName || profile.groupName || "1АКІТР-26б",
          facultyId: String(facultyId),
          isSpring,
          days,
          subgroupFilter,
          forceRefresh,
          sessionToken: activeJetiqSession?.sessionToken,
          disciplines: profile.disciplines,
        });
        sendJsonResponse(res, 200, enriched, req);
        return;
      }

      // Interactive Schedule Action: Prepare Express Quiz + Flashcards for Upcoming Class!
      if (method === "POST" && cleanUrl === "/api/schedule/prepare-class") {
        const body = await parseJsonBody<{
          disciplineId?: string;
          subjectTitle?: string;
          lessonType?: string;
          teacher?: string;
        }>(req);

        const profile = activeSession.profile;
        const subjectTitle = typeof body.subjectTitle === "string" && body.subjectTitle.trim()
          ? body.subjectTitle.trim()
          : "Навчальне заняття ВНТУ";
        const lessonType = typeof body.lessonType === "string" ? body.lessonType.trim() : "ЛК";
        const isLabOrPractice = lessonType === "ЛР" || lessonType === "ПЗ" || lessonType.toLowerCase().includes("лаб") || lessonType.toLowerCase().includes("практ");

        // Try matching existing student discipline first
        let disc = body.disciplineId ? JetiqAuthService.getDisciplineById(body.disciplineId, reqSessionToken) : undefined;
        if (!disc) {
          const lower = subjectTitle.toLowerCase().replace(/[`'’"]/g, "");
          disc = profile.disciplines.find((d) => {
            const dt = d.title.toLowerCase().replace(/[`'’"]/g, "");
            return dt === lower || dt.includes(lower) || lower.includes(dt);
          });
        }

        const effectiveDiscId = disc ? disc.id : `sched_subj_${Buffer.from(subjectTitle).toString("hex").slice(0, 12)}`;
        const effectiveTitle = disc ? disc.title : subjectTitle;
        const targetCount = isLabOrPractice ? 12 : 10;

        const [questions, flashcardPack] = await Promise.all([
          DisciplineKnowledgeAnalyzer.generateIndexedQuizQuestions({
            disciplineId: effectiveDiscId,
            disciplineTitle: effectiveTitle,
            count: targetCount,
            weakTopics: disc?.weakTopics,
          }),
          DisciplineKnowledgeAnalyzer.generateDisciplineFlashcards({
            disciplineId: effectiveDiscId,
            disciplineTitle: effectiveTitle,
            weakTopics: disc?.weakTopics,
            count: 14,
          }),
        ]);

        const prepLabel = isLabOrPractice
          ? `Підготовка до захисту (${lessonType}): ${subjectTitle}`
          : `Експрес-розминка перед парою (${lessonType}): ${subjectTitle}`;

        sendJsonResponse(res, 200, {
          success: true,
          disciplineId: disc?.id || effectiveDiscId,
          disciplineTitle: effectiveTitle,
          isMatchedDiscipline: Boolean(disc),
          quiz: {
            id: `classprep_${Date.now()}`,
            title: prepLabel,
            kind: isLabOrPractice ? "focus" : "quick",
            questions,
          },
          flashcards: flashcardPack.flashcards,
        }, req);
        return;
      }

      // Teacher Materials Repository & JetIQ API Ingestion Endpoints
      if (method === "GET" && cleanUrl === "/api/materials") {
        const discFilter = reqUrl.searchParams.get("disciplineId") || undefined;
        const typeFilter = reqUrl.searchParams.get("type") || undefined;
        const searchFilter = reqUrl.searchParams.get("q") || reqUrl.searchParams.get("search") || undefined;
        const includeContent = reqUrl.searchParams.get("includeContent") === "true";

        const rawMaterials = await TeacherMaterialsRepository.listMaterials(discFilter, typeFilter, searchFilter);
        const materials = includeContent
          ? rawMaterials.map((m) => ({
              ...m,
              contentLength: (m.content || "").length,
              hasAnalysis: Boolean(MaterialAnalysisService.getCachedAnalysis(m.id)),
            }))
          : rawMaterials.map((m) => ({
              ...m,
              content: "",
              contentLength: (m.content || "").length,
              hasAnalysis: Boolean(MaterialAnalysisService.getCachedAnalysis(m.id)),
            }));

        sendJsonResponse(res, 200, {
          count: materials.length,
          materials,
        }, req);
        return;
      }

      // Material Analytics Overview (discipline-wide stats, study order, coverage)
      if (method === "GET" && cleanUrl === "/api/materials/analytics/overview") {
        const discFilter = reqUrl.searchParams.get("disciplineId") || undefined;
        const overview = await MaterialAnalysisService.getDisciplineAnalyticsOverview(discFilter);
        sendJsonResponse(res, 200, {
          success: true,
          overview,
        }, req);
        return;
      }

      // Sync materials with JetIQ API (scoped strictly to the authenticated student's session)
      if (method === "POST" && cleanUrl === "/api/materials/sync-jetiq") {
        const body = await parseJsonBody<{ sessionToken?: string }>(req);
        const ownerSession = activeSession.isExplicitSession
          ? JetIQApiService.getSessionForStudent(activeSession.profile)
          : null;
        const syncResult = await JetIqMaterialSyncService.syncFromJetIQ(
          body?.sessionToken || ownerSession?.sessionToken,
          activeSession.profile
        );
        sendJsonResponse(res, 200, syncResult, req);
        return;
      }

      // Ingest / Add teacher material manually or from JetIQ URL
      if (method === "POST" && cleanUrl === "/api/materials") {
        const body = await parseJsonBody<any>(req);
        if (!body.disciplineId || !body.title || !body.teacher || !body.topic || !body.content) {
          sendJsonResponse(res, 400, {
            error: "Bad Request",
            message: "Обов'язкові поля: disciplineId, title, teacher, topic, content",
          });
          return;
        }

        const newMaterial = await JetIqMaterialSyncService.ingestMaterial({
          disciplineId: String(body.disciplineId),
          disciplineTitle: body.disciplineTitle ? String(body.disciplineTitle) : undefined,
          title: String(body.title),
          type: ["lecture", "presentation", "guideline", "syllabus"].includes(body.type) ? body.type : "lecture",
          teacher: String(body.teacher),
          semester: body.semester ? String(body.semester) : undefined,
          topic: String(body.topic),
          pagesOrSlides: body.pagesOrSlides ? String(body.pagesOrSlides) : undefined,
          sourceUrl: body.sourceUrl ? String(body.sourceUrl) : undefined,
          summary: body.summary ? String(body.summary) : String(body.topic),
          content: String(body.content),
          keyPoints: Array.isArray(body.keyPoints) ? body.keyPoints.map(String) : [String(body.topic)],
        });

        const compiledJson = await MaterialJsonCompilerService.compileMaterialToJson(newMaterial, true);

        sendJsonResponse(res, 201, {
          success: true,
          message: "Матеріал успішно внесено до бази даних та перетворено у структурований JSON",
          material: newMaterial,
          compiledJson,
        });
        return;
      }

      // Upload teacher material file (.docx, .pptx, .txt, .md, .json) -> extract -> ingest -> compile to Canonical JSON!
      if (method === "POST" && cleanUrl === "/api/materials/upload-file") {
        const body = await parseJsonBody<{
          fileName?: string;
          dataBase64?: string;
          disciplineId?: string;
          disciplineTitle?: string;
          type?: "lecture" | "presentation" | "guideline" | "syllabus";
          teacher?: string;
          title?: string;
          topic?: string;
          sourceUrl?: string;
        }>(req);

        if (!body.fileName || !body.dataBase64) {
          sendJsonResponse(res, 400, {
            error: "Bad Request",
            message: "Обов'язкові поля для завантаження файлу: fileName та dataBase64",
          });
          return;
        }

        const extracted = MaterialJsonCompilerService.extractContentFromUploadedFile({
          fileName: String(body.fileName),
          dataBase64: String(body.dataBase64),
        });

        if (!extracted.extractedText || extracted.extractedText.length < 15) {
          sendJsonResponse(res, 400, {
            error: "Bad Request",
            message: "Не вдалося витягнути текстовий вміст із завантаженого файлу",
          });
          return;
        }

        const cleanBaseName = String(body.fileName).replace(/\.(docx?|pptx?|txt|md|json|csv)$/i, "").trim();
        const discId = body.disciplineId ? String(body.disciplineId) : "disc_prog";
        const matchedDisc = JetiqAuthService.getDisciplineById(discId);
        const resolvedTitle = (body.title && body.title.trim()) || cleanBaseName || "Завантажений матеріал викладача";
        const resolvedTopic = (body.topic && body.topic.trim()) || resolvedTitle;
        const resolvedTeacher = (body.teacher && body.teacher.trim()) || matchedDisc?.teacher || "Викладач ВНТУ";
        const resolvedType = body.type || extracted.detectedType;

        const firstLines = extracted.extractedText
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l.length > 15);

        const newMaterial = await JetIqMaterialSyncService.ingestMaterial({
          disciplineId: discId,
          disciplineTitle: body.disciplineTitle || matchedDisc?.title,
          title: resolvedTitle,
          type: resolvedType,
          teacher: resolvedTeacher,
          topic: resolvedTopic,
          pagesOrSlides: extracted.pagesOrSlidesLabel,
          sourceUrl: body.sourceUrl || undefined,
          summary: firstLines[0]?.slice(0, 220) || resolvedTopic,
          content: extracted.extractedText,
          keyPoints: firstLines.slice(0, 4).map((l) => l.slice(0, 140)),
        });

        const compiledJson = await MaterialJsonCompilerService.compileMaterialToJson(newMaterial, true);

        sendJsonResponse(res, 201, {
          success: true,
          message: `Файл «${body.fileName}» оброблено, збережено та конвертовано у JSON (${compiledJson?.stats.modulesCount || 1} блоків, ${compiledJson?.stats.quizQuestionsCount || 0} питань)`,
          material: newMaterial,
          compiledJson,
        }, req);
        return;
      }

      // Batch compile teacher materials into Canonical JSON v2.0: POST /api/materials/compile-json
      if (method === "POST" && cleanUrl === "/api/materials/compile-json") {
        const body = await parseJsonBody<{ disciplineId?: string; materialId?: string; forceRefresh?: boolean }>(req);
        if (body.materialId) {
          const compiled = await MaterialJsonCompilerService.compileMaterialToJson(
            String(body.materialId),
            Boolean(body.forceRefresh)
          );
          if (!compiled) {
            sendJsonResponse(res, 404, { error: "Not Found", message: "Матеріал не знайдено" });
            return;
          }
          sendJsonResponse(res, 200, { success: true, compiledJson: compiled }, req);
          return;
        }

        const batchSummary = await MaterialJsonCompilerService.compileDisciplineMaterialsBatch(body.disciplineId);
        sendJsonResponse(res, 200, {
          success: true,
          ...batchSummary,
        }, req);
        return;
      }

      // Get / Export Canonical JSON v2.0 of a specific TeacherMaterial: GET /api/materials/:id/json
      const materialJsonMatch = cleanUrl.match(/^\/api\/materials\/([^/]+)\/json$/);
      if (method === "GET" && materialJsonMatch) {
        const matId = decodeURIComponent(materialJsonMatch[1]);
        const forceRefresh = reqUrl.searchParams.get("refresh") === "true";
        const isDownload = reqUrl.searchParams.get("download") === "1";

        const compiled = await MaterialJsonCompilerService.compileMaterialToJson(matId, forceRefresh);
        if (!compiled) {
          sendJsonResponse(res, 404, {
            error: "Not Found",
            message: `Матеріал '${matId}' не знайдено для JSON-компіляції`,
          });
          return;
        }

        if (isDownload) {
          const prettyBuf = Buffer.from(JSON.stringify(compiled, null, 2), "utf-8");
          const asciiSafe = matId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48);
          setCorsHeaders(res);
          res.writeHead(200, {
            "Content-Type": "application/json; charset=utf-8",
            "Content-Disposition": `attachment; filename="StudyFlow_${asciiSafe}.json"`,
            "Content-Length": prettyBuf.length,
          });
          res.end(prettyBuf);
          return;
        }

        sendJsonResponse(res, 200, {
          success: true,
          compiledJson: compiled,
        }, req);
        return;
      }

      // Parse an uploaded Lab Guideline (.docx / .txt / .json) into a structured JSON Lab Template for #/reports
      if (method === "POST" && cleanUrl === "/api/reports/parse-guideline-json") {
        const body = await parseJsonBody<{ fileName?: string; dataBase64?: string; discipline?: string }>(req);
        if (!body.fileName || !body.dataBase64) {
          sendJsonResponse(res, 400, { error: "Bad Request", message: "Потрібні fileName та dataBase64" });
          return;
        }

        const extracted = MaterialJsonCompilerService.extractContentFromUploadedFile({
          fileName: String(body.fileName),
          dataBase64: String(body.dataBase64),
        });

        const tempMat: import("./services/jetiqAuthService").TeacherMaterial = {
          id: `guideline_tmp_${Date.now()}`,
          disciplineId: "disc_prog",
          disciplineTitle: body.discipline || "Дисципліна ВНТУ",
          title: String(body.fileName).replace(/\.(docx?|pptx?|txt|md|json)$/i, ""),
          type: "guideline",
          typeLabel: "Методичні вказівки",
          teacher: "Викладач кафедри",
          semester: "Поточний семестр",
          topic: String(body.fileName).replace(/\.(docx?|pptx?|txt|md|json)$/i, ""),
          pagesOrSlides: extracted.pagesOrSlidesLabel,
          summary: extracted.extractedText.slice(0, 200),
          content: extracted.extractedText,
          keyPoints: [],
        };

        const compiled = await MaterialJsonCompilerService.compileMaterialToJson(tempMat, true);
        sendJsonResponse(res, 200, {
          success: true,
          labTemplate: compiled?.labTemplate,
          compiledJson: compiled,
        }, req);
        return;
      }

      // Material Analysis: GET cached analysis (or generate on demand with ?auto=1)
      const materialAnalysisGetMatch = cleanUrl.match(/^\/api\/materials\/([^/]+)\/analysis$/);
      if (method === "GET" && materialAnalysisGetMatch) {
        const matId = decodeURIComponent(materialAnalysisGetMatch[1]);
        const autoGenerate = reqUrl.searchParams.get("auto") === "1" || reqUrl.searchParams.get("auto") === "true";
        const analysis = autoGenerate
          ? await MaterialAnalysisService.analyzeMaterial(matId, false)
          : MaterialAnalysisService.getCachedAnalysis(matId);

        if (!analysis) {
          sendJsonResponse(res, 404, {
            error: "Not Found",
            message: `Аналіз для матеріалу '${matId}' ще не сформовано`,
          });
          return;
        }
        sendJsonResponse(res, 200, {
          success: true,
          analysis,
        }, req);
        return;
      }

      // Material Analysis: POST run / retrieve full structured analysis (glossary, defense Q&A, pitfalls, study plan, quiz)
      const materialAnalyzeMatch = cleanUrl.match(/^\/api\/materials\/([^/]+)\/analyze$/);
      if (method === "POST" && materialAnalyzeMatch) {
        const matId = decodeURIComponent(materialAnalyzeMatch[1]);
        const body = await parseJsonBody<{ forceRefresh?: boolean }>(req);
        const analysis = await MaterialAnalysisService.analyzeMaterial(matId, Boolean(body?.forceRefresh));

        if (!analysis) {
          sendJsonResponse(res, 404, {
            error: "Not Found",
            message: `Матеріал '${matId}' не знайдено для аналізу`,
          });
          return;
        }

        sendJsonResponse(res, 200, {
          success: true,
          analysis,
        }, req);
        return;
      }

      // Material Quiz: POST generate interactive multiple-choice quiz specifically for this material (12 questions)
      const materialQuizMatch = cleanUrl.match(/^\/api\/materials\/([^/]+)\/quiz$/);
      if (method === "POST" && materialQuizMatch) {
        const matId = decodeURIComponent(materialQuizMatch[1]);
        const body = await parseJsonBody<{ forceRefresh?: boolean; count?: number }>(req);
        const analysis = await MaterialAnalysisService.analyzeMaterial(matId, Boolean(body?.forceRefresh));

        if (!analysis) {
          sendJsonResponse(res, 404, {
            error: "Not Found",
            message: `Матеріал '${matId}' не знайдено для генерації квізу`,
          });
          return;
        }

        let questions = analysis.quizQuestions;
        if (questions.length < 10) {
          const mat = await TeacherMaterialsRepository.getMaterialById(matId);
          const expandedPack = await DisciplineKnowledgeAnalyzer.generateTopicFocusedPack({
            disciplineId: analysis.disciplineId,
            disciplineTitle: analysis.disciplineTitle,
            topicTitle: mat?.topic || analysis.title,
            sourceExcerpt: mat?.content || analysis.executiveSummary,
            materialTitle: analysis.title,
            teacher: analysis.teacher,
            count: Number(body?.count) || 12,
          });
          if (expandedPack.questions.length > questions.length) {
            questions = expandedPack.questions;
          }
        }

        sendJsonResponse(res, 200, {
          success: true,
          materialId: analysis.materialId,
          disciplineId: analysis.disciplineId,
          disciplineTitle: analysis.disciplineTitle,
          quiz: {
            id: `matquiz_${analysis.materialId}_${Date.now()}`,
            title: `Квіз за матеріалом: ${analysis.title}`,
            kind: "focus",
            questions,
            analysisSource: analysis.analysisSource,
          },
        }, req);
        return;
      }

      // Material Anki Direct Export: GET /api/materials/:id/export-anki
      const materialAnkiMatch = cleanUrl.match(/^\/api\/materials\/([^/]+)\/export-anki$/);
      if (method === "GET" && materialAnkiMatch) {
        const matId = decodeURIComponent(materialAnkiMatch[1]);
        const isTsv = reqUrl.searchParams.get("format") === "tsv";
        const deckRes = await DisciplineKnowledgeAnalyzer.generateMaterialFlashcards(matId);
        if (!deckRes) {
          sendJsonResponse(res, 404, {
            error: "Not Found",
            message: `Матеріал '${matId}' не знайдено для експорту в Anki`,
          });
          return;
        }

        const ankiCards = deckRes.flashcards.map((c) => ({
          front: c.front,
          back: c.back,
          explanation: c.explanation,
          hint: c.hint,
          sourceQuote: c.sourceQuote,
          cardType: c.cardType,
          cardTypeLabel: c.cardTypeLabel,
          difficulty: c.difficulty,
          topic: c.category,
        }));

        const ext: "csv" | "txt" = isTsv ? "txt" : "csv";
        const deckName = `${deckRes.material.disciplineTitle}::${deckRes.material.title.slice(0, 48)}`;
        const buf = AnkiService.exportToAnkiCsvBuffer(ankiCards, {
          delimiter: isTsv ? "\t" : ";",
          richHtml: true,
          deckName,
          courseId: deckRes.material.disciplineId,
          defaultTags: ["StudyFlow", "ВНТУ", deckRes.material.disciplineTitle],
        });

        setCorsHeaders(res);
        res.setHeader("Content-Type", isTsv ? "text/tab-separated-values; charset=utf-8" : "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", AnkiService.buildContentDisposition(deckRes.material.title, ext));
        res.setHeader("Content-Length", Buffer.byteLength(buf));
        res.writeHead(200);
        res.end(buf);
        return;
      }

      // Material Flashcards: POST generate targeted SM-2 Active Recall deck specifically from this material
      const materialFlashcardsMatch = cleanUrl.match(/^\/api\/materials\/([^/]+)\/flashcards$/);
      if (method === "POST" && materialFlashcardsMatch) {
        const matId = decodeURIComponent(materialFlashcardsMatch[1]);
        const deckRes = await DisciplineKnowledgeAnalyzer.generateMaterialFlashcards(matId);
        if (!deckRes) {
          sendJsonResponse(res, 404, {
            error: "Not Found",
            message: `Матеріал '${matId}' не знайдено для генерації карток`,
          });
          return;
        }
        sendJsonResponse(res, 200, {
          success: true,
          materialId: deckRes.material.id,
          materialTitle: deckRes.material.title,
          disciplineId: deckRes.material.disciplineId,
          disciplineTitle: deckRes.material.disciplineTitle,
          count: deckRes.flashcards.length,
          flashcards: deckRes.flashcards,
        }, req);
        return;
      }

      // TASK-Q-04: Unified JetIQ Lecture Context for AI Generators (GET /api/subjects/:id/ai-context)
      const subjectAiContextMatch = cleanUrl.match(/^\/api\/subjects\/([^/]+)\/ai-context$/);
      if (method === "GET" && subjectAiContextMatch) {
        const disciplineId = decodeURIComponent(subjectAiContextMatch[1]);
        const topic = reqUrl.searchParams.get("topic") || undefined;
        const maxChars = Number(reqUrl.searchParams.get("maxChars")) || 12000;
        const disc =
          JetiqAuthService.getDisciplineForProfile(activeSession.profile, disciplineId) ||
          JetiqAuthService.getDisciplineById(disciplineId);

        const contextBundle = await JetIqMaterialSyncService.buildAiLectureContext({
          disciplineId,
          disciplineTitle: disc?.title,
          topic,
          maxChars,
        });

        sendJsonResponse(res, 200, {
          success: true,
          ...contextBundle,
        }, req);
        return;
      }

      // Discipline Full Materials Knowledge Index Analysis
      const subjectAnalysisMatch = cleanUrl.match(/^\/api\/subjects\/([^/]+)\/analysis$/);
      if (method === "GET" && subjectAnalysisMatch) {
        const disciplineId = decodeURIComponent(subjectAnalysisMatch[1]);
        const disc = JetiqAuthService.getDisciplineById(disciplineId, reqSessionToken);
        if (!disc) {
          sendJsonResponse(res, 404, {
            error: "Not Found",
            message: `Дисципліну '${disciplineId}' не знайдено`,
          }, req);
          return;
        }
        const forceRefresh = reqUrl.searchParams.get("refresh") === "true";
        const analysis = await DisciplineKnowledgeAnalyzer.buildDisciplineIndex({
          disciplineId: disc.id,
          disciplineTitle: disc.title,
          weakTopics: disc.weakTopics,
          forceRefresh,
        });
        sendJsonResponse(res, 200, {
          success: true,
          analysis,
        }, req);
        return;
      }

      // Per-Topic Quiz & Flashcards from inside a Multi-Topic Material: POST /api/materials/:id/topic-quiz
      const materialTopicQuizMatch = cleanUrl.match(/^\/api\/materials\/([^/]+)\/topic-quiz$/);
      if (method === "POST" && materialTopicQuizMatch) {
        const matId = decodeURIComponent(materialTopicQuizMatch[1]);
        const body = await parseJsonBody<{ segmentId?: string; topicTitle?: string; count?: number }>(req);
        const mat = await TeacherMaterialsRepository.getMaterialById(matId);

        if (!mat) {
          sendJsonResponse(res, 404, {
            error: "Not Found",
            message: `Матеріал '${matId}' не знайдено`,
          });
          return;
        }

        const segments = DisciplineKnowledgeAnalyzer.segmentMaterialIntoTopics(mat);
        const matchedSeg =
          segments.find((s) => s.segmentId === body.segmentId) ||
          segments.find((s) => body.topicTitle && s.title.toLowerCase() === body.topicTitle.trim().toLowerCase()) ||
          segments[0];

        const chosenTopic = (body.topicTitle && body.topicTitle.trim()) || matchedSeg?.title || mat.topic || mat.title;
        const pack = await DisciplineKnowledgeAnalyzer.generateTopicFocusedPack({
          disciplineId: mat.disciplineId,
          disciplineTitle: mat.disciplineTitle,
          topicTitle: chosenTopic,
          sourceExcerpt: matchedSeg?.sourceExcerpt || mat.content,
          materialTitle: mat.title,
          teacher: mat.teacher,
          count: Number(body.count) || 12,
        });

        sendJsonResponse(res, 200, {
          success: true,
          materialId: mat.id,
          materialTitle: mat.title,
          disciplineId: mat.disciplineId,
          disciplineTitle: mat.disciplineTitle,
          topicTitle: pack.topicTitle,
          quiz: {
            id: `topicquiz_${mat.id}_${Date.now()}`,
            title: `Блок: ${pack.topicTitle}`,
            kind: "focus",
            questions: pack.questions,
          },
          flashcards: pack.flashcards,
        }, req);
        return;
      }

      // Per-Topic Quiz & Flashcards for a Specific Topic of a Subject: POST /api/subjects/:id/topic-quiz
      const subjectTopicQuizMatch = cleanUrl.match(/^\/api\/subjects\/([^/]+)\/topic-quiz$/);
      if (method === "POST" && subjectTopicQuizMatch) {
        const disciplineId = decodeURIComponent(subjectTopicQuizMatch[1]);
        const body = await parseJsonBody<{ topicTitle?: string; count?: number }>(req);
        const disc = JetiqAuthService.getDisciplineById(disciplineId, reqSessionToken);

        if (!disc) {
          sendJsonResponse(res, 404, {
            error: "Not Found",
            message: `Дисципліну '${disciplineId}' не знайдено`,
          });
          return;
        }

        const topicTitle = typeof body.topicTitle === "string" && body.topicTitle.trim()
          ? body.topicTitle.trim()
          : disc.title;

        const pack = await DisciplineKnowledgeAnalyzer.generateTopicFocusedPack({
          disciplineId: disc.id,
          disciplineTitle: disc.title,
          topicTitle,
          teacher: disc.teacher,
          count: Number(body.count) || 12,
        });

        sendJsonResponse(res, 200, {
          success: true,
          disciplineId: disc.id,
          disciplineTitle: disc.title,
          topicTitle: pack.topicTitle,
          quiz: {
            id: `subjtopic_${disc.id}_${Date.now()}`,
            title: `${disc.title} — Тема: ${pack.topicTitle}`,
            kind: "focus",
            questions: pack.questions,
          },
          flashcards: pack.flashcards,
        }, req);
        return;
      }

      const materialDetailMatch = cleanUrl.match(/^\/api\/materials\/([^/]+)$/);
      if (method === "GET" && materialDetailMatch) {
        const matId = decodeURIComponent(materialDetailMatch[1]);
        const mat = await TeacherMaterialsRepository.getMaterialById(matId);
        if (!mat) {
          sendJsonResponse(res, 404, {
            error: "Not Found",
            message: `Матеріал '${matId}' не знайдено`,
          });
          return;
        }
        sendJsonResponse(res, 200, {
          material: mat,
          cachedAnalysis: MaterialAnalysisService.getCachedAnalysis(matId),
        }, req);
        return;
      }

      // Parallel Material-Analyzed Preparation of Quizzes (10/15/25) + Dedicated Active-Recall Flashcards
      const prepareMatch = cleanUrl.match(/^\/api\/subjects\/([^/]+)\/prepare$/);
      if (method === "POST" && prepareMatch) {
        const disciplineId = decodeURIComponent(prepareMatch[1]);
        const body = await parseJsonBody<{ forceNew?: boolean; topicFilter?: string }>(req);
        const profile = activeSession.profile;
        const disc = JetiqAuthService.getDisciplineById(disciplineId, reqSessionToken);

        if (!disc) {
          sendJsonResponse(res, 404, {
            error: "Not Found",
            message: `Дисципліну '${disciplineId}' не знайдено`,
          }, req);
          return;
        }

        // Run Material-Analyzed Flashcard Generator & Quiz Bank Pack in parallel!
        const [quizPack, flashcardPack] = await Promise.all([
          QuizBankService.prepareDisciplineQuizPack({
            disciplineId: disc.id,
            disciplineTitle: disc.title,
            userId: profile.id,
            weakTopics: disc.weakTopics,
            forceNew: Boolean(body?.forceNew),
          }),
          DisciplineKnowledgeAnalyzer.generateDisciplineFlashcards({
            disciplineId: disc.id,
            disciplineTitle: disc.title,
            weakTopics: disc.weakTopics,
            count: 16,
            topicFilter: typeof body?.topicFilter === "string" ? body.topicFilter : undefined,
            forceRefresh: Boolean(body?.forceNew),
          }),
        ]);

        const { quick: quickQuiz, focus: focusQuiz, exam: examQuiz } = quizPack;
        const { flashcards, analysisIndex } = flashcardPack;
        const availableTopics = await DisciplineKnowledgeAnalyzer.getAvailableTopicsForDiscipline({
          disciplineId: disc.id,
          disciplineTitle: disc.title,
          weakTopics: disc.weakTopics,
        });

        sendJsonResponse(res, 200, {
          discipline: disc,
          flashcards,
          availableTopics,
          analysisSummary: {
            totalMaterials: analysisIndex.totalMaterials,
            richTextMaterials: analysisIndex.richTextMaterials,
            indexedJetIqMaterials: analysisIndex.indexedJetIqMaterials,
            coverageScore: analysisIndex.coverageScore,
            estimatedStudyMinutes: analysisIndex.estimatedStudyMinutes,
            conceptsCount: analysisIndex.concepts.length,
            clusters: analysisIndex.clusters.slice(0, 6).map((c) => ({
              name: c.name,
              materialCount: c.materialCount,
            })),
          },
          quizzes: {
            quick: {
              ...quickQuiz,
              kindTitle: "Швидкий квіз",
              description: `${quickQuiz.questions.length} питань · змішані теми · ~3 хвилини`,
            },
            focus: {
              ...focusQuiz,
              kindTitle: "Фокус-квіз",
              description: `${focusQuiz.questions.length} питань · слабкі теми студента · ~7 хвилин`,
            },
            exam: {
              ...examQuiz,
              kindTitle: "Модульний / Екзамен",
              description: `${examQuiz.questions.length} питань · повний зріз знань · ~15 хвилин · до +120 XP`,
            },
          },
        }, req);
        return;
      }

      // Flashcards SM-2 Spaced Repetition Review Endpoint
      if (method === "POST" && cleanUrl === "/api/prep/sm2/review") {
        const body = await parseJsonBody<{
          cardId?: string;
          quality: number | string;
          topic?: string;
          repetitions?: number;
          easeFactor?: number;
          intervalDays?: number;
        }>(req);

        const quality = Sm2Service.parseQuality(body.quality);
        const calcResult = Sm2Service.calculate({
          quality,
          repetitions: body.repetitions || 0,
          easeFactor: body.easeFactor || 2.5,
          intervalDays: body.intervalDays || 0,
        });

        let xpAward = 5;
        if (quality === 2) xpAward = 10;
        else if (quality === 3) xpAward = 20;
        else if (quality >= 4) xpAward = 30;

        const sm2Account = JetiqAuthService.resolveAccount(reqSessionToken);
        AccountStateService.recordResultAndXp(sm2Account, {
          xpDelta: xpAward,
        });
        if (body.cardId) {
          AccountStateService.recordSm2CardProgress(sm2Account, {
            cardId: String(body.cardId),
            repetitions: calcResult.repetitions,
            easeFactor: calcResult.easeFactor,
            intervalDays: calcResult.intervalDays,
            nextReviewDate:
              calcResult.nextReviewDate instanceof Date
                ? calcResult.nextReviewDate.toISOString()
                : String(calcResult.nextReviewDate),
            lastQuality: quality,
            updatedAt: new Date().toISOString(),
          });
        }

        sendJsonResponse(res, 200, {
          success: true,
          ...calcResult,
          intervalFormatted: Sm2Service.formatInterval(calcResult.intervalDays),
          xpAwarded: xpAward,
          totalXp: sm2Account.game.totalXp,
          level: sm2Account.game.level,
          syncRevision: sm2Account.syncRevision,
        }, req);
        return;
      }

      // Flashcard Session Finish & Mastery Summary Endpoint
      if (method === "POST" && cleanUrl === "/api/cards/session-finish") {
        const body = await parseJsonBody<{
          disciplineId?: string;
          cardsStudied: number;
          easyCount: number;
          hardCount: number;
          durationSeconds?: number;
        }>(req);

        const fcAccount = JetiqAuthService.resolveAccount(reqSessionToken);
        const profile = fcAccount.profile;
        const disc = JetiqAuthService.getDisciplineById(body.disciplineId || "disc_prog", reqSessionToken);
        const cardsCount = Math.max(1, body.cardsStudied || 1);
        const completionXp = 50 + (body.easyCount || 0) * 5;
        const mastery = Math.round(((body.easyCount || cardsCount) / cardsCount) * 100);

        const resultRecord: StudentResultRecord = {
          id: `fc_${Date.now()}`,
          studentId: profile.id,
          date: new Date().toISOString().replace("T", " ").substring(0, 16),
          subjectTitle: disc ? disc.title : "Навчальна дисципліна",
          quizTitle: `Флеш-картки SM-2 (${cardsCount} шт.)`,
          score: body.easyCount || cardsCount,
          total: cardsCount,
          percentage: mastery,
          xpEarned: completionXp,
          status: mastery >= 60 ? "passed" : "needs_work",
        };

        AccountStateService.recordResultAndXp(fcAccount, {
          xpDelta: completionXp,
          incrementQuizzes: true,
          resultRecord,
        });

        if (disc) {
          AccountStateService.updateDisciplineScore(fcAccount, disc.id, Math.min(100, (disc.score || 60) + 2));
        }

        const newLevelInfo = GamificationService.getLevelInfo(fcAccount.game.totalXp);

        sendJsonResponse(res, 200, {
          success: true,
          xpAwarded: completionXp,
          mastery,
          syncRevision: fcAccount.syncRevision,
          game: {
            ...fcAccount.game,
            levelInfo: newLevelInfo,
          },
          resultRecord,
        }, req);
        return;
      }

      // Flashcards Export to Anki CSV / TSV Endpoint (with rich HTML, hints, deduplication & subdecks)
      if (method === "POST" && cleanUrl === "/api/cards/export-anki") {
        const body = await parseJsonBody<{
          cards?: Array<{
            front: string;
            back: string;
            explanation?: string;
            hint?: string;
            sourceQuote?: string;
            cardType?: string;
            cardTypeLabel?: string;
            difficulty?: string;
            topic?: string;
            tags?: string[] | string;
          }>;
          disciplineId?: string;
          disciplineTitle?: string;
          deckName?: string;
          format?: "csv" | "tsv";
          includeHints?: boolean;
          includeExplanations?: boolean;
        }>(req);

        const cards = Array.isArray(body.cards) ? body.cards : [];
        const isTsv = body.format === "tsv";
        const ext: "csv" | "txt" = isTsv ? "txt" : "csv";
        const label = body.deckName || body.disciplineTitle || "StudyFlow_VNTU";

        const buf = AnkiService.exportToAnkiCsvBuffer(cards, {
          delimiter: isTsv ? "\t" : ";",
          richHtml: true,
          includeHints: body.includeHints !== false,
          includeExplanations: body.includeExplanations !== false,
          deckName: label,
          courseTitle: body.disciplineTitle || "Навчальний курс",
          courseId: body.disciplineId,
          defaultTags: ["StudyFlow", "ВНТУ", "SM2"],
        });

        setCorsHeaders(res);
        res.writeHead(200, {
          "Content-Type": isTsv ? "text/tab-separated-values; charset=utf-8" : "text/csv; charset=utf-8",
          "Content-Disposition": AnkiService.buildContentDisposition(label, ext),
          "Content-Length": Buffer.byteLength(buf),
        });
        res.end(buf);
        return;
      }

      // TASK-Q-08 / TASK-Q-09 / TASK-Q-02: Quiz Submission, ECTS Scoring & Isolated XP Gamification
      if (method === "POST" && cleanUrl === "/api/quiz/submit") {
        const body = await parseJsonBody<{
          disciplineId?: string;
          quizId?: string;
          quizTitle?: string;
          quizKind?: "quick" | "focus" | "exam" | "material";
          answers?: Array<{ questionId: number; selectedOptionIndex: number; isCorrect: boolean }>;
          durationSeconds?: number;
        }>(req);

        const quizAccount = JetiqAuthService.resolveAccount(reqSessionToken);
        const profile = quizAccount.profile;
        const disciplineId = body.disciplineId || "disc_prog";
        const disc = JetiqAuthService.getDisciplineById(disciplineId, reqSessionToken);
        const answers = Array.isArray(body.answers) ? body.answers : [];
        const total = Math.max(1, answers.length);
        const score = answers.filter((a) => Boolean(a.isCorrect)).length;
        const percentage = Math.round((score / total) * 100);

        // Compute official VNTU ECTS letter grade
        const computeEctsGrade = (pct: number): { grade: string; label: string } => {
          if (pct >= 90) return { grade: "A", label: "Відмінно" };
          if (pct >= 82) return { grade: "B", label: "Дуже добре" };
          if (pct >= 74) return { grade: "C", label: "Добре" };
          if (pct >= 64) return { grade: "D", label: "Задовільно" };
          if (pct >= 60) return { grade: "E", label: "Достатньо" };
          if (pct >= 35) return { grade: "FX", label: "Незадовільно (перездача)" };
          return { grade: "F", label: "Незадовільно" };
        };
        const ects = computeEctsGrade(percentage);

        const streakResult = GamificationService.computeStreak(
          quizAccount.game.lastActiveDate,
          new Date().toISOString().split("T")[0],
          quizAccount.game.streakDays
        );

        const isWeakSubject = disc ? disc.isWeak : false;
        const xpBreakdown = GamificationService.calculateQuizXp({
          percentage,
          questionCount: total,
          isFirstQuizToday: streakResult.isFirstQuizToday,
          streakDays: streakResult.newStreak,
          isWeakSubject,
          isImprovement: percentage >= 75,
          isRepeatAttempt: false,
          todayXpEarned: quizAccount.game.todayXpEarned,
        });

        const awardedBadges: string[] = [];
        if (quizAccount.game.completedQuizzesCount === 0 && !quizAccount.game.badges.includes("first_step")) {
          awardedBadges.push("first_step");
        }
        if (percentage === 100 && !quizAccount.game.badges.includes("flawless")) {
          awardedBadges.push("flawless");
        }
        if (isWeakSubject && percentage >= 70 && !quizAccount.game.badges.includes("weak_boost")) {
          awardedBadges.push("weak_boost");
        }
        if (total >= 20 && percentage >= 60 && !quizAccount.game.badges.includes("marathon_20")) {
          awardedBadges.push("marathon_20");
        }
        const quizTitleMap: Record<string, string> = {
          quick: `Швидкий квіз (${total})`,
          focus: `Фокус-квіз (${total})`,
          exam: `Модульний екзамен (${total})`,
          material: "Квіз за матеріалом",
        };
        const resolvedQuizTitle =
          (typeof body.quizTitle === "string" && body.quizTitle.trim()) ||
          quizTitleMap[body.quizKind || "quick"] ||
          (total >= 20 ? `Модульний екзамен (${total})` : "Інтерактивний квіз");

        const resultRecord: StudentResultRecord = {
          id: `quiz_${Date.now()}`,
          studentId: profile.id,
          date: new Date().toISOString().replace("T", " ").substring(0, 16),
          subjectTitle: disc ? disc.title : "Навчальна дисципліна",
          quizTitle: `${resolvedQuizTitle} · ECTS ${ects.grade}`,
          score,
          total,
          percentage,
          xpEarned: xpBreakdown.finalAwardedXp,
          status: percentage >= 60 ? "passed" : "needs_work",
        };


        AccountStateService.recordResultAndXp(quizAccount, {
          xpDelta: xpBreakdown.finalAwardedXp,
          incrementQuizzes: true,
          newStreak: streakResult.newStreak,
          newBadges: awardedBadges,
          resultRecord,
        });

        if (disc) {
          AccountStateService.updateDisciplineScore(quizAccount, disc.id, percentage);
        }

        if (body.quizId) {
          QuizBankService.recordCompletion(profile.id, body.quizId);
        }

        const newLevelInfo = GamificationService.getLevelInfo(quizAccount.game.totalXp);

        sendJsonResponse(res, 200, {
          success: true,
          score,
          total,
          percentage,
          ectsGrade: ects.grade,
          ectsLabel: ects.label,
          durationSeconds: Number(body.durationSeconds) || 0,
          xpBreakdown,
          syncRevision: quizAccount.syncRevision,
          game: {
            ...quizAccount.game,
            levelInfo: newLevelInfo,
          },
          awardedBadges,
          resultRecord,
        }, req);
        return;
      }

      // Per-student results journal (strict per-student RBAC isolation + AccountStateService)
      if (method === "GET" && cleanUrl === "/api/student/results") {
        const requestedUserId =
          reqUrl.searchParams.get("userId")?.trim() || reqUrl.searchParams.get("studentId")?.trim() || "";
        const isAdminRequest =
          activeSession.role === "admin" || Boolean(AdminService.verifyToken(extractAdminToken(req)));

        if (requestedUserId && requestedUserId !== activeSession.profile.id && !isAdminRequest) {
          sendJsonResponse(res, 403, {
            error: "Forbidden",
            message: "Доступ заборонено: ви можете переглядати лише власні результати тестування",
          }, req);
          return;
        }

        const ownAccount = JetiqAuthService.resolveAccount(reqSessionToken);
        const targetAccount =
          requestedUserId && isAdminRequest
            ? AccountStateService.getAccountById(requestedUserId)
            : ownAccount;
        const results = targetAccount ? targetAccount.resultsHistory : [];

        sendJsonResponse(res, 200, {
          studentId: requestedUserId && isAdminRequest ? requestedUserId : ownAccount.accountId,
          accountId: targetAccount?.accountId || requestedUserId,
          syncRevision: targetAccount?.syncRevision || 1,
          count: results.length,
          results,
        }, req);
        return;
      }

      // Per-student Game Profile (strict per-student RBAC isolation + AccountStateService)
      if (method === "GET" && cleanUrl === "/api/student/game-profile") {
        const requestedUserId =
          reqUrl.searchParams.get("userId")?.trim() || reqUrl.searchParams.get("studentId")?.trim() || "";
        const isAdminRequest =
          activeSession.role === "admin" || Boolean(AdminService.verifyToken(extractAdminToken(req)));

        if (requestedUserId && requestedUserId !== activeSession.profile.id && !isAdminRequest) {
          sendJsonResponse(res, 403, {
            error: "Forbidden",
            message: "Доступ заборонено: перегляд чужого ігрового профілю заборонено",
          }, req);
          return;
        }

        const ownAccount = JetiqAuthService.resolveAccount(reqSessionToken);
        const targetAccount =
          requestedUserId && isAdminRequest
            ? AccountStateService.getAccountById(requestedUserId)
            : ownAccount;
        const game = targetAccount
          ? targetAccount.game
          : { totalXp: 0, streakDays: 1, lastActiveDate: "", todayXpEarned: 0, completedQuizzesCount: 0, badges: [], level: 1 };
        const levelInfo = GamificationService.getLevelInfo(game.totalXp);
        sendJsonResponse(res, 200, {
          studentId: requestedUserId && isAdminRequest ? requestedUserId : ownAccount.accountId,
          accountId: targetAccount?.accountId || requestedUserId,
          syncRevision: targetAccount?.syncRevision || 1,
          ...game,
          levelInfo,
        }, req);
        return;
      }

      /* ==========================================================================
         ADMINISTRATION & REAL-TIME SYSTEM TELEMETRY PANEL (/api/admin/*)
         ========================================================================== */

      if (method === "POST" && cleanUrl === "/api/admin/login") {
        const body = await parseJsonBody<{ username?: string; password?: string }>(req);
        const clientIp = req.socket.remoteAddress || "unknown";
        const authRes = AdminService.authenticate(
          String(body.username || ""),
          String(body.password || ""),
          clientIp
        );

        if (!authRes.success) {
          sendJsonResponse(res, authRes.statusCode, {
            success: false,
            error: "ADMIN_AUTH_FAILED",
            message: authRes.error,
          }, req);
          return;
        }

        sendJsonResponse(res, 200, {
          success: true,
          adminToken: authRes.token,
          expiresAt: authRes.expiresAt,
        }, req);
        return;
      }

      if (cleanUrl.startsWith("/api/admin/") && cleanUrl !== "/api/admin/login" && cleanUrl !== "/api/admin/cache/clear") {
        const rawAdminToken = extractAdminToken(req);
        const adminSession = AdminService.verifyToken(rawAdminToken);

        if (!adminSession) {
          sendJsonResponse(res, 401, {
            success: false,
            error: "UNAUTHORIZED_ADMIN",
            message: "Необхідна авторизація адміністратора системи",
          }, req);
          return;
        }

        if (method === "POST" && cleanUrl === "/api/admin/logout") {
          AdminService.revokeToken(rawAdminToken);
          sendJsonResponse(res, 200, { success: true }, req);
          return;
        }

        if (method === "GET" && cleanUrl === "/api/admin/overview") {
          const [isDbConnected, aiStatus, allMaterials] = await Promise.all([
            pingDatabase(),
            AiService.getServiceStatus("admin_probe"),
            TeacherMaterialsRepository.listMaterials(),
          ]);

          const runtime = AdminService.getRuntimeDiagnostics();
          const activeStudents = JetiqAuthService.listActiveStudentSessions();
          const aggUsers = AccountStateService.getAggregatedAdminStats();
          const quizBank = QuizBankService.getAdminBankSummary();
          const feedback = QuestionFeedbackRepository.getAdminFeedbackOverview();

          sendJsonResponse(res, 200, {
            success: true,
            adminUser: adminSession.username,
            runtime,
            services: {
              mariadb: isDbConnected ? "connected" : "in-memory-fallback",
              aiProvider: aiStatus.provider,
              aiModel: aiStatus.model,
              aiConfigured: aiStatus.configured && !aiStatus.isMockMode,
              jetiqMode: process.env.JETIQ_SOURCE === "api" ? "live_api" : "hybrid_api",
              telegramBotConfigured: Boolean(
                process.env.TELEGRAM_BOT_TOKEN && !process.env.TELEGRAM_BOT_TOKEN.includes("placeholder")
              ),
            },
            users: {
              activeSessionsCount: activeStudents.length,
              registeredAccountsCount: aggUsers.registeredAccountsCount,
              activeStudents,
              globalXp: aggUsers.totalXpAcrossAccounts,
              globalLevel: aggUsers.highestLevel,
              recentResults: aggUsers.recentResults,
            },
            materials: {
              totalCount: allMaterials.length,
              byType: {
                lecture: allMaterials.filter((m) => m.type === "lecture").length,
                presentation: allMaterials.filter((m) => m.type === "presentation").length,
                guideline: allMaterials.filter((m) => m.type === "guideline").length,
                syllabus: allMaterials.filter((m) => m.type === "syllabus").length,
              },
              items: allMaterials.slice(0, 40).map((m) => ({
                id: m.id,
                title: m.title,
                disciplineId: m.disciplineId,
                disciplineTitle: m.disciplineTitle,
                teacher: m.teacher,
                type: m.type,
                typeLabel: m.typeLabel,
                contentChars: (m.content || "").length,
              })),
            },
            quizBank,
            feedback,
          }, req);
          return;
        }

        if (method === "POST" && cleanUrl === "/api/admin/reset-banks") {
          QuizBankService.resetMemory();
          const clearedAi = await AiCacheRepository.clearCache();
          AdminService.recordEvent({
            category: "admin",
            method: "POST",
            path: "/api/admin/reset-banks",
            status: 200,
            durationMs: 2,
            actor: adminSession.username,
            note: "Очищено банк квізів та кеш AI адміністратором",
          });
          sendJsonResponse(res, 200, {
            success: true,
            clearedAiRecords: clearedAi,
            message: "Банк квізів у пам'яті та кеш ШІ успішно оновлено",
          });
          return;
        }

        const adminDeleteMatMatch = cleanUrl.match(/^\/api\/admin\/materials\/([^/]+)$/);
        if (method === "DELETE" && adminDeleteMatMatch) {
          const matId = decodeURIComponent(adminDeleteMatMatch[1]);
          const deleted = await TeacherMaterialsRepository.deleteMaterial(matId);
          AdminService.recordEvent({
            category: "admin",
            method: "DELETE",
            path: cleanUrl,
            status: deleted ? 200 : 404,
            durationMs: 2,
            actor: adminSession.username,
            note: `Видалено матеріал ${matId}`,
          });
          sendJsonResponse(res, deleted ? 200 : 404, {
            success: deleted,
            materialId: matId,
          });
          return;
        }
      }

      sendJsonResponse(res, 404, {
        error: "Not Found",
        message: `Route ${method} ${url} does not exist`,
      });
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : "Internal Server Error";
      sendJsonResponse(res, 500, {
        error: "Internal Server Error",
        message: errorMessage,
      });
    }
  });
};

const server = createServer();

if (require.main === module) {
  const HOST = process.env.HOST || "0.0.0.0";
  server.listen(PORT, HOST, async () => {
    console.log(`[StudyFlow Backend] Server running on http://${HOST}:${PORT}`);
    const isDbConnected = await pingDatabase();
    console.log(
      `[StudyFlow Backend] Initial MariaDB check: ${
        isDbConnected ? "Connected successfully" : "Not connected (ensure MariaDB is running locally)"
      }`
    );

    // Initialize Teacher Materials Repository & Database Table
    await TeacherMaterialsRepository.init();

    // TASK-S1-09: Start Telegram Bot (non-blocking, skips if token is placeholder)
    await startTelegramBot();
  });

  const handleShutdown = async (signal: string) => {
    console.log(`\n[StudyFlow Backend] Received ${signal}. Gracefully shutting down...`);
    AccountStateService.flushNow();
    await stopTelegramBot(); // TASK-S1-09: Stop Telegram Bot gracefully
    server.close(async () => {
      await closeDatabase();
      process.exit(0);
    });
  };

  process.on("SIGINT", () => handleShutdown("SIGINT"));
  process.on("SIGTERM", () => handleShutdown("SIGTERM"));
}

export default server;
