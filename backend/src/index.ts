import http, { IncomingMessage, ServerResponse } from "node:http";
import dotenv from "dotenv";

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

const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
  try {
    const { url, method } = req;

    if (method === "GET" && url === "/health") {
      sendJsonResponse(res, 200, {
        status: "ok",
        service: "studyflow-backend",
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

server.listen(PORT, () => {
  console.log(`[StudyFlow Backend] Server running on http://localhost:${PORT}`);
});
