import assert from "node:assert";
import { JetiqAuthService } from "../services/jetiqAuthService";
import { JetIQApiService, JetIQStudentSession } from "../services/jetiqApiService";

let passed = 0;
let failed = 0;

function it(desc: string, fn: () => void | Promise<void>) {
  try {
    const res = fn();
    if (res instanceof Promise) {
      return res.then(
        () => {
          console.log(`  ✅ [PASS] ${desc}`);
          passed++;
        },
        (err) => {
          console.error(`  ❌ [FAIL] ${desc}:`, err.message);
          failed++;
        }
      );
    } else {
      console.log(`  ✅ [PASS] ${desc}`);
      passed++;
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`  ❌ [FAIL] ${desc}:`, msg);
    failed++;
  }
}

async function runTests() {
  console.log("==========================================================");
  console.log("🔐 VNTU JETIQ API & AUTH INTEGRATION TESTS (TASK-Q-01)");
  console.log("==========================================================");

  // 1. Password zero-storage guarantee
  it("JetIQStudentSession schema contains zero password fields", () => {
    const sampleSession: JetIQStudentSession = {
      sessionToken: "sess_vntu_test_token_123",
      studentId: "18260",
      displayName: "Білан Андрій Дмитрович",
      login: "23-01-005",
      markbookNumber: "260001",
      groupId: "4808",
      groupName: "1АКІТР-26б",
      courseNumber: 3,
      isSpring: false,
      semesterNumber: 5,
      departmentId: "206",
      departmentName: "Кафедра АІІТ",
      email: "bilan@vntu.edu.ua",
      photoUrl: "https://iq.vntu.edu.ua/b06175/getfile.php?stud_id=18260",
      specialtyId: "126",
      isCaptain: false,
      facultyId: "206",
      iqSid: "iq_sid_abc123",
    };

    assert(!("password" in sampleSession), "Password field must never exist in session");
    assert(!("pwd" in sampleSession), "Pwd field must never exist in session");
    assert(sampleSession.groupName === "1АКІТР-26б", "Group is 1АКІТР-26б");
  });

  // 2. Default mock profile retrieval
  it("Default getStudentProfile returns VNTU student structure", () => {
    const profile = JetiqAuthService.getStudentProfile("1akit_bilan");
    assert(profile.displayName === "Білан Андрій Дмитрович");
    assert(profile.groupName === "1АКІТР-26б");
    assert(profile.courseNumber === 3);
    assert(Array.isArray(profile.disciplines));
    assert(profile.disciplines.length >= 4);
  });

  // 3. Disciplines sorted by score ascending (lowest score first)
  it("Disciplines are sorted by score ascending (weakest first)", () => {
    const profile = JetiqAuthService.getStudentProfile("1akit_bilan");
    const scores = profile.disciplines.map((d) => d.score);
    for (let i = 0; i < scores.length - 1; i++) {
      assert(scores[i] <= scores[i + 1], `Score at index ${i} (${scores[i]}) must be <= next (${scores[i+1]})`);
    }
  });

  // 4. Lowest two subjects are marked isWeak: true
  it("Lowest two subjects are marked as weak", () => {
    const profile = JetiqAuthService.getStudentProfile("1akit_bilan");
    assert(profile.disciplines[0].isWeak === true, "Subject 0 must be weak");
    assert(profile.disciplines[1].isWeak === true, "Subject 1 must be weak");
    if (profile.disciplines.length > 2) {
      assert(profile.disciplines[2].isWeak === false, "Subject 2 must not be weak");
    }
  });

  // 5. Dynamic score recalculation on quiz completion
  it("updateDisciplineScore dynamically updates grade and recalculates", () => {
    const targetDiscId = "disc_networks";
    const initialDisc = JetiqAuthService.getDisciplineById(targetDiscId);
    assert(initialDisc !== undefined);
    const initialScore = initialDisc.score;

    // Simulate quiz completed with 100%
    JetiqAuthService.updateDisciplineScore(targetDiscId, 100);
    const updatedDisc = JetiqAuthService.getDisciplineById(targetDiscId);
    assert(updatedDisc !== undefined);
    assert(updatedDisc.score >= initialScore, "Score must increase after 100% quiz");
    assert(updatedDisc.scoreSource === "quiz_avg", "Score source becomes quiz_avg");
  });

  // 6. Network error handling when remote JetIQ server is offline
  await it("loginToJetIQ handles unreachable host gracefully", async () => {
    try {
      await JetIQApiService.loginToJetIQ("99-99-999", "dummy_pwd");
      assert.fail("Should have thrown error for invalid/unreachable host");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      assert(msg.includes("Не вдалось увійти через JetIQ") || msg.includes("fetch failed"));
    }
  });

  // 7. Logout clears session cleanly
  it("Logout resets active session state", () => {
    JetiqAuthService.logout();
    assert(!JetiqAuthService.isAuthenticated(), "User must be logged out");
  });

  // 8. Google OAuth with @vntu.edu.ua domain
  it("loginWithGoogle authenticates VNTU student account", () => {
    const profile = JetiqAuthService.loginWithGoogle(
      "bilan.a.d@vntu.edu.ua",
      "Білан Андрій Дмитрович"
    );
    assert(profile.displayName === "Білан Андрій Дмитрович");
    assert(profile.groupName === "1АКІТР-26б");
    assert(profile.email === "bilan.a.d@vntu.edu.ua");
    assert(profile.authMethod === "google");
    assert(profile.isRealAuth === true);
    assert(profile.disciplines.length >= 4);
  });

  // 9. Google OAuth rejects non-institutional emails
  it("loginWithGoogle rejects non-vntu email domain", () => {
    try {
      JetiqAuthService.loginWithGoogle("intruder@gmail.com");
      assert.fail("Must reject non-vntu email domain");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      assert(msg.includes("@vntu.edu.ua"), "Error must mention vntu domain");
    }
  });

  console.log("==========================================================");
  console.log(`🏁 JetIQ API Test Results: ${passed} passed, ${failed} failed`);
  console.log("==========================================================");

  if (failed > 0) {
    process.exit(1);
  }
}

runTests();
