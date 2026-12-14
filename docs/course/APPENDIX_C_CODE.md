## Додаток В. Лістинги ключових програмних модулів системи

У додатку наведено фрагменти вихідного програмного коду основних серверних модулів веб-системи StudyFlow, реалізованих мовою TypeScript 5.6 у режимі суворої статичної типізації (`"strict": true`).

### В.1. Формування захищених крос-доменних сесійних cookies (`backend/src/utils/http.ts`)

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
  if (secure && isCrossOrigin) {
    parts.push("SameSite=None", "Secure");
  } else {
    parts.push("SameSite=Lax");
    if (secure) parts.push("Secure");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
};
```

Наведений модуль забезпечує автоматичне встановлення атрибутів `HttpOnly`, `SameSite=None` та `Secure` під час роботи між хмарними доменами GitHub Pages та Render.

### В.2. Ізольована автентифікація через офіційний сервер JetIQ ВНТУ (`backend/src/services/jetiqApiService.ts`)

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
  photoUrl: raw.photo_url?.startsWith("http")
    ? raw.photo_url
    : `${this.BASE_URL}${raw.photo_url}`,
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

Фрагмент демонструє роздільне збереження ідентифікатора `sessionToken` та `PHPSESSID` без будь-якого запису пароля студента.

### В.3. Декларативна валідація структури тестових питань за допомогою Zod (`backend/src/services/aiValidation.ts`)

```typescript
export const LectureQuizQuestionSchema = z.object({
  id: z.union([z.number(), z.string()]).transform((val) =>
    typeof val === "string" ? parseInt(val, 10) || 1 : val
  ),
  question: z.string().min(5, "Текст запитання має бути не менше 5 символів"),
  options: z
    .array(z.string().min(1, "Варіант відповіді не може бути порожнім"))
    .length(4, "Має бути рівно 4 варіанти відповідей (A, B, C, D)"),
  correctOptionIndex: z.number().int().min(0).max(3),
  explanation: z.string().min(3),
  sourceQuote: z.string().min(3),
  topic: z.string().optional().default("Тема лекції"),
});

export const LectureQuizArraySchema = z.array(LectureQuizQuestionSchema).min(1);
```

Застосування схеми `LectureQuizArraySchema` гарантує цілісність кожного тестового варіанта перед його збереженням у спільному банку квізів.

### В.4. Математичний модуль інтервального повторення SuperMemo-2 (`backend/src/services/sm2Service.ts`)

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
  easeFactor = Math.max(
    this.MINIMUM_EASE_FACTOR,
    Number((easeFactor + delta).toFixed(2))
  );
  const nextReviewDate = new Date(Date.now() + intervalDays * 24 * 60 * 60 * 1000);
  return { repetitions, easeFactor, intervalDays, nextReviewDate, quality: q };
}
```

Реалізований метод точно відтворює аналітичні залежності алгоритму П. Возняка з контролем нижньої межі фактора легкості `1.3`.

### В.5. Розрахунок балів досвіду XP із захистом від повторного накручування (`backend/src/services/gamificationService.ts`)

```typescript
public static calculateQuizXp(input: XpCalculationInput): XpBreakdown {
  const qCount = input.questionCount || 5;
  let baseXp = qCount >= 20 ? 40 : qCount >= 10 ? 25 : 20;
  const marathonBonus = qCount >= 20 ? 30 : 0;
  const accuracyPercent = Math.max(0, Math.min(100, input.percentage));
  const maxAccuracyXp = qCount >= 20 ? 40 : 30;
  const accuracyXp = Math.round((accuracyPercent / 100) * maxAccuracyXp);
  const firstDailyBonus = input.isFirstQuizToday ? 10 : 0;
  const streakBonus = Math.max(0, Math.min(7, input.streakDays)) * 2;
  const weakSubjectBonus = input.isWeakSubject ? 15 : 0;
  const improvementBonus = input.isImprovement ? 25 : 0;

  const rawTotal =
    baseXp + marathonBonus + accuracyXp + firstDailyBonus +
    streakBonus + weakSubjectBonus + improvementBonus;
  const repeatDiscountFactor = input.isRepeatAttempt ? 0.25 : 1.0;
  const discountedTotal = Math.round(rawTotal * repeatDiscountFactor);
  const cap = qCount >= 20 ? this.MARATHON_DAILY_XP_CAP : this.DAILY_XP_CAP;
  const remainingQuota = Math.max(0, cap - input.todayXpEarned);
  const finalAwardedXp = Math.min(discountedTotal, remainingQuota);

  return {
    baseXp, accuracyXp, marathonBonus, firstDailyBonus, streakBonus,
    weakSubjectBonus, improvementBonus, rawTotal, repeatDiscountFactor,
    finalAwardedXp, dailyCapReached: finalAwardedXp < discountedTotal,
  };
}
```

Представлені програмні модулі демонструють модульність серверної частини, відсутність необроблених винятків та дотримання стандартів безпечної веб-розробки.
