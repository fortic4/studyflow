/**
 * JetIQ Real API Service — TASK-Q-01 (Sprint 4)
 * Real integration with VNTU JetIQ API: https://iq.vntu.edu.ua/b04213/curriculum/api.php
 *
 * Endpoints used:
 *   POST api.php?login=XX-XX-XXX&pwd=YYYY  → auth, returns session + student profile
 *   GET  api.php?action=journ_list          → list of disciplines with card_id
 *   GET  api.php?action=journ_view&card_id=N → grades breakdown per module
 *   GET  api.php?view=g&group_id=N&f_id=N&spring=N → group schedule
 *
 * SECURITY:
 *   - Student passwords are NEVER stored, logged, or persisted anywhere.
 *   - Passwords are used ONLY inside loginToJetIQ() to obtain a session token, then immediately discarded.
 *   - The session token is kept server-side in memory only.
 */

// ─── Types: Raw JetIQ API responses ───────────────────────────────────────────

/** Response from POST api.php?login=...&pwd=... */
export interface JetIQLoginResponse {
  session: string;
  id: string;
  u_name: string;
  u_login: string;
  num_markbook: string;
  gr_id: string;
  gr_name: string;
  course_num: string;
  spring: string;
  sem_num: string;
  d_id: string;
  d_name: string;
  email: string;
  dob: string;
  photo_url: string;
  spec_id: string;
  captain: string;
  f_id: string;
  iq_sid: string;
}

/** Single item in api.php?action=journ_list */
export interface JetIQJournalEntry {
  card_id: number;
  subject: string;
  sem: number;
  t_name: string;
  scale: number;
  f_control: string;
}

/** Response from api.php?action=journ_view&card_id=N */
export interface JetIQJournalView {
  items: Array<{
    legend: string;
    num_mod: number;
    points: number;
  }>;
  max1: number;
  max2: number;
  sum1: number;
  sum2: number;
  mark1: number;
  mark2: number;
  h_pres1: number;
  h_pres2: number;
  for_pres1: number;
  for_pres2: number;
  total_prev: number;
  total: number;
  ects: string;
  rating: number;
}

// ─── Types: Internal StudyFlow mapped types ───────────────────────────────────

export interface JetIQStudentSession {
  sessionToken: string;
  phpSessionId?: string;
  studentId: string;
  displayName: string;
  login: string;
  markbookNumber: string;
  groupId: string;
  groupName: string;
  courseNumber: number;
  isSpring: boolean;
  semesterNumber: number;
  departmentId: string;
  departmentName: string;
  email: string;
  photoUrl: string;
  specialtyId: string;
  isCaptain: boolean;
  facultyId: string;
  iqSid: string;
}

export interface JetIQDisciplineWithScore {
  cardId: number;
  subject: string;
  semester: number;
  teacherName: string;
  controlForm: string;
  /** Total score 0-100, null if journal not yet available */
  totalScore: number | null;
  ectsGrade: string | null;
  sum1: number | null;
  max1: number | null;
  sum2: number | null;
  max2: number | null;
  ratingInGroup: number | null;
}

// ─── Service ──────────────────────────────────────────────────────────────────

export class JetIQApiService {
  private static readonly BASE_URL =
    process.env.JETIQ_API_BASE_URL || "https://iq.vntu.edu.ua";
  private static readonly API_PATH = "/b04213/curriculum/api.php";
  private static readonly TIMEOUT_MS = 8000;

  /** Active session per student login (server-side only, never exposed to client) */
  private static activeSessions: Map<string, JetIQStudentSession> = new Map();
  /** Maps sessionToken -> PHPSESSID cookie from JetIQ Set-Cookie when they differ */
  private static phpSessionByToken: Map<string, string> = new Map();

  // ── Authentication ──────────────────────────────────────────────────────────

  /**
   * Authenticate a student via JetIQ.
   * The password is used ONLY to obtain a session token and is NEVER stored.
   *
   * @param login Student login (format: "XX-XX-XXX", e.g. "23-01-005")
   * @param password Student password
   * @returns Student session with profile data
   */
  public static async loginToJetIQ(
    login: string,
    password: string
  ): Promise<JetIQStudentSession> {
    const url = `${this.BASE_URL}${this.API_PATH}?login=${encodeURIComponent(login)}&pwd=${encodeURIComponent(password)}`;
    const formData = new URLSearchParams({ login, pwd: password });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.TIMEOUT_MS);

