import http from "node:http";
import { createServer } from "../index";

const runIntegrationTests = async () => {
  console.log("==========================================================");
  console.log("🌐 SPRINT 4 INTEGRATION SUITE: QUIZ SYSTEM PIVOT APIS");
  console.log("==========================================================\n");

  const server = createServer();
  const testPort = 3105;

  await new Promise<void>((resolve) => {
    server.listen(testPort, () => resolve());
  });

  const request = (path: string, method = "GET", body?: any): Promise<{ status: number; data: any }> => {
    return new Promise((resolve, reject) => {
      const payload = body ? JSON.stringify(body) : undefined;
      const req = http.request(
        {
          hostname: "127.0.0.1",
          port: testPort,
          path,
          method,
          headers: {
            "Content-Type": "application/json",
            ...(payload ? { "Content-Length": Buffer.byteLength(payload) } : {}),
          },
        },
        (res) => {
          let raw = "";
          res.on("data", (chunk) => (raw += chunk));
          res.on("end", () => {
            try {
              const data = JSON.parse(raw);
              resolve({ status: res.statusCode || 200, data });
            } catch {
              resolve({ status: res.statusCode || 200, data: raw });
            }
          });
        }
      );
      req.on("error", reject);
      if (payload) req.write(payload);
      req.end();
    });
  };

  let passed = 0;
  let total = 0;
  const assert = (cond: boolean, name: string, detail?: string) => {
    total++;
    if (cond) {
      console.log(`  ✅ [PASS] ${name}`);
      passed++;
    } else {
      console.error(`  ❌ [FAIL] ${name} ${detail || ""}`);
    }
  };

  try {
    // 1. GET /api/auth/me
    const meRes = await request("/api/auth/me");
    assert(meRes.status === 200, "GET /api/auth/me returns 200 OK");
    assert(meRes.data.student.displayName === "Білан Андрій Дмитрович", "Authenticated student is Білан Андрій");
    assert(meRes.data.student.groupName === "1АКІТР-26б", "Student group is 1АКІТР-26б");

    // 2. GET /api/subjects
    const subjRes = await request("/api/subjects");
    assert(subjRes.status === 200, "GET /api/subjects returns 200 OK");
    const subjects = subjRes.data.subjects;
    assert(Array.isArray(subjects) && subjects.length >= 3, "Returns subject list");
    assert(subjects[0].score <= subjects[1].score, "Subjects are sorted by score ascending (weakest first!)");
    assert(subjects[0].isWeak === true, "First subject is marked isWeak: true");
    assert(subjects[1].isWeak === true, "Second subject is marked isWeak: true");

    // 3. POST /api/subjects/:id/prepare
    const prepRes = await request(`/api/subjects/${subjects[0].id}/prepare`, "POST");
    assert(prepRes.status === 200, "POST /api/subjects/:id/prepare returns 200 OK");
    assert(prepRes.data.quizzes.quick !== undefined, "Returns 'quick' quiz (5 questions)");
    assert(prepRes.data.quizzes.focus !== undefined, "Returns 'focus' quiz (10 questions)");

    // 4. POST /api/quiz/submit
    const submitRes = await request("/api/quiz/submit", "POST", {
      disciplineId: subjects[0].id,
      quizId: "quick_test_01",
      quizKind: "quick",
      answers: [
        { questionId: 1, selectedOptionIndex: 1, isCorrect: true },
        { questionId: 2, selectedOptionIndex: 0, isCorrect: true },
        { questionId: 3, selectedOptionIndex: 2, isCorrect: true },
        { questionId: 4, selectedOptionIndex: 1, isCorrect: false },
        { questionId: 5, selectedOptionIndex: 3, isCorrect: true },
      ],
      durationSeconds: 110,
    });
    assert(submitRes.status === 200, "POST /api/quiz/submit returns 200 OK");
    assert(submitRes.data.score === 4, "Score is 4/5");
    assert(submitRes.data.percentage === 80, "Percentage is 80%");
    assert(submitRes.data.xpBreakdown.finalAwardedXp > 0, "XP awarded > 0");

    // 5. GET /api/student/results
    const resultsRes = await request("/api/student/results");
    assert(resultsRes.status === 200, "GET /api/student/results returns 200 OK");
    assert(Array.isArray(resultsRes.data.results) && resultsRes.data.results.length >= 1, "Returns results history table");

    // 6. GET /api/student/game-profile
    const gameRes = await request("/api/student/game-profile");
    assert(gameRes.status === 200, "GET /api/student/game-profile returns 200 OK");
    assert(gameRes.data.level >= 1, "Player level is valid");
  } finally {
    server.close();
  }

  console.log(`\n==========================================================`);
  console.log(`🏁 Integration Results: ${passed} / ${total} passed`);
  console.log(`==========================================================\n`);

  if (passed !== total) {
    process.exit(1);
  }
};

runIntegrationTests();
