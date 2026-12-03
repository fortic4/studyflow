import http from "node:http";
import { createServer } from "../index";

interface HttpTestResponse {
  status: number;
  data: Record<string, unknown>;
  setCookieHeaders: string[];
}

const runSessionIsolationTests = async () => {
  process.env.ALLOW_GOOGLE_LOGIN = "true"; // isolation suite uses the e-mail test accounts
  console.log("==========================================================");
  console.log("🔐 TASK-Q-02 SECURITY SUITE: httpOnly COOKIES & RBAC ISOLATION");
  console.log("==========================================================\n");

  const server = createServer();
  const testPort = 3108;

  await new Promise<void>((resolve) => {
    server.listen(testPort, () => resolve());
  });

  const request = (
    path: string,
    method = "GET",
    body?: Record<string, unknown>,
    extraHeaders?: Record<string, string>
  ): Promise<HttpTestResponse> => {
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
            Origin: "https://fortic4.github.io",
            ...(payload ? { "Content-Length": String(Buffer.byteLength(payload)) } : {}),
            ...(extraHeaders || {}),
          },
        },
        (res) => {
          let raw = "";
          res.on("data", (chunk) => (raw += chunk));
          res.on("end", () => {
            const setCookies = Array.isArray(res.headers["set-cookie"])
              ? res.headers["set-cookie"]
              : res.headers["set-cookie"]
              ? [res.headers["set-cookie"]]
              : [];
            try {
              const data = JSON.parse(raw) as Record<string, unknown>;
              resolve({ status: res.statusCode || 200, data, setCookieHeaders: setCookies });
            } catch {
              resolve({ status: res.statusCode || 200, data: { raw }, setCookieHeaders: setCookies });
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

  const extractSessionCookiePair = (headers: string[]): string => {
    const match = headers.find((h) => h.startsWith("sf_session="));
    return match ? match.split(";")[0] : "";
  };

  try {
    // 1. Login Student A via Google (@vntu.edu.ua)
    const loginA = await request("/api/auth/google", "POST", {
      email: "ivashyn.k@vntu.edu.ua",
      name: "Івашин Костянтин",
    });
    const cookieA = extractSessionCookiePair(loginA.setCookieHeaders);
    const rawSetCookieA = loginA.setCookieHeaders.find((h) => h.startsWith("sf_session=")) || "";
    const studentAId = String((loginA.data.student as { id?: string } | undefined)?.id || "");

    assert(loginA.status === 200, "Student A login returns 200 OK");
    assert(cookieA.startsWith("sf_session=sf_sess_"), "Student A receives sf_session cookie");
    assert(rawSetCookieA.includes("HttpOnly"), "sf_session cookie has HttpOnly attribute");
    assert(loginA.data.role === "student", "Student A role is 'student'");

    // 2. Login Student B via Google (@vntu.edu.ua)
    const loginB = await request("/api/auth/google", "POST", {
      email: "hulishevskyi.o.r@vntu.edu.ua",
      name: "Гулішевський Олексій Романович",
    });
    const cookieB = extractSessionCookiePair(loginB.setCookieHeaders);
    const studentBId = String((loginB.data.student as { id?: string } | undefined)?.id || "");

    assert(loginB.status === 200, "Student B login returns 200 OK");
    assert(cookieB.startsWith("sf_session=sf_sess_") && cookieB !== cookieA, "Student B receives distinct sf_session cookie");
    assert(studentAId !== studentBId && studentBId.length > 0, "Student A and Student B have distinct user IDs");

    // 3. Verify GET /api/auth/me resolves each cookie to its own owner
    const meA = await request("/api/auth/me", "GET", undefined, { Cookie: cookieA });
    const meB = await request("/api/auth/me", "GET", undefined, { Cookie: cookieB });
    assert(
      (meA.data.student as { id?: string } | undefined)?.id === studentAId && meA.data.sessionSource === "cookie",
      "GET /api/auth/me resolves Cookie A strictly to Student A"
    );
    assert(
      (meB.data.student as { id?: string } | undefined)?.id === studentBId && meB.data.sessionSource === "cookie",
      "GET /api/auth/me resolves Cookie B strictly to Student B"
    );

    // 4. Student A submits a quiz -> only Student A's XP and results change
    const submitA = await request(
      "/api/quiz/submit",
      "POST",
      {
        disciplineId: "disc_prog",
        quizId: "isolation_test_quiz_1",
        quizKind: "quick",
        answers: [
          { questionId: 1, selectedOptionIndex: 0, isCorrect: true },
          { questionId: 2, selectedOptionIndex: 1, isCorrect: true },
          { questionId: 3, selectedOptionIndex: 2, isCorrect: true },
          { questionId: 4, selectedOptionIndex: 0, isCorrect: true },
          { questionId: 5, selectedOptionIndex: 1, isCorrect: true },
        ],
        durationSeconds: 45,
      },
      { Cookie: cookieA }
    );
    assert(submitA.status === 200, "Student A quiz submission succeeds");

    const resultsA = await request("/api/student/results", "GET", undefined, { Cookie: cookieA });
    const resultsB = await request("/api/student/results", "GET", undefined, { Cookie: cookieB });
    const gameA = await request("/api/student/game-profile", "GET", undefined, { Cookie: cookieA });
    const gameB = await request("/api/student/game-profile", "GET", undefined, { Cookie: cookieB });

    assert(Number(resultsA.data.count) >= 1, "Student A sees own quiz result");
    assert(Number(resultsB.data.count) === 0, "Student B does NOT see Student A's quiz result");
    assert(Number(gameA.data.totalXp) > 0 && Number(gameB.data.totalXp) === 0, "XP is isolated per student");

    // 5. Student A attempts to read Student B's results / game profile -> 403 Forbidden
    const hijackResults = await request(
      `/api/student/results?userId=${encodeURIComponent(studentBId)}`,
      "GET",
      undefined,
      { Cookie: cookieA }
    );
    assert(hijackResults.status === 403, "Student A requesting Student B results gets 403 Forbidden");

    const hijackGame = await request(
      `/api/student/game-profile?userId=${encodeURIComponent(studentBId)}`,
      "GET",
      undefined,
      { Cookie: cookieA }
    );
    assert(hijackGame.status === 403, "Student A requesting Student B game profile gets 403 Forbidden");

    // 6. Student A logs out -> clears Cookie A, Student B remains authenticated
    const logoutA = await request("/api/auth/logout", "POST", undefined, { Cookie: cookieA });
    const clearedCookieA = logoutA.setCookieHeaders.find((h) => h.startsWith("sf_session=")) || "";
    assert(logoutA.status === 200 && clearedCookieA.includes("Max-Age=0"), "Logout clears sf_session cookie");

    const meBAfter = await request("/api/auth/me", "GET", undefined, { Cookie: cookieB });
    assert(
      (meBAfter.data.student as { id?: string } | undefined)?.id === studentBId &&
        meBAfter.data.sessionSource === "cookie",
      "Student B session stays active after Student A logs out"
    );
  } finally {
    server.close();
  }

  console.log(`\n==========================================================`);
  console.log(`🏁 Session Isolation Results: ${passed} / ${total} passed`);
  console.log(`==========================================================\n`);

  if (passed !== total) {
    process.exit(1);
  }
};

runSessionIsolationTests();
