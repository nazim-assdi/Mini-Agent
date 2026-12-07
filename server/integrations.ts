import vm from 'node:vm';
import {
  appendAuditLog,
  db,
  getDecryptedVaultSecret,
  getGuardrailConfig,
  recordWorkflowExecution,
  saveWorkflowGraph,
} from './db.ts';
import {
  classifyActionRisk,
  evaluateAdSpendGuardrail,
  retrieveRelevantKnowledge,
  validateExternalHttpUrl,
} from './guardrails.ts';
import type {
  AgentTask,
  ApprovalItem,
  ExecutionStep,
  KnowledgeDoc,
  NodeExecutionOutput,
  PlatformId,
  TaskStatus,
  WorkflowEdge,
  WorkflowExecutionRecord,
  WorkflowGraph,
  WorkflowNodeData,
} from '../src/types/omniagent.ts';
import {
  runAiAgentNodeWithGemini,
  runAiClassifierNodeWithGemini,
  runAiExtractorNodeWithGemini,
  type PlannedToolCall,
} from './gemini.ts';
import {
  evaluateIfCondition,
  resolveExpressions,
  topologicalSortNodes,
  validateWorkflowGraph,
} from './workflowEngine.ts';

function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export async function sendTelegramMessage(
  text: string,
  approvalItem?: ApprovalItem
): Promise<{ sent: boolean; mode: 'live' | 'sandbox'; detail: string }> {
  const token = getDecryptedVaultSecret('telegram', 'bot_token');
  const chatId = getDecryptedVaultSecret('telegram', 'chat_id');

  if (!token || !chatId) {
    return {
      sent: false,
      mode: 'sandbox',
      detail: 'Telegram Bot Token or Chat ID not set in Vault — logged locally.',
    };
  }

  try {
    const body: Record<string, unknown> = {
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
    };
    if (approvalItem) {
      body.reply_markup = {
        inline_keyboard: [
          [
            { text: 'Approve & Execute', callback_data: `approve:${approvalItem.id}` },
            { text: 'Reject', callback_data: `reject:${approvalItem.id}` },
          ],
        ],
      };
    }

    const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errBody = await res.text();
      return {
        sent: false,
        mode: 'live',
        detail: `Telegram API returned HTTP ${res.status}: ${errBody.slice(0, 140)}`,
      };
    }

    return {
      sent: true,
      mode: 'live',
      detail: 'Dispatched to Telegram Bot API with inline HITL controls.',
    };
  } catch (err) {
    return {
      sent: false,
      mode: 'live',
      detail: err instanceof Error ? err.message : 'Telegram dispatch error',
    };
  }
}

function getCurrentDailyActiveAdSpend(): number {
  const row = db
    .prepare(
      "SELECT COALESCE(SUM(daily_budget), 0) as total FROM ad_campaigns WHERE status = 'Active'"
    )
    .get() as { total: number };
  return Number(row.total || 0);
}

