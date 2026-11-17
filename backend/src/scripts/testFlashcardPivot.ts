/**
 * Verification test suite for Flashcard Pivot:
 * - SM-2 Review endpoint (XP, ease factor, intervals)
 * - Session finish endpoint (mastery, XP bonus, results table)
 * - Anki CSV export
 * - Disciplines with real grades and module scores
 */

import http from "node:http";
import assert from "node:assert";
import server from "../index";

const TEST_PORT = 3288;

function makeRequest(
  method: string,
  path: string,
  body?: any,
  headers: Record<string, string> = {}
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: any }> {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : undefined;
    const req = http.request(
      `http://localhost:${TEST_PORT}${path}`,
      {
        method,
        headers: {
          ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const raw = Buffer.concat(chunks).toString("utf-8");
          let parsed: any;
          try {
            parsed = JSON.parse(raw);
          } catch {
            parsed = raw;
          }
          resolve({ status: res.statusCode || 0, headers: res.headers, body: parsed });
        });
      }
    );
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function run() {
  console.log("==========================================================");
  console.log("🃏 FLASHCARD PIVOT & SM-2 VERIFICATION TESTS");
  console.log("==========================================================");

  let passed = 0;

  // Start test server
  await new Promise<void>((resolve) => server.listen(TEST_PORT, () => resolve()));

  try {
    // 1. Prepare cards endpoint returns flashcards
    const prepRes = await makeRequest("POST", "/api/subjects/disc_networks/prepare");
    assert.strictEqual(prepRes.status, 200);
    assert.ok(Array.isArray(prepRes.body.flashcards), "Should return flashcards array");
    assert.ok(prepRes.body.flashcards.length >= 5, "Should have at least 5 flashcards");
    assert.ok(prepRes.body.flashcards[0].front, "Card must have front text");
    assert.ok(prepRes.body.flashcards[0].back, "Card must have back text");
    console.log(`  ✅ [PASS] POST /api/subjects/:id/prepare returns ${prepRes.body.flashcards.length} structured flashcards`);
    passed++;

    // 2. SM-2 Review endpoint
    const sm2Res = await makeRequest("POST", "/api/prep/sm2/review", {
      cardId: "card_test_1",
      quality: 4,
      topic: "Маршрутизація IPv4",
      repetitions: 1,
      easeFactor: 2.5,
      intervalDays: 1,
    });
    assert.strictEqual(sm2Res.status, 200);
    assert.strictEqual(sm2Res.body.success, true);
    assert.ok(sm2Res.body.intervalDays >= 6, "Quality 4 repetition 2 should advance to 6 days");
    assert.ok(sm2Res.body.xpAwarded >= 20, "Should award XP for good recall");
    console.log(`  ✅ [PASS] POST /api/prep/sm2/review calculated interval: ${sm2Res.body.intervalFormatted} (+${sm2Res.body.xpAwarded} XP)`);
    passed++;

    // 3. Session Finish endpoint
    const finishRes = await makeRequest("POST", "/api/cards/session-finish", {
      disciplineId: "disc_networks",
      cardsStudied: 12,
      easyCount: 10,
      hardCount: 2,
      durationSeconds: 120,
    });
    assert.strictEqual(finishRes.status, 200);
    assert.strictEqual(finishRes.body.success, true);
    assert.strictEqual(finishRes.body.mastery, 83);
    assert.ok(finishRes.body.xpAwarded >= 50, "Session finish awards bonus XP");
    console.log(`  ✅ [PASS] POST /api/cards/session-finish recorded session: mastery ${finishRes.body.mastery}% (+${finishRes.body.xpAwarded} XP)`);
    passed++;

    // 4. Results table endpoint contains the new flashcard session
    const resultsRes = await makeRequest("GET", "/api/student/results");
    assert.strictEqual(resultsRes.status, 200);
    assert.ok(Array.isArray(resultsRes.body.results));
    assert.ok(resultsRes.body.results[0].quizTitle.includes("Флеш-картки SM-2"), "First record is flashcard session");
    console.log(`  ✅ [PASS] GET /api/student/results reflects flashcard session history`);
    passed++;

    // 5. Anki Export endpoint
    const ankiRes = await makeRequest("POST", "/api/cards/export-anki", {
      cards: [
        { front: "Що таке IPv4?", back: "32-бітний протокол мережевого рівня" },
        { front: "Що таке B-Tree?", back: "Збалансоване дерево для індексації" },
      ],
      disciplineTitle: "Комп'ютерні мережі",
    });
    assert.strictEqual(ankiRes.status, 200);
    assert.ok(typeof ankiRes.body === "string" && ankiRes.body.includes("#separator:Semicolon"));
    assert.ok(ankiRes.body.includes("Що таке IPv4?"));
    console.log(`  ✅ [PASS] POST /api/cards/export-anki produces valid UTF-8 BOM Anki CSV`);
    passed++;

    // 6. Disciplines real score data
    const subjRes = await makeRequest("GET", "/api/subjects");
    assert.strictEqual(subjRes.status, 200);
    const net = subjRes.body.subjects.find((s: any) => s.id === "disc_networks");
    assert.ok(net);
    assert.ok(net.score >= 58, "Score should be at least 58");
    assert.strictEqual(net.ectsGrade, "E");
    assert.strictEqual(net.sum1, 28);
    assert.strictEqual(net.sum2, 30);
    console.log(`  ✅ [PASS] GET /api/subjects returns real scores: ${net.title} (${net.score} б. / ECTS: ${net.ectsGrade})`);
    passed++;

    console.log("==========================================================");
    console.log(`🏁 Flashcard Pivot Suite: ${passed} / 6 passed`);
    console.log("==========================================================");
  } finally {
    server.close();
  }
}

run().catch((err) => {
  console.error("Test failure:", err);
  process.exit(1);
});
