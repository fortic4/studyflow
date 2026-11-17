import { GamificationService } from "../services/gamificationService";

const runTests = () => {
  console.log("==========================================================");
  console.log("🎮 GAMIFICATION ENGINE UNIT TESTS (TASK-Q-09)");
  console.log("==========================================================\n");

  let passed = 0;
  let total = 0;

  const assert = (condition: boolean, testName: string, detail?: string) => {
    total++;
    if (condition) {
      console.log(`  ✅ [PASS] ${testName}`);
      passed++;
    } else {
      console.error(`  ❌ [FAIL] ${testName}${detail ? ` - ${detail}` : ""}`);
    }
  };

  // 1. Base completion and accuracy
  const res1 = GamificationService.calculateQuizXp({
    percentage: 100,
    isFirstQuizToday: false,
    streakDays: 0,
    isWeakSubject: false,
    isImprovement: false,
    isRepeatAttempt: false,
    todayXpEarned: 0,
  });
  assert(res1.baseXp === 20, "Base XP is 20");
  assert(res1.accuracyXp === 30, "100% accuracy gives +30 XP");
  assert(res1.finalAwardedXp === 50, "Total base + 100% accuracy = 50 XP");

  // 2. All bonuses applied
  const res2 = GamificationService.calculateQuizXp({
    percentage: 80, // 24 XP
    isFirstQuizToday: true, // +10 XP
    streakDays: 5, // +10 XP (5*2)
    isWeakSubject: true, // +15 XP
    isImprovement: true, // +25 XP
    isRepeatAttempt: false,
    todayXpEarned: 0,
  });
  // 20 + 24 + 10 + 10 + 15 + 25 = 104 XP
  assert(res2.rawTotal === 104, "Sum of all bonuses is 104 XP");
  assert(res2.finalAwardedXp === 104, "Final awarded matches 104 XP when under daily cap");

  // 3. Daily Cap Enforcement (150 XP)
  const res3 = GamificationService.calculateQuizXp({
    percentage: 100,
    isFirstQuizToday: false,
    streakDays: 0,
    isWeakSubject: false,
    isImprovement: false,
    isRepeatAttempt: false,
    todayXpEarned: 130, // Only 20 XP left under 150 cap
  });
  assert(res3.finalAwardedXp === 20, "Daily cap truncates 50 XP to remaining 20 XP");
  assert(res3.dailyCapReached === true, "dailyCapReached flag is true");

  // 4. Repeat attempt penalty (25%)
  const res4 = GamificationService.calculateQuizXp({
    percentage: 100, // 50 raw
    isFirstQuizToday: false,
    streakDays: 0,
    isWeakSubject: false,
    isImprovement: false,
    isRepeatAttempt: true,
    todayXpEarned: 0,
  });
  assert(res4.finalAwardedXp === Math.round(50 * 0.25), "Repeat attempt receives 25% XP (13 XP)");

  // 4b. Marathon / 20+ Questions Quiz Mode
  const resMarathon = GamificationService.calculateQuizXp({
    percentage: 100,
    questionCount: 20,
    isFirstQuizToday: true, // +10
    streakDays: 7, // +14
    isWeakSubject: true, // +15
    isImprovement: true, // +25
    isRepeatAttempt: false,
    todayXpEarned: 0,
  });
  // 40 (base) + 30 (marathon) + 40 (100% accuracy) + 10 + 14 + 15 + 25 = 174 XP
  assert(resMarathon.baseXp === 40, "20+ question quiz gives 40 base XP");
  assert(resMarathon.marathonBonus === 30, "20+ question quiz gives 30 marathon bonus");
  assert(resMarathon.accuracyXp === 40, "100% accuracy on 20+ questions gives 40 XP");
  assert(resMarathon.rawTotal === 174, "20+ questions total calculation is 174 XP");
  assert(resMarathon.finalAwardedXp === 174, "20+ questions awards 174 XP within 250 daily cap");

  // 5. Level Progress Calculation
  const lvl1 = GamificationService.getLevelInfo(0);
  assert(lvl1.level === 1, "0 XP is Level 1");
  assert(lvl1.xpToNextLevel === 100, "100 XP to Level 2");

  const lvl2 = GamificationService.getLevelInfo(150);
  assert(lvl2.level === 2, "150 XP is Level 2");
  // Level 2 range: 100 to 250 -> 50 into 150 range = 33%
  assert(lvl2.progressPercent === 33, "Progress in Level 2 is 33%");

  const lvl4 = GamificationService.getLevelInfo(450);
  assert(lvl4.level === 4, "450 XP is Level 4");

  // 6. Streak calculation
  const streak1 = GamificationService.computeStreak("2026-11-16", "2026-11-17", 4);
  assert(streak1.newStreak === 5, "Consecutive day increments streak from 4 to 5");
  assert(streak1.isFirstQuizToday === true, "First quiz of new day");

  const streakBroken = GamificationService.computeStreak("2026-11-14", "2026-11-17", 4);
  assert(streakBroken.newStreak === 1, "Missed days resets streak to 1");

  console.log(`\n==========================================================`);
  console.log(`🏁 Results: ${passed} / ${total} passed`);
  console.log(`==========================================================\n`);

  if (passed !== total) {
    process.exit(1);
  }
};

runTests();