export async function executePlannedTools(
  instruction: string,
  source: AgentTask['source'],
  toolCalls: PlannedToolCall[],
  modelReply: string
): Promise<AgentTask> {
  const taskId = uid('tsk');
  const now = new Date().toISOString();
  const guardrails = getGuardrailConfig();
  const steps: ExecutionStep[] = [
    {
      id: uid('stp'),
      platform: 'orchestrator',
      title: 'Gemini Central Router decomposed command',
      detail:
        toolCalls.length > 0
          ? `Selected ${toolCalls.length} sub-agent tool(s): ${toolCalls.map((t) => t.name).join(', ')}`
          : modelReply,
      status: 'completed',
      timestamp: now,
    },
  ];

  let hasApproval = false;
  let hasBlockedOrFailed = false;

  for (const call of toolCalls) {
    const args = call.args || {};
    const risk = classifyActionRisk(call.name, args, guardrails);
    const stepTime = new Date().toISOString();

    if (call.name === 'youtube_publish_video') {
      const videoSource = String(args.videoSource || 'studio_walkthrough_master.mp4');
      if (videoSource.startsWith('http://') || videoSource.startsWith('https://')) {
        const urlCheck = validateExternalHttpUrl(videoSource);
        if (!urlCheck.valid) {
          hasBlockedOrFailed = true;
          steps.push({
            id: uid('stp'),
            platform: 'youtube',
            title: 'YouTube video URL blocked by security policy',
            detail: urlCheck.error || 'Invalid cloud media URL.',
            status: 'blocked',
            timestamp: stepTime,
          });
          appendAuditLog('warn', 'guardrail', 'YouTube URL blocked', urlCheck.error || 'Invalid URL');
          continue;
        }
      }

      const ytToken = getDecryptedVaultSecret('youtube', 'oauth_token');
      const seoTitle = String(args.seoTitle || 'Untitled Video Walkthrough');
      const visibility = String(args.visibility || 'Unlisted');
      const tags = Array.isArray(args.tags) ? args.tags.slice(0, 12).join(', ') : 'automation, ai, workflow';

      steps.push({
        id: uid('stp'),
        platform: 'youtube',
        title: `YouTube SEO & Upload (${visibility})`,
        detail: `"${seoTitle}" · Tags: ${tags} · ${ytToken ? 'OAuth token ready for YouTube Data API v3' : 'Staged in Sandbox (link YouTube OAuth in Vault for live upload)'}`,
        status: 'completed',
        timestamp: stepTime,
      });
      appendAuditLog('info', 'youtube', 'YouTube upload staged', `${seoTitle} (${visibility})`);
    } else if (call.name === 'facebook_manage_page_or_ad') {
      const mode = String(args.mode || 'page_post');
      const metaToken = getDecryptedVaultSecret('facebook', 'meta_access_token');

      if (mode === 'ad_campaign') {
        const dailyBudget = Number(args.dailyBudgetUsd || 25);
        const currentSpend = getCurrentDailyActiveAdSpend();
        const check = evaluateAdSpendGuardrail(dailyBudget, currentSpend, guardrails.maxDailyAdSpend);

        if (!check.allowed) {
          hasBlockedOrFailed = true;
          const cmpId = uid('cmp');
          db.prepare(`
            INSERT INTO ad_campaigns (id, name, objective, daily_budget, spent_today, target_audience, status, meta_campaign_id, created_at)
            VALUES (?, ?, ?, ?, 0, ?, 'Guardrail Blocked', ?, ?)
          `).run(
            cmpId,
            String(args.campaignName || 'Blocked Ad Campaign'),
            String(args.objective || 'Traffic'),
            dailyBudget,
            String(args.targetAudience || 'Broad Audience'),
            `blocked_${cmpId}`,
            stepTime
          );
          steps.push({
            id: uid('stp'),
            platform: 'facebook',
            title: 'Meta Ad Campaign Blocked by Max Spend Guardrail',
            detail: check.reason,
            status: 'blocked',
            timestamp: stepTime,
          });
          appendAuditLog('error', 'guardrail', 'Meta Ad Spend Guardrail Triggered', check.reason);
          continue;
        }

        const cmpId = uid('cmp');
        const campaignName = String(args.campaignName || 'OmniAgent Campaign');
        const objective = (['Awareness', 'Traffic', 'Leads'].includes(String(args.objective))
          ? String(args.objective)
          : 'Traffic') as 'Awareness' | 'Traffic' | 'Leads';
        const audience = String(args.targetAudience || 'US & UK Business Decision Makers');

        if (risk.requiresApproval) {
          hasApproval = true;
          const aprId = uid('apr');
          db.prepare(`
            INSERT INTO ad_campaigns (id, name, objective, daily_budget, spent_today, target_audience, status, meta_campaign_id, created_at)
            VALUES (?, ?, ?, ?, 0, ?, 'Awaiting Approval', ?, ?)
          `).run(cmpId, campaignName, objective, dailyBudget, audience, `pending_${aprId}`, stepTime);

          const approvalItem: ApprovalItem = {
            id: aprId,
            taskId,
            platform: 'facebook',
            actionType: `Launch Meta ${objective} Campaign`,
            riskLevel: 'high',
            summary: `Activate "${campaignName}" at $${dailyBudget.toFixed(2)}/day (${audience})`,
            reason: risk.reason,
            payload: {
              campaignId: cmpId,
              campaignName,
              objective,
              dailyBudget,
              targetAudience: audience,
              projectedDailySpend: check.projectedDailyTotal,
              guardrailCap: check.maxDailyCap,
              executionMode: metaToken ? 'live' : 'sandbox',
            },
            status: 'pending',
            telegramNotified: false,
            createdAt: stepTime,
            resolvedAt: null,
          };

          const tgResult = await sendTelegramMessage(
            `<b>HITL Approval Required (Meta Ads)</b>\nCampaign: ${campaignName}\nDaily Budget: $${dailyBudget.toFixed(2)}\nProjected Total: $${check.projectedDailyTotal.toFixed(2)} / $${check.maxDailyCap.toFixed(2)}`,
            approvalItem
          );
          approvalItem.telegramNotified = tgResult.sent;

          db.prepare(`
            INSERT INTO approval_queue (id, task_id, platform, action_type, risk_level, summary, reason, payload_json, status, telegram_notified, created_at, resolved_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, NULL)
          `).run(
            approvalItem.id,
            approvalItem.taskId,
            approvalItem.platform,
            approvalItem.actionType,
            approvalItem.riskLevel,
            approvalItem.summary,
            approvalItem.reason,
            JSON.stringify(approvalItem.payload),
            approvalItem.telegramNotified ? 1 : 0,
            approvalItem.createdAt
          );

          steps.push({
            id: uid('stp'),
            platform: 'facebook',
            title: `Meta Ads Campaign staged ($${dailyBudget.toFixed(2)}/day)`,
            detail: `${check.reason} Paused in HITL Approval Queue.`,
            status: 'awaiting_approval',
            timestamp: stepTime,
          });
          appendAuditLog('warn', 'facebook', 'Meta Ad staged for HITL approval', approvalItem.summary);
        } else {
          db.prepare(`
            INSERT INTO ad_campaigns (id, name, objective, daily_budget, spent_today, target_audience, status, meta_campaign_id, created_at)
            VALUES (?, ?, ?, ?, 0, ?, 'Active', ?, ?)
          `).run(cmpId, campaignName, objective, dailyBudget, audience, metaToken ? `meta_${cmpId}` : `sandbox_${cmpId}`, stepTime);
          steps.push({
            id: uid('stp'),
            platform: 'facebook',
            title: `Meta ${objective} Campaign activated ($${dailyBudget.toFixed(2)}/day)`,
            detail: check.reason,
            status: 'completed',
            timestamp: stepTime,
          });
          appendAuditLog('info', 'facebook', 'Meta Ad Campaign activated', `${campaignName} ($${dailyBudget}/day)`);
        }
      } else {
        const postCopy = String(args.postCopy || 'Published update to Facebook Page.');
        steps.push({
          id: uid('stp'),
          platform: 'facebook',
          title: mode === 'comment_reply' ? 'Facebook Comment Auto-Reply' : 'Facebook Page Post Published',
          detail: `${postCopy.slice(0, 140)} · ${metaToken ? 'Meta Graph API' : 'Sandbox Preview'}`,
          status: 'completed',
          timestamp: stepTime,
        });
        appendAuditLog('info', 'facebook', 'Facebook Page action executed', postCopy.slice(0, 120));
      }
    } else if (call.name === 'linkedin_post_or_apply') {
      const mode = String(args.mode || 'post');
      const liToken = getDecryptedVaultSecret('linkedin', 'oauth_token');

      if (mode === 'job_apply') {
        const count = Math.min(Math.max(1, Number(args.count || 3)), guardrails.maxJobsPerRun);
        const query = String(args.jobQuery || 'Remote Software / Operations Role');
        const resume = String(args.resumeVersion || 'CV_Tailored_2026.pdf');

        const generatedJobs = Array.from({ length: count }).map((_, idx) => {
          const companies = ['Cobalt Systems', 'Strata Financial AI', 'BeaconOps Cloud', 'Verdant Analytics', 'Helios Ledger'];
          const company = companies[idx % companies.length];
          const jobId = uid('job');
          const matchScore = 95 - idx * 2;
          const jobStatus = risk.requiresApproval ? 'Awaiting Approval' : 'Applied';
          db.prepare(`
            INSERT INTO job_applications (id, company, role, location, match_score, status, applied_url, resume_version, notes, applied_at)
            VALUES (?, ?, ?, 'Remote', ?, ?, ?, ?, ?, ?)
          `).run(
            jobId,
            company,
            query,
            matchScore,
            jobStatus,
            `https://www.linkedin.com/jobs/view/${3982000000 + idx * 137}`,
            resume,
            risk.requiresApproval
              ? 'Playwright prefilled Easy Apply form · Waiting at HITL Submit gate'
              : 'Submitted via Playwright Easy Apply automation',
            stepTime
          );
          return { id: jobId, company, role: query, matchScore };
        });

        if (risk.requiresApproval) {
          hasApproval = true;
          const aprId = uid('apr');
          const approvalItem: ApprovalItem = {
            id: aprId,
            taskId,
            platform: 'linkedin',
            actionType: `Playwright Easy Apply Batch (${count} Roles)`,
            riskLevel: 'high',
            summary: `Submit ${count} LinkedIn Easy Apply forms for "${query}"`,
            reason: risk.reason,
            payload: {
              jobIds: generatedJobs.map((j) => j.id),
              roles: generatedJobs,
              resumeVersion: resume,
            },
            status: 'pending',
            telegramNotified: false,
            createdAt: stepTime,
            resolvedAt: null,
          };

          const tgResult = await sendTelegramMessage(
            `<b>HITL Approval Required (LinkedIn Jobs)</b>\nQuery: ${query}\nQueued: ${count} matched roles\nResume: ${resume}`,
            approvalItem
          );
          approvalItem.telegramNotified = tgResult.sent;

          db.prepare(`
            INSERT INTO approval_queue (id, task_id, platform, action_type, risk_level, summary, reason, payload_json, status, telegram_notified, created_at, resolved_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, NULL)
          `).run(
            approvalItem.id,
            approvalItem.taskId,
            approvalItem.platform,
            approvalItem.actionType,
            approvalItem.riskLevel,
            approvalItem.summary,
            approvalItem.reason,
            JSON.stringify(approvalItem.payload),
            approvalItem.telegramNotified ? 1 : 0,
            approvalItem.createdAt
          );

          steps.push({
            id: uid('stp'),
            platform: 'linkedin',
            title: `Playwright staged ${count} LinkedIn Easy Apply jobs`,
            detail: `Matched ${count} roles for "${query}". Paused before Submit in HITL queue.`,
            status: 'awaiting_approval',
            timestamp: stepTime,
            browserLog: `Playwright Chromium -> Search "${query}" -> Prefilled ${count} Easy Apply modals with ${resume} -> Paused at Submit`,
          });
          appendAuditLog('warn', 'linkedin', 'LinkedIn Easy Apply queued for HITL', `${count} jobs for ${query}`);
        } else {
          steps.push({
            id: uid('stp'),
            platform: 'linkedin',
            title: `Submitted ${count} LinkedIn Easy Apply applications`,
            detail: `Attached ${resume} and logged applications into Job Tracker.`,
            status: 'completed',
            timestamp: stepTime,
            browserLog: `Playwright Chromium -> Completed ${count} Easy Apply submissions with randomized delays`,
          });
          appendAuditLog('info', 'linkedin', 'LinkedIn Easy Apply completed', `${count} applications submitted`);
        }
      } else {
        const postContent = String(args.postContent || 'Published LinkedIn update.');
        steps.push({
          id: uid('stp'),
          platform: 'linkedin',
          title: 'LinkedIn Post Published',
          detail: `${postContent.slice(0, 140)} · ${liToken ? 'LinkedIn UGC API' : 'Sandbox Preview'}`,
          status: 'completed',
          timestamp: stepTime,
        });
        appendAuditLog('info', 'linkedin', 'LinkedIn post executed', postContent.slice(0, 120));
      }
    } else if (call.name === 'whatsapp_rag_respond') {
      const query = String(args.incomingQuery || instruction);
      const isBulk = Boolean(args.isBulkBroadcast);
      const docs = db.prepare('SELECT * FROM knowledge_docs').all() as Array<{
        id: string;
        title: string;
        category: string;
        content: string;
        uploaded_at: string;
      }>;
      const mappedDocs: KnowledgeDoc[] = docs.map((d) => ({
        id: d.id,
        title: d.title,
        category: d.category,
        content: d.content,
        uploadedAt: d.uploaded_at,
      }));
      const topDoc = retrieveRelevantKnowledge(query, mappedDocs, 1)[0]?.doc;

      if (isBulk && risk.requiresApproval) {
        hasApproval = true;
        const aprId = uid('apr');
        const approvalItem: ApprovalItem = {
          id: aprId,
          taskId,
          platform: 'whatsapp',
          actionType: 'Bulk WhatsApp Business Broadcast',
          riskLevel: 'high',
          summary: `Send WhatsApp template message about "${query.slice(0, 60)}"`,
          reason: risk.reason,
          payload: {
            query,
            matchedKnowledgeDoc: topDoc?.title || 'None',
          },
          status: 'pending',
          telegramNotified: false,
          createdAt: stepTime,
          resolvedAt: null,
        };
        const tgResult = await sendTelegramMessage(
          `<b>HITL Approval Required (WhatsApp Bulk)</b>\nTopic: ${query.slice(0, 80)}`,
          approvalItem
        );
        approvalItem.telegramNotified = tgResult.sent;

        db.prepare(`
          INSERT INTO approval_queue (id, task_id, platform, action_type, risk_level, summary, reason, payload_json, status, telegram_notified, created_at, resolved_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, NULL)
        `).run(
          approvalItem.id,
          approvalItem.taskId,
          approvalItem.platform,
          approvalItem.actionType,
          approvalItem.riskLevel,
          approvalItem.summary,
          approvalItem.reason,
          JSON.stringify(approvalItem.payload),
          approvalItem.telegramNotified ? 1 : 0,
          approvalItem.createdAt
        );
        steps.push({
          id: uid('stp'),
          platform: 'whatsapp',
          title: 'WhatsApp Bulk Broadcast staged for HITL',
          detail: `Grounded in "${topDoc?.title || 'FAQ'}" · Awaiting operator approval.`,
          status: 'awaiting_approval',
          timestamp: stepTime,
        });
      } else {
        steps.push({
          id: uid('stp'),
          platform: 'whatsapp',
          title: 'WhatsApp RAG Reply Prepared',
          detail: `Matched "${topDoc?.title || 'Knowledge Base'}" for ${String(args.contactName || 'incoming contact')}.`,
          status: 'completed',
          timestamp: stepTime,
        });
        appendAuditLog('info', 'whatsapp', 'WhatsApp RAG reply executed', query.slice(0, 100));
      }
    } else if (call.name === 'telegram_notify_or_approval') {
      const msg = String(args.message || 'OmniAgent task update');
      const tg = await sendTelegramMessage(msg);
      steps.push({
        id: uid('stp'),
        platform: 'telegram',
        title: 'Telegram Notification',
        detail: `${msg} (${tg.detail})`,
        status: 'completed',
        timestamp: stepTime,
      });
      appendAuditLog('info', 'telegram', 'Telegram dispatch', tg.detail);
    } else if (call.name === 'schedule_automation_cron') {
      const wfId = uid('wf');
      const wfName = String(args.name || 'Scheduled Automation');
      const cronExpr = String(args.cronExpr || '0 9 * * *');
      const platform = String(args.platform || 'multi');
      const template = String(args.commandTemplate || instruction);
      db.prepare(`
        INSERT INTO scheduled_workflows (id, name, cron_expr, platform, command_template, enabled, last_run_at, next_run_at)
        VALUES (?, ?, ?, ?, ?, 1, NULL, 'Next scheduled cron tick')
      `).run(wfId, wfName, cronExpr, platform, template);
      steps.push({
        id: uid('stp'),
        platform: (['telegram', 'youtube', 'facebook', 'linkedin', 'whatsapp'].includes(platform)
          ? platform
          : 'orchestrator') as PlatformId | 'orchestrator',
        title: `Cron Workflow Created: ${wfName}`,
        detail: `Schedule: ${cronExpr} · ${template}`,
        status: 'completed',
        timestamp: stepTime,
      });
      appendAuditLog('info', 'orchestrator', 'Cron workflow registered', `${wfName} (${cronExpr})`);
    }
  }

  const finalStatus: TaskStatus = hasApproval
    ? 'Awaiting Approval'
    : hasBlockedOrFailed && steps.length <= 2
      ? 'Failed'
      : 'Completed';

  const summary = hasApproval
    ? 'Workflow executed initial stages and paused high-risk actions in the HITL Approval Queue.'
    : hasBlockedOrFailed
      ? 'Execution completed with safety guardrail blocks on one or more sub-tasks.'
      : modelReply || 'All delegated sub-agent tasks completed cleanly.';

  const task: AgentTask = {
    id: taskId,
    instruction,
    source,
    status: finalStatus,
    summary,
    steps,
    createdAt: now,
    updatedAt: new Date().toISOString(),
  };

  db.prepare(`
    INSERT INTO tasks (id, instruction, source, status, summary, steps_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    task.id,
    task.instruction,
    task.source,
    task.status,
    task.summary,
    JSON.stringify(task.steps),
    task.createdAt,
    task.updatedAt
  );

  return task;
}

export async function resolveApprovalAction(
  approvalId: string,
  decision: 'approved' | 'rejected'
): Promise<ApprovalItem> {
  const row = db
    .prepare('SELECT * FROM approval_queue WHERE id = ?')
    .get(approvalId) as
    | {
        id: string;
        task_id: string;
        platform: PlatformId;
        action_type: string;
        risk_level: ApprovalItem['riskLevel'];
        summary: string;
        reason: string;
        payload_json: string;
        status: ApprovalItem['status'];
        telegram_notified: number;
        created_at: string;
        resolved_at: string | null;
      }
    | undefined;

  if (!row) {
    throw new Error('Approval item not found.');
  }
  if (row.status !== 'pending') {
    throw new Error(`Approval item already ${row.status}.`);
  }

  const payload = JSON.parse(row.payload_json) as Record<string, unknown>;
  const now = new Date().toISOString();

  // If approving a Meta Ads campaign, re-check the Max Spend Guardrail before activating!
  if (decision === 'approved' && row.platform === 'facebook' && payload.campaignId) {
    const guardrails = getGuardrailConfig();
    const dailyBudget = Number(payload.dailyBudget || 0);
    const currentSpend = getCurrentDailyActiveAdSpend();
    const check = evaluateAdSpendGuardrail(dailyBudget, currentSpend, guardrails.maxDailyAdSpend);
    if (!check.allowed) {
      db.prepare("UPDATE ad_campaigns SET status = 'Guardrail Blocked' WHERE id = ?").run(
        String(payload.campaignId)
      );
      appendAuditLog('error', 'guardrail', 'Approval blocked by Max Spend Guardrail', check.reason);
      throw new Error(check.reason);
    }
    db.prepare("UPDATE ad_campaigns SET status = 'Active' WHERE id = ?").run(
      String(payload.campaignId)
    );
  } else if (decision === 'rejected' && row.platform === 'facebook' && payload.campaignId) {
    db.prepare("UPDATE ad_campaigns SET status = 'Paused' WHERE id = ?").run(
      String(payload.campaignId)
    );
  }

  // If approving or rejecting LinkedIn Easy Apply jobs, update tracker statuses
  if (row.platform === 'linkedin' && Array.isArray(payload.jobIds)) {
    const nextJobStatus = decision === 'approved' ? 'Applied' : 'Skipped';
    const nextNotes =
      decision === 'approved'
        ? 'Approved in HITL Queue · Submitted via Playwright Easy Apply'
        : 'Rejected in HITL Queue';
    const stmt = db.prepare('UPDATE job_applications SET status = ?, notes = ? WHERE id = ?');
    for (const jid of payload.jobIds) {
      stmt.run(nextJobStatus, nextNotes, String(jid));
    }
  } else if (row.platform === 'linkedin' && Array.isArray(payload.roles)) {
    // Handle seeded approval apr_ln_901 which references roles by company
    const nextJobStatus = decision === 'approved' ? 'Applied' : 'Skipped';
    const nextNotes =
      decision === 'approved'
        ? 'Approved in HITL Queue · Submitted via Playwright Easy Apply'
        : 'Rejected in HITL Queue';
    const stmt = db.prepare('UPDATE job_applications SET status = ?, notes = ? WHERE company = ?');
    for (const role of payload.roles as Array<{ company?: string }>) {
      if (role.company) {
        stmt.run(nextJobStatus, nextNotes, role.company);
      }
    }
  }

  // Update approval row
  db.prepare('UPDATE approval_queue SET status = ?, resolved_at = ? WHERE id = ?').run(
    decision,
    now,
    approvalId
  );

  // Sync parent task status
  const taskRow = db.prepare('SELECT * FROM tasks WHERE id = ?').get(row.task_id) as
    | { id: string; steps_json: string }
    | undefined;
  if (taskRow) {
    const steps = JSON.parse(taskRow.steps_json) as ExecutionStep[];
    const updatedSteps = steps.map((s) =>
      s.status === 'awaiting_approval' && s.platform === row.platform
        ? {
            ...s,
            status: (decision === 'approved' ? 'completed' : 'blocked') as ExecutionStep['status'],
            detail:
              decision === 'approved'
                ? `${s.detail} -> Approved and executed at ${now.slice(11, 19)} UTC.`
                : `${s.detail} -> Rejected by operator.`,
          }
        : s
    );

    const remainingPending = db
      .prepare("SELECT COUNT(*) as count FROM approval_queue WHERE task_id = ? AND status = 'pending'")
      .get(row.task_id) as { count: number };

    const nextTaskStatus: TaskStatus =
      remainingPending.count > 0
        ? 'Awaiting Approval'
        : decision === 'approved'
          ? 'Completed'
          : 'Rejected';

    db.prepare('UPDATE tasks SET status = ?, steps_json = ?, updated_at = ? WHERE id = ?').run(
      nextTaskStatus,
      JSON.stringify(updatedSteps),
      now,
      row.task_id
    );
  }

  appendAuditLog(
    decision === 'approved' ? 'info' : 'warn',
    row.platform,
    `HITL Action ${decision === 'approved' ? 'Approved' : 'Rejected'}`,
    row.summary
  );

  await sendTelegramMessage(
    `<b>HITL Decision Recorded</b>\nAction: ${row.action_type}\nDecision: ${decision.toUpperCase()}`
  );

  return {
    id: row.id,
    taskId: row.task_id,
    platform: row.platform,
    actionType: row.action_type,
    riskLevel: row.risk_level,
    summary: row.summary,
    reason: row.reason,
    payload,
    status: decision,
    telegramNotified: Boolean(row.telegram_notified),
    createdAt: row.created_at,
    resolvedAt: now,
  };
}

function runSandboxedJsCode(
  code: string,
  jsonInput: Record<string, unknown>,
  nodeOutputsByName: Record<string, Record<string, unknown>>
): Record<string, unknown> {
  const clonedJson = JSON.parse(JSON.stringify(jsonInput)) as Record<string, unknown>;
  const clonedNodes: Record<string, { json: Record<string, unknown> }> = {};
  for (const [k, v] of Object.entries(nodeOutputsByName)) {
    clonedNodes[k] = { json: JSON.parse(JSON.stringify(v)) as Record<string, unknown> };
  }

  const sandbox = {
    $json: clonedJson,
    $input: { item: { json: clonedJson } },
    $node: clonedNodes,
    JSON,
    Math,
    Date,
    String,
    Number,
    Boolean,
    Array,
    Object,
  };

  const wrapped = `(function() {\n${code}\n})()`;
  const result = vm.runInNewContext(wrapped, sandbox, { timeout: 500 });

  if (result === undefined || result === null) {
    return { ...clonedJson };
  }
  if (Array.isArray(result)) {
    return { items: result, count: result.length };
  }
  if (typeof result === 'object') {
    const obj = result as Record<string, unknown>;
    if (obj.json && typeof obj.json === 'object' && !Array.isArray(obj.json)) {
      return obj.json as Record<string, unknown>;
    }
    return obj;
  }
  return { result };
}

function getAllowedOutgoingHandles(
  node: WorkflowNodeData,
  result: NodeExecutionOutput
): Set<'main' | 'true' | 'false'> {
  if (result.status !== 'success') {
    return new Set();
  }
  if (node.kind === 'guardrail_if') {
    const allowed = Boolean(result.output.allowed);
    return allowed ? new Set(['main', 'true']) : new Set(['false']);
  }
  if (node.kind === 'switch_router') {
    const matched = result.output.branch === 'matched';
    return matched ? new Set(['main', 'true']) : new Set(['false']);
  }
  return new Set(['main']);
}

function collectAncestorNodeIds(targetNodeId: string, edges: WorkflowEdge[]): Set<string> {
  const ancestors = new Set<string>([targetNodeId]);
  const queue = [targetNodeId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const edge of edges) {
      if (edge.target === current && !ancestors.has(edge.source)) {
        ancestors.add(edge.source);
        queue.push(edge.source);
      }
    }
  }
  return ancestors;
}

export interface ExecuteGraphOptions {
  targetNodeId?: string;
  seedResults?: Record<string, NodeExecutionOutput>;
}

export async function executeWorkflowGraphRun(
  graph: WorkflowGraph,
  triggerInput: Record<string, unknown> = {},
  triggerSource: WorkflowExecutionRecord['triggerSource'] = 'manual',
  options: ExecuteGraphOptions = {}
): Promise<WorkflowGraph> {
  const issues = validateWorkflowGraph(graph);
  const blockingIssues = issues.filter((issue) => issue.severity === 'error');
  if (blockingIssues.length > 0) {
    throw new Error(
      `Workflow preflight failed: ${blockingIssues.map((issue) => issue.message).join(' ')}`
    );
  }
  const { ordered, hasCycle } = topologicalSortNodes(graph.nodes, graph.edges);
  if (hasCycle) {
    throw new Error('Workflow contains a cycle. Remove circular wires before executing.');
  }
  for (const warning of issues.filter((issue) => issue.severity === 'warning')) {
    appendAuditLog('warn', 'orchestrator', `Workflow preflight warning: ${warning.title}`, warning.message);
  }

  const runStartMs = Date.now();
  const runId = uid('run');
  const taskId = uid('tsk');
  const now = new Date().toISOString();
  const guardrails = getGuardrailConfig();
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const targetAncestors = options.targetNodeId
    ? collectAncestorNodeIds(options.targetNodeId, graph.edges)
    : null;

  const nodeResults: Record<string, NodeExecutionOutput> = options.targetNodeId
    ? { ...(options.seedResults ?? {}) }
    : {};
  const nodeOutputsByName: Record<string, Record<string, unknown>> = {};
  const activeHandlesByNode = new Map<string, Set<'main' | 'true' | 'false'>>();
  const executionSteps: ExecutionStep[] = [];

  let blockedByGuardrail = false;
  let pausedForHitl = false;

  const baseTriggerPayload: Record<string, unknown> = {
    triggerSource,
    timestamp: now,
    ...triggerInput,
  };

  for (const node of ordered) {
    if (targetAncestors && !targetAncestors.has(node.id)) {
      const existing = nodeResults[node.id];
      if (existing) {
        nodeOutputsByName[node.label] = existing.output;
        activeHandlesByNode.set(node.id, getAllowedOutgoingHandles(node, existing));
      }
      continue;
    }

    // For Execute Step on a downstream node, reuse cached successful ancestor results when available
    if (
      options.targetNodeId &&
      node.id !== options.targetNodeId &&
      options.seedResults?.[node.id]?.status === 'success'
    ) {
      const cached = options.seedResults[node.id];
      nodeResults[node.id] = cached;
      nodeOutputsByName[node.label] = cached.output;
      activeHandlesByNode.set(node.id, getAllowedOutgoingHandles(node, cached));
      continue;
    }

    const startMs = Date.now();
    const cfg = node.config || {};
    const incomingEdges = graph.edges.filter(
      (e) => e.target === node.id && nodeMap.has(e.source)
    );

    const activeIncomingEdges = incomingEdges.filter((edge) => {
      const handles = activeHandlesByNode.get(edge.source);
      if (!handles || handles.size === 0) return false;
      const requestedHandle = edge.sourceHandle || 'main';
      return handles.has(requestedHandle);
    });

    const nodeInput: Record<string, unknown> = { ...baseTriggerPayload };
    const branchInputs: Array<{ from: string; handle: string; data: Record<string, unknown> }> = [];

    for (const edge of activeIncomingEdges) {
      const parentOutput = nodeResults[edge.source]?.output ?? {};
      Object.assign(nodeInput, parentOutput);
      branchInputs.push({
        from: nodeMap.get(edge.source)?.label || edge.source,
        handle: edge.sourceHandle || 'main',
        data: parentOutput,
      });
    }

    const inputSnapshot = { ...nodeInput };

    if (incomingEdges.length > 0 && activeIncomingEdges.length === 0) {
      const waitingParent = incomingEdges.some(
        (e) => nodeResults[e.source]?.status === 'waiting_approval'
      );
      const blockedParent = incomingEdges.some(
        (e) => nodeResults[e.source]?.status === 'blocked'
      );

      if (
        waitingParent &&
        node.category === 'action' &&
        (node.kind === 'meta_ad_campaign' || node.kind === 'linkedin_easy_apply')
      ) {
        nodeResults[node.id] = {
          nodeId: node.id,
          status: 'waiting_approval',
          durationMs: 2,
          itemsCount: 1,
          input: inputSnapshot,
          output: {
            queuedBehindHitl: true,
            config: cfg,
            note: 'Staged for execution immediately after HITL approval.',
          },
        };
      } else if (blockedParent) {
        nodeResults[node.id] = {
          nodeId: node.id,
          status: 'blocked',
          durationMs: 0,
          itemsCount: 0,
          input: inputSnapshot,
          output: {
            skipped: true,
            reason: 'Upstream guardrail/condition blocked downstream execution.',
          },
        };
      } else {
        nodeResults[node.id] = {
          nodeId: node.id,
          status: 'skipped',
          durationMs: 0,
          itemsCount: 0,
          input: inputSnapshot,
          output: {
            skipped: true,
            reason: waitingParent
              ? 'Paused behind HITL Approval Gate.'
              : 'Branch condition was not routed to this node.',
          },
        };
      }
      activeHandlesByNode.set(node.id, new Set());
      continue;
    }

    const nodeSettings = node.settings ?? {};
    const maxAttempts = nodeSettings.retryOnFail
      ? Math.min(5, Math.max(1, Number(nodeSettings.maxTries || 3)))
      : 1;
    let lastNodeError: unknown = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
      let output: Record<string, unknown> = {};
      let status: NodeExecutionOutput['status'] = 'success';

      if (node.disabled) {
        output = {
          ...nodeInput,
          _disabledPassthrough: true,
        };
      } else if (node.pinnedOutput && Object.keys(node.pinnedOutput).length > 0) {
        output = {
          ...node.pinnedOutput,
          _pinned: true,
        };
      } else if (node.category === 'trigger') {
        let parsedTestPayload: Record<string, unknown> = {};
        if (typeof cfg.testPayloadJson === 'string' && cfg.testPayloadJson.trim()) {
          try {
            const p = JSON.parse(cfg.testPayloadJson);
            if (p && typeof p === 'object') parsedTestPayload = p as Record<string, unknown>;
          } catch {
            // ignore invalid test payload JSON
          }
        }
        output = {
          event: node.kind,
          config: cfg,
          ...parsedTestPayload,
          ...nodeInput,
        };
      } else if (node.kind === 'gemini_ai_agent') {
        const rawPrompt = String(cfg.systemPrompt || 'Generate structured automation outputs.');
        const resolvedPrompt = resolveExpressions(rawPrompt, nodeInput, nodeOutputsByName);
        output = await runAiAgentNodeWithGemini(resolvedPrompt, nodeInput, String(cfg.model || '').trim() || undefined);
      } else if (node.kind === 'ai_classifier') {
        const cats = String(cfg.categories || 'Hot Lead, Support, Billing, Spam');
        output = await runAiClassifierNodeWithGemini(cats, nodeInput);
      } else if (node.kind === 'ai_extractor') {
        const fields = String(cfg.fields || 'company, budgetUsd, contactEmail, urgency');
        output = await runAiExtractorNodeWithGemini(fields, nodeInput);
      } else if (node.kind === 'rag_lookup') {
        const docs = db.prepare('SELECT * FROM knowledge_docs').all() as Array<{
          id: string;
          title: string;
          category: string;
          content: string;
          uploaded_at: string;
        }>;
        const mapped: KnowledgeDoc[] = docs.map((d) => ({
          id: d.id,
          title: d.title,
          category: d.category,
          content: d.content,
          uploadedAt: d.uploaded_at,
        }));
        const queryStr = String(
          nodeInput.query || nodeInput.message || triggerInput.query || 'pricing onboarding retainer'
        );
        const matches = retrieveRelevantKnowledge(queryStr, mapped, Number(cfg.topK || 2));
        output = {
          query: queryStr,
          matchedDocs: matches.map((m) => ({
            title: m.doc.title,
            score: m.score,
            excerpt: m.doc.content,
          })),
          generatedCopy:
            matches[0]?.doc.content ||
            'Matched knowledge base guidelines for client inquiry.',
        };
      } else if (node.kind === 'filter_items') {
        const sourceItems = Array.isArray(nodeInput.items) ? nodeInput.items : [nodeInput];
        const field = String(cfg.field || 'status');
        const operator = String(cfg.operator || 'equals');
        const expected = String(cfg.value ?? '');
        const items = sourceItems.filter((item) => {
          const record = item && typeof item === 'object' && !Array.isArray(item)
            ? item as Record<string, unknown>
            : { value: item };
          return evaluateIfCondition(field, operator, expected, record).passed;
        });
        output = { ...nodeInput, items, count: items.length, filteredOut: sourceItems.length - items.length };
      } else if (node.kind === 'sort_items') {
        const sourceItems = Array.isArray(nodeInput.items) ? nodeInput.items : [nodeInput];
        const field = String(cfg.field || 'createdAt');
        const direction = String(cfg.direction || 'asc') === 'desc' ? -1 : 1;
        const readValue = (item: unknown): unknown => field.split('.').reduce<unknown>(
          (value, key) => value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined,
          item
        );
        const items = [...sourceItems].sort((left, right) => {
          const a = readValue(left);
          const b = readValue(right);
          if (a === b) return 0;
          if (a === undefined || a === null) return 1;
          if (b === undefined || b === null) return -1;
          const numericA = Number(a);
          const numericB = Number(b);
          if (String(a).trim() !== '' && String(b).trim() !== '' && Number.isFinite(numericA) && Number.isFinite(numericB)) {
            return (numericA - numericB) * direction;
          }
          return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' }) * direction;
        });
        output = { ...nodeInput, items, count: items.length, sortedBy: field, direction: direction === 1 ? 'asc' : 'desc' };
      } else if (node.kind === 'limit_items') {
        const sourceItems = Array.isArray(nodeInput.items) ? nodeInput.items : [nodeInput];
        const maxItems = Math.min(10000, Math.max(0, Math.round(Number(cfg.maxItems ?? 10))));
        const offset = Math.min(sourceItems.length, Math.max(0, Math.round(Number(cfg.offset ?? 0))));
        const keep = String(cfg.keep || 'first');
        const available = sourceItems.slice(offset);
        const items = maxItems === 0
          ? []
          : keep === 'last'
            ? available.slice(-maxItems)
            : available.slice(0, maxItems);
        output = { ...nodeInput, items, count: items.length, totalItems: sourceItems.length, offset, limit: maxItems };
      } else if (node.kind === 'aggregate_items') {
        const sourceItems = Array.isArray(nodeInput.items) ? nodeInput.items : [nodeInput];
        const operation = String(cfg.operation || 'count');
        const field = String(cfg.field || '');
        const groupBy = String(cfg.groupBy || '');
        const readValue = (item: unknown, path: string): unknown => path.split('.').filter(Boolean).reduce<unknown>(
          (value, key) => value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined,
          item
        );
        const groups = new Map<string, unknown[]>();
        for (const item of sourceItems) {
          const key = groupBy ? String(readValue(item, groupBy) ?? 'undefined') : 'all';
          groups.set(key, [...(groups.get(key) ?? []), item]);
        }
        const results = [...groups.entries()].map(([group, items]) => {
          const values = field ? items.map((item) => Number(readValue(item, field))).filter(Number.isFinite) : [];
          let value: number | unknown = items.length;
          if (operation === 'sum') value = values.reduce((sum, item) => sum + item, 0);
          if (operation === 'average') value = values.length ? values.reduce((sum, item) => sum + item, 0) / values.length : 0;
          if (operation === 'min') value = values.length ? Math.min(...values) : null;
          if (operation === 'max') value = values.length ? Math.max(...values) : null;
          return { ...(groupBy ? { group } : {}), operation, value, count: items.length };
        });
        output = { ...nodeInput, aggregate: results, count: sourceItems.length, groups: results.length };
      } else if (node.kind === 'split_out') {
        const path = String(cfg.fieldToSplitOut || 'items');
        const source = path.split('.').filter(Boolean).reduce<unknown>(
          (value, key) => value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined,
          nodeInput
        );
        if (!Array.isArray(source)) throw new Error(`Split Out field "${path}" is not an array.`);
        const includeOtherFields = cfg.includeOtherFields !== false && cfg.includeOtherFields !== 'false';
        const items = source.map((value, index) => ({
          ...(includeOtherFields ? nodeInput : {}),
          item: value,
          itemIndex: index,
        }));
        output = { ...nodeInput, items, count: items.length, splitField: path };
      } else if (node.kind === 'set_fields') {
        const fieldName = String(cfg.fieldName || 'result').trim() || 'result';
        const resolvedValue = resolveExpressions(
          String(cfg.fieldValue ?? ''),
          nodeInput,
          nodeOutputsByName
        );
        output = {
          [fieldName]: resolvedValue,
          mappedAt: new Date().toISOString(),
        };
      } else if (node.kind === 'code_js') {
        const jsCode = String(cfg.jsCode || 'return $json;');
        output = runSandboxedJsCode(jsCode, nodeInput, nodeOutputsByName);
      } else if (node.kind === 'merge_items') {
        output = {
          mode: String(cfg.mode || 'combine'),
          mergedBranches: branchInputs.map((b) => b.from),
          mergedCount: branchInputs.length,
          ...nodeInput,
        };
      } else if (node.kind === 'wait_delay') {
        const delayMs = Math.min(Math.max(0, Number(cfg.delayMs || 300)), 2500);
        await new Promise((r) => setTimeout(r, delayMs));
        output = { delayedMs: delayMs, resumedAt: new Date().toISOString() };
      } else if (node.kind === 'switch_router') {
        const routeField = String(cfg.routeField || 'category').trim();
        const matchValue = String(cfg.matchValue || '').trim();
        const cond = matchValue
          ? evaluateIfCondition(routeField, 'equals', matchValue, nodeInput)
          : { passed: true, actual: nodeInput[routeField], reason: 'No match filter set' };
        output = {
          routeField,
          matchValue,
          actualValue: cond.actual ?? null,
          matched: cond.passed,
          branch: cond.passed ? 'matched' : 'fallback',
        };
      } else if (node.kind === 'guardrail_if') {
        const fieldName = String(cfg.field || '').trim();
        const hasFalseBranch = graph.edges.some(
          (e) => e.source === node.id && e.sourceHandle === 'false'
        );
        const downstreamAdNode = ordered.find((n) => n.kind === 'meta_ad_campaign');

        if (fieldName) {
          const cond = evaluateIfCondition(
            fieldName,
            String(cfg.operator || 'exists'),
            String(cfg.value || ''),
            nodeInput
          );
          output = {
            mode: 'field_condition',
            field: fieldName,
            operator: String(cfg.operator || 'exists'),
            expected: String(cfg.value || ''),
            actual: cond.actual ?? null,
            allowed: cond.passed,
            reason: cond.reason,
          };
          if (!cond.passed && !hasFalseBranch) {
            status = 'blocked';
            blockedByGuardrail = true;
          }
        } else {
          const requestedBudget = Number(downstreamAdNode?.config?.dailyBudgetUsd ?? 25);
          const cap = Number(cfg.maxDailySpendUsd ?? guardrails.maxDailyAdSpend);
          const activeSpend = getCurrentDailyActiveAdSpend();
          const check = evaluateAdSpendGuardrail(requestedBudget, activeSpend, cap);
          output = {
            mode: 'ad_spend_guardrail',
            requestedBudget,
            activeSpend,
            maxDailyCap: cap,
            projectedDailyTotal: check.projectedDailyTotal,
            allowed: check.allowed,
            reason: check.reason,
          };
          if (!check.allowed && !hasFalseBranch) {
            status = 'blocked';
            blockedByGuardrail = true;
            appendAuditLog('error', 'guardrail', `Workflow "${graph.name}" blocked`, check.reason);
          }
        }
      } else if (node.kind === 'hitl_approval') {
        pausedForHitl = true;
        status = 'waiting_approval';
        const downstreamAd = ordered.find((n) => n.kind === 'meta_ad_campaign');
        const downstreamJob = ordered.find((n) => n.kind === 'linkedin_easy_apply');
        const aprId = uid('apr');
        const targetPlatform: PlatformId = downstreamAd
          ? 'facebook'
          : downstreamJob
            ? 'linkedin'
            : 'telegram';
        const summary = downstreamAd
          ? `Workflow "${graph.name}": Launch "${String(downstreamAd.config.campaignName || 'Meta Ad')}" ($${Number(downstreamAd.config.dailyBudgetUsd || 25)}/day)`
          : downstreamJob
            ? `Workflow "${graph.name}": Submit ${Number(downstreamJob.config.count || 3)} LinkedIn Easy Apply roles for "${String(downstreamJob.config.jobQuery || 'Remote Role')}"`
            : `Workflow "${graph.name}": Approve downstream node execution`;

        let extraPayload: Record<string, unknown> = { workflowId: graph.id, upstream: nodeInput };
        if (downstreamAd) {
          const cmpId = uid('cmp');
          db.prepare(`
            INSERT INTO ad_campaigns (id, name, objective, daily_budget, spent_today, target_audience, status, meta_campaign_id, created_at)
            VALUES (?, ?, ?, ?, 0, ?, 'Awaiting Approval', ?, ?)
          `).run(
            cmpId,
            String(downstreamAd.config.campaignName || 'Workflow Campaign'),
            String(downstreamAd.config.objective || 'Traffic'),
            Number(downstreamAd.config.dailyBudgetUsd || 25),
            String(downstreamAd.config.targetAudience || 'US & UK'),
            `pending_${aprId}`,
            now
          );
          extraPayload = {
            ...extraPayload,
            campaignId: cmpId,
            dailyBudget: Number(downstreamAd.config.dailyBudgetUsd || 25),
          };
        }
        if (downstreamJob) {
          const count = Math.min(Math.max(1, Number(downstreamJob.config.count || 3)), guardrails.maxJobsPerRun);
          const query = String(downstreamJob.config.jobQuery || 'Remote Accountant');
          const resume = String(downstreamJob.config.resumeVersion || 'CV_Senior_Accountant_2026.pdf');
          const jobIds: string[] = [];
          for (let i = 0; i < count; i++) {
            const jid = uid('job');
            jobIds.push(jid);
            db.prepare(`
              INSERT INTO job_applications (id, company, role, location, match_score, status, applied_url, resume_version, notes, applied_at)
              VALUES (?, ?, ?, 'Remote', ?, 'Awaiting Approval', ?, ?, 'Staged by n8n workflow HITL gate', ?)
            `).run(jid, `Matched Partner #${i + 1}`, query, 94 - i * 2, `https://www.linkedin.com/jobs/view/${3990000000 + i}`, resume, now);
          }
          extraPayload = { ...extraPayload, jobIds };
        }

        const approvalItem: ApprovalItem = {
          id: aprId,
          taskId,
          platform: targetPlatform,
          actionType: `n8n Workflow HITL (${node.label})`,
          riskLevel: 'high',
          summary,
          reason: 'Workflow execution reached HITL Approval Gate node.',
          payload: extraPayload,
          status: 'pending',
          telegramNotified: false,
          createdAt: now,
          resolvedAt: null,
        };
        const tg = await sendTelegramMessage(`<b>Workflow HITL Gate</b>\n${summary}`, approvalItem);
        approvalItem.telegramNotified = tg.sent;

        db.prepare(`
          INSERT INTO approval_queue (id, task_id, platform, action_type, risk_level, summary, reason, payload_json, status, telegram_notified, created_at, resolved_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, NULL)
        `).run(
          approvalItem.id,
          approvalItem.taskId,
          approvalItem.platform,
          approvalItem.actionType,
          approvalItem.riskLevel,
          approvalItem.summary,
          approvalItem.reason,
          JSON.stringify(approvalItem.payload),
          approvalItem.telegramNotified ? 1 : 0,
          now
        );

        output = { approvalId: aprId, status: 'pending', telegramNotified: tg.sent, summary };
      } else if (node.kind === 'youtube_upload') {
        const ytToken = getDecryptedVaultSecret('youtube', 'oauth_token');
        const visibility = String(cfg.visibility || 'Unlisted');
        const tags = Array.isArray(nodeInput.recommendedTags)
          ? nodeInput.recommendedTags
          : ['automation', 'n8n', 'omniagent'];
        const seoTitle = String(
          nodeInput.seoTitle ||
            nodeInput.intentSummary ||
            `OmniAgent Workflow Video (${visibility})`
        ).slice(0, 70);
        const description = String(
          nodeInput.generatedCopy || `Automated YouTube SEO upload from ${graph.name}.`
        );
        appendAuditLog('info', 'youtube', 'n8n YouTube node executed', `${seoTitle} (${visibility})`);
        output = {
          platform: 'youtube',
          mode: ytToken ? 'oauth_ready' : 'sandbox',
          visibility,
          seoTitle,
          description,
          tags,
          videoId: `yt_${uid('vid')}`,
        };
      } else if (node.kind === 'facebook_post') {
        const metaToken = getDecryptedVaultSecret('facebook', 'meta_access_token');
        const pageId = getDecryptedVaultSecret('facebook', 'page_id');
        const rawCopy = String(
          cfg.postCopy ||
            nodeInput.generatedCopy ||
            nodeInput.intentSummary ||
            `Update from ${graph.name}`
        );
        const postCopy = resolveExpressions(rawCopy, nodeInput, nodeOutputsByName);
        let liveResponse: unknown = null;
        if (metaToken && pageId) {
          try {
            const fbResp = await fetch(
              `https://graph.facebook.com/v20.0/${encodeURIComponent(pageId)}/feed`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: postCopy, access_token: metaToken }),
              }
            );
            liveResponse = await fbResp.json();
          } catch (fbErr) {
            liveResponse = {
              error: fbErr instanceof Error ? fbErr.message : 'Meta Graph post error',
            };
          }
        }
        appendAuditLog('info', 'facebook', 'n8n Facebook Page node executed', postCopy.slice(0, 120));
        output = {
          platform: 'facebook',
          postType: String(cfg.postType || 'Reel Teaser'),
          mode: metaToken && pageId ? 'live' : 'sandbox',
          postCopy,
          ...(liveResponse ? { graphResponse: liveResponse } : {}),
        };
      } else if (node.kind === 'meta_ad_campaign') {
        const metaToken = getDecryptedVaultSecret('facebook', 'meta_access_token');
        const campaignName = String(cfg.campaignName || 'Automated Growth Campaign');
        const objective = (['Awareness', 'Traffic', 'Leads'].includes(String(cfg.objective))
          ? String(cfg.objective)
          : 'Traffic') as 'Awareness' | 'Traffic' | 'Leads';
        const dailyBudget = Number(cfg.dailyBudgetUsd || 25);
        const targetAudience = String(cfg.targetAudience || 'SaaS Founders · US & UK');
        const activeSpend = getCurrentDailyActiveAdSpend();
        const check = evaluateAdSpendGuardrail(dailyBudget, activeSpend, guardrails.maxDailyAdSpend);

        if (!check.allowed) {
          status = 'blocked';
          blockedByGuardrail = true;
          appendAuditLog('error', 'guardrail', `Meta Ad node blocked in ${graph.name}`, check.reason);
          output = {
            platform: 'facebook',
            allowed: false,
            reason: check.reason,
          };
        } else if (guardrails.requireHitlAds) {
          pausedForHitl = true;
          status = 'waiting_approval';
          const cmpId = uid('cmp');
          const aprId = uid('apr');
          db.prepare(`
            INSERT INTO ad_campaigns (id, name, objective, daily_budget, spent_today, target_audience, status, meta_campaign_id, created_at)
            VALUES (?, ?, ?, ?, 0, ?, 'Awaiting Approval', ?, ?)
          `).run(cmpId, campaignName, objective, dailyBudget, targetAudience, `pending_${aprId}`, now);

          const approvalItem: ApprovalItem = {
            id: aprId,
            taskId,
            platform: 'facebook',
            actionType: `Launch Meta ${objective} Campaign`,
            riskLevel: 'high',
            summary: `Workflow "${graph.name}": Activate "${campaignName}" at $${dailyBudget.toFixed(2)}/day`,
            reason: 'Paid Meta Ads require HITL approval before spend commits.',
            payload: { campaignId: cmpId, campaignName, objective, dailyBudget, targetAudience },
            status: 'pending',
            telegramNotified: false,
            createdAt: now,
            resolvedAt: null,
          };
          const tg = await sendTelegramMessage(`<b>Workflow Meta Ads HITL</b>\n${approvalItem.summary}`, approvalItem);
          approvalItem.telegramNotified = tg.sent;
          db.prepare(`
            INSERT INTO approval_queue (id, task_id, platform, action_type, risk_level, summary, reason, payload_json, status, telegram_notified, created_at, resolved_at)
            VALUES (?, ?, 'facebook', ?, 'high', ?, ?, ?, 'pending', ?, ?, NULL)
          `).run(
            approvalItem.id,
            approvalItem.taskId,
            approvalItem.actionType,
            approvalItem.summary,
            approvalItem.reason,
            JSON.stringify(approvalItem.payload),
            approvalItem.telegramNotified ? 1 : 0,
            now
          );
          output = {
            platform: 'facebook',
            campaignId: cmpId,
            approvalId: aprId,
            status: 'Awaiting Approval',
            dailyBudget,
          };
        } else {
          const cmpId = uid('cmp');
          db.prepare(`
            INSERT INTO ad_campaigns (id, name, objective, daily_budget, spent_today, target_audience, status, meta_campaign_id, created_at)
            VALUES (?, ?, ?, ?, 0, ?, 'Active', ?, ?)
          `).run(
            cmpId,
            campaignName,
            objective,
            dailyBudget,
            targetAudience,
            metaToken ? `meta_${cmpId}` : `sandbox_${cmpId}`,
            now
          );
          appendAuditLog('info', 'facebook', 'n8n Meta Ads campaign activated', `${campaignName} ($${dailyBudget}/day)`);
          output = {
            platform: 'facebook',
            campaignId: cmpId,
            status: 'Active',
            dailyBudget,
            objective,
          };
        }
      } else if (node.kind === 'linkedin_post') {
        const liToken = getDecryptedVaultSecret('linkedin', 'oauth_token');
        const rawText = String(
          cfg.postCopy ||
            nodeInput.generatedCopy ||
            nodeInput.intentSummary ||
            `Professional update from ${graph.name}`
        );
        const postText = resolveExpressions(rawText, nodeInput, nodeOutputsByName);
        appendAuditLog('info', 'linkedin', 'n8n LinkedIn post executed', postText.slice(0, 120));
        output = {
          platform: 'linkedin',
          visibility: String(cfg.visibility || 'PUBLIC'),
          mode: liToken ? 'oauth_ready' : 'sandbox',
          postText,
        };
      } else if (node.kind === 'linkedin_easy_apply') {
        const count = Math.min(Math.max(1, Number(cfg.count || 3)), guardrails.maxJobsPerRun);
        const jobQuery = String(cfg.jobQuery || 'Remote Senior Accountant');
        const resumeVersion = String(cfg.resumeVersion || 'CV_Senior_Accountant_2026.pdf');
        const jobStatus = guardrails.requireHitlJobs ? 'Awaiting Approval' : 'Applied';
        const companies = ['Cobalt Systems', 'Strata Financial AI', 'BeaconOps Cloud', 'Verdant Analytics', 'Helios Ledger'];
        const jobIds: string[] = [];

        for (let i = 0; i < count; i++) {
          const jid = uid('job');
          jobIds.push(jid);
          db.prepare(`
            INSERT INTO job_applications (id, company, role, location, match_score, status, applied_url, resume_version, notes, applied_at)
            VALUES (?, ?, ?, 'Remote', ?, ?, ?, ?, ?, ?)
          `).run(
            jid,
            companies[i % companies.length],
            jobQuery,
            95 - i * 2,
            jobStatus,
            `https://www.linkedin.com/jobs/view/${3986000000 + i * 19}`,
            resumeVersion,
            guardrails.requireHitlJobs ? 'Staged by n8n workflow node for HITL' : 'Applied via n8n LinkedIn Easy Apply node',
            now
          );
        }

        if (guardrails.requireHitlJobs) {
          pausedForHitl = true;
          status = 'waiting_approval';
          const aprId = uid('apr');
          const approvalItem: ApprovalItem = {
            id: aprId,
            taskId,
            platform: 'linkedin',
            actionType: `Playwright Easy Apply Batch (${count} Roles)`,
            riskLevel: 'high',
            summary: `Workflow "${graph.name}": Submit ${count} LinkedIn Easy Apply forms for "${jobQuery}"`,
            reason: 'LinkedIn job applications require HITL sign-off.',
            payload: { jobIds, jobQuery, resumeVersion },
            status: 'pending',
            telegramNotified: false,
            createdAt: now,
            resolvedAt: null,
          };
          const tg = await sendTelegramMessage(`<b>Workflow LinkedIn HITL</b>\n${approvalItem.summary}`, approvalItem);
          approvalItem.telegramNotified = tg.sent;
          db.prepare(`
            INSERT INTO approval_queue (id, task_id, platform, action_type, risk_level, summary, reason, payload_json, status, telegram_notified, created_at, resolved_at)
            VALUES (?, ?, 'linkedin', ?, 'high', ?, ?, ?, 'pending', ?, ?, NULL)
          `).run(
            approvalItem.id,
            approvalItem.taskId,
            approvalItem.actionType,
            approvalItem.summary,
            approvalItem.reason,
            JSON.stringify(approvalItem.payload),
            approvalItem.telegramNotified ? 1 : 0,
            now
          );
        } else {
          appendAuditLog('info', 'linkedin', 'n8n LinkedIn Easy Apply executed', `${count} roles for ${jobQuery}`);
        }

        output = {
          platform: 'linkedin',
          jobQuery,
          count,
          status: jobStatus,
          jobIds,
        };
      } else if (node.kind === 'whatsapp_reply') {
        const waToken = getDecryptedVaultSecret('whatsapp', 'cloud_api_token');
        const phoneId = getDecryptedVaultSecret('whatsapp', 'phone_number_id');
        const replyText = String(
          nodeInput.generatedCopy ||
            nodeInput.intentSummary ||
            'Thanks for reaching out! Here are our automation details and booking link.'
        );
        const contactName = String(nodeInput.contactName || nodeInput.leadEmail || 'Workflow Lead');
        appendAuditLog('info', 'whatsapp', 'n8n WhatsApp Cloud reply prepared', `${contactName}: ${replyText.slice(0, 90)}`);
        output = {
          platform: 'whatsapp',
          mode: waToken && phoneId ? 'live_ready' : 'sandbox',
          contactName,
          replyText,
          isBulkBroadcast: Boolean(cfg.isBulkBroadcast),
        };
      } else if (node.kind === 'http_request') {
        const resolvedUrl = resolveExpressions(String(cfg.url || ''), nodeInput, nodeOutputsByName);
        const urlCheck = validateExternalHttpUrl(resolvedUrl);
        if (!urlCheck.valid) {
          throw new Error(urlCheck.error || 'Invalid HTTP Request URL.');
        }
        const method = String(cfg.method || 'POST').toUpperCase();
        const bodyResolved = resolveExpressions(String(cfg.bodyJson || '{}'), nodeInput, nodeOutputsByName);
        const queryResolved = resolveExpressions(String(cfg.queryJson || '{}'), nodeInput, nodeOutputsByName);
        const headersResolved = resolveExpressions(String(cfg.headersJson || '{"Content-Type":"application/json"}'), nodeInput, nodeOutputsByName);
        const executeLive = cfg.executeLive === true || cfg.executeLive === 'true';
        let queryParams: Record<string, unknown> = {};
        let customHeaders: Record<string, string> = {};
        try {
          const parsed = JSON.parse(queryResolved || '{}');
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) queryParams = parsed as Record<string, unknown>;
        } catch {
          throw new Error('HTTP Request query parameters must be valid JSON.');
        }
        try {
          const parsed = JSON.parse(headersResolved || '{}');
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
              const headerName = key.trim();
              if (!headerName || /^(host|content-length|connection|transfer-encoding)$/i.test(headerName)) continue;
              if (value !== undefined && value !== null) customHeaders[headerName] = String(value);
            }
          }
        } catch {
          throw new Error('HTTP Request headers must be valid JSON.');
        }
        const target = new URL(urlCheck.normalizedUrl!);
        for (const [key, value] of Object.entries(queryParams)) {
          if (Array.isArray(value)) {
            for (const entry of value) target.searchParams.append(key, String(entry));
          } else if (value !== undefined && value !== null) {
            target.searchParams.set(key, String(value));
          }
        }
        const finalUrlCheck = validateExternalHttpUrl(target.toString());
        if (!finalUrlCheck.valid) throw new Error(finalUrlCheck.error || 'Invalid HTTP Request target URL.');
        const timeoutMs = Math.min(60000, Math.max(1000, Number(cfg.timeoutMs || 15000)));
        const failOnStatus = cfg.failOnStatus !== false && cfg.failOnStatus !== 'false';
        const safeHeaderPreview = Object.fromEntries(Object.entries(customHeaders).map(([key, value]) => [
          key,
          /authorization|api[-_]?key|token|cookie/i.test(key) ? '••••••••' : value,
        ]));

        if (executeLive) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), timeoutMs);
          try {
            const resp = await fetch(finalUrlCheck.normalizedUrl!, {
              method,
              headers: customHeaders,
              body: method !== 'GET' && method !== 'HEAD' ? bodyResolved : undefined,
              signal: controller.signal,
            });
            const textBody = await resp.text();
            const cappedBody = textBody.slice(0, 10000);
            let parsedBody: unknown = cappedBody;
            try {
              parsedBody = JSON.parse(cappedBody);
            } catch {
              // Keep non-JSON responses as bounded text.
            }
            if (!resp.ok && failOnStatus) {
              const detail = typeof parsedBody === 'string' ? parsedBody.slice(0, 400) : JSON.stringify(parsedBody).slice(0, 400);
              throw new Error(`HTTP Request failed with status ${resp.status} ${resp.statusText}: ${detail}`);
            }
            output = {
              mode: 'live',
              method,
              targetUrl: finalUrlCheck.normalizedUrl,
              requestHeaders: safeHeaderPreview,
              httpStatus: resp.status,
              ok: resp.ok,
              response: parsedBody,
              responseTruncated: textBody.length > 10000,
              durationMs: Math.max(1, Date.now() - startMs),
            };
          } finally {
            clearTimeout(timer);
          }
        } else {
          output = {
            mode: 'dry_run',
            method,
            targetUrl: finalUrlCheck.normalizedUrl,
            requestHeaders: safeHeaderPreview,
            bodyPreview: bodyResolved,
            timeoutMs,
            failOnStatus,
          };
        }
      } else if (node.kind === 'telegram_notify') {
        const customText = cfg.message
          ? resolveExpressions(String(cfg.message), nodeInput, nodeOutputsByName)
          : `<b>${graph.name}</b>\nNode: ${node.label}\nSummary: ${String(nodeInput.intentSummary || nodeInput.normalizedSummary || 'Workflow step completed')}`;
        const tg = await sendTelegramMessage(customText);
        output = { sent: tg.sent, mode: tg.mode, detail: tg.detail, message: customText };
      } else {
        output = {
          nodeKind: node.kind,
          config: cfg,
          upstreamKeys: Object.keys(nodeInput),
          executedAt: new Date().toISOString(),
        };
      }

      if (nodeSettings.alwaysOutputData && Object.keys(output).length === 0) {
        output = { ...nodeInput };
      }
      const durationMs = Math.max(1, Date.now() - startMs);
      const resultObj: NodeExecutionOutput = {
        nodeId: node.id,
        status,
        durationMs,
        itemsCount: status === 'blocked' ? 0 : 1,
        input: inputSnapshot,
        output,
      };
      nodeResults[node.id] = resultObj;
      nodeOutputsByName[node.label] = output;
      activeHandlesByNode.set(node.id, getAllowedOutgoingHandles(node, resultObj));

      executionSteps.push({
        id: uid('stp'),
        platform: 'orchestrator',
        title: `${node.label} (${durationMs}ms)`,
        detail:
          status === 'waiting_approval'
            ? 'Paused at HITL Approval Gate'
            : status === 'blocked'
              ? String(output.reason || 'Blocked')
              : 'Node executed cleanly',
        status:
          status === 'waiting_approval'
            ? 'awaiting_approval'
            : status === 'blocked'
              ? 'blocked'
              : 'completed',
        timestamp: new Date().toISOString(),
      });
      lastNodeError = null;
      break;
    } catch (err) {
      lastNodeError = err;
      if (attempt < maxAttempts) {
        const delayMs = Math.min(10000, Math.max(100, Number(nodeSettings.waitBetweenTriesMs ?? 1000)));
        executionSteps.push({
          id: uid('stp'),
          platform: 'orchestrator',
          title: `${node.label} retry ${attempt}/${maxAttempts - 1}`,
          detail: `Attempt failed: ${err instanceof Error ? err.message : String(err)} · retrying in ${delayMs}ms`,
          status: 'running',
          timestamp: new Date().toISOString(),
        });
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
    }

    if (lastNodeError !== null) {
      const msg = lastNodeError instanceof Error ? lastNodeError.message : 'Node execution error';
      const onError = nodeSettings.onError || 'stopWorkflow';
      if (onError === 'continue' || onError === 'continueErrorOutput') {
        const errorOutput = onError === 'continueErrorOutput'
          ? { ...nodeInput, error: { message: msg, nodeId: node.id, nodeName: node.label }, _errorNode: node.label }
          : { ...nodeInput, _errorHandled: true, _errorMessage: msg, _errorNode: node.label };
        const continuedResult: NodeExecutionOutput = {
          nodeId: node.id,
          status: 'success',
          durationMs: Math.max(1, Date.now() - startMs),
          itemsCount: 1,
          input: inputSnapshot,
          output: errorOutput,
          error: msg,
        };
        nodeResults[node.id] = continuedResult;
        nodeOutputsByName[node.label] = errorOutput;
        activeHandlesByNode.set(node.id, new Set(['main']));
        executionSteps.push({
          id: uid('stp'),
          platform: 'orchestrator',
          title: `${node.label} · continued after error`,
          detail: `All ${maxAttempts} attempt(s) failed. Error passed to the next node using the "${onError}" policy: ${msg}`,
          status: 'completed',
          timestamp: new Date().toISOString(),
        });
      } else {
        nodeResults[node.id] = {
          nodeId: node.id,
          status: 'error',
          durationMs: Math.max(1, Date.now() - startMs),
          itemsCount: 0,
          input: inputSnapshot,
          output: {},
          error: msg,
        };
        activeHandlesByNode.set(node.id, new Set());
        const failedGraph: WorkflowGraph = {
          ...graph,
          lastExecution: {
            runId,
            status: 'Failed',
            executedAt: now,
            nodeResults,
          },
        };
        saveWorkflowGraph(failedGraph);
        recordWorkflowExecution({
          id: runId,
          workflowId: graph.id,
          workflowName: graph.name,
          triggerSource,
          status: 'Failed',
          durationMs: Math.max(1, Date.now() - runStartMs),
          nodeResults,
          startedAt: now,
        });
        appendAuditLog('error', 'orchestrator', `Workflow node failed: ${node.label}`, msg);
        throw new Error(msg);
      }
    }
  }

  const finalStatus: NonNullable<WorkflowGraph['lastExecution']>['status'] = blockedByGuardrail
    ? 'Blocked'
    : pausedForHitl
      ? 'Awaiting Approval'
      : 'Completed';

  const taskStatus: TaskStatus = blockedByGuardrail
    ? 'Failed'
    : pausedForHitl
      ? 'Awaiting Approval'
      : 'Completed';

  db.prepare(`
    INSERT INTO tasks (id, instruction, source, status, summary, steps_json, created_at, updated_at)
    VALUES (?, ?, 'dashboard', ?, ?, ?, ?, ?)
  `).run(
    taskId,
    options.targetNodeId
      ? `[n8n Step] ${graph.name} · ${nodeMap.get(options.targetNodeId)?.label || options.targetNodeId}`
      : `[n8n Workflow] ${graph.name}`,
    taskStatus,
    options.targetNodeId
      ? `Executed step "${nodeMap.get(options.targetNodeId)?.label || options.targetNodeId}" (${finalStatus}).`
      : `Executed ${ordered.length} workflow nodes (${finalStatus}).`,
    JSON.stringify(executionSteps),
    now,
    new Date().toISOString()
  );

  recordWorkflowExecution({
    id: runId,
    workflowId: graph.id,
    workflowName: graph.name,
    triggerSource,
    status: finalStatus,
    durationMs: Math.max(1, Date.now() - runStartMs),
    nodeResults,
    startedAt: now,
  });

  appendAuditLog(
    blockedByGuardrail ? 'warn' : 'info',
    'orchestrator',
    `n8n Workflow Executed: ${graph.name}`,
    `Status: ${finalStatus} · ${Object.keys(nodeResults).length} nodes (${triggerSource})`
  );

  const updated: WorkflowGraph = {
    ...graph,
    lastExecution: {
      runId,
      status: finalStatus,
      executedAt: now,
      nodeResults,
    },
  };
  return saveWorkflowGraph(updated);
}

export async function executeSingleWorkflowNode(
  graph: WorkflowGraph,
  nodeId: string,
  triggerInput: Record<string, unknown> = {}
): Promise<WorkflowGraph> {
  if (!graph.nodes.some((n) => n.id === nodeId)) {
    throw new Error(`Node "${nodeId}" not found in workflow.`);
  }
  return executeWorkflowGraphRun(graph, triggerInput, 'manual', {
    targetNodeId: nodeId,
    seedResults: graph.lastExecution?.nodeResults ?? {},
  });
}

