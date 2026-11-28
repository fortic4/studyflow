import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import dotenv from "dotenv";

dotenv.config({ path: path.resolve(__dirname, "../../.env") });
dotenv.config();

export interface AdminAuditEvent {
  id: number;
  timestamp: string;
  category: "auth" | "quiz" | "report" | "material" | "admin" | "api";
  method: string;
  path: string;
  status: number;
  durationMs: number;
  actor: string;
  note?: string;
}

interface AdminSession {
  token: string;
  username: string;
  createdAtMs: number;
  expiresAtMs: number;
  ip: string;
}

export class AdminService {
  private static readonly SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
  private static readonly MAX_FAILED_ATTEMPTS = 6;
  private static readonly LOCKOUT_WINDOW_MS = 5 * 60 * 1000; // 5 minutes

  private static readonly startedAtMs = Date.now();
  private static readonly fallbackRuntimePassword = crypto.randomBytes(10).toString("base64url");

  private static sessions = new Map<string, AdminSession>();
  private static failedAttempts = new Map<string, { count: number; firstFailMs: number }>();

  private static eventSeq = 1;
  private static auditLog: AdminAuditEvent[] = [];

  public static metrics = {
    totalApiRequests: 0,
    status2xx: 0,
    status4xx: 0,
    status5xx: 0,
    totalLatencyMs: 0,
    quizzesSubmitted: 0,
    flashcardSessions: 0,
    reportsDocxGenerated: 0,
    reportsPdfGenerated: 0,
    ankiExports: 0,
    jsonCompilations: 0,
    materialsUploaded: 0,
  };

  private static getExpectedCredentials(): { username: string; password: string; isFromEnv: boolean } {
    const rawUser = (process.env.ADMIN_USERNAME || "").trim();
    const rawPass = (process.env.ADMIN_PASSWORD || "").trim();
    const validUser = rawUser && !rawUser.includes("placeholder") ? rawUser : "studyflow_root";
    const hasEnvPass = Boolean(rawPass && !rawPass.includes("placeholder"));
    const validPass = hasEnvPass ? rawPass : this.fallbackRuntimePassword;
    return { username: validUser, password: validPass, isFromEnv: hasEnvPass };
  }

  private static safeEquals(a: string, b: string): boolean {
    const hashA = crypto.createHash("sha256").update(a).digest();
    const hashB = crypto.createHash("sha256").update(b).digest();
    return crypto.timingSafeEqual(hashA, hashB);
  }

  public static authenticate(
    username: string,
    password: string,
    clientIp = "unknown"
  ): { success: boolean; token?: string; expiresAt?: string; error?: string; statusCode: number } {
    const now = Date.now();
    const failRec = this.failedAttempts.get(clientIp);
    if (failRec) {
      if (now - failRec.firstFailMs > this.LOCKOUT_WINDOW_MS) {
        this.failedAttempts.delete(clientIp);
      } else if (failRec.count >= this.MAX_FAILED_ATTEMPTS) {
        const waitSec = Math.ceil((this.LOCKOUT_WINDOW_MS - (now - failRec.firstFailMs)) / 1000);
        return {
          success: false,
          statusCode: 429,
          error: `Забагато невдалих спроб входу. Спробуйте знову через ${waitSec} сек.`,
        };
      }
    }

    const expected = this.getExpectedCredentials();
    const userOk = this.safeEquals(username.trim(), expected.username);
    const passOk = this.safeEquals(password, expected.password);

    if (!userOk || !passOk) {
      const cur = this.failedAttempts.get(clientIp) || { count: 0, firstFailMs: now };
      cur.count += 1;
      this.failedAttempts.set(clientIp, cur);
      this.recordEvent({
        category: "admin",
        method: "POST",
        path: "/api/admin/login",
        status: 401,
        durationMs: 1,
        actor: clientIp,
        note: `Невдала спроба входу в адмін-панель (спроба ${cur.count}/${this.MAX_FAILED_ATTEMPTS})`,
      });
      return {
        success: false,
        statusCode: 401,
        error: "Невірний логін або пароль адміністратора",
      };
    }

    this.failedAttempts.delete(clientIp);
    const token = `sf_adm_${crypto.randomBytes(28).toString("hex")}`;
    const expiresAtMs = now + this.SESSION_TTL_MS;
    this.sessions.set(token, {
      token,
      username: expected.username,
      createdAtMs: now,
      expiresAtMs,
      ip: clientIp,
    });

    this.recordEvent({
      category: "admin",
      method: "POST",
      path: "/api/admin/login",
      status: 200,
      durationMs: 2,
      actor: expected.username,
      note: "Успішний вхід адміністратора системи",
    });

    return {
      success: true,
      statusCode: 200,
      token,
      expiresAt: new Date(expiresAtMs).toISOString(),
    };
  }

