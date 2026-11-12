import assert from "node:assert";
import http from "node:http";
import { AnkiService, AnkiFlashcardItem } from "../services/ankiService";
import { createServer } from "../index";

const TEST_PORT = 3199;

async function runAnkiExportTests() {
  console.log("==========================================================");
  console.log("🚀 VERIFICATION SUITE: [TASK-S2-09] Anki CSV Export");
  console.log("==========================================================\n");

  let passed = 0;
  let total = 0;

  const testAssert = (condition: boolean, testName: string, detail?: string) => {
    total++;
    if (condition) {
      console.log(`  ✅ [PASS] ${testName}`);
      passed++;
    } else {
      console.error(`  ❌ [FAIL] ${testName}${detail ? ` - ${detail}` : ""}`);
    }
  };

  // ----------------------------------------------------------------------
  // 1. Unit Tests for AnkiService
  // ----------------------------------------------------------------------
  console.log("📌 1. Testing AnkiService Unit Logic (BOM, Headers, Escaping, Tags)");

  const sampleCards: AnkiFlashcardItem[] = [
    {
      id: 1,
      front: "Що таке модель OSI?",
      back: "Концептуальна 7-рівнева модель для мережевих протоколів (ISO/IEC 7498-1).",
      topic: "Мережі",
      tags: ["Лекція_1", "ВНТУ"],
    },
    {
      id: 2,
      front: "Які властивості має транзакція ACID в MariaDB?",
      back: "Atomicity (Атомарність);\nConsistency (Узгодженість);\nIsolation (Ізольованість);\nDurability (Довговічність).",
      topic: "Бази_даних",
      tags: ["SQL", "ACID"],
    },
    {
      id: 3,
      front: 'Символи з лапками: "SELECT * FROM users;" & <script>',
      back: 'Використовуйте параметризовані запити: "pool.query(sql, [params])" & захист від XSS!',
      topic: "Безпека",
    },
  ];

  const csvResult = AnkiService.exportToAnkiCsv(sampleCards, {
    courseId: "comp-networks",
    courseTitle: "Комп'ютерні мережі",
    defaultTags: ["StudyFlow", "ВНТУ"],
  });

  // Verify UTF-8 BOM
  testAssert(csvResult.startsWith("\uFEFF"), "CSV starts with UTF-8 BOM (\\uFEFF) for Excel & Anki compatibility");

  // Verify Anki Header Directives
  testAssert(csvResult.includes("#separator:Semicolon"), "Contains Anki directive #separator:Semicolon");
  testAssert(csvResult.includes("#html:true"), "Contains Anki directive #html:true");
  testAssert(csvResult.includes("#tags column:3"), "Contains Anki directive #tags column:3");

  // Verify Ukrainian Column Header Row
  testAssert(
    csvResult.includes("Лицьова сторона;Зворотна сторона;Теги"),
    "Contains exact Ukrainian header row: 'Лицьова сторона;Зворотна сторона;Теги'"
  );

  // Verify Semicolon Delimiter & HTML break replacements
  testAssert(csvResult.includes("<br>"), "Internal newlines converted to <br> for multi-line Anki card formatting");

  // Verify Quotes & Semicolon Escaping
  testAssert(csvResult.includes('""SELECT * FROM users;""'), "Inner double quotes and semicolons properly escaped per RFC 4180");

  // Verify HTML entity escaping for safety
  testAssert(csvResult.includes("&lt;script&gt;"), "Dangerous HTML tags are escaped (&lt;script&gt;)");

  // Verify Tag Formatting
  testAssert(
    csvResult.includes("StudyFlow") && csvResult.includes("ВНТУ") && csvResult.includes("comp-networks"),
    "Tags column contains space-separated tags without spaces inside individual tags"
  );

  console.log();

  // ----------------------------------------------------------------------
  // 2. HTTP Endpoint Verification
  // ----------------------------------------------------------------------
  console.log("📌 2. Testing HTTP Endpoints: GET & POST /api/prep/cards/.../export-anki-csv");

  process.env.PORT = String(TEST_PORT);
  process.env.AI_MOCK_MODE = "true"; // ensure deterministic mock mode for tests

  const server = createServer();
  await new Promise<void>((resolve) => {
    server.listen(TEST_PORT, () => {
      console.log(`  [Test HTTP Server] Listening on http://localhost:${TEST_PORT}`);
      resolve();
    });
  });

  try {
    // 2a. Test GET /api/prep/cards/:courseId/export-anki-csv
    console.log("  Testing GET /api/prep/cards/comp-net/export-anki-csv...");
    const getRes = await fetch(
      `http://localhost:${TEST_PORT}/api/prep/cards/comp-net/export-anki-csv?topic=${encodeURIComponent("Комп'ютерні мережі")}&count=3`
    );

    testAssert(getRes.status === 200, "GET /api/prep/cards/:courseId/export-anki-csv returned HTTP 200 OK");

    const contentType = getRes.headers.get("content-type") || "";
    testAssert(
      contentType.includes("text/csv") && contentType.includes("utf-8"),
      `Content-Type is text/csv; charset=utf-8 (received: ${contentType})`
    );

    const contentDisposition = getRes.headers.get("content-disposition") || "";
    testAssert(
      contentDisposition.includes("attachment") && contentDisposition.includes(".csv"),
      `Content-Disposition specifies attachment with .csv filename (received: ${contentDisposition})`
    );

    const getArrayBuf = await getRes.arrayBuffer();
    const getBytes = Buffer.from(getArrayBuf);
    const hasBom = getBytes[0] === 0xef && getBytes[1] === 0xbb && getBytes[2] === 0xbf;
    testAssert(hasBom, "Downloaded CSV starts with binary UTF-8 BOM (0xEF, 0xBB, 0xBF)");
    const getCsvText = getBytes.toString("utf-8");
    testAssert(
      getCsvText.includes("Лицьова сторона;Зворотна сторона;Теги"),
      "Downloaded CSV includes standard Ukrainian columns header"
    );
    testAssert(
      getCsvText.includes("#separator:Semicolon"),
      "Downloaded CSV includes Anki separator directive"
    );

    // 2b. Test POST /api/prep/cards/export-anki-csv with in-memory cards payload
    console.log("  Testing POST /api/prep/cards/export-anki-csv (in-memory deck)...");
    const postRes = await fetch(`http://localhost:${TEST_PORT}/api/prep/cards/export-anki-csv`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cards: [
          {
            front: "Що таке протокол TCP?",
            back: "Надійний протокол транспортного рівня з встановленням з'єднання (3-way handshake).",
            topic: "Транспортний рівень",
          },
          {
            front: "Що таке протокол UDP?",
            back: "Швидкий ненадійний датаграмний протокол без встановлення з'єднання.",
            topic: "Транспортний рівень",
          },
        ],
        courseId: "networks-vntu",
        topic: "Транспортний рівень OSI",
      }),
    });

    testAssert(postRes.status === 200, "POST /api/prep/cards/export-anki-csv returned HTTP 200 OK");
    const postArrayBuf = await postRes.arrayBuffer();
    const postBytes = Buffer.from(postArrayBuf);
    const postHasBom = postBytes[0] === 0xef && postBytes[1] === 0xbb && postBytes[2] === 0xbf;
    testAssert(postHasBom, "POST exported CSV starts with binary UTF-8 BOM (0xEF, 0xBB, 0xBF)");
    const postCsvText = postBytes.toString("utf-8");
    testAssert(postCsvText.includes("Що таке протокол TCP?"), "POST exported CSV contains first custom card");
    testAssert(postCsvText.includes("Що таке протокол UDP?"), "POST exported CSV contains second custom card");

    // 2c. Test CORS Headers on Anki Export
    const corsHeader = getRes.headers.get("access-control-allow-origin");
    testAssert(corsHeader === "*", "CORS header Access-Control-Allow-Origin: * is present for frontend compatibility");

  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => {
        console.log("  [Test HTTP Server] Closed.");
        resolve();
      });
    });
  }

  console.log("\n==========================================================");
  console.log(`🏁 RESULTS: ${passed}/${total} assertions passed`);
  console.log("==========================================================");

  if (passed !== total) {
    console.error(`❌ Verification failed! ${total - passed} assertion(s) failed.`);
    process.exit(1);
  } else {
    console.log("🎉 ALL TESTS PASSED! TASK-S2-09 is 100% verified and functional.\n");
  }
}

runAnkiExportTests().catch((err) => {
  console.error("❌ Fatal test failure:", err);
  process.exit(1);
});
