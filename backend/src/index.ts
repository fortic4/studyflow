import http, { IncomingMessage, ServerResponse } from "node:http";
import dotenv from "dotenv";
import { pingDatabase, closeDatabase } from "./db/connection";
import { JetiqClient } from "./services/jetiqClient";

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const jetiqClient = new JetiqClient();

const sendJsonResponse = (
  res: ServerResponse,
  statusCode: number,
  payload: Record<string, unknown>
): void => {
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
};

const server = http.createServer(async (req: IncomingMessage, res: ServerResponse) => {
  try {
    const { url, method } = req;
    const reqUrl = new URL(url || "/", `http://localhost:${PORT}`);
    const pathname = reqUrl.pathname;

    // CORS headers for local development with frontend
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");

    if (method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    if (method === "GET" && pathname === "/health") {
      const isDbConnected = await pingDatabase();
      sendJsonResponse(res, 200, {
        status: isDbConnected ? "ok" : "degraded",
        service: "studyflow-backend",
        database: isDbConnected ? "connected" : "disconnected",
        timestamp: new Date().toISOString(),
      });
      return;
    }

    if (method === "GET" && pathname === "/") {
      sendJsonResponse(res, 200, {
        message: "StudyFlow API Gateway is operational",
        version: "0.1.0",
        endpoints: [
          "/health",
          "/api/courses",
          "/api/courses/:id/labs",
        ],
      });
      return;
    }

    // JetIQ Data & Cache Endpoints
    if (method === "GET" && pathname === "/api/courses") {
      const forceRefresh = reqUrl.searchParams.get("refresh") === "true";
      const result = await jetiqClient.getCourses(forceRefresh);
      sendJsonResponse(res, 200, {
        courses: result.data,
        fromCache: result.fromCache,
        warning: result.warning,
      });
      return;
    }

    const labsMatch = pathname.match(/^\/api\/courses\/([^/]+)\/labs$/);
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

    sendJsonResponse(res, 404, {
      error: "Not Found",
      message: `Route ${method || "UNKNOWN"} ${pathname} does not exist`,
    });
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "Internal Server Error";
    console.error(`[Server Error] ${errorMessage}`);
    sendJsonResponse(res, 500, {
      error: "Internal Server Error",
      message: errorMessage,
    });
  }
});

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