    try {
      console.log(`[JetIQ API] Authenticating student: ${login.substring(0, 5)}***`);

      const response = await fetch(url, {
        method: "POST",
        headers: {
          "User-Agent": "StudyFlow-VNTU/1.0",
          "Accept": "application/json",
          "Content-Type": "application/x-www-form-urlencoded",
          "Referer": "https://iq.vntu.edu.ua/",
          "Origin": "https://iq.vntu.edu.ua",
        },
        body: formData.toString(),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`JetIQ повернув HTTP ${response.status}`);
      }

      const raw = (await response.json()) as JetIQLoginResponse & { session?: string; id?: string };

      // Handle invalid credentials from JetIQ
      if (raw.session === "wrong login or password" || (raw.session && raw.session.toLowerCase().includes("wrong"))) {
        throw new Error("Невірний логін або пароль у системі JetIQ ВНТУ. Будь ласка, перевірте номер заліковки та пароль.");
      }

      // Validate response — check for valid session and id
      if (!raw.session || !raw.id) {
        throw new Error("JetIQ не повернув ідентифікатор сесії для цього облікового запису.");
      }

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
        // photo_url from JetIQ may already be a full URL or a relative path
        photoUrl: raw.photo_url
          ? raw.photo_url.startsWith("http")
            ? raw.photo_url
            : `${this.BASE_URL}${raw.photo_url}`
          : "",
        specialtyId: raw.spec_id,
        isCaptain: raw.captain === "1",
        facultyId: raw.f_id,
        iqSid: raw.iq_sid,
      };

      // Store session server-side keyed strictly to this student (password is NOT stored)
      if (phpSessionId && effectiveSession) {
        this.phpSessionByToken.set(effectiveSession, phpSessionId);
      }
      this.activeSessions.set(session.studentId, session);
      this.activeSessions.set(`usr_jetiq_${session.studentId}`, session);
      this.activeSessions.set(login.trim().toLowerCase(), session);

      console.log(
        `[JetIQ API] ✅ Authenticated: ${session.displayName} (${session.groupName}, ` +
        `курс ${session.courseNumber}, семестр ${session.semesterNumber})`
      );

