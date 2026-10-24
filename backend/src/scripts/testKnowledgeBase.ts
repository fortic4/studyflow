import { pingDatabase, closeDatabase, query } from "../db/connection";
import { runMigrations } from "../db/migrate";
import { KnowledgeBaseRepository } from "../repositories/knowledgeBaseRepository";
import { JetiqRepository } from "../repositories/jetiqRepository";

const runTest = async (): Promise<void> => {
  console.log("=== [StudyFlow] TASK-S1-08: Unified Knowledge Base Verification Test ===");

  console.log("1. Checking connection to MariaDB...");
  const isAlive = await pingDatabase();
  if (!isAlive) throw new Error("MariaDB is not reachable.");
  console.log("✅ MariaDB is connected.");

  console.log("\n2. Executing migrations (including 003_create_unified_knowledge_base.sql)...");
  await runMigrations();

  console.log("\n3. Testing Teacher repository operations...");
  const testTeacherId = `teacher_${Date.now()}`;
  await KnowledgeBaseRepository.saveTeacher({
    id: testTeacherId,
    full_name: "Коваленко Олександр Сергійович",
    department: "Кафедра програмного забезпечення",
    email: "kovalenko@vntu.edu.ua",
    academic_title: "к.т.н., доцент",
    jetiq_profile_url: "https://jetiq.vntu.edu.ua/teachers/kovalenko",
  });
  console.log(`✅ Saved teacher: ${testTeacherId}`);

  const teacher = await KnowledgeBaseRepository.getTeacherById(testTeacherId);
  if (!teacher || teacher.id !== testTeacherId) throw new Error("Failed to retrieve teacher.");
  console.log(`✅ Retrieved teacher: ${teacher.full_name} (${teacher.academic_title})`);

  console.log("\n4. Testing Lectures and Presentations repository operations...");
  const testCourseId = `course_kb_${Date.now()}`;
  await JetiqRepository.saveCourse({
    id: testCourseId,
    title: "Тестовий курс знань ВНТУ",
    teacher_name: teacher.full_name,
    semester: 3,
  });

  const testLecId = `lec_${Date.now()}`;
  await KnowledgeBaseRepository.saveLecture({
    id: testLecId,
    course_id: testCourseId,
    lecture_number: 1,
    title: "Архітектура сучасних розподілених додатків",
    summary: "Огляд мікросервісів, REST API та кешування даних.",
    content: "Повний конспект лекції про реляційні бази даних, шар доступу до даних та кешування результатів.",
  });
  console.log(`✅ Saved lecture: ${testLecId}`);

  const testPresId = `pres_${Date.now()}`;
  await KnowledgeBaseRepository.savePresentation({
    id: testPresId,
    course_id: testCourseId,
    lecture_id: testLecId,
    title: "Слайди до теми: Розподілені системи",
    file_type: "pptx",
    extracted_text: "Слайд 1: Вступ. Слайд 2: MariaDB Connection Pools. Слайд 3: Qwen AI Prompt Engineering.",
  });
  console.log(`✅ Saved presentation: ${testPresId}`);

  console.log("\n5. Testing aggregated AI Context for Qwen prompt engine...");
  const aiContext = await KnowledgeBaseRepository.getAiContextForCourse(testCourseId);
  if (!aiContext.includes("Архітектура сучасних розподілених додатків") || !aiContext.includes("Слайд 1")) {
    throw new Error("Aggregated AI Context does not contain expected lecture or presentation content!");
  }
  console.log(`✅ AI Context successfully assembled (${aiContext.length} chars). Preview:\n---\n${aiContext.substring(0, 300)}...\n---`);

  // Cleanup
  console.log("\n6. Cleaning up temporary test data...");
  await query("DELETE FROM courses WHERE id = ?", [testCourseId]);
  await query("DELETE FROM teachers WHERE id = ?", [testTeacherId]);
  console.log("✅ Cleaned up temporary test data.");

  console.log("\n🎉 ALL TESTS PASSED! TASK-S1-08 is fully functional and verified.");
};

runTest()
  .catch((err) => {
    console.error("❌ Test failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDatabase();
  });
