import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  appendAuditLog,
  db,
  deleteWorkflowGraph,
  getAllWorkflowGraphs,
  getDashboardSnapshot,
  getDecryptedVaultSecret,
  getAiGatewayModelPriority,
  getGuardrailConfig,
  getWorkflowGraphById,
  getWorkflowVersionHistory,
  getWorkflowVersionSnapshot,
  saveVaultField,
  saveAiGatewayModelPriority,
  saveWorkflowGraph,
  updateGuardrailConfig,
  VAULT_SCHEMA,
} from './server/db.ts';
import {
  generateN8nWorkflowFromPrompt,
  generateRagAnswerWithGemini,
  planCommandWithGemini,
  transcribeAudioWithGemini,
} from './server/gemini.ts';
import { getOpenRouterModelCatalog, hasOpenRouterApiKey, openRouterChat } from './server/aiGateway.ts';
import { evaluateAdSpendGuardrail } from './server/guardrails.ts';
import {
  executePlannedTools,
  executeSingleWorkflowNode,
  executeWorkflowGraphRun,
  resolveApprovalAction,
  sendTelegramMessage,
} from './server/integrations.ts';
import { fromN8nWorkflowJson, matchesCronExpression } from './server/workflowEngine.ts';
import type { KnowledgeDoc, PlatformId, WorkflowGraph } from './src/types/omniagent.ts';

const PORT = 3000;
const app = express();

app.use(express.json({ limit: '15mb' }));

// Basic per-IP throttles prevent an exposed workspace from being used as an unrestricted AI proxy.
function createAiRateLimiter(maxRequests: number, windowMs: number) {
  const requests = new Map<string, { count: number; resetAt: number }>();
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const now = Date.now();
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const bucket = requests.get(key);
    if (!bucket || bucket.resetAt <= now) {
      requests.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (bucket.count >= maxRequests) {
      const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      res.status(429).json({ error: `AI request limit reached. Try again in ${retryAfter} seconds.` });
      return;
    }
    bucket.count += 1;
    if (requests.size > 5000) {
      for (const [ip, value] of requests) {
        if (value.resetAt <= now) requests.delete(ip);
      }
    }
    next();
  };
}

app.use(['/api/ai/chat', '/api/ai/test'], createAiRateLimiter(20, 60_000));
app.use('/api/transcribe', createAiRateLimiter(6, 60_000));

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});


