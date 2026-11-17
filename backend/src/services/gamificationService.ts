/**
 * StudyFlow Gamification Engine
 * TASK-Q-09: Система ігрової мотивації (XP, Рівні, Серії, Бейджі)
 * Відповідно до quiz-system-pivot-plan.md
 */

export interface XpCalculationInput {
  percentage: number; // 0..100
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

  /**
   * Calculates XP earned for completing a quiz according to Section 6.1.
   */
  public static calculateQuizXp(input: XpCalculationInput): XpBreakdown {
    const baseXp = 20;

    // Accuracy bonus: 0..30 XP (30% of percentage)
    const accuracyPercent = Math.max(0, Math.min(100, input.percentage));
    const accuracyXp = Math.round((accuracyPercent / 100) * 30);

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
      accuracyXp +
      firstDailyBonus +
      streakBonus +
      weakSubjectBonus +
      improvementBonus;

    // Anti-farming repeat penalty: 25% XP for repeated attempt
    const repeatDiscountFactor = input.isRepeatAttempt ? 0.25 : 1.0;
    const discountedTotal = Math.round(rawTotal * repeatDiscountFactor);

    // Apply daily cap (150 XP max / day)
    const remainingCap = Math.max(0, this.DAILY_XP_CAP - input.todayXpEarned);
    const finalAwardedXp = Math.min(discountedTotal, remainingCap);
    const dailyCapReached = finalAwardedXp < discountedTotal || input.todayXpEarned >= this.DAILY_XP_CAP;

    return {
      baseXp,
      accuracyXp,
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
