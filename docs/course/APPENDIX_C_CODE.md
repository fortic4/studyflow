# ДОДАТОК В. ЛІСТИНГИ КЛЮЧОВИХ ПРОГРАМНИХ МОДУЛІВ СИСТЕМИ

## В.1. Клієнт-серверні CORS-заголовки, Gzip та cookies (`backend/src/utils/http.ts`)
```typescript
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
  if (secure && isCrossOrigin) parts.push("SameSite=None", "Secure");
  else {
    parts.push("SameSite=Lax");
    if (secure) parts.push("Secure");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
};
```

## В.2. Ізольована автентифікація через офіційний API JetIQ (`backend/src/services/jetiqApiService.ts`)
```typescript
const setCookie = response.headers.get("set-cookie") || "";
const phpSessMatch = setCookie.match(/PHPSESSID=([^;]+)/i);
const phpSessionId = phpSessMatch ? phpSessMatch[1] : undefined;
const effectiveSession = raw.session || raw.iq_sid || phpSessionId || "";

const session: JetIQStudentSession = {
  sessionToken: effectiveSession,
  phpSessionId,
  studentId: raw.id,
  displayName: raw.u_name,
  login: raw.u_login,
  markbookNumber: raw.num_markbook,
  groupId: raw.gr_id,
  groupName: raw.gr_name,
  courseNumber: parseInt(raw.course_num, 10) || 1,
  isSpring: raw.spring === "1",
  semesterNumber: parseInt(raw.sem_num, 10) || 1,
  departmentId: raw.d_id,
  departmentName: raw.d_name,
  email: raw.email,
  photoUrl: raw.photo_url?.startsWith("http") ? raw.photo_url : `${this.BASE_URL}${raw.photo_url}`,
  specialtyId: raw.spec_id,
  isCaptain: raw.captain === "1",
  facultyId: raw.f_id,
  iqSid: raw.iq_sid,
};
if (phpSessionId && effectiveSession) {
  this.phpSessionByToken.set(effectiveSession, phpSessionId);
}
this.activeSessions.set(session.studentId, session);
```

## В.3. Алгоритм інтервального повторення SuperMemo-2 (`backend/src/services/sm2Service.ts`)
```typescript
public static calculateNextReview(input: Sm2CalculationInput): Sm2CalculationOutput {
  const q = Math.max(0, Math.min(5, Math.round(input.quality)));
  let { repetitions, easeFactor, intervalDays } = input;

  if (q < 3) {
    repetitions = 0;
    intervalDays = 1;
  } else {
    if (repetitions === 0) intervalDays = 1;
    else if (repetitions === 1) intervalDays = 6;
    else intervalDays = Math.round(intervalDays * easeFactor);
    repetitions += 1;
  }

  const delta = 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02);
  easeFactor = Math.max(this.MINIMUM_EASE_FACTOR, Number((easeFactor + delta).toFixed(2)));
  const nextReviewDate = new Date(Date.now() + intervalDays * 24 * 60 * 60 * 1000);
  return { repetitions, easeFactor, intervalDays, nextReviewDate, quality: q };
}
```

## В.4. Експорт флеш-карток у формат Anki з UTF-8 BOM (`backend/src/services/ankiService.ts`)
```typescript
public static readonly UTF8_BOM = "\uFEFF";

public static escapeHtml(text: string): string {
  if (!text) return "";
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
```
Реалізація формує директиви `#separator:Semicolon`, `#html:true`, `#tags column:3` та рядок заголовка `Лицьова сторона;Зворотна сторона;Теги` у кодуванні UTF-8 із BOM (`\uFEFF`) для миттєвого імпорту в Anki Desktop, AnkiDroid та Excel без спотворення кирилиці.
