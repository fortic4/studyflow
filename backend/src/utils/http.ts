import { IncomingMessage, ServerResponse } from "node:http";
import zlib from "node:zlib";

/**
 * Standard CORS headers for API responses.
 */
export const setCorsHeaders = (res: ServerResponse): void => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Requested-With, X-StudyFlow-Session, X-StudyFlow-Admin-Token");
  res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
};

/**
 * Sends a structured JSON HTTP response with proper headers and optional gzip compression.
 */
export const sendJsonResponse = (
  res: ServerResponse,
  statusCode: number,
  payload: unknown,
  req?: IncomingMessage
): void => {
  setCorsHeaders(res);
  const jsonStr = JSON.stringify(payload);
  const acceptEncoding = typeof req?.headers["accept-encoding"] === "string" ? req.headers["accept-encoding"] : "";

  if (acceptEncoding.includes("gzip") && jsonStr.length > 1024) {
    const compressed = zlib.gzipSync(Buffer.from(jsonStr, "utf-8"));
    res.writeHead(statusCode, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Encoding": "gzip",
      "Content-Length": compressed.length,
      Vary: "Accept-Encoding",
    });
    res.end(compressed);
    return;
  }

  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(jsonStr);
};

/**
 * Parses JSON body from an incoming HTTP request stream with payload size limit.
 */
export const parseJsonBody = <T>(req: IncomingMessage, maxBytes: number = 12 * 1024 * 1024): Promise<T> => {
  return new Promise((resolve, reject) => {
    let rawBody = "";
    let receivedBytes = 0;

    req.on("data", (chunk: Buffer | string) => {
      receivedBytes += typeof chunk === "string" ? Buffer.byteLength(chunk) : chunk.length;
      if (receivedBytes > maxBytes) {
        reject(new Error(`Payload Too Large: maximum allowed body size is ${maxBytes} bytes`));
        req.destroy();
        return;
      }
      rawBody += chunk.toString();
    });

    req.on("end", () => {
      if (!rawBody.trim()) {
        resolve({} as T);
        return;
      }

      try {
        const parsed = JSON.parse(rawBody) as T;
        resolve(parsed);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Malformed JSON";
        reject(new Error(`Invalid JSON syntax: ${message}`));
      }
    });

    req.on("error", (err: Error) => {
      reject(err);
    });
  });
};
