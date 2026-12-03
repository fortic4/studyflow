import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { StudentDisciplineInfo, StudentProfile } from "./jetiqAuthService";
import { GamificationService } from "./gamificationService";

export interface AccountResultRecord {
  id: string;
  studentId?: string;
  date: string;
  subjectTitle: string;
  quizTitle: string;
  score: number;
  total: number;
  percentage: number;
  xpEarned: number;
  status: "passed" | "needs_work";
}

export interface AccountGameState {
  totalXp: number;
  streakDays: number;
  lastActiveDate: string;
  todayXpEarned: number;
  completedQuizzesCount: number;
  badges: string[];
  level: number;
}

export interface Sm2CardProgress {
  cardId: string;
  repetitions: number;
  easeFactor: number;
  intervalDays: number;
  nextReviewDate: string;
  lastQuality: number;
  updatedAt: string;
}

export interface AccountPreferences {
  subgroup: string;
  theme?: "light" | "dark";
  cramMode?: boolean;
}

export interface StudentAccountRecord {
  accountId: string;
  profile: StudentProfile;
  game: AccountGameState;
  resultsHistory: AccountResultRecord[];
  sm2Cards: Record<string, Sm2CardProgress>;
  labDraft: Record<string, string>;
  preferences: AccountPreferences;
  syncRevision: number;
  createdAt: string;
  updatedAt: string;
}

interface PersistedAccountsStore {
  schemaVersion: string;
  savedAt: string;
  accounts: Record<string, StudentAccountRecord>;
  sessions: Record<string, { accountId: string; createdAt: string; lastSeenAt: string }>;
}

const STORE_FILE = path.resolve(__dirname, "../../data/accounts_state.json");

function cloneDiscipline(d: StudentDisciplineInfo): StudentDisciplineInfo {
  return {
    ...d,
    weakTopics: Array.isArray(d.weakTopics) ? [...d.weakTopics] : [],
    materials: d.materials ? d.materials.map((m) => ({ ...m, keyPoints: [...m.keyPoints] })) : undefined,
  };
}

export function cloneStudentProfile(profile: StudentProfile): StudentProfile {
  return {
    ...profile,
    disciplines: Array.isArray(profile.disciplines) ? profile.disciplines.map(cloneDiscipline) : [],
  };
}

function computeEctsLetter(score: number): string {
  if (score >= 90) return "A";
  if (score >= 82) return "B";
  if (score >= 74) return "C";
  if (score >= 64) return "D";
  if (score >= 60) return "E";
  if (score >= 35) return "FX";
  return "F";
}

export class AccountStateService {
  private static loaded = false;
  private static accounts = new Map<string, StudentAccountRecord>();
  private static sessions = new Map<string, { accountId: string; createdAt: string; lastSeenAt: string }>();
  private static saveTimer: NodeJS.Timeout | null = null;

  private static ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;

