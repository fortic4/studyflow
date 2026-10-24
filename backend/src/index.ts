import http, { IncomingMessage, ServerResponse } from "node:http";
import dotenv from "dotenv";
import { pingDatabase, closeDatabase } from "./db/connection";
import { JetiqClient } from "./services/jetiqClient";
import { parseJsonBody, sendJsonResponse, setCorsHeaders } from "./utils/http";
import { AiService, AiRateLimitError, AiServiceError } from "./services/aiService";

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const jetiqClient = new JetiqClient();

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

      // Base information endpoint
      if (method === "GET" && cleanUrl === "/") {
        sendJsonResponse(res, 200, {
          message: "StudyFlow API Gateway is operational",
          version: "0.1.0",
          endpoints: [
            "GET  /health",
            "GET  /api/courses",
            "GET  /api/courses/:id/labs",
            "POST /api/prep/quiz",
            "POST /api/prep/flashcards",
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
  });

  const handleShutdown = async (signal: string) => {
    console.log(`\n[StudyFlow Backend] Received ${signal}. Gracefully shutting down...`);
    server.close(async () => {
      await closeDatabase();
      process.exit(0);
    });
  };

  process.on("SIGINT", () => handleShutdown("SIGINT"));
  process.on("SIGTERM", () => handleShutdown("SIGTERM"));
}

export default server;