// Unified AI gateway: one OpenRouter API key, live model catalogue and ordered model failover.
app.get('/api/ai/status', (_req, res) => {
  try {
    const keyField = getDashboardSnapshot().vaultFields.find(
      (field) => field.platform === 'openrouter' && field.fieldKey === 'api_key'
    );
    res.json({
      configured: hasOpenRouterApiKey(),
      keyPreview: keyField?.maskedPreview ?? '',
      modelPriority: getAiGatewayModelPriority(),
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to read AI gateway status.' });
  }
});

app.get('/api/ai/models', async (_req, res) => {
  try {
    const models = await getOpenRouterModelCatalog(true);
    res.json({ models, modelPriority: getAiGatewayModelPriority() });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Could not load OpenRouter models.' });
  }
});

app.put('/api/ai/routing', async (req, res) => {
  try {
    const raw = Array.isArray(req.body?.models) ? req.body.models : [];
    const catalog = await getOpenRouterModelCatalog();
    const allowed = new Set(catalog.map((model) => model.id));
    const selected = raw.filter((id: unknown): id is string => typeof id === 'string' && allowed.has(id));
    if (selected.length === 0) {
      res.status(400).json({ error: 'Choose at least one model from the available catalogue.' });
      return;
    }
    const saved = saveAiGatewayModelPriority(selected);
    appendAuditLog('info', 'openrouter', 'AI fallback priority updated', `${saved.length} model(s) in ordered fallback chain.`);
    res.json({ modelPriority: saved });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not save AI routing preferences.' });
  }
});

app.post('/api/ai/test', async (_req, res) => {
  try {
    const result = await openRouterChat(
      [{ role: 'user', content: 'Reply with exactly: Mini Agent AI gateway connection successful.' }],
      undefined,
      { temperature: 0, maxTokens: 48 }
    );
    appendAuditLog(
      'info',
      'openrouter',
      'AI gateway live connection test passed',
      `Connected via ${result.model}${result.provider ? ` · ${result.provider}` : ''}`
    );
    res.json({ ok: true, model: result.model, provider: result.provider, usage: result.usage, reply: result.content });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI gateway test failed.';
    appendAuditLog('error', 'openrouter', 'AI gateway connection test failed', message.slice(0, 240));
    res.status(502).json({ error: message });
  }
});

app.post('/api/ai/chat', async (req, res) => {
  try {
    const prompt = String(req.body?.message ?? '').trim();
    if (!prompt) {
      res.status(400).json({ error: 'Enter a prompt before running the AI request.' });
      return;
    }
    if (prompt.length > 30000) {
      res.status(413).json({ error: 'Prompt is too long. Keep it under 30,000 characters.' });
      return;
    }
    const requestedModels = Array.isArray(req.body?.models)
      ? req.body.models.filter((id: unknown): id is string => typeof id === 'string').slice(0, 20)
      : undefined;
    const systemPrompt = String(req.body?.systemPrompt ?? '').trim().slice(0, 6000);
    const temperature = Math.min(1.5, Math.max(0, Number(req.body?.temperature ?? 0.25)));
    const maxTokens = Math.min(4096, Math.max(128, Math.round(Number(req.body?.maxTokens ?? 1400))));
    const messages: Array<{ role: 'system' | 'user'; content: string }> = [];
    if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
    messages.push({ role: 'user', content: prompt });

    const result = await openRouterChat(messages, requestedModels, { temperature, maxTokens });
    const firstRequested = requestedModels?.[0] || getAiGatewayModelPriority()[0];
    const fallbackUsed = Boolean(firstRequested && result.model !== firstRequested);
    appendAuditLog(
      'info',
      'openrouter',
      fallbackUsed ? 'AI model fallback completed' : 'AI request completed',
      `Served by ${result.model}${result.provider ? ` · ${result.provider}` : ''}`
    );
    res.json({ ...result, fallbackUsed });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI request failed.';
    appendAuditLog('error', 'openrouter', 'AI request failed', message.slice(0, 240));
    res.status(502).json({ error: message });
  }
});

app.get('/api/dashboard', (_req, res) => {
  try {
    res.json(getDashboardSnapshot());
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to load dashboard state.',
    });
  }
});

