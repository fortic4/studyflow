import http, { IncomingMessage, ServerResponse } from "node:http";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { pingDatabase, closeDatabase } from "./db/connection";
import { JetiqClient } from "./services/jetiqClient";
import { parseJsonBody, sendJsonResponse, setCorsHeaders } from "./utils/http";
import { AiService, AiRateLimitError, AiServiceError } from "./services/aiService";
import { buildLabReportDocxBuffer } from "./services/docxService";
import { buildLabReportPdfBuffer } from "./services/pdfService";
import { AnkiService } from "./services/ankiService";
import { QuestionFeedbackRepository } from "./repositories/questionFeedbackRepository";
import { JetiqRepository } from "./repositories/jetiqRepository";
import { KnowledgeBaseRepository } from "./repositories/knowledgeBaseRepository";
import { UserUsageRepository } from "./repositories/userUsageRepository";
import { AiCacheRepository } from "./repositories/aiCacheRepository";
import { QuizResultsRepository } from "./repositories/quizResultsRepository";
import { JetiqScraper } from "./services/jetiqScraper";
import { startTelegramBot, stopTelegramBot } from "./bot/telegramBot";

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const jetiqClient = new JetiqClient();
const FRONTEND_DIR = path.resolve(__dirname, "../../frontend");

export const createServer = () => {
  return http.createServer(async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const { url = "/", method = "GET" } = req;
      const cleanUrl = url.split("?")[0].replace(/\/+$/, "") || "/";
      const reqUrl = new URL(url || "/", `http://localhost:${PORT}`);

      // Preflight CORS request
      if (method === "OPTIONS") {
        setCorsHeaders(res);
        res.writeHead(204);
        res.end();
        return;
      }

      // Health check endpoint
      if (method === "GET" && cleanUrl === "/health") {
        const isDbConnected = await pingDatabase();
        sendJsonResponse(res, 200, {
          status: isDbConnected ? "ok" : "degraded",
          service: "studyflow-backend",
          database: isDbConnected ? "connected" : "disconnected",
          timestamp: new Date().toISOString(),
        });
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
          const content = fs.readFileSync(filePath);
          setCorsHeaders(res);
          res.writeHead(200, {
            "Content-Type": mimeTypes[ext] || "application/octet-stream",
            "Content-Length": content.length,
          });
          res.end(content);
          return;
        }
      }

      // Base information endpoint
      if (method === "GET" && cleanUrl === "/") {
        sendJsonResponse(res, 200, {
          message: "StudyFlow API Gateway is operational",
          version: "0.1.0",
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
            "POST /api/prep/quiz-results",
            "GET  /api/prep/quiz-results/analytics",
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
            conclusion: typeof body.conclusion === "string" ? body.conclusion : undefined,
            attachments: Array.isArray(body.attachments) ? (body.attachments as any) : undefined,
          });

          const filename = `report-lab${labNum}.docx`;
          setCorsHeaders(res);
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
            conclusion: typeof body.conclusion === "string" ? body.conclusion : undefined,
            attachments: Array.isArray(body.attachments)
              ? (body.attachments as Array<{ caption: string; dataBase64: string }>)
              : undefined,
          });

          setCorsHeaders(res);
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

        let count = 5;
        if (body.count !== undefined) {
          const parsedCount = Number(body.count);
          if (Number.isNaN(parsedCount) || parsedCount < 1 || parsedCount > 20) {
            sendJsonResponse(res, 400, {
              error: "Bad Request",
              message: "Параметр 'count' повинен бути числом від 1 до 20",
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

        let count = 5;
        if (body.count !== undefined) {
          const parsedCount = Number(body.count);
          if (Number.isNaN(parsedCount) || parsedCount < 1 || parsedCount > 20) {
            sendJsonResponse(res, 400, {
              error: "Bad Request",
              message: "Параметр 'count' повинен бути числом від 1 до 20",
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

      // TASK-S2-09: Export flashcards to Anki CSV format (GET /api/prep/cards/:courseId/export-anki-csv)
      const ankiGetMatch = cleanUrl.match(/^\/api\/prep\/cards\/([^/]+)\/export-anki-csv$/);
      if (method === "GET" && ankiGetMatch) {
        const rawCourseId = decodeURIComponent(ankiGetMatch[1]);
        const topicParam = reqUrl.searchParams.get("topic") || undefined;
        const countParam = Number(reqUrl.searchParams.get("count")) || 5;
        const userId = reqUrl.searchParams.get("userId") || req.socket.remoteAddress || "anonymous";

        try {
          const result = await AiService.getOrGenerateCourseFlashcards({
            courseId: rawCourseId,
            topic: topicParam,
            count: countParam,
            userIdentifier: userId,
          });

          const csvBuffer = AnkiService.exportToAnkiCsvBuffer(result.cards, {
            courseId: rawCourseId,
            courseTitle: result.courseTitle,
            defaultTags: ["StudyFlow", "ВНТУ", rawCourseId],
          });

          const filename = AnkiService.getSafeFilename(rawCourseId);

          setCorsHeaders(res);
          res.setHeader("Content-Type", "text/csv; charset=utf-8");
          res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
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

      // TASK-S2-09: Direct POST export of in-memory flashcards to Anki CSV
      if (method === "POST" && cleanUrl === "/api/prep/cards/export-anki-csv") {
        const body = await parseJsonBody<{
          cards?: unknown;
          courseId?: unknown;
          courseTitle?: unknown;
          topic?: unknown;
        }>(req);

        let cardsToExport: Array<{ front: string; back: string; topic?: string }> = [];

        if (Array.isArray(body.cards) && body.cards.length > 0) {
          cardsToExport = body.cards
            .filter(
              (c) =>
                typeof c === "object" &&
                c !== null &&
                typeof (c as any).front === "string" &&
                typeof (c as any).back === "string"
            )
            .map((c) => ({
              front: String((c as any).front),
              back: String((c as any).back),
              topic:
                typeof (c as any).topic === "string"
                  ? String((c as any).topic)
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

        const csvBuffer = AnkiService.exportToAnkiCsvBuffer(cardsToExport, {
          courseId: courseIdStr,
          courseTitle: courseTitleStr,
          defaultTags: ["StudyFlow", "ВНТУ", courseIdStr],
        });

        const filename = AnkiService.getSafeFilename(courseIdStr);

        setCorsHeaders(res);
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
        res.setHeader("Content-Length", Buffer.byteLength(csvBuffer));
        res.writeHead(200);
        res.end(csvBuffer);
        return;
      }

      // TASK-S2-08: Check user AI quota endpoint
      if (method === "GET" && cleanUrl === "/api/prep/quota") {
        const userId = reqUrl.searchParams.get("userId") || req.socket.remoteAddress || "anonymous";
        const quota = await UserUsageRepository.checkQuota(userId);
        sendJsonResponse(res, 200, quota);
        return;
      }

      // TASK-S2-06: Cache clear endpoint
      if (method === "POST" && cleanUrl === "/api/admin/cache/clear") {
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

        let count = 5;
        if (body.count !== undefined) {
          const parsedCount = Number(body.count);
          if (Number.isNaN(parsedCount) || parsedCount < 1 || parsedCount > 20) {
            sendJsonResponse(res, 400, {
              error: "Bad Request",
              message: "Параметр 'count' повинен бути числом від 1 до 20",
            });
            return;
          }
          count = Math.floor(parsedCount);
        }

        const topic = typeof body.topic === "string" ? body.topic : undefined;
        const userId = typeof body.userId === "string" && body.userId.trim()
          ? body.userId.trim()
          : req.socket.remoteAddress || "anonymous";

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
        const userId = reqUrl.searchParams.get("userId") || req.socket.remoteAddress || "anonymous";
        const status = await AiService.getServiceStatus(userId);
        sendJsonResponse(res, 200, status);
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
        const userId = typeof body.userId === "string" && body.userId.trim()
          ? body.userId.trim()
          : req.socket.remoteAddress || "anonymous";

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
        const userId = typeof body.userId === "string" && body.userId.trim()
          ? body.userId.trim()
          : (req.socket.remoteAddress || "anonymous");
        const result = await QuestionFeedbackRepository.recordFeedback(body.questionId.trim(), userId, body.rating);
        sendJsonResponse(res, 200, { success: true, ...result });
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

      // TASK-S2-10: Record quiz attempt result
      if (method === "POST" && cleanUrl === "/api/prep/quiz-results") {
        const body = await parseJsonBody<{
          userId?: string;
          discipline?: string;
          topic?: unknown;
          score?: unknown;
          totalQuestions?: unknown;
        }>(req);

        if (typeof body.topic !== "string" || !body.topic.trim()) {
          sendJsonResponse(res, 400, {
            error: "Bad Request",
            message: "Параметр 'topic' є обов'язковим",
          });
          return;
        }

        const score = typeof body.score === "number" ? body.score : Number(body.score || 0);
        const total = typeof body.totalQuestions === "number" ? body.totalQuestions : Number(body.totalQuestions || 1);

        const record = await QuizResultsRepository.recordAttempt({
          userId: typeof body.userId === "string" ? body.userId : undefined,
          discipline: typeof body.discipline === "string" ? body.discipline : undefined,
          topic: body.topic.trim(),
          score,
          totalQuestions: total,
        });

        sendJsonResponse(res, 201, {
          success: true,
          message: "Результат тесту успішно збережено",
          result: record,
        });
        return;
      }

      // TASK-S2-10: Get aggregated quiz analytics and average score per topic
      if (method === "GET" && cleanUrl === "/api/prep/quiz-results/analytics") {
        const userId = reqUrl.searchParams.get("userId") || "student_demo";
        const analytics = await QuizResultsRepository.getAnalyticsForUser(userId);
        sendJsonResponse(res, 200, analytics);
        return;
      }

      // TASK-S2-10: Clear quiz results
      if (method === "DELETE" && cleanUrl === "/api/prep/quiz-results") {
        const userId = reqUrl.searchParams.get("userId") || "student_demo";
        await QuizResultsRepository.clearUserResults(userId);
        sendJsonResponse(res, 200, {
          success: true,
          message: "Результати тестування успішно очищено",
        });
        return;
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
  server.listen(PORT, async () => {
    console.log(`[StudyFlow Backend] Server running on http://localhost:${PORT}`);
    const isDbConnected = await pingDatabase();
    console.log(
      `[StudyFlow Backend] Initial MariaDB check: ${
        isDbConnected ? "Connected successfully" : "Not connected (ensure MariaDB is running locally)"
      }`
    );

    // TASK-S1-09: Start Telegram Bot (non-blocking, skips if token is placeholder)
    await startTelegramBot();
  });

  const handleShutdown = async (signal: string) => {
    console.log(`\n[StudyFlow Backend] Received ${signal}. Gracefully shutting down...`);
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
