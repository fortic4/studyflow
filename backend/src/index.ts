import http, { IncomingMessage, ServerResponse } from "node:http";
import dotenv from "dotenv";
import { pingDatabase, closeDatabase } from "./db/connection";

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;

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

    if (method === "GET" && url === "/health") {
      const isDbConnected = await pingDatabase();
      sendJsonResponse(res, 200, {
        status: isDbConnected ? "ok" : "degraded",
        service: "studyflow-backend",
        database: isDbConnected ? "connected" : "disconnected",
        timestamp: new Date().toISOString(),
      });
      return;
    }

    if (method === "GET" && url === "/") {
      sendJsonResponse(res, 200, {
        message: "StudyFlow API Gateway is operational",
        version: "0.1.0",
      });
      return;
    }

    sendJsonResponse(res, 404, {
      error: "Not Found",
      message: `Route ${method || "UNKNOWN"} ${url || "/"} does not exist`,
    });
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "Internal Server Error";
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
