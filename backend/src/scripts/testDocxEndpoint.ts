import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createServer } from "../index";
import { closeDatabase } from "../db/connection";

const TEST_PORT = 3099;

const runTest = async (): Promise<void> => {
  console.log("=== [StudyFlow] TASK-S1-02: Lab Report DOCX Endpoint Verification Test ===");

  const server = createServer();
  await new Promise<void>((resolve) => server.listen(TEST_PORT, () => resolve()));
  console.log(`✅ Test server running on http://localhost:${TEST_PORT}`);

  try {
    // 1. Test validation failure (empty payload)
    console.log("\n1. Testing validation failure (empty payload -> expects 400)...");
    const badRes = await fetch(`http://localhost:${TEST_PORT}/api/reports/generate-docx`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });

    if (badRes.status !== 400) {
      throw new Error(`Expected HTTP 400, got ${badRes.status}`);
    }
    const badJson = await badRes.json() as { error: string; missingFields: string[] };
    console.log(`✅ Correctly returned HTTP 400 with missing fields: ${badJson.missingFields.join(", ")}`);

    // 2. Test successful DOCX generation
    console.log("\n2. Testing successful DOCX generation with full valid payload...");
    const payload = {
      discipline: "Технології розробки ПЗ",
      labNumber: 2,
      theme: "Автоматизоване створення звітів у форматі DOCX",
      goal: "Розробити REST API сервіс для експорту структурованих звітів за стандартами ВНТУ.",
      studentName: "Андрій Фортик",
      groupName: "1КН-22б",
      teacherName: "к.т.н., доц. Петренко П.О.",
      reportContent: "1. Встановлено бібліотеку docx.\n2. Створено типізований сервіс генерації документів.\n3. Перевірено відступи, стилі та титульну сторінку.",
      conclusion: "У результаті виконання роботи створено повнофункціональний генератор звітів згідно зі стандартами ВНТУ.",
    };

    const goodRes = await fetch(`http://localhost:${TEST_PORT}/api/reports/generate-docx`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (goodRes.status !== 200) {
      const errText = await goodRes.text();
      throw new Error(`Expected HTTP 200, got ${goodRes.status}: ${errText}`);
    }

    const contentType = goodRes.headers.get("content-type");
    const contentDisposition = goodRes.headers.get("content-disposition");
    console.log(`✅ Content-Type: ${contentType}`);
    console.log(`✅ Content-Disposition: ${contentDisposition}`);

    if (!contentType?.includes("wordprocessingml.document")) {
      throw new Error(`Invalid content-type: ${contentType}`);
    }
    if (!contentDisposition?.includes("report-lab2.docx")) {
      throw new Error(`Invalid content-disposition header: ${contentDisposition}`);
    }

    const arrayBuffer = await goodRes.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    console.log(`✅ Received binary DOCX file: ${buffer.length} bytes`);

    // Verify DOCX magic number (ZIP archive signature: PK\x03\x04)
    if (buffer[0] !== 0x50 || buffer[1] !== 0x4b || buffer[2] !== 0x03 || buffer[3] !== 0x04) {
      throw new Error("Generated file does not have valid DOCX (PK ZIP) signature!");
    }
    console.log("✅ Verified valid DOCX (PK\\x03\\x04) binary signature.");

    // Save sample file for inspection
    const outDir = path.resolve(__dirname, "../../test-output");
    if (!fs.existsSync(outDir)) {
      fs.mkdirSync(outDir, { recursive: true });
    }
    const sampleFilePath = path.join(outDir, "sample-report-lab2.docx");
    fs.writeFileSync(sampleFilePath, buffer);
    console.log(`✅ Saved sample generated DOCX file: ${sampleFilePath}`);

    console.log("\n🎉 ALL TESTS PASSED! TASK-S1-02 is fully functional and verified.");
  } finally {
    server.close();
    await closeDatabase();
  }
};

runTest().catch((err) => {
  console.error("❌ Test failed:", err);
  process.exit(1);
});
