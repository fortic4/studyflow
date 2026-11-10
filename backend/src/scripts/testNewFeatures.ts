import assert from 'assert';
import { buildLabReportDocxBuffer } from '../services/docxService';
import { AiService } from '../services/aiService';
import { JetiqClient } from '../services/jetiqClient';

async function runTests() {
  console.log('=== Testing New Sprint 2 & Optimization Features ===\n');

  // 1. Test AI Lab Report Draft Generation
  console.log('1. Testing AI Lab Report Draft Generation...');
  const draft = await AiService.generateLabReportDraft({
    discipline: "Комп'ютерні мережі",
    labNumber: 2,
    theme: "Налаштування динамічної маршрутизації OSPF",
    goal: "Дослідити роботу OSPF в мережах Cisco",
    userIdentifier: 'test-user-dev',
  });

  assert(draft.goal.length > 10, 'Goal should be populated');
  assert(draft.reportContent.length > 20, 'Report methodology content should be present');
  assert(draft.conclusion.includes('виконуючи') || draft.conclusion.includes('Виконуючи') || draft.conclusion.length > 20, 'Academic conclusion present');
  console.log('  ✅ AI Draft generated successfully with steps and conclusion');
  console.log('  Sample report content preview:', draft.reportContent.substring(0, 120) + '...');

  // 2. Test AI Service Status
  console.log('\n2. Testing AI Service Status & Quota...');
  const aiStatus = await AiService.getServiceStatus('test-user-dev');
  assert(typeof aiStatus.model === 'string', 'Model should be string');
  assert(typeof aiStatus.quota.remaining === 'number', 'Remaining quota should be a number');
  console.log(`  ✅ AI Status: model=${aiStatus.model}, quota=${aiStatus.quota.remaining}/${aiStatus.quota.dailyLimit}, mock=${aiStatus.isMockMode}`);

  // 3. Test JetIQ Provider Status Readiness
  console.log('\n3. Testing JetIQ Provider Status Readiness...');
  const client = new JetiqClient();
  const jetiqStatus = client.getProviderStatus();
  assert(jetiqStatus.status === 'ready' || jetiqStatus.status === 'active_api', 'JetIQ status should be ready or active');
  assert(Array.isArray(jetiqStatus.endpointsSupported) && jetiqStatus.endpointsSupported.length >= 4, 'Supported endpoints present');
  assert(jetiqStatus.readinessChecklist.baseUrlConfigured === true, 'Base URL configured');
  console.log(`  ✅ JetIQ Provider: mode=${jetiqStatus.mode}, status=${jetiqStatus.status}, auth=${jetiqStatus.authType}`);

  // 4. Test DOCX generation with image screenshot attachment
  console.log('\n4. Testing DOCX generation with Image Attachments...');
  // 1x1 transparent PNG base64
  const samplePngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

  const docxBuffer = await buildLabReportDocxBuffer({
    discipline: "Організація баз даних",
    labNumber: 3,
    theme: "Проєктування реляційних баз даних",
    goal: "Навчитися створювати нормалізовані схеми даних",
    studentName: "Тестовий Студент",
    groupName: "1КН-22б",
    reportContent: "1. Створено ER-діаграму.\n2. Реалізовано SQL DDL скрипти.",
    conclusion: "Мету роботи досягнуто повністю.",
    attachments: [
      {
        caption: "Схема реляційної бази даних у 3НФ",
        dataBase64: samplePngBase64
      }
    ]
  });

  assert(docxBuffer instanceof Buffer, 'Should return Buffer');
  assert(docxBuffer.length > 3000, 'DOCX Buffer should be non-trivial');
  assert(docxBuffer.slice(0, 4).toString() === 'PK\x03\x04', 'Valid zip/docx header');
  console.log(`  ✅ DOCX with embedded screenshot generated successfully (${docxBuffer.length} bytes)`);

  console.log('\n🎉 ALL NEW FEATURE TESTS PASSED!');
}

runTests().catch(err => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
