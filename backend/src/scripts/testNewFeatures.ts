import assert from 'assert';
import { AiService } from '../services/aiService';
import { JetiqClient } from '../services/jetiqClient';

async function runTests() {
  console.log('=== Testing New Sprint 2 & Optimization Features ===\n');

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

  console.log('\n🎉 ALL NEW FEATURE TESTS PASSED!');
}

runTests().catch(err => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
