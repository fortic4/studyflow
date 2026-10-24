import http from "node:http";
import {
  AiService,
  AiRateLimitError,
  AiConfigError,
  AiServiceError,
} from "../services/aiService";
import { createServer } from "../index";

const TEST_PORT = 3099;

const runHttpTest = async (): Promise<void> => {
  process.env.PORT = String(TEST_PORT);
  process.env.AI_MOCK_MODE = "true"; // ensure deterministic mock mode for local test verification

  const server = createServer();

  await new Promise<void>((resolve) => {
    server.listen(TEST_PORT, () => {
      console.log(`[Test Server] Running on http://localhost:${TEST_PORT}`);
      resolve();
    });
  });

  try {
    console.log("\n--- Testing HTTP Endpoints ---");

    // 1. Test Root Endpoint
    console.log("1. GET /");
    const rootRes = await fetch(`http://localhost:${TEST_PORT}/`);
    if (rootRes.status !== 200) {
      throw new Error(`Expected GET / status 200, got ${rootRes.status}`);
    }
    const rootData = (await rootRes.json()) as { version: string };
    console.log(`   ✅ Status 200 OK. StudyFlow API Gateway Version: ${rootData.version}`);

    // 2. Test POST /api/prep/quiz - Validation (Missing Topic)
    console.log("2. POST /api/prep/quiz (Validation - missing topic)");
    const missingTopicRes = await fetch(`http://localhost:${TEST_PORT}/api/prep/quiz`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic: "" }),
    });
    if (missingTopicRes.status !== 400) {
      throw new Error(`Expected status 400 for empty topic, got ${missingTopicRes.status}`);
    }
    const missingTopicData = (await missingTopicRes.json()) as { error: string };
    console.log(`   ✅ Status 400 Bad Request correctly returned: "${missingTopicData.error}"`);

    // 3. Test POST /api/prep/quiz - Validation (Invalid Count)
    console.log("3. POST /api/prep/quiz (Validation - invalid count: 50)");
    const invalidCountRes = await fetch(`http://localhost:${TEST_PORT}/api/prep/quiz`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic: "Архітектура комп'ютерів", count: 50 }),
    });
    if (invalidCountRes.status !== 400) {
      throw new Error(`Expected status 400 for count > 20, got ${invalidCountRes.status}`);
    }
    console.log("   ✅ Status 400 Bad Request correctly returned for out-of-range count.");

    // 4. Test POST /api/prep/quiz - Valid Request
    console.log("4. POST /api/prep/quiz (Valid request: topic='Операційні системи', count=3)");
    const quizRes = await fetch(`http://localhost:${TEST_PORT}/api/prep/quiz`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic: "Операційні системи", count: 3 }),
    });
    if (quizRes.status !== 200) {
      throw new Error(`Expected status 200 for valid quiz request, got ${quizRes.status}`);
    }
    const quizData = (await quizRes.json()) as {
      success: boolean;
      topic: string;
      count: number;
      questions: Array<{
        id: number;
        question: string;
        options: string[];
        correctOptionIndex: number;
        explanation: string;
      }>;
    };

    if (!quizData.success || quizData.questions.length !== 3) {
      throw new Error(`Expected 3 quiz questions, received ${quizData.questions.length}`);
    }
    for (const q of quizData.questions) {
      if (!q.question || q.options.length !== 4 || q.correctOptionIndex < 0 || !q.explanation) {
        throw new Error(`Malformed quiz question structure: ${JSON.stringify(q)}`);
      }
    }
    console.log(`   ✅ Status 200 OK. Generated ${quizData.questions.length} valid questions with 4 options each.`);

    // 5. Test POST /api/prep/flashcards - Valid Request
    console.log("5. POST /api/prep/flashcards (Valid request: topic='Бази даних', count=4)");
    const flashRes = await fetch(`http://localhost:${TEST_PORT}/api/prep/flashcards`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic: "Бази даних", count: 4 }),
    });
    if (flashRes.status !== 200) {
      throw new Error(`Expected status 200 for flashcards request, got ${flashRes.status}`);
    }
    const flashData = (await flashRes.json()) as {
      success: boolean;
      cards: Array<{ id: number; front: string; back: string; topic: string }>;
    };
    if (!flashData.success || flashData.cards.length !== 4) {
      throw new Error(`Expected 4 flashcards, received ${flashData.cards.length}`);
    }
    for (const card of flashData.cards) {
      if (!card.front || !card.back || !card.topic) {
        throw new Error(`Malformed flashcard structure: ${JSON.stringify(card)}`);
      }
    }
    console.log(`   ✅ Status 200 OK. Generated ${flashData.cards.length} valid flashcards.`);

    // 6. Test OPTIONS Preflight Request (CORS)
    console.log("6. OPTIONS /api/prep/quiz (CORS preflight)");
    const optionsRes = await fetch(`http://localhost:${TEST_PORT}/api/prep/quiz`, {
      method: "OPTIONS",
    });
    if (optionsRes.status !== 204) {
      throw new Error(`Expected status 204 for OPTIONS preflight, got ${optionsRes.status}`);
    }
    const corsHeader = optionsRes.headers.get("access-control-allow-origin");
    if (corsHeader !== "*") {
      throw new Error(`Expected Access-Control-Allow-Origin: *, got ${corsHeader}`);
    }
    console.log("   ✅ Status 204 No Content. CORS headers validated successfully.");
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => {
      server.close(() => {
        console.log("[Test Server] Closed.");
        resolve();
      });
    });
  }
};

