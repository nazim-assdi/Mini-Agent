import crypto from 'node:crypto';
import type { GuardrailConfig, KnowledgeDoc, RiskLevel } from '../src/types/omniagent.ts';

export interface AdGuardrailResult {
  allowed: boolean;
  projectedDailyTotal: number;
  maxDailyCap: number;
  reason: string;
}

export function evaluateAdSpendGuardrail(
  requestedDailyBudget: number,
  currentDailySpend: number,
  maxDailyCap: number
): AdGuardrailResult {
  const safeRequested = Number.isFinite(requestedDailyBudget) ? Math.max(0, requestedDailyBudget) : 0;
  const safeCurrent = Number.isFinite(currentDailySpend) ? Math.max(0, currentDailySpend) : 0;
  const safeCap = Number.isFinite(maxDailyCap) ? Math.max(0, maxDailyCap) : 0;
  const projectedDailyTotal = Number((safeCurrent + safeRequested).toFixed(2));

  if (safeRequested <= 0) {
    return {
      allowed: false,
      projectedDailyTotal,
      maxDailyCap: safeCap,
      reason: 'Daily budget must be greater than $0.00.',
    };
  }

  if (projectedDailyTotal > safeCap) {
    return {
      allowed: false,
      projectedDailyTotal,
      maxDailyCap: safeCap,
      reason: `Projected daily spend ($${projectedDailyTotal.toFixed(2)}) exceeds the Max Spend Safety Guardrail ($${safeCap.toFixed(2)}/day).`,
    };
  }

  return {
    allowed: true,
    projectedDailyTotal,
    maxDailyCap: safeCap,
    reason: `Within daily ad spend cap ($${projectedDailyTotal.toFixed(2)} / $${safeCap.toFixed(2)}).`,
  };
}

export interface ActionRiskAssessment {
  requiresApproval: boolean;
  riskLevel: RiskLevel;
  reason: string;
}

export function classifyActionRisk(
  toolName: string,
  args: Record<string, unknown>,
  config: GuardrailConfig
): ActionRiskAssessment {
  if (toolName === 'facebook_manage_page_or_ad') {
    const mode = String(args.mode || 'page_post');
    if (mode === 'ad_campaign') {
      return {
        requiresApproval: config.requireHitlAds,
        riskLevel: 'high',
        reason: 'Launching a paid Meta Ads campaign commits financial spend and requires human approval.',
      };
    }
    return {
      requiresApproval: false,
      riskLevel: 'low',
      reason: 'Organic Facebook Page post/reply executes immediately.',
    };
  }

  if (toolName === 'linkedin_post_or_apply') {
    const mode = String(args.mode || 'post');
    if (mode === 'job_apply') {
      return {
        requiresApproval: config.requireHitlJobs,
        riskLevel: 'high',
        reason: 'Autonomous LinkedIn Easy Apply submissions represent external career applications.',
      };
    }
    return {
      requiresApproval: false,
      riskLevel: 'medium',
      reason: 'LinkedIn content publishing is queued for execution.',
    };
  }

  if (toolName === 'whatsapp_rag_respond') {
    const isBulk = Boolean(args.isBulkBroadcast);
    if (isBulk) {
      return {
        requiresApproval: config.requireHitlBulkMessaging,
        riskLevel: 'high',
        reason: 'Bulk WhatsApp Business messaging requires approval to prevent spam/compliance violations.',
      };
    }
    return {
      requiresApproval: false,
      riskLevel: 'low',
      reason: 'Single 1-to-1 WhatsApp RAG reply is safe to auto-send.',
    };
  }

  if (toolName === 'youtube_publish_video') {
    const visibility = String(args.visibility || 'Unlisted');
    if (visibility === 'Public') {
      return {
        requiresApproval: false,
        riskLevel: 'medium',
        reason: 'YouTube upload metadata generated and scheduled for publish.',
      };
    }
    return {
      requiresApproval: false,
      riskLevel: 'low',
      reason: 'YouTube upload configured as Unlisted/Scheduled.',
    };
  }

  return {
    requiresApproval: false,
    riskLevel: 'low',
    reason: 'Standard orchestration action.',
  };
}

export function maskSecretValue(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 6) {
    return '••••••';
  }
  return `••••${trimmed.slice(-4)}`;
}

// Ephemeral fallback key kept strictly in server memory when VAULT_MASTER_KEY is unset.
const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32);

function getMasterKeyBuffer(): Buffer {
  const configured = process.env.VAULT_MASTER_KEY?.trim();
  if (!configured) {
    return EPHEMERAL_FALLBACK_KEY;
  }
  return crypto.createHash('sha256').update(configured).digest();
}

export function encryptVaultSecret(plaintext: string): {
  encryptedValue: string;
  iv: string;
  authTag: string;
} {
  const key = getMasterKeyBuffer();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    encryptedValue: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
  };
}

export function decryptVaultSecret(
  encryptedValue: string,
  iv: string,
  authTag: string
): string | null {
  try {
    const key = getMasterKeyBuffer();
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(iv, 'base64')
    );
    decipher.setAuthTag(Buffer.from(authTag, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(encryptedValue, 'base64')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }

  // IPv4 private / link-local / loopback checks
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 127) return true; // 127.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 metadata
    if (a === 0) return true;
  }

  return false;
}

export function validateExternalHttpUrl(
  rawUrl: string
): { valid: boolean; normalizedUrl?: string; error?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: 'URL cannot be empty.' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, error: 'Only http and https URLs are allowed.' };
    }
    if (isPrivateOrLoopbackHost(parsed.hostname)) {
      return { valid: false, error: 'Private, loopback, or metadata hosts are blocked.' };
    }
    return { valid: true, normalizedUrl: parsed.toString() };
  } catch {
    return { valid: false, error: 'Invalid URL format.' };
  }
}

export interface RagMatch {
  doc: KnowledgeDoc;
  score: number;
}

export function retrieveRelevantKnowledge(
  query: string,
  docs: KnowledgeDoc[],
  topK = 2
): RagMatch[] {
  const tokens = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 2);

  if (tokens.length === 0 || docs.length === 0) {
    return docs.slice(0, topK).map((doc) => ({ doc, score: 0 }));
  }

  const scored = docs.map((doc) => {
    const haystack = `${doc.title} ${doc.category} ${doc.content}`.toLowerCase();
    let score = 0;
    for (const token of tokens) {
      if (haystack.includes(token)) {
        score += doc.title.toLowerCase().includes(token) ? 3 : 1;
      }
    }
    return { doc, score };
  });

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}