  public static verifyToken(token?: string | null): AdminSession | null {
    if (!token) return null;
    const clean = token.replace(/^Bearer\s+/i, "").trim();
    const sess = this.sessions.get(clean);
    if (!sess) return null;
    if (Date.now() > sess.expiresAtMs) {
      this.sessions.delete(clean);
      return null;
    }
    return sess;
  }

  public static revokeToken(token?: string | null): void {
    if (!token) return;
    const clean = token.replace(/^Bearer\s+/i, "").trim();
    this.sessions.delete(clean);
  }

  public static recordEvent(ev: Omit<AdminAuditEvent, "id" | "timestamp">): void {
    const item: AdminAuditEvent = {
      id: this.eventSeq++,
      timestamp: new Date().toISOString(),
      ...ev,
    };
    this.auditLog.unshift(item);
    if (this.auditLog.length > 120) {
      this.auditLog.length = 120;
    }
  }

  public static recordApiHit(params: {
    method: string;
    path: string;
    status: number;
    durationMs: number;
    actor?: string;
  }): void {
    if (!params.path.startsWith("/api/") && params.path !== "/health") return;
    this.metrics.totalApiRequests += 1;
    this.metrics.totalLatencyMs += Math.max(0, params.durationMs);
    if (params.status >= 500) this.metrics.status5xx += 1;
    else if (params.status >= 400) this.metrics.status4xx += 1;
    else this.metrics.status2xx += 1;

    // Domain-specific counters
    if (params.path === "/api/quiz/submit" && params.status < 400) this.metrics.quizzesSubmitted += 1;
    if (params.path === "/api/cards/session-finish" && params.status < 400) this.metrics.flashcardSessions += 1;
    if (params.path === "/api/reports/generate-docx" && params.status < 400) this.metrics.reportsDocxGenerated += 1;
    if (params.path === "/api/reports/generate-pdf" && params.status < 400) this.metrics.reportsPdfGenerated += 1;
    if (params.path.includes("export-anki") && params.status < 400) this.metrics.ankiExports += 1;
    if ((params.path.endsWith("/json") || params.path.includes("compile-json")) && params.status < 400) {
      this.metrics.jsonCompilations += 1;
    }
    if (params.path === "/api/materials/upload-file" && params.status < 400) this.metrics.materialsUploaded += 1;

    // Log state-changing requests and any errors (skip noisy polling GET /api/admin/overview)
    if (params.path !== "/api/admin/overview" && (params.method !== "GET" || params.status >= 400)) {
      const cat: AdminAuditEvent["category"] =
        params.path.includes("/auth/")
          ? "auth"
          : params.path.includes("/reports/")
            ? "report"
            : params.path.includes("/materials")
              ? "material"
              : params.path.includes("/admin/")
                ? "admin"
                : params.path.includes("/quiz") || params.path.includes("/subjects") || params.path.includes("/prep")
                  ? "quiz"
                  : "api";

      this.recordEvent({
        category: cat,
        method: params.method,
        path: params.path,
        status: params.status,
        durationMs: Math.round(params.durationMs),
        actor: params.actor || "student",
      });
    }
  }

  public static getRuntimeDiagnostics() {
    const mem = process.memoryUsage();
    const uptimeSec = Math.floor((Date.now() - this.startedAtMs) / 1000);
    const avgLatencyMs =
      this.metrics.totalApiRequests > 0
        ? Math.round((this.metrics.totalLatencyMs / this.metrics.totalApiRequests) * 10) / 10
        : 0;
    const creds = this.getExpectedCredentials();

    return {
      uptimeSeconds: uptimeSec,
      nodeVersion: process.version,
      platform: `${os.platform()} (${os.arch()})`,
      environment: process.env.NODE_ENV || "development",
      isCloudRender: Boolean(process.env.RENDER),
      adminConfiguredViaEnv: creds.isFromEnv,
      adminUsername: creds.username,
      activeAdminSessions: this.sessions.size,
      memory: {
        rssMb: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
        heapUsedMb: Math.round((mem.heapUsed / 1024 / 1024) * 10) / 10,
        heapTotalMb: Math.round((mem.heapTotal / 1024 / 1024) * 10) / 10,
      },
      metrics: {
        ...this.metrics,
        avgLatencyMs,
      },
      recentEvents: this.auditLog.slice(0, 60),
    };
  }
}