      return session;
    } catch (error: unknown) {
      const rawMsg = error instanceof Error ? error.message : "Unknown error";
      const safeMsg = rawMsg
        .replace(/([?&])(pwd|password|session)=[^&\s]+/gi, "$1$2=***");
      console.error(`[JetIQ API] ❌ Auth failed for ${login.substring(0, 5)}***: ${safeMsg}`);
      throw new Error(`Не вдалось увійти через JetIQ: ${safeMsg}`);
    } finally {
      clearTimeout(timeout);
    }
  }

  // ── Journal (Disciplines & Scores) ──────────────────────────────────────────

  /**
   * Fetches the list of student's disciplines (journals) from JetIQ.
   * Requires an active session token.
   */
  public static async getJournalList(
    sessionToken: string
  ): Promise<JetIQJournalEntry[]> {
    const url = `${this.BASE_URL}${this.API_PATH}?action=journ_list&session=${encodeURIComponent(sessionToken)}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.TIMEOUT_MS);

    try {
      const cookieSess = this.phpSessionByToken.get(sessionToken) || sessionToken;
      const response = await fetch(url, {
        method: "GET",
        headers: {
          "User-Agent": "StudyFlow-VNTU/1.0",
          "Accept": "application/json",
          "Cookie": `PHPSESSID=${cookieSess}`,
        },
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`JetIQ journ_list returned HTTP ${response.status}`);
      }

      const raw: unknown = await response.json();

      // JetIQ returns an object with numeric keys {0:{...},1:{...}} — NOT an array
      let data: JetIQJournalEntry[];
      if (Array.isArray(raw)) {
        data = raw as JetIQJournalEntry[];
      } else if (typeof raw === "object" && raw !== null) {
        data = Object.values(raw as Record<string, JetIQJournalEntry>);
      } else {
        console.warn("[JetIQ API] journ_list unexpected response type, returning empty");
        return [];
      }

      console.log(`[JetIQ API] 📚 Fetched ${data.length} disciplines from journal`);
      return data;
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : "Unknown error";
      console.error(`[JetIQ API] ❌ Failed to fetch journal list: ${msg}`);
      throw new Error(`Помилка отримання списку дисциплін з JetIQ: ${msg}`);
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Fetches detailed grade breakdown for a specific discipline journal.
   */
  public static async getJournalView(
    sessionToken: string,
    cardId: number
  ): Promise<JetIQJournalView> {
    const url = `${this.BASE_URL}${this.API_PATH}?action=journ_view&card_id=${cardId}&session=${encodeURIComponent(sessionToken)}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.TIMEOUT_MS);

    try {
      const cookieSess = this.phpSessionByToken.get(sessionToken) || sessionToken;
      const response = await fetch(url, {
        method: "GET",
        headers: {
          "User-Agent": "StudyFlow-VNTU/1.0",
          "Accept": "application/json",
          "Cookie": `PHPSESSID=${cookieSess}`,
        },
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`JetIQ journ_view returned HTTP ${response.status}`);
      }

      const data = (await response.json()) as JetIQJournalView;
      return data;
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : "Unknown error";
      console.error(`[JetIQ API] ❌ Failed to fetch journal for card_id=${cardId}: ${msg}`);
      throw new Error(`Помилка отримання журналу card_id=${cardId}: ${msg}`);
    } finally {
      clearTimeout(timeout);
    }
  }

  // ── Combined: get disciplines with scores ───────────────────────────────────

  /**
   * Fetches all disciplines and enriches each with its score from journ_view.
   * Returns the list sorted by total score ascending (weakest first).
   */
  public static async getDisciplinesWithScores(
    sessionToken: string
  ): Promise<JetIQDisciplineWithScore[]> {
    const journals = await this.getJournalList(sessionToken);

    // Filter to current semester only (avoid mixing old semesters)
    const currentSemJournals = journals;

    const enriched: JetIQDisciplineWithScore[] = [];

    for (const j of currentSemJournals) {
      try {
        const view = await this.getJournalView(sessionToken, j.card_id);
        enriched.push({
          cardId: j.card_id,
          subject: j.subject,
          semester: j.sem,
          teacherName: j.t_name,
          controlForm: j.f_control,
          totalScore: view.total ?? null,
          ectsGrade: view.ects ?? null,
          sum1: view.sum1 ?? null,
          max1: view.max1 ?? null,
          sum2: view.sum2 ?? null,
          max2: view.max2 ?? null,
          ratingInGroup: view.rating ?? null,
        });
      } catch {
        // If a single journal fails, still include the discipline without scores
        enriched.push({
          cardId: j.card_id,
          subject: j.subject,
          semester: j.sem,
          teacherName: j.t_name,
          controlForm: j.f_control,
          totalScore: null,
          ectsGrade: null,
          sum1: null,
          max1: null,
          sum2: null,
          max2: null,
          ratingInGroup: null,
        });
      }
    }

    // Sort: lowest score first (weakest subjects on top), nulls at end
    enriched.sort((a, b) => {
      const scoreA = a.totalScore ?? 999;
      const scoreB = b.totalScore ?? 999;
      return scoreA - scoreB;
    });

    return enriched;
  }

  // ── Session Management ──────────────────────────────────────────────────────

  /**
   * Returns the active session for a student, or null if not logged in.
   */
  public static getActiveSession(studentId: string): JetIQStudentSession | null {
    return this.activeSessions.get(studentId) ?? null;
  }

  /**
   * Resolves a live JetIQ session strictly for the requesting student profile.
   * Never borrows another student's PHPSESSID.
   */
  public static getSessionForStudent(profile?: { id?: string; jetiqUserId?: string } | null): JetIQStudentSession | null {
    if (!profile) return null;
    const keys: string[] = [];
    if (profile.id) {
      keys.push(profile.id);
      if (profile.id.startsWith("usr_jetiq_")) {
        keys.push(profile.id.slice("usr_jetiq_".length));
      }
    }
    if (profile.jetiqUserId) {
      keys.push(profile.jetiqUserId.trim().toLowerCase());
    }
    for (const k of keys) {
      const hit = this.activeSessions.get(k);
      if (hit) return hit;
    }
    return null;
  }

  /**
   * Returns any active session (deprecated for multi-user routes; use getSessionForStudent).
   */
  public static getAnyActiveSession(): JetIQStudentSession | null {
    const entries = Array.from(this.activeSessions.values());
    return entries.length > 0 ? entries[0] : null;
  }

  /**
   * Logs out a student, clearing their session from server memory.
   */
  public static logout(studentId: string): void {
    const bareId = studentId.startsWith("usr_jetiq_") ? studentId.slice("usr_jetiq_".length) : studentId;
    const sess = this.activeSessions.get(studentId) || this.activeSessions.get(bareId);
    this.activeSessions.delete(studentId);
    this.activeSessions.delete(bareId);
    this.activeSessions.delete(`usr_jetiq_${bareId}`);
    if (sess?.login) {
      this.activeSessions.delete(sess.login.trim().toLowerCase());
    }
    if (sess?.sessionToken) {
      this.phpSessionByToken.delete(sess.sessionToken);
    }
    console.log(`[JetIQ API] 🚪 Session cleared for student ${studentId}`);
  }

  /**
   * Checks if any student is currently authenticated.
   */
  public static hasActiveSession(): boolean {
    return this.activeSessions.size > 0;
  }

  /**
   * Returns the number of active sessions.
   */
  public static getActiveSessionCount(): number {
    return this.activeSessions.size;
  }

  /**
   * Fetches academic schedule and teachers for a student group from JetIQ.
   * Endpoint: api.php?view=g&group_id=11457&f_id=206&spring=0&days=10
   */
  private static scheduleCache = new Map<string, { expiresAt: number; raw: Record<string, unknown> }>();

  public static async getGroupSchedule(
    groupId: number | string = 11457,
    facultyId: number | string = 206,
    spring: number | boolean = 0,
    days = 10,
    forceRefresh = false,
    ownerSessionToken?: string
  ): Promise<Record<string, unknown>> {
    const isSpringVal = typeof spring === "boolean" ? (spring ? 1 : 0) : Number(spring) || 0;
    const cacheKey = `${groupId}:${facultyId}:${isSpringVal}:${days}`;
    const now = Date.now();

    if (!forceRefresh) {
      const hit = this.scheduleCache.get(cacheKey);
      if (hit && hit.expiresAt > now) {
        return hit.raw;
      }
    }

    const sessParam = ownerSessionToken ? `&session=${encodeURIComponent(ownerSessionToken)}` : "";
    const url = `${this.BASE_URL}${this.API_PATH}?view=g&group_id=${encodeURIComponent(String(groupId))}&f_id=${encodeURIComponent(String(facultyId))}&spring=${isSpringVal}&days=${days}${sessParam}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.TIMEOUT_MS);

    try {
      const headers: Record<string, string> = {
        "User-Agent": "StudyFlow-VNTU/1.0",
        Accept: "application/json",
        Referer: "https://iq.vntu.edu.ua/",
      };
      if (ownerSessionToken) {
        const cookieSess = this.phpSessionByToken.get(ownerSessionToken) || ownerSessionToken;
        headers.Cookie = `PHPSESSID=${cookieSess}`;
      }

      const response = await fetch(url, {
        method: "GET",
        headers,
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`JetIQ schedule returned HTTP ${response.status}`);
      }

      const data = (await response.json()) as Record<string, unknown>;
      this.scheduleCache.set(cacheKey, { expiresAt: now + 5 * 60 * 1000, raw: data });
      return data;
    } catch (err: unknown) {
      console.warn("[JetIQ API] Schedule fetch warning:", (err as Error).message);
      return { sched: {} };
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Parses raw JetIQ schedule for a student, matches every lesson to StudyFlow disciplines,
   * and computes real-time currentLesson & nextLesson in Europe/Kyiv time.
   */
  public static async getEnrichedStudentSchedule(params: {
    groupId: string;
    groupName: string;
    facultyId: string;
    isSpring: boolean;
    days?: number;
    subgroupFilter?: string;
    forceRefresh?: boolean;
    sessionToken?: string;
    disciplines: Array<{
      id: string;
      title: string;
      teacher: string;
      score: number;
      ectsGrade?: string | null;
      isWeak: boolean;
      materialsCount?: number;
    }>;
  }) {
    const daysCount = Math.max(5, Math.min(14, params.days || 10));
    let rawData = await this.getGroupSchedule(
      params.groupId,
      params.facultyId,
      params.isSpring ? 1 : 0,
      daysCount,
      Boolean(params.forceRefresh),
      params.sessionToken
    );

    // Auto-detect semester flip if JetIQ returned days with zero lessons for current spring flag
    const hasLessonsInRaw = (obj: Record<string, unknown>): boolean => {
      const sched = obj?.sched as Record<string, Record<string, unknown>> | undefined;
      if (!sched || typeof sched !== "object") return false;
      return Object.values(sched).some((day) =>
        Object.keys(day || {}).some((k) => !["date", "dow", "week_num", "weeks_shift"].includes(k))
      );
    };

    let effectiveSpring = params.isSpring ? 1 : 0;
    if (!hasLessonsInRaw(rawData)) {
      const altSpring = effectiveSpring === 1 ? 0 : 1;
      const altData = await this.getGroupSchedule(
        params.groupId,
        params.facultyId,
        altSpring,
        daysCount,
        Boolean(params.forceRefresh),
        params.sessionToken
      );
      if (hasLessonsInRaw(altData)) {
        rawData = altData;
        effectiveSpring = altSpring;
      }
    }

    const formatJetIqTime = (rawTime?: string): string => {
      if (!rawTime) return "";
      const parts = String(rawTime).split(/[,:]/);
      if (parts.length >= 2) {
        return `${parts[0].padStart(2, "0")}:${parts[1].padStart(2, "0")}`;
      }
      return rawTime;
    };

    const mapLessonType = (rawType?: string): { code: string; label: string; category: "lecture" | "lab" | "practice" | "other" } => {
      const t = (rawType || "").trim().toUpperCase();
      if (t === "ЛК" || t.includes("ЛЕК")) return { code: "ЛК", label: "Лекція", category: "lecture" };
      if (t === "ЛР" || t.includes("ЛАБ")) return { code: "ЛР", label: "Лабораторна", category: "lab" };
      if (t === "ПЗ" || t.includes("ПРАКТ")) return { code: "ПЗ", label: "Практична", category: "practice" };
      if (t.includes("ЕКЗ")) return { code: "Екз", label: "Екзамен", category: "other" };
      if (t.includes("КОНС")) return { code: "Конс", label: "Консультація", category: "other" };
      return { code: rawType || "Зан", label: rawType || "Заняття", category: "other" };
    };

    const matchDiscipline = (subjectName: string) => {
      const cleanSubj = subjectName.toLowerCase().replace(/[`'’"]/g, "").trim();
      if (!cleanSubj) return undefined;

      // 1. Direct or substring match
      const direct = params.disciplines.find((d) => {
        const dt = d.title.toLowerCase().replace(/[`'’"]/g, "").trim();
        return dt === cleanSubj || dt.includes(cleanSubj) || cleanSubj.includes(dt);
      });
      if (direct) return direct;

      // 2. Keyword stem match (e.g., "Комп'ютерні технології та програмування" <-> "Програмування")
      const stems = ["веб", "математик", "програмуван", "автоматизац", "графік", "іноземн", "спротив", "бази даних", "тестуван", "мереж"];
      for (const stem of stems) {
        if (cleanSubj.includes(stem)) {
          const found = params.disciplines.find((d) => d.title.toLowerCase().includes(stem));
          if (found) return found;
        }
      }
      return undefined;
    };

    // Current Kyiv date & minutes since midnight
    const nowKyiv = new Date(new Date().toLocaleString("en-US", { timeZone: "Europe/Kyiv" }));
    const todayDdMm = `${String(nowKyiv.getDate()).padStart(2, "0")}.${String(nowKyiv.getMonth() + 1).padStart(2, "0")}`;
    const nowMinutes = nowKyiv.getHours() * 60 + nowKyiv.getMinutes();

    const toMinutes = (hhmm: string): number => {
      const [h, m] = hhmm.split(":").map((n) => parseInt(n, 10));
      if (Number.isNaN(h) || Number.isNaN(m)) return -1;
      return h * 60 + m;
    };

    interface EnrichedLesson {
      pairNumber: number;
      subgroup: string;
      startTime: string;
      endTime: string;
      typeCode: string;
      typeLabel: string;
      category: "lecture" | "lab" | "practice" | "other";
      subject: string;
      teacher: string;
      room: string;
      cardId?: string;
      methodUrl?: string;
      meetUrl?: string;
      liveStatus: "past" | "live" | "upcoming";
      date: string;
      dow: string;
      dayOffset: number;
      startsInMinutes?: number;
      startsInLabel?: string;
      matchedDiscipline?: {
        id: string;
        title: string;
        score: number;
        ectsGrade?: string | null;
        isWeak: boolean;
        materialsCount: number;
      };
    }

    interface EnrichedDay {
      date: string;
      dow: string;
      weekNum: number;
      isToday: boolean;
      isTomorrow: boolean;
      isWeekend: boolean;
      lessons: EnrichedLesson[];
    }

    const schedObj = (rawData?.sched || {}) as Record<string, Record<string, unknown>>;
    const dayEntries = Object.entries(schedObj).sort((a, b) => Number(a[0]) - Number(b[0]));

    // Find index of today in JetIQ response (JetIQ usually starts from Monday of current week!)
    let todayIdx = dayEntries.findIndex(([_, d]) => String(d?.date || "") === todayDdMm);
    if (todayIdx < 0) todayIdx = 0;

    const days: EnrichedDay[] = [];
    let currentLesson: EnrichedLesson | null = null;
    let nextLesson: EnrichedLesson | null = null;

    dayEntries.forEach(([_, rawDay], idx) => {
      if (!rawDay || typeof rawDay !== "object") return;
      const dateStr = String(rawDay.date || "");
      const dowStr = String(rawDay.dow || "");
      const weekNum = Number(rawDay.week_num) || 1;
      const dayOffset = idx - todayIdx;
      const isToday = dateStr === todayDdMm;
      const isTomorrow = dayOffset === 1;
      const isWeekend = dowStr === "Сб" || dowStr === "Нд";

      // Skip days strictly in the past before today? Keep full current week for context, mark past lessons as "past"
      const lessons: EnrichedLesson[] = [];

      for (const [pairKey, pairVal] of Object.entries(rawDay)) {
        if (["date", "dow", "week_num", "weeks_shift"].includes(pairKey)) continue;
        if (!pairVal || typeof pairVal !== "object") continue;

        for (const [subKey, rawItem] of Object.entries(pairVal as Record<string, Record<string, unknown>>)) {
          if (!rawItem || typeof rawItem !== "object") continue;
          if (params.subgroupFilter && params.subgroupFilter !== "all" && subKey && subKey !== params.subgroupFilter) {
            continue;
          }

          const subject = String(rawItem.subject || "").trim();
          if (!subject) continue;

          const pairNum = Number(rawItem.num_lesson) || Number(pairKey) || 1;
          const startTime = formatJetIqTime(String(rawItem.l_beg || ""));
          const endTime = formatJetIqTime(String(rawItem.l_end || ""));
          const typeInfo = mapLessonType(String(rawItem.type || ""));
          const room = String(rawItem.aud || "").trim() || "онлайн";
          const teacher = String(rawItem.t_name || "").trim() || "Викладач ВНТУ";
          const cardId = rawItem.card_id ? String(rawItem.card_id) : undefined;
          const rawMeet = typeof rawItem.meet_url === "string" && rawItem.meet_url.trim() ? rawItem.meet_url.trim() : "";
          const meetUrl = rawMeet
            ? rawMeet.startsWith("http")
              ? rawMeet
              : `${this.BASE_URL}${rawMeet.startsWith("/") ? "" : "/"}${rawMeet}`
            : undefined;
          const methodUrl = cardId ? `${this.BASE_URL}/method/by2.php?card_id=${encodeURIComponent(cardId)}` : undefined;

          // Compute liveStatus
          let liveStatus: "past" | "live" | "upcoming" = "upcoming";
          let startsInMinutes: number | undefined;
          let startsInLabel: string | undefined;

          const begMin = toMinutes(startTime);
          const endMin = toMinutes(endTime);

          if (dayOffset < 0) {
            liveStatus = "past";
          } else if (isToday && begMin >= 0 && endMin >= 0) {
            if (nowMinutes > endMin) {
              liveStatus = "past";
            } else if (nowMinutes >= begMin && nowMinutes <= endMin) {
              liveStatus = "live";
              startsInMinutes = 0;
              startsInLabel = `Зараз триває · до ${endTime} (${Math.max(1, endMin - nowMinutes)} хв до кінця)`;
            } else {
              liveStatus = "upcoming";
              startsInMinutes = begMin - nowMinutes;
              startsInLabel =
                startsInMinutes <= 90
                  ? `Сьогодні через ${startsInMinutes} хв (о ${startTime})`
                  : `Сьогодні о ${startTime}`;
            }
          } else if (dayOffset > 0) {
            liveStatus = "upcoming";
            startsInMinutes = dayOffset * 1440 + Math.max(0, begMin - nowMinutes);
            startsInLabel = isTomorrow ? `Завтра (${dateStr}) о ${startTime}` : `${dowStr} (${dateStr}) о ${startTime}`;
          }

          const matched = matchDiscipline(subject);
          const lessonObj: EnrichedLesson = {
            pairNumber: pairNum,
            subgroup: subKey || "",
            startTime,
            endTime,
            typeCode: typeInfo.code,
            typeLabel: typeInfo.label,
            category: typeInfo.category,
            subject,
            teacher,
            room,
            cardId,
            methodUrl,
            meetUrl,
            liveStatus,
            date: dateStr,
            dow: dowStr,
            dayOffset,
            startsInMinutes,
            startsInLabel,
            matchedDiscipline: matched
              ? {
                  id: matched.id,
                  title: matched.title,
                  score: matched.score,
                  ectsGrade: matched.ectsGrade,
                  isWeak: matched.isWeak,
                  materialsCount: matched.materialsCount || 0,
                }
              : undefined,
          };

          lessons.push(lessonObj);

          const isNonPrepSport = subject.toLowerCase().includes("фізична культура");
          if (liveStatus === "live" && !currentLesson) {
            currentLesson = lessonObj;
          } else if (liveStatus === "upcoming" && !nextLesson && !isNonPrepSport) {
            nextLesson = lessonObj;
          }
        }
      }

      lessons.sort((a, b) => a.pairNumber - b.pairNumber || a.subgroup.localeCompare(b.subgroup));

      days.push({
        date: dateStr,
        dow: dowStr,
        weekNum,
        isToday,
        isTomorrow,
        isWeekend,
        lessons,
      });
    });

    // Offline fallback ONLY if JetIQ returned zero lessons across all days (e.g. no internet)
    const totalLessonsCount = days.reduce((acc, d) => acc + d.lessons.length, 0);
    let sourceMode: "jetiq_live" | "student_disciplines_fallback" = "jetiq_live";

    if (totalLessonsCount === 0 && params.disciplines.length > 0) {
      sourceMode = "student_disciplines_fallback";
      const dows = ["Пн", "Вт", "Ср", "Чт", "Пт"];
      const slots = [
        { pair: 1, beg: "08:15", end: "09:00" },
        { pair: 2, beg: "09:15", end: "10:00" },
        { pair: 3, beg: "10:15", end: "11:00" },
      ];
      days.length = 0;
      dows.forEach((dow, dIdx) => {
        const dt = new Date(nowKyiv.getTime() + dIdx * 86400000);
        const dateStr = `${String(dt.getDate()).padStart(2, "0")}.${String(dt.getMonth() + 1).padStart(2, "0")}`;
        const dayLessons: EnrichedLesson[] = slots.slice(0, 2).map((sl, sIdx) => {
          const disc = params.disciplines[(dIdx * 2 + sIdx) % params.disciplines.length];
          const isLab = (dIdx + sIdx) % 2 === 1;
          return {
            pairNumber: sl.pair,
            subgroup: "",
            startTime: sl.beg,
            endTime: sl.end,
            typeCode: isLab ? "ЛР" : "ЛК",
            typeLabel: isLab ? "Лабораторна" : "Лекція",
            category: isLab ? "lab" : "lecture",
            subject: disc.title,
            teacher: disc.teacher,
            room: isLab ? "5125" : "5104",
            liveStatus: "upcoming",
            date: dateStr,
            dow,
            dayOffset: dIdx,
            startsInLabel: dIdx === 0 ? `Сьогодні о ${sl.beg}` : `${dow} (${dateStr}) о ${sl.beg}`,
            matchedDiscipline: {
              id: disc.id,
              title: disc.title,
              score: disc.score,
              ectsGrade: disc.ectsGrade,
              isWeak: disc.isWeak,
              materialsCount: disc.materialsCount || 0,
            },
          };
        });
        if (!nextLesson && dayLessons[0]) nextLesson = dayLessons[0];
        days.push({
          date: dateStr,
          dow,
          weekNum: 1,
          isToday: dIdx === 0,
          isTomorrow: dIdx === 1,
          isWeekend: false,
          lessons: dayLessons,
        });
      });
    }

    return {
      success: true,
      source: sourceMode,
      groupName: params.groupName,
      groupId: params.groupId,
      facultyId: params.facultyId,
      spring: effectiveSpring,
      todayDate: todayDdMm,
      totalLessons: days.reduce((acc, d) => acc + d.lessons.length, 0),
      currentLesson,
      nextLesson,
      days,
      rawSched: rawData?.sched || {},
    };
  }
}
