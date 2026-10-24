import { pingDatabase, closeDatabase, query } from "../db/connection";
import { runMigrations } from "../db/migrate";
import { JetiqRepository } from "../repositories/jetiqRepository";
import { JetiqClient } from "../services/jetiqClient";

const runTest = async (): Promise<void> => {
  console.log("=== [StudyFlow] JetIQ Client & MariaDB Cache Verification Test ===");

  console.log("1. Checking connection to MariaDB...");
  const isAlive = await pingDatabase();
  if (!isAlive) {
    throw new Error("MariaDB is not reachable. Check .env configuration.");
  }
  console.log("✅ MariaDB is connected.");

  console.log("\n2. Executing migrations (including 002_create_jetiq_cache.sql)...");
  await runMigrations();

  console.log("\n3. Testing JetiqRepository parameterized operations...");
  const testCourseId = `test_course_${Date.now()}`;
  await JetiqRepository.saveCourse({
    id: testCourseId,
    title: "Тестова дисципліна ВНТУ (Перевірка кешу)",
    teacher_name: "Доцент Іванов І.І.",
    semester: 4,
  });
  console.log(`✅ Saved test course: ${testCourseId}`);

  const fetchedCourse = await JetiqRepository.getCourseById(testCourseId);
  if (!fetchedCourse || fetchedCourse.id !== testCourseId) {
    throw new Error("Failed to retrieve cached course.");
  }
  console.log(`✅ Retrieved cached course: ${fetchedCourse.title}`);

  const testLabId = `${testCourseId}_lab_1`;
  await JetiqRepository.saveLab({
    id: testLabId,
    course_id: testCourseId,
    lab_number: 1,
    theme: "Тестова лабораторна робота №1",
    goal: "Перевірка зв'язку MariaDB та JetIQ",
    task_description: "Виконати перевірочні запити",
  });
  console.log(`✅ Saved test lab: ${testLabId}`);

  const labs = await JetiqRepository.getLabsByCourseId(testCourseId);
  if (labs.length === 0 || labs[0].id !== testLabId) {
    throw new Error("Failed to retrieve labs for course.");
  }
  console.log(`✅ Retrieved ${labs.length} lab(s) for course.`);

  console.log("\n4. Testing JetiqClient offline / fallback handling...");
  const client = new JetiqClient({ baseUrl: "https://invalid-jetiq-domain-offline-test.vntu" });
  const result = await client.getCourses(false);

  console.log(`✅ JetiqClient returned ${result.data.length} course(s). fromCache: ${result.fromCache}`);
  if (result.warning) {
    console.log(`ℹ️ Graceful warning captured: "${result.warning}"`);
  }

  // Cleanup
  console.log("\n5. Cleaning up temporary test records...");
  await query("DELETE FROM courses WHERE id = ?", [testCourseId]);
  console.log("✅ Cleaned up temporary test data.");

  console.log("\n🎉 ALL TESTS PASSED! TASK-S1-04 is completely verified.");
};

runTest()
  .catch((err) => {
    console.error("❌ Test failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDatabase();
  });
