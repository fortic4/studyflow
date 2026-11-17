/**
 * StudyFlow Gamification Engine
 * TASK-Q-09: Система ігрової мотивації (XP, Рівні, Серії, Бейджі)
 * Відповідно до quiz-system-pivot-plan.md
 */

export interface XpCalculationInput {
  percentage: number; // 0..100
  questionCount?: number; // total questions (5, 10, 20+)
  isFirstQuizToday: boolean;
  streakDays: number;
  isWeakSubject: boolean;
  isImprovement: boolean; // >= 10 p.p. improvement
  isRepeatAttempt: boolean; // Repeated attempt on the same quiz
  todayXpEarned: number; // XP already earned today
}

export interface XpBreakdown {
  baseXp: number;
  accuracyXp: number;
  marathonBonus: number; // Bonus for 20+ question quizzes
  firstDailyBonus: number;
  streakBonus: number;
  weakSubjectBonus: number;
  improvementBonus: number;
  rawTotal: number;
  repeatDiscountFactor: number;
  finalAwardedXp: number;
  dailyCapReached: boolean;
}

export interface LevelInfo {
  level: number;
  currentLevelXp: number;
  nextLevelXp: number;
  progressPercent: number;
  xpToNextLevel: number;
}

export class GamificationService {
  public static readonly DAILY_XP_CAP = 150;
  public static readonly MARATHON_DAILY_XP_CAP = 250;

  /**
   * Calculates XP earned for completing a quiz according to Section 6.1 and 20+ question marathon scaling.
   */
  public static calculateQuizXp(input: XpCalculationInput): XpBreakdown {
    const qCount = input.questionCount || 5;

    // Base XP: 20 for standard (5-9), 25 for focus (10-19), 40 for 20+ marathon/exam
    let baseXp = 20;
    if (qCount >= 20) {
      baseXp = 40;
    } else if (qCount >= 10) {
      baseXp = 25;
    }

    // Marathon Bonus: +30 XP for completing a full 20+ question test
    const marathonBonus = qCount >= 20 ? 30 : 0;

    // Accuracy bonus: 0..30 XP (standard) or up to 40 XP (for 20+ questions)
    const accuracyPercent = Math.max(0, Math.min(100, input.percentage));
    const maxAccuracyXp = qCount >= 20 ? 40 : 30;
    const accuracyXp = Math.round((accuracyPercent / 100) * maxAccuracyXp);

    const firstDailyBonus = input.isFirstQuizToday ? 10 : 0;

    // Streak bonus: +2 XP per day up to 7 days (+14 max)
    const cappedStreak = Math.max(0, Math.min(7, input.streakDays));
    const streakBonus = cappedStreak * 2;

    // Weak subject bonus (+15 XP)
    const weakSubjectBonus = input.isWeakSubject ? 15 : 0;

    // Improvement bonus (+25 XP if >= 10 p.p. better)
    const improvementBonus = input.isImprovement ? 25 : 0;

    const rawTotal =
      baseXp +
      marathonBonus +
      accuracyXp +
      firstDailyBonus +
      streakBonus +
      weakSubjectBonus +
      improvementBonus;

    // Anti-farming repeat penalty: 25% XP for repeated attempt
    const repeatDiscountFactor = input.isRepeatAttempt ? 0.25 : 1.0;
    const discountedTotal = Math.round(rawTotal * repeatDiscountFactor);

    // Apply daily cap (150 XP standard, expanded to 250 XP for 20+ question marathon)
    const effectiveCap = qCount >= 20 ? this.MARATHON_DAILY_XP_CAP : this.DAILY_XP_CAP;
    const remainingCap = Math.max(0, effectiveCap - input.todayXpEarned);
    const finalAwardedXp = Math.min(discountedTotal, remainingCap);
    const dailyCapReached = finalAwardedXp < discountedTotal || input.todayXpEarned >= effectiveCap;

    return {
      baseXp,
      accuracyXp,
      marathonBonus,
      firstDailyBonus,
      streakBonus,
      weakSubjectBonus,
      improvementBonus,
      rawTotal,
      repeatDiscountFactor,
      finalAwardedXp,
      dailyCapReached,
    };
  }

  /**
   * Thresholds for levels (Section 6.2).
   */
  public static getLevelThresholds(maxLevel = 50): number[] {
    const thresholds = [0, 0, 100, 250, 450, 700, 1000, 1350, 1750];
    let step = 450;
    for (let lvl = 9; lvl <= maxLevel; lvl++) {
      step += 50;
      thresholds.push(thresholds[lvl - 1] + step);
    }
    return thresholds;
  }

  /**
   * Computes player level and progress to next level from total accumulated XP.
   */
  public static getLevelInfo(totalXp: number): LevelInfo {
    const safeXp = Math.max(0, totalXp);
    const thresholds = this.getLevelThresholds(100);

    let level = 1;
    for (let i = 1; i < thresholds.length; i++) {
      if (safeXp >= thresholds[i]) {
        level = i;
      } else {
        break;
      }
    }

    const currentLevelThreshold = thresholds[level] || 0;
    const nextLevelThreshold = thresholds[level + 1] || currentLevelThreshold + 500;
    const xpIntoCurrentLevel = safeXp - currentLevelThreshold;
    const xpRequiredForNext = nextLevelThreshold - currentLevelThreshold;
    const progressPercent = Math.min(
      100,
      Math.max(0, Math.round((xpIntoCurrentLevel / xpRequiredForNext) * 100))
    );
    const xpToNextLevel = Math.max(0, nextLevelThreshold - safeXp);

    return {
      level,
      currentLevelXp: currentLevelThreshold,
      nextLevelXp: nextLevelThreshold,
      progressPercent,
      xpToNextLevel,
    };
  }

  /**
   * Checks streak status given last active date and current date.
   */
  public static computeStreak(
    lastActiveDateStr: string | null | undefined,
    currentDateStr: string,
    currentStreak: number
  ): { newStreak: number; isFirstQuizToday: boolean } {
    if (!lastActiveDateStr) {
      return { newStreak: 1, isFirstQuizToday: true };
    }

    if (lastActiveDateStr === currentDateStr) {
      return { newStreak: currentStreak || 1, isFirstQuizToday: false };
    }

    const lastDate = new Date(lastActiveDateStr);
    const currDate = new Date(currentDateStr);
    const diffTime = currDate.getTime() - lastDate.getTime();
    const diffDays = Math.round(diffTime / (1000 * 3600 * 24));

    if (diffDays === 1) {
      // Consecutive day!
      return { newStreak: (currentStreak || 0) + 1, isFirstQuizToday: true };
    } else {
      // Streak broken, start anew
      return { newStreak: 1, isFirstQuizToday: true };
    }
  }
}
