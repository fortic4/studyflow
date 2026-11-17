/**
 * SuperMemo-2 (SM-2) Spaced Repetition Algorithm Implementation
 * TASK-S2-11: Інтервальне повторення флеш-карток за науковим алгоритмом SM-2
 * 
 * Literature reference: Wozniak, P. A. (1990). Optimization of learning.
 * Master's thesis, University of Technology in Poznan.
 */

export interface Sm2CalculationInput {
  quality: number; // Grade 0..5
  repetitions: number; // Previous repetition count
  easeFactor: number; // Previous ease factor (default: 2.50)
  intervalDays: number; // Previous interval in days
}

export interface Sm2CalculationOutput {
  repetitions: number;
  easeFactor: number;
  intervalDays: number;
  nextReviewDate: Date;
  quality: number;
}

export type Sm2RatingLabel =
  | "again"
  | "hard"
  | "good"
  | "easy"
  | "blackout"
  | "didnt_know"
  | "knew";

export class Sm2Service {
  public static readonly DEFAULT_EASE_FACTOR = 2.5;
  public static readonly MINIMUM_EASE_FACTOR = 1.3;

  /**
   * Translates string labels or qualitative grades into 0..5 numerical grades.
   */
  public static parseQuality(input: unknown): number {
    if (typeof input === "number" && !Number.isNaN(input)) {
      return Math.max(0, Math.min(5, Math.round(input)));
    }

    if (typeof input === "string") {
      const normalized = input.trim().toLowerCase();
      switch (normalized) {
        case "blackout":
        case "0":
          return 0;
        case "again":
        case "didnt_know":
        case "не знав":
        case "1":
          return 1;
        case "bad":
        case "2":
          return 2;
        case "hard":
        case "difficult":
        case "важко":
        case "з труднощами":
        case "3":
          return 3;
        case "good":
        case "knew":
        case "добре":
        case "знав":
        case "4":
          return 4;
        case "easy":
        case "легко":
        case "5":
          return 5;
        default:
          break;
      }
      const parsedNum = Number(normalized);
      if (!Number.isNaN(parsedNum)) {
        return Math.max(0, Math.min(5, Math.round(parsedNum)));
      }
    }

    return 3; // Default to neutral pass
  }

  /**
   * Pure function implementing the SM-2 mathematical model.
   *
   * Formula:
   * EF' = EF + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))
   * EF' >= 1.3
   *
   * If q < 3 (failed recall):
   *   repetitions = 0
   *   interval = 1 day
   * If q >= 3 (successful recall):
   *   repetition 1: interval = 1 day
   *   repetition 2: interval = 6 days
   *   repetition n > 2: interval = round(interval_(n-1) * EF)
   *   repetitions += 1
   */
  public static calculate(input: Sm2CalculationInput): Sm2CalculationOutput {
    const quality = Math.max(0, Math.min(5, Math.round(input.quality)));
    let repetitions = Math.max(0, Math.floor(input.repetitions || 0));
    let easeFactor = typeof input.easeFactor === "number" && !Number.isNaN(input.easeFactor)
      ? input.easeFactor
      : this.DEFAULT_EASE_FACTOR;
    let intervalDays = Math.max(0, Math.floor(input.intervalDays || 0));

    // Calculate new Ease Factor
    const deltaEF = 0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02);
    easeFactor = Math.max(this.MINIMUM_EASE_FACTOR, Number((easeFactor + deltaEF).toFixed(2)));

    // Calculate interval & repetitions based on quality threshold (pass threshold is 3)
    if (quality < 3) {
      repetitions = 0;
      intervalDays = 1;
    } else {
      if (repetitions === 0) {
        intervalDays = 1;
      } else if (repetitions === 1) {
        intervalDays = 6;
      } else {
        intervalDays = Math.max(1, Math.round(intervalDays * easeFactor));
      }
      repetitions += 1;
    }

    const nextReviewDate = new Date(Date.now() + intervalDays * 24 * 60 * 60 * 1000);

    return {
      repetitions,
      easeFactor,
      intervalDays,
      nextReviewDate,
      quality,
    };
  }

  /**
   * Formats the review interval into human-friendly Ukrainian text.
   */
  public static formatInterval(days: number): string {
    if (days <= 0) return "сьогодні";
    if (days === 1) return "через 1 день";
    if (days >= 2 && days <= 4) return `через ${days} дні`;
    if (days >= 5 && days <= 20) return `через ${days} днів`;
    const lastDigit = days % 10;
    if (lastDigit === 1) return `через ${days} день`;
    if (lastDigit >= 2 && lastDigit <= 4) return `через ${days} дні`;
    return `через ${days} днів`;
  }
}