    try {
      if (fs.existsSync(STORE_FILE)) {
        const raw = fs.readFileSync(STORE_FILE, "utf-8");
        const parsed = JSON.parse(raw) as Partial<PersistedAccountsStore>;
        if (parsed.accounts && typeof parsed.accounts === "object") {
          for (const [id, rec] of Object.entries(parsed.accounts)) {
            if (rec && rec.profile && rec.accountId) {
              this.accounts.set(id, rec);
            }
          }
        }
        if (parsed.sessions && typeof parsed.sessions === "object") {
          for (const [tok, sess] of Object.entries(parsed.sessions)) {
            if (sess && sess.accountId && this.accounts.has(sess.accountId)) {
              this.sessions.set(tok, sess);
            }
          }
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[AccountStateService] Could not load persisted store: ${msg}`);
    }
  }

  private static scheduleSave(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.flushNow();
    }, 120);
    if (typeof this.saveTimer.unref === "function") {
      this.saveTimer.unref();
    }
  }

  public static flushNow(): void {
    this.ensureLoaded();
    try {
      const dir = path.dirname(STORE_FILE);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const payload: PersistedAccountsStore = {
        schemaVersion: "1.0.0",
        savedAt: new Date().toISOString(),
        accounts: Object.fromEntries(this.accounts.entries()),
        sessions: Object.fromEntries(this.sessions.entries()),
      };
      const tmpPath = `${STORE_FILE}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), "utf-8");
      fs.renameSync(tmpPath, STORE_FILE);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[AccountStateService] Persist warning: ${msg}`);
    }
  }

  /**
   * Registers or merges an authenticated StudentProfile into its canonical account record,
   * preserving earned XP, results, SM-2 card state, lab drafts, preferences, and score improvements.
   */
  public static upsertAccountFromLogin(
    freshProfile: StudentProfile,
    opts?: { explicitName?: boolean; explicitGroup?: boolean }
  ): StudentAccountRecord {
    this.ensureLoaded();
    const accountId = freshProfile.id;
    const nowIso = new Date().toISOString();
    const todayStr = nowIso.split("T")[0];
    const cloned = cloneStudentProfile(freshProfile);

    const existing = this.accounts.get(accountId);
    if (existing) {
      // Preserve student's saved/custom displayName & groupName unless explicitly provided on login,
      // and preserve quiz-boosted discipline scores!
      const mergedDisciplines = cloned.disciplines.map((incomingDisc) => {
        const prevDisc = existing.profile.disciplines.find((d) => d.id === incomingDisc.id);
        if (prevDisc && prevDisc.scoreSource === "quiz_avg") {
          return cloneDiscipline(prevDisc);
        }
        return incomingDisc;
      });

      mergedDisciplines.sort((a, b) => a.score - b.score);
      mergedDisciplines.forEach((d, idx) => {
        d.isWeak = idx < 2;
      });

      existing.profile = {
        ...existing.profile,
        ...cloned,
        displayName: opts?.explicitName ? cloned.displayName : (existing.profile.displayName || cloned.displayName),
        groupName: opts?.explicitGroup ? cloned.groupName : (existing.profile.groupName || cloned.groupName),
        disciplines: mergedDisciplines,
      };

      if (existing.game.lastActiveDate !== todayStr) {
        existing.game.todayXpEarned = 0;
      }

      existing.syncRevision += 1;
      existing.updatedAt = nowIso;
      this.scheduleSave();
      return existing;
    }

    // Brand-new isolated student account
    const initialXp = accountId === "usr_bilan_01" ? 180 : 0;
    const initialLevel = GamificationService.getLevelInfo(initialXp).level;
    const record: StudentAccountRecord = {
      accountId,
      profile: cloned,
      game: {
        totalXp: initialXp,
        streakDays: 1,
        lastActiveDate: todayStr,
        todayXpEarned: 0,
        completedQuizzesCount: 0,
        badges: initialXp > 0 ? ["first_step"] : [],
        level: initialLevel,
      },
      resultsHistory: [],
      sm2Cards: {},
      labDraft: {},
      preferences: {
        subgroup: "all",
      },
      syncRevision: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    this.accounts.set(accountId, record);
    this.scheduleSave();
    return record;
  }

  public static issueSessionToken(
    profile: StudentProfile,
    opts?: { explicitName?: boolean; explicitGroup?: boolean }
  ): { token: string; account: StudentAccountRecord } {
    const account = this.upsertAccountFromLogin(profile, opts);
    const rand = crypto.randomBytes(12).toString("hex");
    const token = `sf_sess_${account.accountId}_${rand}`;
    const nowIso = new Date().toISOString();
    this.sessions.set(token, {
      accountId: account.accountId,
      createdAt: nowIso,
      lastSeenAt: nowIso,
    });
    this.scheduleSave();
    return { token, account };
  }

  public static hasValidSession(token?: string | null): boolean {
    this.ensureLoaded();
    if (!token) return false;
    const sess = this.sessions.get(token);
    if (!sess) return false;
    return this.accounts.has(sess.accountId);
  }

  public static resolveAccountForToken(
    token: string | undefined | null,
    fallbackProfileFactory: () => StudentProfile
  ): StudentAccountRecord {
    this.ensureLoaded();
    if (token) {
      const sess = this.sessions.get(token);
      if (sess) {
        const acc = this.accounts.get(sess.accountId);
        if (acc) {
          sess.lastSeenAt = new Date().toISOString();
          const todayStr = sess.lastSeenAt.split("T")[0];
          if (acc.game.lastActiveDate !== todayStr) {
            acc.game.todayXpEarned = 0;
          }
          return acc;
        }
      }
    }

    // Fallback account for unauthenticated CLI integration tests (isolated from real user sessions)
    const fallbackProfile = fallbackProfileFactory();
    const existingDefault = this.accounts.get(fallbackProfile.id);
    if (existingDefault) return existingDefault;
    return this.upsertAccountFromLogin(fallbackProfile);
  }

  public static revokeToken(token?: string | null): void {
    this.ensureLoaded();
    if (token && this.sessions.delete(token)) {
      this.scheduleSave();
    }
  }

  public static updateDisciplineScore(
    account: StudentAccountRecord,
    disciplineId: string,
    newQuizScorePercent: number
  ): void {
    const disc = account.profile.disciplines.find((d) => d.id === disciplineId);
    if (!disc) return;
    disc.score = Math.min(100, Math.round((disc.score + newQuizScorePercent) / 2));
    disc.progressPercent = disc.score;
    disc.ectsGrade = computeEctsLetter(disc.score);
    disc.scoreSource = "quiz_avg";

    account.profile.disciplines.sort((a, b) => a.score - b.score);
    account.profile.disciplines.forEach((d, idx) => {
      d.isWeak = idx < 2;
    });
    this.touchAccount(account);
  }

  public static recordResultAndXp(
    account: StudentAccountRecord,
    params: {
      xpDelta: number;
      countTodayXp?: boolean;
      incrementQuizzes?: boolean;
      newStreak?: number;
      newBadges?: string[];
      resultRecord?: AccountResultRecord;
    }
  ): void {
    const todayStr = new Date().toISOString().split("T")[0];
    if (account.game.lastActiveDate !== todayStr) {
      account.game.todayXpEarned = 0;
    }

    account.game.totalXp += Math.max(0, params.xpDelta);
    if (params.countTodayXp !== false) {
      account.game.todayXpEarned += Math.max(0, params.xpDelta);
    }
    if (params.incrementQuizzes) {
      account.game.completedQuizzesCount += 1;
    }
    if (typeof params.newStreak === "number" && params.newStreak >= 1) {
      account.game.streakDays = params.newStreak;
    }
    account.game.lastActiveDate = todayStr;
    account.game.level = GamificationService.getLevelInfo(account.game.totalXp).level;

    if (Array.isArray(params.newBadges)) {
      for (const b of params.newBadges) {
        if (!account.game.badges.includes(b)) {
          account.game.badges.push(b);
        }
      }
    }

    if (params.resultRecord) {
      account.resultsHistory.unshift(params.resultRecord);
      if (account.resultsHistory.length > 200) {
        account.resultsHistory.length = 200;
      }
    }

    this.touchAccount(account);
  }

  public static recordSm2CardProgress(account: StudentAccountRecord, card: Sm2CardProgress): void {
    account.sm2Cards[card.cardId] = card;
    this.touchAccount(account);
  }

  public static applyClientSyncPatch(
    account: StudentAccountRecord,
    patch: {
      displayName?: string;
      groupName?: string;
      labDraft?: Record<string, string> | null;
      preferences?: Partial<AccountPreferences>;
      sm2Cards?: Record<string, Sm2CardProgress>;
    }
  ): StudentAccountRecord {
    if (typeof patch.displayName === "string" && patch.displayName.trim().length >= 2) {
      account.profile.displayName = patch.displayName.trim().slice(0, 100);
    }
    if (typeof patch.groupName === "string" && patch.groupName.trim().length >= 2) {
      account.profile.groupName = patch.groupName.trim().slice(0, 32);
    }
    if (patch.labDraft === null) {
      account.labDraft = {};
    } else if (patch.labDraft && typeof patch.labDraft === "object") {
      const cleaned: Record<string, string> = {};
      for (const [k, v] of Object.entries(patch.labDraft)) {
        if (typeof v === "string" && k.length <= 48) {
          cleaned[k] = v.slice(0, 25000);
        }
      }
      account.labDraft = cleaned;
    }
    if (patch.preferences && typeof patch.preferences === "object") {
      if (typeof patch.preferences.subgroup === "string") {
        account.preferences.subgroup = patch.preferences.subgroup.slice(0, 16);
      }
      if (patch.preferences.theme === "light" || patch.preferences.theme === "dark") {
        account.preferences.theme = patch.preferences.theme;
      }
      if (typeof patch.preferences.cramMode === "boolean") {
        account.preferences.cramMode = patch.preferences.cramMode;
      }
    }
    if (patch.sm2Cards && typeof patch.sm2Cards === "object") {
      for (const [cid, entry] of Object.entries(patch.sm2Cards)) {
        if (entry && typeof entry === "object" && cid.length <= 80) {
          account.sm2Cards[cid] = entry;
        }
      }
    }

    this.touchAccount(account);
    return account;
  }

  public static touchAccount(account: StudentAccountRecord): void {
    account.syncRevision += 1;
    account.updatedAt = new Date().toISOString();
    this.scheduleSave();
  }

  public static getAccountById(studentId: string): StudentAccountRecord | undefined {
    this.ensureLoaded();
    return this.accounts.get(studentId);
  }

  public static listActiveSessionsSummary(): Array<{
    tokenPreview: string;
    studentId: string;
    displayName: string;
    groupName: string;
    email: string;
    role: "student" | "teacher" | "admin";
    authMethod: string;
    disciplinesCount: number;
    totalXp: number;
    level: number;
    resultsCount: number;
    lastSeenAt: string;
  }> {
    this.ensureLoaded();
    const out: Array<{
      tokenPreview: string;
      studentId: string;
      displayName: string;
      groupName: string;
      email: string;
      role: "student" | "teacher" | "admin";
      authMethod: string;
      disciplinesCount: number;
      totalXp: number;
      level: number;
      resultsCount: number;
      lastSeenAt: string;
    }> = [];

    for (const [tok, sess] of this.sessions.entries()) {
      const acc = this.accounts.get(sess.accountId);
      if (!acc) continue;
      const rawMethod = acc.profile.authMethod || "jetiq_password";
      const methodLabel =
        rawMethod === "google" ? "Google ВНТУ" : rawMethod === "jetiq_password" ? "JetIQ ВНТУ" : "Кабінет ВНТУ";

      out.push({
        tokenPreview: `${tok.slice(0, 15)}…`,
        studentId: acc.accountId,
        displayName: acc.profile.displayName,
        groupName: acc.profile.groupName,
        email: acc.profile.email || acc.profile.jetiqUserId || "—",
        role: acc.profile.role || "student",
        authMethod: methodLabel,
        disciplinesCount: acc.profile.disciplines.length,
        totalXp: acc.game.totalXp,
        level: acc.game.level,
        resultsCount: acc.resultsHistory.length,
        lastSeenAt: sess.lastSeenAt,
      });
    }

    return out.sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
  }

  public static getAggregatedAdminStats(): {
    registeredAccountsCount: number;
    totalXpAcrossAccounts: number;
    highestLevel: number;
    recentResults: Array<AccountResultRecord & { studentName: string; groupName: string }>;
  } {
    this.ensureLoaded();
    let totalXpAcrossAccounts = 0;
    let highestLevel = 1;
    const allResults: Array<AccountResultRecord & { studentName: string; groupName: string }> = [];

    for (const acc of this.accounts.values()) {
      totalXpAcrossAccounts += acc.game.totalXp;
      if (acc.game.level > highestLevel) highestLevel = acc.game.level;
      for (const r of acc.resultsHistory.slice(0, 15)) {
        allResults.push({
          ...r,
          studentName: acc.profile.displayName,
          groupName: acc.profile.groupName,
        });
      }
    }

    allResults.sort((a, b) => b.date.localeCompare(a.date));

    return {
      registeredAccountsCount: this.accounts.size,
      totalXpAcrossAccounts,
      highestLevel,
      recentResults: allResults.slice(0, 25),
    };
  }
}
