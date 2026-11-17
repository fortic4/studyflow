import { QuizBankService } from "../services/quizBankService";

const runTests = async () => {
  console.log("==========================================================");
  console.log("🏦 QUIZ BANK REUSE ENGINE UNIT TESTS (TASK-Q-07)");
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

  QuizBankService.resetMemory();

  // 1. Stable Hash computation
  const hash1 = QuizBankService.computeParamsHash({
    disciplineId: "cs_networks",
    kind: "quick",
    count: 5,
  });
  const hash2 = QuizBankService.computeParamsHash({
    disciplineId: "cs_networks",
    kind: "quick",
    count: 5,
  });
  const hashDiff = QuizBankService.computeParamsHash({
    disciplineId: "cs_networks",
    kind: "focus",
    count: 10,
  });
  assert(hash1 === hash2, "Identical parameters yield identical params_hash");
  assert(hash1 !== hashDiff, "Different parameters yield different params_hash");

  // 2. Initial lookup in empty bank returns null
  const initial = await QuizBankService.findReusableQuiz("cs_networks", hash1, "student_1");
  assert(initial === null, "Empty bank returns null (triggers AI generation)");

  // 3. Save a quiz to the bank
  const saved = await QuizBankService.saveToBank({
    disciplineId: "cs_networks",
    title: "Комп'ютерні мережі: Швидкий тест",
    kind: "quick",
    paramsHash: hash1,
    questions: [
      {
        id: 1,
        question: "Який рівень моделі OSI відповідає за маршрутизацію пакетів?",
        options: ["Канальний", "Мережний", "Транспортний", "Прикладний"],
        correctOptionIndex: 1,
        explanation: "Мережний рівень (Layer 3) забезпечує маршрутизацію (IP).",
        sourceQuote: "Лекція 3, слайд 12",
        topic: "Модель OSI",
      },
    ],
  });
  assert(saved !== null && saved.id !== undefined, "Quiz saved to shared bank successfully");

  // 4. Second student requests the same quiz: must find it in bank (isFromBank = true)
  const reused = await QuizBankService.findReusableQuiz("cs_networks", hash1, "student_2");
  assert(reused !== null, "Second student finds ready quiz in bank");
  assert(reused?.isFromBank === true, "isFromBank flag is true (zero AI cost)");
  assert(reused?.questions.length === 1, "Questions retrieved correctly from bank");

  // 5. If student_2 completes it, it should not be returned to student_2 again
  QuizBankService.recordCompletion("student_2", saved.id);
  const afterCompletion = await QuizBankService.findReusableQuiz("cs_networks", hash1, "student_2");
  assert(afterCompletion === null, "Student does not receive already completed quiz variant");

  // But student_3 can still take it!
  const student3 = await QuizBankService.findReusableQuiz("cs_networks", hash1, "student_3");
  assert(student3 !== null, "Student 3 still has access to the shared bank quiz");

  console.log(`\n==========================================================`);
  console.log(`🏁 Results: ${passed} / ${total} passed`);
  console.log(`==========================================================\n`);

  if (passed !== total) {
    process.exit(1);
  }
};

runTests();