const runParserTests = (): void => {
  console.log("\n--- Testing Response Extraction & Robust Parsing ---");

  // Raw Markdown Code Fence Parsing
  const rawWithMarkdown = `
    Ось згенерований тест для студента ВНТУ:
    \`\`\`json
    [
      {
        "id": 1,
        "question": "Що таке віртуальна пам'ять?",
        "options": [
          "Метод управління пам'яттю з використанням вторинного сховища",
          "Фізичні планки RAM",
          "Кеш-пам'ять першого рівня L1",
          "Регістри процесора"
        ],
        "correctOptionIndex": 0,
        "explanation": "Віртуальна пам'ять дозволяє адресацію більшого обсягу пам'яті за рахунок підкачки на диск."
      }
    ]
    \`\`\`
    Бажаємо успішного складання!
  `;

  const parsedQuestions = AiService.parseAndValidateQuizQuestions(rawWithMarkdown, "ОС", 1);
  if (parsedQuestions.length !== 1 || parsedQuestions[0].options.length !== 4) {
    throw new Error("Failed to parse markdown-wrapped JSON questions");
  }
  console.log("   ✅ Successfully extracted and validated JSON from markdown code fence.");

  // Object wrapper with "questions" array
  const rawWrappedObject = JSON.stringify({
    questions: [
      {
        id: 1,
        question: "Що таке індекс у MariaDB?",
        options: ["Структура даних B-Tree для прискорення пошуку", "Тільки первинний ключ", "Журнал транзакцій", "Користувач БД"],
        correctOptionIndex: 0,
        explanation: "Індекс забезпечує швидкий доступ до рядків таблиці.",
      },
    ],
  });
  const parsedWrapped = AiService.parseAndValidateQuizQuestions(rawWrappedObject, "MariaDB", 1);
  if (parsedWrapped.length !== 1) {
    throw new Error("Failed to parse wrapped object JSON questions");
  }
  console.log("   ✅ Successfully parsed questions from wrapped object payload.");

  // Flashcards parsing
  const rawCards = `
    \`\`\`json
    [
      {
        "id": 1,
        "front": "Транзакція ACID",
        "back": "Набір операцій, що задовольняє властивості: Atomicity, Consistency, Isolation, Durability.",
        "topic": "БД"
      }
    ]
    \`\`\`
  `;
  const parsedCards = AiService.parseAndValidateFlashcards(rawCards, "БД", 1);
  if (parsedCards.length !== 1 || parsedCards[0].front !== "Транзакція ACID") {
    throw new Error("Failed to parse flashcards from raw string");
  }
  console.log("   ✅ Successfully extracted and validated flashcards.");
};

const runErrorHandlingTests = async (): Promise<void> => {
  console.log("\n--- Testing Error Handling & Missing Keys ---");

  // Temporarily unset mock and api key to test AiConfigError
  const oldMock = process.env.AI_MOCK_MODE;
  const oldKey = process.env.AI_API_KEY;

  try {
    process.env.AI_MOCK_MODE = "false";
    process.env.AI_API_KEY = "your_ai_api_key_placeholder";

    let errorThrown = false;
    try {
      await AiService.generateQuizQuestions("Мережі", 3);
    } catch (err: unknown) {
      if (err instanceof AiConfigError) {
        errorThrown = true;
        console.log(`   ✅ Caught expected AiConfigError: "${err.message}"`);
      }
    }

    if (!errorThrown) {
      throw new Error("Expected AiConfigError when API key is a placeholder and mock mode is off.");
    }
  } finally {
    process.env.AI_MOCK_MODE = oldMock;
    process.env.AI_API_KEY = oldKey;
  }
};

const main = async (): Promise<void> => {
  console.log("=== [StudyFlow] Qwen AI & Flashcards Verification Test (TASK-S1-03) ===");

  runParserTests();
  await runErrorHandlingTests();
  await runHttpTest();

  console.log("\n🎉 ALL TESTS PASSED! TASK-S1-03 criteria are fully verified.");
};

main().catch((err) => {
  console.error("❌ Test verification failed:", err);
  process.exit(1);
});
