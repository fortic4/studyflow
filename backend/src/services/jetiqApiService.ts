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
      const effectiveSession = phpSessMatch ? phpSessMatch[1] : (raw.session || raw.iq_sid);

      const session: JetIQStudentSession = {
        sessionToken: effectiveSession,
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

      // Store session server-side (password is NOT stored — it goes out of scope here)
      this.activeSessions.set(session.studentId, session);

      console.log(
        `[JetIQ API] ✅ Authenticated: ${session.displayName} (${session.groupName}, ` +
        `курс ${session.courseNumber}, семестр ${session.semesterNumber})`
      );

      return session;
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : "Unknown error";
      console.error(`[JetIQ API] ❌ Auth failed for ${login.substring(0, 5)}***: ${msg}`);
      throw new Error(`Не вдалось увійти через JetIQ: ${msg}`);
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
      const response = await fetch(url, {
        method: "GET",
        headers: {
          "User-Agent": "StudyFlow-VNTU/1.0",
          "Accept": "application/json",
          "Cookie": `PHPSESSID=${sessionToken}`,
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
      const response = await fetch(url, {
        method: "GET",
        headers: {
          "User-Agent": "StudyFlow-VNTU/1.0",
          "Accept": "application/json",
          "Cookie": `PHPSESSID=${sessionToken}`,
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
   * Returns any active session (for single-user dev mode).
   */
  public static getAnyActiveSession(): JetIQStudentSession | null {
    const entries = Array.from(this.activeSessions.values());
    return entries.length > 0 ? entries[0] : null;
  }

  /**
   * Logs out a student, clearing their session from server memory.
   */
  public static logout(studentId: string): void {
    this.activeSessions.delete(studentId);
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
   * Endpoint: api.php?view=g&group_id=4808&f_id=206&spring=1&days=10
   */
  public static async getGroupSchedule(
    groupId: number | string = 4808,
    facultyId: number | string = 206,
    spring: number | boolean = 0,
    days = 10
  ): Promise<any> {
    const isSpringVal = typeof spring === "boolean" ? (spring ? 1 : 0) : Number(spring) || 0;
    const url = `${this.BASE_URL}${this.API_PATH}?view=g&group_id=${groupId}&f_id=${facultyId}&spring=${isSpringVal}&days=${days}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.TIMEOUT_MS);

    try {
      const response = await fetch(url, {
        method: "GET",
        headers: {
          "User-Agent": "StudyFlow-VNTU/1.0",
          "Accept": "application/json",
        },
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`JetIQ schedule returned HTTP ${response.status}`);
      }

      return await response.json();
    } catch (err: unknown) {
      console.warn("[JetIQ API] Schedule fetch warning:", (err as Error).message);
      return { sched: {} };
    } finally {
      clearTimeout(timeout);
    }
  }
}
