import { AiCacheRepository } from "../repositories/aiCacheRepository";
import { UserUsageRepository } from "../repositories/userUsageRepository";
import { AiService } from "../services/aiService";
import { validateLectureQuizJson } from "../services/aiValidation";

const runTests = async () => {
  console.log("==========================================================");
  console.log("🚀 SPRINT 2 VERIFICATION SUITE: S2-06, S2-08, S2-01");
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

  // ----------------------------------------------------------------------
  // 1. TASK-S2-06: AI Cache Tests
  // ----------------------------------------------------------------------
  console.log("📌 Testing TASK-S2-06: AI Response Caching in MariaDB / Memory");

  const testPayload = JSON.stringify({ query: "Вступ до алгоритмів", model: "qwen-2.5-72b" });
  const hash = AiCacheRepository.generateHash("test_skill", 1, testPayload);
  assert(typeof hash === "string" && hash.length === 64, "Generate SHA-256 stable hash (64 chars)");

  // Initially should miss
  const initialGet = await AiCacheRepository.get(hash);
  assert(initialGet === null, "Initial cache lookup returns null (Cache Miss)");

  // Store response
  const sampleResponse = JSON.stringify({ answer: "Тестова закешована відповідь для перевірки ВНТУ" });
  await AiCacheRepository.set(hash, "test_skill", 1, sampleResponse, 42, 24);

  // Retrieve cached response
  const cachedGet = await AiCacheRepository.get(hash);
  assert(cachedGet === sampleResponse, "Subsequent lookup returns cached response (Cache Hit)");

  // Invalidate cache
  await AiCacheRepository.clearCache("test_skill");
  const clearedGet = await AiCacheRepository.get(hash);
  assert(clearedGet === null, "Cache invalidation successfully clears skill cache");

  console.log();

  // ----------------------------------------------------------------------
  // 2. TASK-S2-08: User AI Daily Quotas & Limits
  // ----------------------------------------------------------------------
  console.log("📌 Testing TASK-S2-08: User Daily AI Usage Limits & Quotas");

  const testUser = `test_student_${Date.now()}`;
  const initialQuota = await UserUsageRepository.checkQuota(testUser, 3);
  assert(initialQuota.allowed === true, "New user starts with allowed quota");
  assert(initialQuota.currentCount === 0, "Initial usage count is 0");
  assert(initialQuota.remainingCount === 3, "Remaining count matches initial limit");

  // Record usage up to limit
  await UserUsageRepository.recordUsage(testUser, 3); // 1
  await UserUsageRepository.recordUsage(testUser, 3); // 2
  const thirdUse = await UserUsageRepository.recordUsage(testUser, 3); // 3
  assert(thirdUse.currentCount === 3, "Recorded usage count incremented to 3");
  assert(thirdUse.remainingCount === 0, "Remaining count is 0 after reaching limit");

  // Fourth attempt should be rejected
  const fourthCheck = await UserUsageRepository.checkQuota(testUser, 3);
  assert(fourthCheck.allowed === false, "User exceeding limit is blocked (allowed = false)");
  assert(
    Boolean(fourthCheck.errorMessage?.includes("Ви вичерпали добовий ліміт")),
    "Block message contains clear Ukrainian explanation and reset time",
    fourthCheck.errorMessage
  );

  console.log();

  // ----------------------------------------------------------------------
  // 3. TASK-S2-01: Lecture Quiz Generation & Validation
  // ----------------------------------------------------------------------
  console.log("📌 Testing TASK-S2-01: Lecture Quiz Generation with Zod & Anti-Hallucination");

  // 3a. Schema Validation Tests
  const validJson = JSON.stringify([
    {
      id: 1,
      question: "Що є основним принципом поліморфізму в TypeScript?",
      options: [
        "Здатність об'єктів різних класів реагувати на однакові повідомлення",
        "Тільки використання ключового слова any",
        "Заборона наслідування класів",
        "Компіляція виключно в асемблерний код",
      ],
      correctOptionIndex: 0,
      explanation: "Поліморфізм дозволяє обробляти об'єкти різних типів через єдиний інтерфейс.",
      sourceQuote: "Лекція 3, Слайд 12: 'Поліморфізм забезпечує динамічну диспетчеризацію методів'",
      topic: "ООП у TypeScript",
    },
  ]);

  const validResult = validateLectureQuizJson(validJson);
  assert(validResult.success === true, "Zod schema validates correct quiz structure with sourceQuote");
  assert(
    Boolean(validResult.data?.[0]?.sourceQuote?.includes("Лекція 3")),
    "Validated question includes anti-hallucination sourceQuote"
  );

  // 3b. Invalid schema detection (missing sourceQuote)
  const invalidJson = JSON.stringify([
    {
      id: 1,
      question: "Невалідне питання без цитати",
      options: ["A", "B", "C", "D"],
      correctOptionIndex: 0,
      explanation: "Пояснення без джерела",
      // missing sourceQuote
    },
  ]);
  const invalidResult = validateLectureQuizJson(invalidJson);
  assert(
    invalidResult.success === false,
    "Zod schema rejects questions missing mandatory sourceQuote (Anti-hallucination protection)"
  );

  // 3c. End-to-end Course Quiz Generation via AiService
  process.env.AI_MOCK_MODE = "true"; // ensure predictable deterministic mock output
  const quizResult1 = await AiService.generateLectureQuizQuestions({
    courseId: "web-dev-vntu",
    topic: "Клієнт-серверна архітектура",
    count: 3,
    userIdentifier: `student_quiz_${Date.now()}`,
  });

  assert(quizResult1.questions.length === 3, "AiService generates requested number of questions (3)");
  assert(quizResult1.fromCache === false, "First call generates fresh questions (fromCache: false)");
  assert(quizResult1.questions[0].options.length === 4, "Every question has exactly 4 options");
  assert(
    typeof quizResult1.questions[0].sourceQuote === "string" && quizResult1.questions[0].sourceQuote.length > 0,
    "Generated question includes sourceQuote citation"
  );

  // 3d. Second call should be served from Cache (TASK-S2-06 Integration)
  const quizResult2 = await AiService.generateLectureQuizQuestions({
    courseId: "web-dev-vntu",
    topic: "Клієнт-серверна архітектура",
    count: 3,
    userIdentifier: `student_quiz_${Date.now()}`,
  });

  assert(quizResult2.fromCache === true, "Second call for same lecture material is served from AI Cache");

  console.log("\n==========================================================");
  console.log(`📊 SUMMARY: ${passed} / ${total} tests passed successfully.`);
  console.log("==========================================================");

  if (passed !== total) {
    process.exit(1);
  }
};

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