app.post('/api/command', async (req, res) => {
  try {
    const instruction = String(req.body?.instruction ?? '').trim();
    const source = (['dashboard', 'voice', 'telegram', 'cron'].includes(
      String(req.body?.source)
    )
      ? String(req.body?.source)
      : 'dashboard') as 'dashboard' | 'voice' | 'telegram' | 'cron';

    if (!instruction) {
      res.status(400).json({ error: 'Command instruction is required.' });
      return;
    }

    const guardrails = getGuardrailConfig();
    const contextSummary = `Max Daily Ad Spend Guardrail: $${guardrails.maxDailyAdSpend}/day. HITL Required -> Ads: ${guardrails.requireHitlAds}, Jobs: ${guardrails.requireHitlJobs}, Bulk Messaging: ${guardrails.requireHitlBulkMessaging}. Max Jobs Per Run: ${guardrails.maxJobsPerRun}.`;

    const planned = await planCommandWithGemini(instruction, contextSummary);
    const task = await executePlannedTools(
      instruction,
      source,
      planned.toolCalls,
      planned.modelReply
    );

    res.json({
      task,
      snapshot: getDashboardSnapshot(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Orchestration failed.';
    appendAuditLog('error', 'orchestrator', 'Command orchestration failed', message);
    res.status(500).json({ error: message });
  }
});

app.post('/api/transcribe', async (req, res) => {
  try {
    const base64Audio = String(req.body?.audioBase64 ?? '').trim();
    const mimeType = String(req.body?.mimeType ?? 'audio/webm').trim();
    if (!base64Audio) {
      res.status(400).json({ error: 'Audio payload is required.' });
      return;
    }
    const transcript = await transcribeAudioWithGemini(base64Audio, mimeType);
    res.json({ transcript });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Audio transcription failed.';
    res.status(500).json({ error: message });
  }
});

app.post('/api/approvals/:id/resolve', async (req, res) => {
  try {
    const decision = String(req.body?.decision ?? '');
    if (decision !== 'approved' && decision !== 'rejected') {
      res.status(400).json({ error: 'Decision must be "approved" or "rejected".' });
      return;
    }
    const resolved = await resolveApprovalAction(req.params.id, decision);
    res.json({ approval: resolved, snapshot: getDashboardSnapshot() });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to resolve approval.';
    res.status(400).json({ error: message });
  }
});

app.patch('/api/jobs/:id', (req, res) => {
  try {
    const status = String(req.body?.status ?? '').trim();
    const allowed = ['Applied', 'Interview', 'Queued', 'Awaiting Approval', 'Skipped'];
    if (!allowed.includes(status)) {
      res.status(400).json({ error: 'Invalid job status.' });
      return;
    }
    db.prepare('UPDATE job_applications SET status = ? WHERE id = ?').run(
      status,
      req.params.id
    );
    appendAuditLog('info', 'linkedin', 'Job tracker updated', `${req.params.id} -> ${status}`);
    res.json({ snapshot: getDashboardSnapshot() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Update failed.' });
  }
});

app.post('/api/campaigns', async (req, res) => {
  try {
    const name = String(req.body?.name ?? '').trim();
    const objective = String(req.body?.objective ?? 'Traffic');
    const dailyBudget = Number(req.body?.dailyBudget ?? 0);
    const targetAudience = String(req.body?.targetAudience ?? '').trim();

    if (!name || !targetAudience || !Number.isFinite(dailyBudget) || dailyBudget <= 0) {
      res.status(400).json({ error: 'Campaign name, target audience, and positive daily budget are required.' });
      return;
    }

    const activeRow = db
      .prepare("SELECT COALESCE(SUM(daily_budget), 0) as total FROM ad_campaigns WHERE status = 'Active'")
      .get() as { total: number };
    const guardrails = getGuardrailConfig();
    const check = evaluateAdSpendGuardrail(dailyBudget, Number(activeRow.total || 0), guardrails.maxDailyAdSpend);

    if (!check.allowed) {
      appendAuditLog('error', 'guardrail', 'Campaign creation blocked', check.reason);
      res.status(422).json({ error: check.reason });
      return;
    }

    const id = `cmp_${Date.now().toString(36)}`;
    const now = new Date().toISOString();
    const status = guardrails.requireHitlAds ? 'Awaiting Approval' : 'Active';
    db.prepare(`
      INSERT INTO ad_campaigns (id, name, objective, daily_budget, spent_today, target_audience, status, meta_campaign_id, created_at)
      VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)
    `).run(id, name, objective, dailyBudget, targetAudience, status, `pending_${id}`, now);

    if (guardrails.requireHitlAds) {
      const aprId = `apr_${Date.now().toString(36)}`;
      const taskId = `tsk_${Date.now().toString(36)}`;
      db.prepare(`
        INSERT INTO tasks (id, instruction, source, status, summary, steps_json, created_at, updated_at)
        VALUES (?, ?, 'dashboard', 'Awaiting Approval', ?, ?, ?, ?)
      `).run(
        taskId,
        `Create Meta ${objective} campaign "${name}" at $${dailyBudget}/day`,
        'Staged in HITL Approval Queue.',
        JSON.stringify([
          {
            id: `stp_${Date.now()}`,
            platform: 'facebook',
            title: `Stage Meta ${objective} Campaign`,
            detail: `${name} ($${dailyBudget}/day) · ${check.reason}`,
            status: 'awaiting_approval',
            timestamp: now,
          },
        ]),
        now,
        now
      );

      db.prepare(`
        INSERT INTO approval_queue (id, task_id, platform, action_type, risk_level, summary, reason, payload_json, status, telegram_notified, created_at, resolved_at)
        VALUES (?, ?, 'facebook', ?, 'high', ?, ?, ?, 'pending', 0, ?, NULL)
      `).run(
        aprId,
        taskId,
        `Launch Meta ${objective} Campaign`,
        `Activate "${name}" at $${dailyBudget.toFixed(2)}/day (${targetAudience})`,
        'Paid Meta Ads launch commits daily financial budget and requires explicit approval.',
        JSON.stringify({ campaignId: id, campaignName: name, objective, dailyBudget, targetAudience }),
        now
      );
    }

    appendAuditLog('info', 'facebook', 'Ad campaign created', `${name} ($${dailyBudget}/day) -> ${status}`);
    res.json({ snapshot: getDashboardSnapshot() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create campaign.' });
  }
});

app.post('/api/campaigns/:id/toggle', (req, res) => {
  try {
    const row = db.prepare('SELECT * FROM ad_campaigns WHERE id = ?').get(req.params.id) as
      | { id: string; status: string; daily_budget: number; name: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Campaign not found.' });
      return;
    }
    if (row.status === 'Awaiting Approval' || row.status === 'Guardrail Blocked') {
      res.status(400).json({ error: `Cannot toggle campaign while status is ${row.status}.` });
      return;
    }

    const nextStatus = row.status === 'Active' ? 'Paused' : 'Active';
    if (nextStatus === 'Active') {
      const activeRow = db
        .prepare("SELECT COALESCE(SUM(daily_budget), 0) as total FROM ad_campaigns WHERE status = 'Active'")
        .get() as { total: number };
      const guardrails = getGuardrailConfig();
      const check = evaluateAdSpendGuardrail(row.daily_budget, Number(activeRow.total || 0), guardrails.maxDailyAdSpend);
      if (!check.allowed) {
        res.status(422).json({ error: check.reason });
        return;
      }
    }

    db.prepare('UPDATE ad_campaigns SET status = ? WHERE id = ?').run(nextStatus, row.id);
    appendAuditLog('info', 'facebook', `Campaign ${nextStatus}`, row.name);
    res.json({ snapshot: getDashboardSnapshot() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Toggle failed.' });
  }
});

app.post('/api/knowledge', (req, res) => {
  try {
    const title = String(req.body?.title ?? '').trim();
    const category = String(req.body?.category ?? 'FAQ').trim();
    const content = String(req.body?.content ?? '').trim();
    if (!title || !content) {
      res.status(400).json({ error: 'Title and content are required.' });
      return;
    }
    const id = `doc_${Date.now().toString(36)}`;
    db.prepare(`
      INSERT INTO knowledge_docs (id, title, category, content, uploaded_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, title, category, content, new Date().toISOString());
    appendAuditLog('info', 'whatsapp', 'Knowledge doc indexed', title);
    res.json({ snapshot: getDashboardSnapshot() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save document.' });
  }
});

app.post('/api/whatsapp/simulate', async (req, res) => {
  try {
    const contactName = String(req.body?.contactName ?? 'Prospect').trim();
    const phoneNumber = String(req.body?.phoneNumber ?? '+1 (555) 014-8890').trim();
    const message = String(req.body?.message ?? '').trim();
    if (!message) {
      res.status(400).json({ error: 'Incoming message text is required.' });
      return;
    }

    const docRows = db.prepare('SELECT * FROM knowledge_docs').all() as Array<{
      id: string;
      title: string;
      category: string;
      content: string;
      uploaded_at: string;
    }>;
    const docs: KnowledgeDoc[] = docRows.map((d) => ({
      id: d.id,
      title: d.title,
      category: d.category,
      content: d.content,
      uploadedAt: d.uploaded_at,
    }));

    const rag = await generateRagAnswerWithGemini(message, docs);
    const now = new Date().toISOString();
    const threadId = `wa_${Date.now().toString(36)}`;
    const messages = [
      { sender: 'client', text: message, timestamp: now },
      { sender: 'agent', text: rag.reply, timestamp: now, ragSource: rag.matchedDocTitle },
    ];

    db.prepare(`
      INSERT INTO whatsapp_threads (id, contact_name, phone_number, intent, lead_status, messages_json, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(threadId, contactName, phoneNumber, message.slice(0, 60), rag.leadStatus, JSON.stringify(messages), now);

    appendAuditLog('info', 'whatsapp', 'WhatsApp RAG reply generated', `${contactName} (${rag.leadStatus})`);
    res.json({ reply: rag.reply, matchedDocTitle: rag.matchedDocTitle, snapshot: getDashboardSnapshot() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'WhatsApp RAG failed.' });
  }
});

app.post('/api/workflows', (req, res) => {
  try {
    const name = String(req.body?.name ?? '').trim();
    const cronExpr = String(req.body?.cronExpr ?? '').trim();
    const platform = String(req.body?.platform ?? 'multi').trim();
    const commandTemplate = String(req.body?.commandTemplate ?? '').trim();
    if (!name || !cronExpr || !commandTemplate) {
      res.status(400).json({ error: 'Workflow name, cron expression, and command template are required.' });
      return;
    }
    const id = `wf_${Date.now().toString(36)}`;
    db.prepare(`
      INSERT INTO scheduled_workflows (id, name, cron_expr, platform, command_template, enabled, last_run_at, next_run_at)
      VALUES (?, ?, ?, ?, ?, 1, NULL, 'Next scheduled cron tick')
    `).run(id, name, cronExpr, platform, commandTemplate);
    appendAuditLog('info', 'orchestrator', 'Scheduled workflow added', `${name} (${cronExpr})`);
    res.json({ snapshot: getDashboardSnapshot() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create workflow.' });
  }
});

app.post('/api/workflows/:id/toggle', (req, res) => {
  try {
    const row = db.prepare('SELECT id, enabled, name FROM scheduled_workflows WHERE id = ?').get(req.params.id) as
      | { id: string; enabled: number; name: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Workflow not found.' });
      return;
    }
    const next = row.enabled ? 0 : 1;
    db.prepare('UPDATE scheduled_workflows SET enabled = ? WHERE id = ?').run(next, row.id);
    appendAuditLog('info', 'orchestrator', `Workflow ${next ? 'enabled' : 'paused'}`, row.name);
    res.json({ snapshot: getDashboardSnapshot() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Toggle failed.' });
  }
});

app.post('/api/vault', (req, res) => {
  try {
    const platform = String(req.body?.platform ?? '') as PlatformId;
    const fields = req.body?.fields as Record<string, string> | undefined;
    if (!platform || !fields || typeof fields !== 'object') {
      res.status(400).json({ error: 'Platform and fields payload are required.' });
      return;
    }

    let updatedCount = 0;
    for (const [fieldKey, val] of Object.entries(fields)) {
      const exists = VAULT_SCHEMA.some((s) => s.platform === platform && s.fieldKey === fieldKey);
      if (exists && typeof val === 'string') {
        saveVaultField(platform, fieldKey, val);
        updatedCount += 1;
      }
    }

    appendAuditLog('info', platform, 'Credentials Vault updated', `Updated ${updatedCount} encrypted field(s) for ${platform}`);
    res.json({ snapshot: getDashboardSnapshot() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save vault credentials.' });
  }
});

app.post('/api/vault/telegram-test', async (_req, res) => {
  try {
    const result = await sendTelegramMessage('OmniAgent AI: Test connectivity ping from Credentials Vault.');
    appendAuditLog(result.sent ? 'info' : 'warn', 'telegram', 'Telegram connection test', result.detail);
    res.json({ ...result, snapshot: getDashboardSnapshot() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Telegram test failed.' });
  }
});

app.post('/api/guardrails', (req, res) => {
  try {
    const maxDailyAdSpend = Number(req.body?.maxDailyAdSpend ?? 50);
    const maxJobsPerRun = Number(req.body?.maxJobsPerRun ?? 5);
    if (!Number.isFinite(maxDailyAdSpend) || maxDailyAdSpend <= 0) {
      res.status(400).json({ error: 'Max daily ad spend must be positive.' });
      return;
    }
    const updated = updateGuardrailConfig({
      maxDailyAdSpend,
      requireHitlAds: Boolean(req.body?.requireHitlAds),
      requireHitlJobs: Boolean(req.body?.requireHitlJobs),
      requireHitlBulkMessaging: Boolean(req.body?.requireHitlBulkMessaging),
      maxJobsPerRun: Math.min(Math.max(1, Math.round(maxJobsPerRun)), 25),
    });
    appendAuditLog('info', 'guardrail', 'Safety guardrails updated', `Max Ad Spend: $${updated.maxDailyAdSpend}/day`);
    res.json({ guardrails: updated, snapshot: getDashboardSnapshot() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update guardrails.' });
  }
});

// Telegram Bot Webhook (supports text commands + inline Approve/Reject callback queries)
app.post('/api/webhooks/telegram', async (req, res) => {
  try {
    const update = req.body as {
      message?: { text?: string; chat?: { id?: number | string } };
      callback_query?: { data?: string };
    };

    if (update.callback_query?.data) {
      const [action, approvalId] = update.callback_query.data.split(':');
      if ((action === 'approve' || action === 'reject') && approvalId) {
        const decision = action === 'approve' ? 'approved' : 'rejected';
        await resolveApprovalAction(approvalId, decision);
      }
      res.json({ ok: true });
      return;
    }

    const text = update.message?.text?.trim();
    if (text) {
      const guardrails = getGuardrailConfig();
      const planned = await planCommandWithGemini(
        text,
        `Source: Telegram Bot. Max Ad Spend: $${guardrails.maxDailyAdSpend}/day.`
      );
      const task = await executePlannedTools(text, 'telegram', planned.toolCalls, planned.modelReply);
      await sendTelegramMessage(`<b>OmniAgent Task ${task.id}</b>\nStatus: ${task.status}\n${task.summary}`);
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Webhook error.' });
  }
});

// WhatsApp Cloud API Webhook Verification & Inbound Event
app.get('/api/webhooks/whatsapp', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  const expectedToken = getDecryptedVaultSecret('whatsapp', 'verify_token');
  if (mode === 'subscribe' && expectedToken && token === expectedToken) {
    res.status(200).send(String(challenge ?? ''));
    return;
  }
  res.sendStatus(403);
});

app.post('/api/webhooks/whatsapp', async (req, res) => {
  try {
    const entry = req.body?.entry?.[0]?.changes?.[0]?.value;
    const msg = entry?.messages?.[0];
    const text = msg?.text?.body;
    const from = msg?.from || 'WhatsApp Contact';
    if (text) {
      const docRows = db.prepare('SELECT * FROM knowledge_docs').all() as Array<{
        id: string;
        title: string;
        category: string;
        content: string;
        uploaded_at: string;
      }>;
      const docs: KnowledgeDoc[] = docRows.map((d) => ({
        id: d.id,
        title: d.title,
        category: d.category,
        content: d.content,
        uploadedAt: d.uploaded_at,
      }));
      const rag = await generateRagAnswerWithGemini(text, docs);
      appendAuditLog('info', 'whatsapp', 'Webhook auto-reply prepared', `${from}: ${rag.reply.slice(0, 80)}`);
    }
    res.json({ status: 'received' });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Webhook error.' });
  }
});

// n8n AI Visual Workflow Graph Endpoints
app.post('/api/workflow-graphs/generate', async (req, res) => {
  try {
    const prompt = String(req.body?.prompt ?? '').trim();
    if (!prompt) {
      res.status(400).json({ error: 'Workflow prompt is required.' });
      return;
    }
    const generated = await generateN8nWorkflowFromPrompt(prompt);
    const saved = saveWorkflowGraph(generated);
    appendAuditLog('info', 'orchestrator', 'AI generated n8n workflow', `${saved.name} (${saved.nodes.length} nodes)`);
    res.json({ workflowGraph: saved, snapshot: getDashboardSnapshot() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Workflow generation failed.' });
  }
});

app.post('/api/workflow-graphs', (req, res) => {
  try {
    const body = req.body as Partial<WorkflowGraph>;
    const id = body.id?.trim() || `wfg_${Date.now().toString(36)}`;
    const graph: WorkflowGraph = {
      id,
      name: String(body.name || 'Untitled Workflow').trim(),
      description: String(body.description || 'Custom multi-platform automation workflow').trim(),
      active: body.active !== undefined ? Boolean(body.active) : true,
      nodes: Array.isArray(body.nodes) ? body.nodes : [],
      edges: Array.isArray(body.edges) ? body.edges : [],
      lastExecution: body.lastExecution ?? null,
      updatedAt: new Date().toISOString(),
    };
    const saved = saveWorkflowGraph(graph);
    res.json({ workflowGraph: saved, snapshot: getDashboardSnapshot() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save workflow.' });
  }
});

app.put('/api/workflow-graphs/:id', (req, res) => {
  try {
    const existing = getWorkflowGraphById(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Workflow graph not found.' });
      return;
    }
    const body = req.body as Partial<WorkflowGraph>;
    const updated: WorkflowGraph = {
      ...existing,
      name: body.name !== undefined ? String(body.name).trim() : existing.name,
      description: body.description !== undefined ? String(body.description).trim() : existing.description,
      active: body.active !== undefined ? Boolean(body.active) : existing.active,
      nodes: Array.isArray(body.nodes) ? body.nodes : existing.nodes,
      edges: Array.isArray(body.edges) ? body.edges : existing.edges,
      updatedAt: new Date().toISOString(),
    };
    const saved = saveWorkflowGraph(updated);
    res.json({ workflowGraph: saved, snapshot: getDashboardSnapshot() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update workflow.' });
  }
});

app.delete('/api/workflow-graphs/:id', (req, res) => {
  try {
    deleteWorkflowGraph(req.params.id);
    res.json({ snapshot: getDashboardSnapshot() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Delete failed.' });
  }
});

app.get('/api/workflow-graphs/:id/versions', (req, res) => {
  try {
    if (!getWorkflowGraphById(req.params.id)) {
      res.status(404).json({ error: 'Workflow graph not found.' });
      return;
    }
    res.json({ versions: getWorkflowVersionHistory(req.params.id) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Could not load workflow versions.' });
  }
});

app.post('/api/workflow-graphs/:id/versions/:version/restore', (req, res) => {
  try {
    const current = getWorkflowGraphById(req.params.id);
    if (!current) {
      res.status(404).json({ error: 'Workflow graph not found.' });
      return;
    }
    const version = Number(req.params.version);
    if (!Number.isInteger(version) || version < 1) {
      res.status(400).json({ error: 'A valid workflow version number is required.' });
      return;
    }
    const restored = getWorkflowVersionSnapshot(req.params.id, version);
    if (!restored) {
      res.status(404).json({ error: 'Workflow version not found. It may have been pruned from history.' });
      return;
    }
    const saved = saveWorkflowGraph({
      ...current,
      ...restored,
      lastExecution: current.lastExecution,
      updatedAt: new Date().toISOString(),
    });
    appendAuditLog('info', 'orchestrator', 'Workflow version restored', `${saved.name} · restored version ${version}`);
    res.json({ workflowGraph: saved, snapshot: getDashboardSnapshot(), restoredVersion: version });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Workflow restore failed.' });
  }
});

app.post('/api/workflow-graphs/import', (req, res) => {
  try {
    const rawJson = req.body?.workflowJson;
    const parsed = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
    const imported = fromN8nWorkflowJson(parsed);
    const saved = saveWorkflowGraph(imported);
    appendAuditLog('info', 'orchestrator', 'Imported n8n JSON workflow', `${saved.name} (${saved.nodes.length} nodes)`);
    res.json({ workflowGraph: saved, snapshot: getDashboardSnapshot() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid n8n workflow JSON.' });
  }
});

app.post('/api/workflow-graphs/:id/duplicate', (req, res) => {
  try {
    const existing = getWorkflowGraphById(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Workflow graph not found.' });
      return;
    }
    const copy: WorkflowGraph = {
      ...existing,
      id: `wfg_${Date.now().toString(36)}`,
      name: `${existing.name} (Copy)`,
      lastExecution: null,
      updatedAt: new Date().toISOString(),
    };
    const saved = saveWorkflowGraph(copy);
    res.json({ workflowGraph: saved, snapshot: getDashboardSnapshot() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Duplicate failed.' });
  }
});

app.post('/api/workflow-graphs/:id/execute', async (req, res) => {
  try {
    const graph = getWorkflowGraphById(req.params.id);
    if (!graph) {
      res.status(404).json({ error: 'Workflow graph not found.' });
      return;
    }
    const triggerPayload =
      req.body?.triggerInput && typeof req.body.triggerInput === 'object'
        ? (req.body.triggerInput as Record<string, unknown>)
        : {};
    const triggerSource =
      req.body?.triggerSource === 'webhook' || req.body?.triggerSource === 'schedule'
        ? req.body.triggerSource
        : 'manual';
    const executed = await executeWorkflowGraphRun(graph, triggerPayload, triggerSource);
    res.json({ workflowGraph: executed, snapshot: getDashboardSnapshot() });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Workflow execution failed.';
    res.status(500).json({ error: msg, snapshot: getDashboardSnapshot() });
  }
});

app.post('/api/workflow-graphs/:id/execute-node/:nodeId', async (req, res) => {
  try {
    const graph = getWorkflowGraphById(req.params.id);
    if (!graph) {
      res.status(404).json({ error: 'Workflow graph not found.' });
      return;
    }
    const triggerPayload =
      req.body?.triggerInput && typeof req.body.triggerInput === 'object'
        ? (req.body.triggerInput as Record<string, unknown>)
        : {};
    const executed = await executeSingleWorkflowNode(graph, req.params.nodeId, triggerPayload);
    res.json({ workflowGraph: executed, snapshot: getDashboardSnapshot() });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Node execution failed.';
    res.status(500).json({ error: msg, snapshot: getDashboardSnapshot() });
  }
});

// Replay a failed node against its captured production input, while reusing successful upstream outputs.
app.post('/api/workflow-executions/:runId/debug-replay', async (req, res) => {
  try {
    const nodeId = String(req.body?.nodeId ?? '').trim();
    if (!nodeId) {
      res.status(400).json({ error: 'A failed node ID is required for debug replay.' });
      return;
    }
    const row = db.prepare('SELECT workflow_id, node_results_json FROM workflow_executions WHERE id = ?')
      .get(req.params.runId) as { workflow_id: string; node_results_json: string } | undefined;
    if (!row) {
      res.status(404).json({ error: 'Execution record not found.' });
      return;
    }
    const previousResults = JSON.parse(row.node_results_json) as Record<string, import('./src/types/omniagent.ts').NodeExecutionOutput>;
    const failedNode = previousResults[nodeId];
    if (!failedNode || failedNode.status !== 'error') {
      res.status(400).json({ error: 'Only a node that failed in this execution can be debug-replayed.' });
      return;
    }
    const graph = getWorkflowGraphById(row.workflow_id);
    if (!graph) {
      res.status(404).json({ error: 'The workflow for this execution no longer exists.' });
      return;
    }
    const replayed = await executeWorkflowGraphRun(
      graph,
      failedNode.input ?? {},
      'manual',
      { targetNodeId: nodeId, seedResults: previousResults }
    );
    appendAuditLog('info', 'orchestrator', 'Execution debug replay requested', `${graph.name} · ${nodeId} · source run ${req.params.runId}`);
    res.json({
      workflowGraph: replayed,
      sourceRunId: req.params.runId,
      replayedNodeId: nodeId,
      snapshot: getDashboardSnapshot(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Execution debug replay failed.';
    res.status(500).json({ error: message, snapshot: getDashboardSnapshot() });
  }
});

// Live n8n Webhook Trigger endpoint
app.all('/api/hooks/:hookPath', async (req, res) => {
  try {
    const hookPath = String(req.params.hookPath || '').trim();
    const allGraphs = getAllWorkflowGraphs();
    const matching = allGraphs.filter(
      (g) =>
        g.active &&
        g.nodes.some(
          (n) =>
            n.kind === 'webhook_trigger' &&
            String(n.config.path || '').replace(/^\/+/, '') === hookPath
        )
    );

    if (matching.length === 0) {
      res.status(404).json({
        error: `No active workflow registered for webhook path "${hookPath}".`,
      });
      return;
    }

    const payload: Record<string, unknown> = {
      webhookPath: hookPath,
      method: req.method,
      query: req.query,
      ...(req.body && typeof req.body === 'object' ? req.body : {}),
    };

    const runs = [];
    for (const wf of matching) {
      const result = await executeWorkflowGraphRun(wf, payload, 'webhook');
      runs.push({
        workflowId: result.id,
        workflowName: result.name,
        status: result.lastExecution?.status ?? 'Completed',
        runId: result.lastExecution?.runId,
      });
    }

    res.json({
      triggered: runs.length,
      runs,
      snapshot: getDashboardSnapshot(),
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Webhook trigger failed.' });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`OmniAgent AI server listening on http://localhost:${PORT}`);
  });

  // UTC Cron Trigger scheduler (runs active workflowGraphs with cron_trigger nodes)
  const lastCronMinuteByNode = new Map<string, string>();
  let cronTickBusy = false;
  setInterval(async () => {
    if (cronTickBusy) return;
    cronTickBusy = true;
    try {
      const now = new Date();
      const minuteKey = now.toISOString().slice(0, 16);
      const graphs = getAllWorkflowGraphs().filter((g) => g.active);

      for (const wf of graphs) {
        const cronNodes = wf.nodes.filter((n) => n.kind === 'cron_trigger' && !n.disabled);
        for (const cronNode of cronNodes) {
          const expr = String(cronNode.config.cronExpr || '').trim();
          if (!expr || !matchesCronExpression(expr, now)) continue;
          const dedupeKey = `${wf.id}:${cronNode.id}`;
          if (lastCronMinuteByNode.get(dedupeKey) === minuteKey) continue;
          lastCronMinuteByNode.set(dedupeKey, minuteKey);
          try {
            await executeWorkflowGraphRun(
              wf,
              { cronExpr: expr, scheduledUtcMinute: minuteKey },
              'schedule'
            );
          } catch (cronErr) {
            appendAuditLog(
              'error',
              'orchestrator',
              `Scheduled workflow "${wf.name}" failed`,
              cronErr instanceof Error ? cronErr.message : 'Cron execution error'
            );
          }
        }
      }
    } finally {
      cronTickBusy = false;
    }
  }, 30_000);
}

startServer();
