import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateAdSpendGuardrail,
  classifyActionRisk,
  maskSecretValue,
  encryptVaultSecret,
  decryptVaultSecret,
  validateExternalHttpUrl,
  retrieveRelevantKnowledge,
} from './guardrails.ts';
import type { GuardrailConfig, KnowledgeDoc } from '../src/types/omniagent.ts';

test('evaluateAdSpendGuardrail enforces daily cap strictly', () => {
  const ok = evaluateAdSpendGuardrail(20, 25, 50);
  assert.equal(ok.allowed, true);
  assert.equal(ok.projectedDailyTotal, 45);

  const blocked = evaluateAdSpendGuardrail(30, 25, 50);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.projectedDailyTotal, 55);
  assert.match(blocked.reason, /exceeds the Max Spend Safety Guardrail/);

  const zero = evaluateAdSpendGuardrail(0, 10, 50);
  assert.equal(zero.allowed, false);
});

test('classifyActionRisk gates high-risk actions behind HITL settings', () => {
  const config: GuardrailConfig = {
    maxDailyAdSpend: 50,
    requireHitlAds: true,
    requireHitlJobs: true,
    requireHitlBulkMessaging: true,
    maxJobsPerRun: 5,
  };

  const adRisk = classifyActionRisk('facebook_manage_page_or_ad', { mode: 'ad_campaign' }, config);
  assert.equal(adRisk.requiresApproval, true);
  assert.equal(adRisk.riskLevel, 'high');

  const pageRisk = classifyActionRisk('facebook_manage_page_or_ad', { mode: 'page_post' }, config);
  assert.equal(pageRisk.requiresApproval, false);

  const jobRisk = classifyActionRisk('linkedin_post_or_apply', { mode: 'job_apply' }, config);
  assert.equal(jobRisk.requiresApproval, true);

  const bulkWa = classifyActionRisk('whatsapp_rag_respond', { isBulkBroadcast: true }, config);
  assert.equal(bulkWa.requiresApproval, true);

  const singleWa = classifyActionRisk('whatsapp_rag_respond', { isBulkBroadcast: false }, config);
  assert.equal(singleWa.requiresApproval, false);
});

test('AES-256-GCM vault encryption round-trips cleanly and masks secrets', () => {
  const secret = 'EAAGm0PX4ZCpsBAKx9123456789';
  const encrypted = encryptVaultSecret(secret);
  assert.notEqual(encrypted.encryptedValue, secret);

  const decrypted = decryptVaultSecret(
    encrypted.encryptedValue,
    encrypted.iv,
    encrypted.authTag
  );
  assert.equal(decrypted, secret);
  assert.equal(maskSecretValue(secret), '••••6789');
  assert.equal(maskSecretValue('abc'), '••••••');
});

test('validateExternalHttpUrl blocks loopback, private ranges, and non-http schemes', () => {
  assert.equal(validateExternalHttpUrl('https://youtube.com/watch?v=123').valid, true);
  assert.equal(validateExternalHttpUrl('http://127.0.0.1:8080/hook').valid, false);
  assert.equal(validateExternalHttpUrl('http://localhost:3000').valid, false);
  assert.equal(validateExternalHttpUrl('http://169.254.169.254/latest/meta-data/').valid, false);
  assert.equal(validateExternalHttpUrl('http://192.168.1.10/admin').valid, false);
  assert.equal(validateExternalHttpUrl('javascript:alert(1)').valid, false);
});

test('retrieveRelevantKnowledge ranks matching FAQ documents highest', () => {
  const docs: KnowledgeDoc[] = [
    {
      id: '1',
      title: 'Enterprise Pricing & Retainers',
      category: 'Sales',
      content: 'Monthly automation retainers start at $1,500/month with 48-hour onboarding.',
      uploadedAt: '2026-12-01T10:00:00Z',
    },
    {
      id: '2',
      title: 'Refund & Cancellation Policy',
      category: 'Support',
      content: 'Cancel anytime before the next billing cycle with zero penalty.',
      uploadedAt: '2026-12-01T10:00:00Z',
    },
  ];

  const matches = retrieveRelevantKnowledge('How much is your monthly pricing retainer?', docs, 1);
  assert.equal(matches[0].doc.id, '1');
  assert.ok(matches[0].score >= 3);
});
