import { IncomingMessage, ServerResponse } from "node:http";
import zlib from "node:zlib";

export const SESSION_COOKIE_NAME = "sf_session";

const responseRequestMap = new WeakMap<ServerResponse, IncomingMessage>();

/**
 * Binds an IncomingMessage to its ServerResponse so CORS and compression helpers
 * can always resolve Origin / Accept-Encoding even in legacy routes.
 */
export const bindRequestToResponse = (req: IncomingMessage, res: ServerResponse): void => {
  responseRequestMap.set(res, req);
};

/**
 * Parses HTTP Cookie header into a key-value map.
 */
export const parseCookies = (req: IncomingMessage): Record<string, string> => {
  const header = req.headers.cookie;
  const cookies: Record<string, string> = {};
  if (!header || typeof header !== "string") return cookies;

  const pairs = header.split(";");
  for (const pair of pairs) {
    const eqIdx = pair.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = pair.slice(0, eqIdx).trim();
    const rawVal = pair.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }
  return cookies;
};

/**
 * Determines whether the incoming request arrived over HTTPS (directly or behind a reverse proxy).
 */
const isSecureRequest = (req?: IncomingMessage): boolean => {
  if (!req) return false;
  const forwardedProto = req.headers["x-forwarded-proto"];
  if (typeof forwardedProto === "string" && forwardedProto.split(",")[0].trim().toLowerCase() === "https") {
    return true;
  }
  return Boolean((req.socket as { encrypted?: boolean } | undefined)?.encrypted);
};

/**
 * Sets an httpOnly session cookie (TASK-Q-02).
 * Uses SameSite=None; Secure for cross-origin HTTPS deployments (e.g. GitHub Pages -> Render),
 * and SameSite=Lax for same-origin / localhost development.
 */
export const setSessionCookie = (
  res: ServerResponse,
  req: IncomingMessage,
  token: string,
  maxAgeSeconds: number = 24 * 60 * 60
): void => {
  const secure = isSecureRequest(req);
  const origin = typeof req.headers.origin === "string" ? req.headers.origin.trim() : "";
  const host = typeof req.headers.host === "string" ? req.headers.host.trim() : "";
  const isCrossOrigin = Boolean(origin && host && !origin.includes(host));

  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "HttpOnly",
    "Path=/",
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
  ];

  if (secure && isCrossOrigin) {
    parts.push("SameSite=None", "Secure");
  } else {
    parts.push("SameSite=Lax");
    if (secure) parts.push("Secure");
  }

  const existing = res.getHeader("Set-Cookie");
  const cookieHeader = parts.join("; ");
  if (Array.isArray(existing)) {
    res.setHeader("Set-Cookie", [...existing.map(String), cookieHeader]);
  } else if (typeof existing === "string") {
    res.setHeader("Set-Cookie", [existing, cookieHeader]);
  } else {
    res.setHeader("Set-Cookie", cookieHeader);
  }
};

/**
 * Clears the httpOnly session cookie on logout.
 */
export const clearSessionCookie = (res: ServerResponse, req: IncomingMessage): void => {
  setSessionCookie(res, req, "", 0);
};

/**
 * Standard CORS headers for API responses.
 * Mirrors Origin with Access-Control-Allow-Credentials when an Origin header is present
 * so httpOnly cookies work seamlessly across frontend origins.
 */
export const setCorsHeaders = (res: ServerResponse, req?: IncomingMessage): void => {
  const resolvedReq = req ?? responseRequestMap.get(res);
  const origin = typeof resolvedReq?.headers.origin === "string" ? resolvedReq.headers.origin.trim() : "";
  if (origin && origin !== "null") {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Vary", "Origin");
  } else {
    res.setHeader("Access-Control-Allow-Origin", "*");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Requested-With, X-StudyFlow-Session, X-StudyFlow-Admin-Token");
  if (resolvedReq?.headers["access-control-request-private-network"] === "true") {
    res.setHeader("Access-Control-Allow-Private-Network", "true");
  }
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
  const resolvedReq = req ?? responseRequestMap.get(res);
  setCorsHeaders(res, resolvedReq);
  const jsonStr = JSON.stringify(payload);
  const acceptEncoding = typeof resolvedReq?.headers["accept-encoding"] === "string" ? resolvedReq.headers["accept-encoding"] : "";

  if (acceptEncoding.includes("gzip") && jsonStr.length > 1024) {
    const compressed = zlib.gzipSync(Buffer.from(jsonStr, "utf-8"));
    const existingVary = res.getHeader("Vary");
    const varyValue = existingVary ? `${String(existingVary)}, Accept-Encoding` : "Accept-Encoding";
    res.writeHead(statusCode, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Encoding": "gzip",
      "Content-Length": compressed.length,
      Vary: varyValue,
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
