import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import type {
  AdCampaign,
  AgentTask,
  ApprovalItem,
  AuditLog,
  DashboardSnapshot,
  GuardrailConfig,
  JobApplication,
  KnowledgeDoc,
  PlatformId,
  ScheduledWorkflow,
  VaultFieldStatus,
  WhatsAppThread,
  WorkflowExecutionRecord,
  WorkflowGraph,
} from '../src/types/omniagent.ts';
import { decryptVaultSecret, encryptVaultSecret, maskSecretValue } from './guardrails.ts';

const DB_PATH = path.resolve(process.cwd(), 'omniagent.db');
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    instruction TEXT NOT NULL,
    source TEXT NOT NULL,
    status TEXT NOT NULL,
    summary TEXT NOT NULL,
    steps_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS approval_queue (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL,
    platform TEXT NOT NULL,
    action_type TEXT NOT NULL,
    risk_level TEXT NOT NULL,
    summary TEXT NOT NULL,
    reason TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    status TEXT NOT NULL,
    telegram_notified INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    resolved_at TEXT
  );

  CREATE TABLE IF NOT EXISTS credentials_vault (
    platform TEXT NOT NULL,
    field_key TEXT NOT NULL,
    label TEXT NOT NULL,
    is_secret INTEGER NOT NULL,
    encrypted_value TEXT NOT NULL,
    iv TEXT NOT NULL,
    auth_tag TEXT NOT NULL,
    masked_preview TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (platform, field_key)
  );

  CREATE TABLE IF NOT EXISTS guardrails (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    max_daily_ad_spend REAL NOT NULL,
    require_hitl_ads INTEGER NOT NULL,
    require_hitl_jobs INTEGER NOT NULL,
    require_hitl_bulk_messaging INTEGER NOT NULL,
    max_jobs_per_run INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS job_applications (
    id TEXT PRIMARY KEY,
    company TEXT NOT NULL,
    role TEXT NOT NULL,
    location TEXT NOT NULL,
    match_score INTEGER NOT NULL,
    status TEXT NOT NULL,
    applied_url TEXT NOT NULL,
    resume_version TEXT NOT NULL,
    notes TEXT NOT NULL,
    applied_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ad_campaigns (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    objective TEXT NOT NULL,
    daily_budget REAL NOT NULL,
    spent_today REAL NOT NULL,
    target_audience TEXT NOT NULL,
    status TEXT NOT NULL,
    meta_campaign_id TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS whatsapp_threads (
    id TEXT PRIMARY KEY,
    contact_name TEXT NOT NULL,
    phone_number TEXT NOT NULL,
    intent TEXT NOT NULL,
    lead_status TEXT NOT NULL,
    messages_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS knowledge_docs (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    content TEXT NOT NULL,
    uploaded_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS scheduled_workflows (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    cron_expr TEXT NOT NULL,
    platform TEXT NOT NULL,
    command_template TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    last_run_at TEXT,
    next_run_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    level TEXT NOT NULL,
    platform TEXT NOT NULL,
    event TEXT NOT NULL,
    details TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS workflow_graphs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    nodes_json TEXT NOT NULL,
    edges_json TEXT NOT NULL,
    last_execution_json TEXT,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS workflow_executions (
    id TEXT PRIMARY KEY,
    workflow_id TEXT NOT NULL,
    workflow_name TEXT NOT NULL,
    trigger_source TEXT NOT NULL,
    status TEXT NOT NULL,
    duration_ms INTEGER NOT NULL,
    node_results_json TEXT NOT NULL,
    started_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ai_gateway_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    model_priority_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS workflow_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workflow_id TEXT NOT NULL,
    version_number INTEGER NOT NULL,
    graph_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(workflow_id, version_number)
  );

  CREATE INDEX IF NOT EXISTS idx_workflow_versions_workflow
    ON workflow_versions (workflow_id, version_number DESC);
`);

export interface VaultSchemaField {
  platform: PlatformId;
  fieldKey: string;
  label: string;
  isSecret: boolean;
  envFallbackKey?: string;
}

export const VAULT_SCHEMA: VaultSchemaField[] = [
  { platform: 'telegram', fieldKey: 'bot_token', label: 'Telegram Bot Token', isSecret: true, envFallbackKey: 'TELEGRAM_BOT_TOKEN' },
  { platform: 'telegram', fieldKey: 'chat_id', label: 'Authorized Chat ID', isSecret: false, envFallbackKey: 'TELEGRAM_CHAT_ID' },
  { platform: 'youtube', fieldKey: 'oauth_token', label: 'YouTube OAuth Access Token', isSecret: true, envFallbackKey: 'YOUTUBE_ACCESS_TOKEN' },
  { platform: 'youtube', fieldKey: 'channel_id', label: 'Channel ID', isSecret: false },
  { platform: 'facebook', fieldKey: 'meta_access_token', label: 'Meta Graph Access Token', isSecret: true, envFallbackKey: 'META_ACCESS_TOKEN' },
  { platform: 'facebook', fieldKey: 'page_id', label: 'Facebook Page ID', isSecret: false, envFallbackKey: 'META_PAGE_ID' },
  { platform: 'facebook', fieldKey: 'ad_account_id', label: 'Meta Ad Account ID (act_...)', isSecret: false, envFallbackKey: 'META_AD_ACCOUNT_ID' },
  { platform: 'linkedin', fieldKey: 'oauth_token', label: 'LinkedIn OAuth Access Token', isSecret: true, envFallbackKey: 'LINKEDIN_ACCESS_TOKEN' },
  { platform: 'linkedin', fieldKey: 'li_at_cookie', label: 'Playwright Session Cookie (li_at)', isSecret: true },
  { platform: 'whatsapp', fieldKey: 'cloud_api_token', label: 'WhatsApp Cloud API Token', isSecret: true, envFallbackKey: 'WHATSAPP_ACCESS_TOKEN' },
  { platform: 'whatsapp', fieldKey: 'phone_number_id', label: 'Phone Number ID', isSecret: false, envFallbackKey: 'WHATSAPP_PHONE_NUMBER_ID' },
  { platform: 'whatsapp', fieldKey: 'verify_token', label: 'Webhook Verify Token', isSecret: true, envFallbackKey: 'WHATSAPP_VERIFY_TOKEN' },
  { platform: 'openrouter', fieldKey: 'api_key', label: 'OpenRouter Unified API Key', isSecret: true, envFallbackKey: 'OPENROUTER_API_KEY' },
];

function seedDatabaseIfEmpty() {
  const guardrailCount = db.prepare('SELECT COUNT(*) as count FROM guardrails').get() as { count: number };
  if (guardrailCount.count === 0) {
    const envMax = Number(process.env.MAX_DAILY_AD_SPEND || 50);
    db.prepare(`
      INSERT INTO guardrails (id, max_daily_ad_spend, require_hitl_ads, require_hitl_jobs, require_hitl_bulk_messaging, max_jobs_per_run)
      VALUES (1, ?, 1, 1, 1, 5)
    `).run(Number.isFinite(envMax) && envMax > 0 ? envMax : 50);
  }

  const taskCount = db.prepare('SELECT COUNT(*) as count FROM tasks').get() as { count: number };
  if (taskCount.count === 0) {
    const now = new Date();
    const minsAgo = (m: number) => new Date(now.getTime() - m * 60_000).toISOString();

    const initialTasks: AgentTask[] = [
      {
        id: 'tsk_01j9x',
        instruction: 'Upload Q4 product walkthrough video to YouTube with SEO tags, post teaser on Facebook & LinkedIn, and queue 2 remote Senior Accounting roles.',
        source: 'dashboard',
        status: 'Awaiting Approval',
        summary: 'YouTube metadata generated and scheduled; Facebook & LinkedIn teasers queued; 2 LinkedIn Easy Apply submissions paused in HITL queue.',
        steps: [
          {
            id: 'stp_1',
            platform: 'orchestrator',
            title: 'Decompose multi-platform intent',
            detail: 'Routed prompt across YouTube, Facebook Pages, LinkedIn Content, and LinkedIn Easy Apply.',
            status: 'completed',
            timestamp: minsAgo(18),
          },
          {
            id: 'stp_2',
            platform: 'youtube',
            title: 'Generate SEO metadata & upload draft',
            detail: 'Title: "Automated Financial Workflows in 2026 | Full Walkthrough" · 14 SEO tags · Unlisted preview ready.',
            status: 'completed',
            timestamp: minsAgo(17),
          },
          {
            id: 'stp_3',
            platform: 'facebook',
            title: 'Publish Facebook Page teaser post',
            detail: 'Published 140-word teaser with video link to connected Page feed.',
            status: 'completed',
            timestamp: minsAgo(16),
          },
          {
            id: 'stp_4',
            platform: 'linkedin',
            title: 'Playwright Easy Apply batch (2 matches)',
            detail: 'Paused before final submission at HITL checkpoint for user confirmation.',
            status: 'awaiting_approval',
            timestamp: minsAgo(15),
            browserLog: 'Playwright Chromium -> linkedin.com/jobs/search/?keywords=Remote+Senior+Accountant -> 2 forms prefilled -> Waiting at Submit',
          },
        ],
        createdAt: minsAgo(18),
        updatedAt: minsAgo(15),
      },
      {
        id: 'tsk_02k4m',
        instruction: 'Launch a $30/day Traffic campaign on Facebook Ads targeting SaaS Founders in US & UK.',
        source: 'telegram',
        status: 'Awaiting Approval',
        summary: 'Passed $50/day Max Spend Guardrail ($42.50 projected total). Waiting in HITL queue for ad spend authorization.',
        steps: [
          {
            id: 'stp_5',
            platform: 'orchestrator',
            title: 'Validate Max Spend Safety Guardrail',
            detail: 'Current daily active spend $12.50 + $30.00 = $42.50 (below $50.00 hard cap).',
            status: 'completed',
            timestamp: minsAgo(8),
          },
          {
            id: 'stp_6',
            platform: 'facebook',
            title: 'Stage Meta Ads Traffic campaign',
            detail: 'Audience: SaaS Founders (28-54, US/UK) · Daily Cap: $30.00 · Paused for HITL confirmation.',
            status: 'awaiting_approval',
            timestamp: minsAgo(7),
          },
        ],
        createdAt: minsAgo(8),
        updatedAt: minsAgo(7),
      },
      {
        id: 'tsk_03p8r',
        instruction: 'Answer incoming WhatsApp Business pricing inquiries using uploaded SaaS Retainer FAQ.',
        source: 'cron',
        status: 'Completed',
        summary: 'Responded to 2 client threads with RAG-grounded pricing tiers and booked 1 discovery call.',
        steps: [
          {
            id: 'stp_7',
            platform: 'whatsapp',
            title: 'Retrieve FAQ context & reply',
            detail: 'Matched "2026 Service Retainer & SLA" doc and sent qualified booking link.',
            status: 'completed',
            timestamp: minsAgo(42),
          },
        ],
        createdAt: minsAgo(43),
        updatedAt: minsAgo(42),
      },
    ];

    const insertTask = db.prepare(`
      INSERT INTO tasks (id, instruction, source, status, summary, steps_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const t of initialTasks) {
      insertTask.run(t.id, t.instruction, t.source, t.status, t.summary, JSON.stringify(t.steps), t.createdAt, t.updatedAt);
    }

    const insertApproval = db.prepare(`
      INSERT INTO approval_queue (id, task_id, platform, action_type, risk_level, summary, reason, payload_json, status, telegram_notified, created_at, resolved_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertApproval.run(
      'apr_ln_901',
      'tsk_01j9x',
      'linkedin',
      'Easy Apply Job Batch (2 Roles)',
      'high',
      'Submit tailored resume v3.2 to Northstar Ledger & Meridian Cloud Finance',
      'Autonomous LinkedIn Easy Apply submissions require human confirmation before clicking Submit.',
      JSON.stringify({
        roles: [
          { company: 'Northstar Ledger', role: 'Senior Remote Accountant', matchScore: 94, url: 'https://www.linkedin.com/jobs/view/3981204112' },
          { company: 'Meridian Cloud Finance', role: 'Lead Revenue Accountant (Remote)', matchScore: 91, url: 'https://www.linkedin.com/jobs/view/3981209874' },
        ],
        resumeVersion: 'CV_Senior_Accountant_2026.pdf',
      }),
      'pending',
      1,
      minsAgo(15),
      null
    );
    insertApproval.run(
      'apr_fb_902',
      'tsk_02k4m',
      'facebook',
      'Launch Meta Traffic Ad Campaign',
      'high',
      'Activate "Q4 SaaS Automation Traffic" at $30.00/day (US & UK)',
      'Paid Meta Ads launch commits daily financial budget and requires explicit approval.',
      JSON.stringify({
        campaignName: 'Q4 SaaS Automation Traffic',
        objective: 'Traffic',
        dailyBudget: 30,
        targetAudience: 'SaaS Founders & Ops Directors · US, UK · 28-54',
        projectedDailySpend: 42.5,
        guardrailCap: 50,
      }),
      'pending',
      1,
      minsAgo(7),
      null
    );

    const insertJob = db.prepare(`
      INSERT INTO job_applications (id, company, role, location, match_score, status, applied_url, resume_version, notes, applied_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertJob.run('job_101', 'Vanguard Ledger Labs', 'Remote Staff Accountant', 'Remote (US/EU)', 95, 'Interview', 'https://www.linkedin.com/jobs/view/3978102211', 'CV_Senior_Accountant_2026.pdf', 'Playwright Easy Apply completed · Recruiter replied', minsAgo(1440));
    insertJob.run('job_102', 'Aether Payroll Systems', 'Senior Accounting Analyst', 'Remote (Global)', 92, 'Applied', 'https://www.linkedin.com/jobs/view/3979445100', 'CV_Senior_Accountant_2026.pdf', 'Submitted with tailored cover note', minsAgo(720));
    insertJob.run('job_103', 'Kestrel Cloud ERP', 'Revenue Operations Accountant', 'Remote (North America)', 89, 'Applied', 'https://www.linkedin.com/jobs/view/3980114820', 'CV_Senior_Accountant_2026.pdf', 'Auto-answered 4 screening questions', minsAgo(360));
    insertJob.run('job_104', 'Northstar Ledger', 'Senior Remote Accountant', 'Remote (Global)', 94, 'Awaiting Approval', 'https://www.linkedin.com/jobs/view/3981204112', 'CV_Senior_Accountant_2026.pdf', 'Prefilled via Playwright · Waiting in HITL queue', minsAgo(15));
    insertJob.run('job_105', 'Meridian Cloud Finance', 'Lead Revenue Accountant', 'Remote (US/UK)', 91, 'Awaiting Approval', 'https://www.linkedin.com/jobs/view/3981209874', 'CV_Senior_Accountant_2026.pdf', 'Prefilled via Playwright · Waiting in HITL queue', minsAgo(15));

    const insertCampaign = db.prepare(`
      INSERT INTO ad_campaigns (id, name, objective, daily_budget, spent_today, target_audience, status, meta_campaign_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertCampaign.run('cmp_01', 'B2B Automation Demo Leads', 'Leads', 12.5, 9.8, 'Operations Managers · US & Canada · 25-50', 'Active', '12021488901234', minsAgo(2880));
    insertCampaign.run('cmp_02', 'Q4 SaaS Automation Traffic', 'Traffic', 30.0, 0.0, 'SaaS Founders & Ops Directors · US, UK · 28-54', 'Awaiting Approval', 'pending_apr_fb_902', minsAgo(7));
    insertCampaign.run('cmp_03', 'Founder Walkthrough Awareness', 'Awareness', 15.0, 2.7, 'Tech Startup Executives · EU & UK', 'Paused', '12021488774109', minsAgo(4320));

    const insertDoc = db.prepare(`
      INSERT INTO knowledge_docs (id, title, category, content, uploaded_at)
      VALUES (?, ?, ?, ?, ?)
    `);
    insertDoc.run(
      'doc_01',
      '2026 Service Retainer & SLA Pricing',
      'Pricing',
      'OmniAgent automation retainers start at $1,500/month for single-brand deployment and $3,200/month for multi-channel ad + CRM orchestration. Onboarding completes within 48 business hours. Discovery calls can be booked directly at https://cal.example.com/omniagent-30m.',
      minsAgo(5000)
    );
    insertDoc.run(
      'doc_02',
      'Ad Spend Safety & Compliance Policy',
      'Operations',
      'All paid Meta Ad campaigns enforce a strict hard-coded daily spend guardrail. High-risk actions including paid ad launches, bulk WhatsApp broadcasts, and external job applications pause for human-in-the-loop approval via Dashboard or Telegram.',
      minsAgo(4800)
    );

    const insertWa = db.prepare(`
      INSERT INTO whatsapp_threads (id, contact_name, phone_number, intent, lead_status, messages_json, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    insertWa.run(
      'wa_01',
      'Elena Rostova',
      '+1 (415) 890-3312',
      'Retainer pricing & onboarding timeline',
      'Booked',
      JSON.stringify([
        { sender: 'client', text: 'Hi! How much is your monthly automation retainer and how fast can we onboard?', timestamp: minsAgo(45) },
        { sender: 'agent', text: 'Hi Elena — our single-brand automation retainer starts at $1,500/month ($3,200/month for full multi-channel orchestration), and onboarding completes within 48 business hours. You can lock a 30-min discovery slot here: https://cal.example.com/omniagent-30m.', timestamp: minsAgo(42), ragSource: '2026 Service Retainer & SLA Pricing' },
      ]),
      minsAgo(42)
    );
    insertWa.run(
      'wa_02',
      'Marcus Vance',
      '+44 7700 900412',
      'Meta Ads spend guardrail inquiry',
      'Qualified',
      JSON.stringify([
        { sender: 'client', text: 'Can your assistant cap our daily Facebook Ads spend automatically?', timestamp: minsAgo(120) },
        { sender: 'agent', text: 'Yes, Marcus. Every Meta Ads action passes through a strict daily spend guardrail and pauses for your one-tap Telegram or Dashboard approval before launching.', timestamp: minsAgo(118), ragSource: 'Ad Spend Safety & Compliance Policy' },
      ]),
      minsAgo(118)
    );

    const insertWorkflow = db.prepare(`
      INSERT INTO scheduled_workflows (id, name, cron_expr, platform, command_template, enabled, last_run_at, next_run_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertWorkflow.run('wf_01', 'Morning LinkedIn Easy Apply Scan', '0 9 * * 1-5', 'linkedin', 'Search 5 remote Senior Accountant jobs matching CV and queue top matches for HITL approval.', 1, minsAgo(320), 'Tomorrow 09:00 UTC');
    insertWorkflow.run('wf_02', 'Daily Ad Spend & ROAS Guardrail Audit', '0 18 * * *', 'facebook', 'Audit active Meta campaigns against the daily spend cap and send summary to Telegram.', 1, minsAgo(42), 'Today 18:00 UTC');
    insertWorkflow.run('wf_03', 'WhatsApp Unread Lead Digest', '*/30 * * * *', 'whatsapp', 'Classify unanswered WhatsApp inquiries against FAQ docs and flag hot leads.', 1, minsAgo(12), 'In 18 min');

    const insertLog = db.prepare(`
      INSERT INTO audit_logs (id, level, platform, event, details, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    insertLog.run('log_01', 'info', 'orchestrator', 'Gemini Router initialized', 'Function calling schema loaded for 6 sub-agents.', minsAgo(180));
    insertLog.run('log_02', 'warn', 'guardrail', 'HITL Approval Triggered', 'LinkedIn Easy Apply batch (2 roles) paused before final submission.', minsAgo(15));
    insertLog.run('log_03', 'warn', 'guardrail', 'HITL Approval Triggered', 'Meta Traffic campaign ($30.00/day) paused awaiting operator authorization.', minsAgo(7));
    insertLog.run('log_04', 'info', 'whatsapp', 'RAG Auto-Reply Sent', 'Answered Elena Rostova using "2026 Service Retainer & SLA Pricing".', minsAgo(42));
  }
}

seedDatabaseIfEmpty();

function seedWorkflowGraphsIfEmpty() {
  const countRow = db
    .prepare('SELECT COUNT(*) as count FROM workflow_graphs')
    .get() as { count: number };
  if (countRow.count > 0) return;

  const now = new Date().toISOString();
  const templates: WorkflowGraph[] = [
    {
      id: 'wfg_omni_launch',
      name: 'YouTube + Social + LinkedIn Auto-Apply',
      description:
        'Webhook or Telegram command triggers Gemini AI Router to publish YouTube SEO video, cross-post to Facebook & LinkedIn, and queue Easy Apply via HITL.',
      active: true,
      nodes: [
        {
          id: 'n_trig_1',
          kind: 'telegram_trigger',
          category: 'trigger',
          label: 'Telegram Bot Trigger',
          subtitle: 'Text or voice command',
          position: { x: 60, y: 190 },
          config: { updates: 'message,callback_query' },
        },
        {
          id: 'n_ai_1',
          kind: 'gemini_ai_agent',
          category: 'ai',
          label: 'AI Agent (Auto Router)',
          subtitle: 'OpenRouter · 20-model fallback',
          position: { x: 350, y: 190 },
          config: {
            systemPrompt: 'Generate YouTube SEO tags, Facebook/LinkedIn copy, and extract LinkedIn job query.',
          },
        },
        {
          id: 'n_yt_1',
          kind: 'youtube_upload',
          category: 'action',
          label: 'YouTube SEO & Upload',
          subtitle: 'YouTube Data API v3',
          position: { x: 650, y: 55 },
          config: { visibility: 'Unlisted', generateSeo: true },
        },
        {
          id: 'n_fb_1',
          kind: 'facebook_post',
          category: 'action',
          label: 'Facebook Page Post',
          subtitle: 'Meta Graph API /feed',
          position: { x: 650, y: 190 },
          config: { postType: 'Reel Teaser' },
        },
        {
          id: 'n_hitl_1',
          kind: 'hitl_approval',
          category: 'logic',
          label: 'HITL Approval Gate',
          subtitle: 'Telegram + Dashboard sign-off',
          position: { x: 650, y: 335 },
          config: { channel: 'Dashboard + Telegram', timeoutHours: 24 },
        },
        {
          id: 'n_li_1',
          kind: 'linkedin_easy_apply',
          category: 'action',
          label: 'LinkedIn Easy Apply',
          subtitle: 'Playwright browser-use',
          position: { x: 950, y: 335 },
          config: {
            jobQuery: 'Remote Senior Accountant',
            count: 3,
            resumeVersion: 'CV_Senior_Accountant_2026.pdf',
          },
        },
      ],
      edges: [
        { id: 'e_1', source: 'n_trig_1', target: 'n_ai_1' },
        { id: 'e_2', source: 'n_ai_1', target: 'n_yt_1' },
        { id: 'e_3', source: 'n_ai_1', target: 'n_fb_1' },
        { id: 'e_4', source: 'n_ai_1', target: 'n_hitl_1' },
        { id: 'e_5', source: 'n_hitl_1', target: 'n_li_1' },
      ],
      lastExecution: null,
      updatedAt: now,
    },
    {
      id: 'wfg_meta_ads_guard',
      name: 'Meta Ads Spend Guardrail Pipeline',
      description:
        'Validates requested daily ad budget against the hard spend cap before pausing at HITL Approval Gate and launching Meta Ads.',
      active: true,
      nodes: [
        {
          id: 'n_wh_1',
          kind: 'webhook_trigger',
          category: 'trigger',
          label: 'Webhook Trigger',
          subtitle: 'POST /webhooks/ads',
          position: { x: 60, y: 180 },
          config: { method: 'POST', path: 'ads-launch' },
        },
        {
          id: 'n_if_1',
          kind: 'guardrail_if',
          category: 'logic',
          label: 'IF / Spend Guardrail',
          subtitle: 'Daily cap <= $50/day',
          position: { x: 350, y: 180 },
          config: { maxDailySpendUsd: 50 },
        },
        {
          id: 'n_hitl_2',
          kind: 'hitl_approval',
          category: 'logic',
          label: 'HITL Approval Gate',
          subtitle: 'Confirm ad spend',
          position: { x: 650, y: 180 },
          config: { channel: 'Dashboard + Telegram', timeoutHours: 12 },
        },
        {
          id: 'n_ads_1',
          kind: 'meta_ad_campaign',
          category: 'action',
          label: 'Meta Ads Campaign',
          subtitle: 'Traffic / Leads API',
          position: { x: 950, y: 180 },
          config: {
            campaignName: 'Automated Growth Traffic',
            objective: 'Traffic',
            dailyBudgetUsd: 25,
            targetAudience: 'SaaS Founders · US & UK',
          },
        },
      ],
      edges: [
        { id: 'e_m1', source: 'n_wh_1', target: 'n_if_1' },
        { id: 'e_m2', source: 'n_if_1', target: 'n_hitl_2' },
        { id: 'e_m3', source: 'n_hitl_2', target: 'n_ads_1' },
      ],
      lastExecution: null,
      updatedAt: now,
    },
    {
      id: 'wfg_wa_rag',
      name: 'WhatsApp RAG Lead Qualifier',
      description:
        'Listens to WhatsApp Cloud API messages, retrieves matching FAQ documents, drafts a Gemini reply, and notifies Telegram for hot leads.',
      active: true,
      nodes: [
        {
          id: 'n_wa_trig',
          kind: 'whatsapp_trigger',
          category: 'trigger',
          label: 'WhatsApp Inbound',
          subtitle: 'Cloud API message event',
          position: { x: 60, y: 180 },
          config: { event: 'messages' },
        },
        {
          id: 'n_rag_1',
          kind: 'rag_lookup',
          category: 'ai',
          label: 'FAQ Vector / RAG',
          subtitle: 'Match uploaded knowledge docs',
          position: { x: 350, y: 180 },
          config: { topK: 2 },
        },
        {
          id: 'n_ai_wa',
          kind: 'gemini_ai_agent',
          category: 'ai',
          label: 'AI Agent (Auto Router)',
          subtitle: 'Draft grounded reply',
          position: { x: 640, y: 180 },
          config: {
            systemPrompt: 'Answer client inquiry concisely using retrieved FAQ docs and qualify the lead.',
          },
        },
        {
          id: 'n_wa_rep',
          kind: 'whatsapp_reply',
          category: 'action',
          label: 'WhatsApp Cloud Reply',
          subtitle: 'Auto-reply & log lead',
          position: { x: 930, y: 110 },
          config: { isBulkBroadcast: false },
        },
        {
          id: 'n_tg_not',
          kind: 'telegram_notify',
          category: 'action',
          label: 'Telegram Notify',
          subtitle: 'Alert operator on booking',
          position: { x: 930, y: 260 },
          config: { parseMode: 'HTML' },
        },
      ],
      edges: [
        { id: 'e_w1', source: 'n_wa_trig', target: 'n_rag_1' },
        { id: 'e_w2', source: 'n_rag_1', target: 'n_ai_wa' },
        { id: 'e_w3', source: 'n_ai_wa', target: 'n_wa_rep' },
        { id: 'e_w4', source: 'n_ai_wa', target: 'n_tg_not' },
      ],
      lastExecution: null,
      updatedAt: now,
    },
  ];

  const insert = db.prepare(`
    INSERT INTO workflow_graphs (id, name, description, active, nodes_json, edges_json, last_execution_json, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, NULL, ?)
  `);
  for (const wf of templates) {
    insert.run(
      wf.id,
      wf.name,
      wf.description,
      wf.active ? 1 : 0,
      JSON.stringify(wf.nodes),
      JSON.stringify(wf.edges),
      wf.updatedAt
    );
  }
}

seedWorkflowGraphsIfEmpty();

function ensureCompleteShowcaseWorkflow() {
  const verRow = db.prepare('PRAGMA user_version').get() as { user_version: number };
  if (verRow.user_version >= 1) return;

  const now = new Date().toISOString();
  const showcase: WorkflowGraph = {
    id: 'wfg_complete_n8n',
    name: 'Complete AI Lead-to-Action n8n Pipeline',
    description:
      'End-to-end branching n8n workflow: Webhook Intake -> Gemini Text Classifier -> Switch Router (True: AI Agent + JS Code -> Telegram | False: FAQ RAG -> WhatsApp Reply).',
    active: true,
    nodes: [
      {
        id: 'n_c1',
        kind: 'webhook_trigger',
        category: 'trigger',
        label: 'Webhook Trigger',
        subtitle: 'POST /api/hooks/lead-intake',
        position: { x: 60, y: 200 },
        config: {
          method: 'POST',
          path: 'lead-intake',
          testPayloadJson:
            '{"query":"Need urgent multi-platform ad + WhatsApp automation setup for Q1","contactName":"Sarah Chen"}',
        },
      },
      {
        id: 'n_c2',
        kind: 'ai_classifier',
        category: 'ai',
        label: 'Text Classifier',
        subtitle: 'Categorize Hot Lead vs Support',
        position: { x: 350, y: 200 },
        config: {
          categories: 'Hot Lead, Support, Billing',
          inputField: 'query',
        },
      },
      {
        id: 'n_c3',
        kind: 'switch_router',
        category: 'logic',
        label: 'Switch Router',
        subtitle: 'Route Hot Lead vs FAQ',
        position: { x: 640, y: 200 },
        config: {
          routeField: 'category',
          matchValue: 'Hot Lead',
        },
      },
      {
        id: 'n_c4',
        kind: 'gemini_ai_agent',
        category: 'ai',
        label: 'AI Agent (Auto Router)',
        subtitle: 'Draft VIP proposal & summary',
        position: { x: 940, y: 75 },
        config: {
          systemPrompt:
            'Draft a concise VIP onboarding pitch and action summary for lead inquiry: {{ $json.query }}',
        },
      },
      {
        id: 'n_c5',
        kind: 'code_js',
        category: 'logic',
        label: 'Code (JavaScript)',
        subtitle: 'Enrich priority & SLA tag',
        position: { x: 1230, y: 75 },
        config: {
          jsCode:
            "return {\n  ...$json,\n  leadPriority: 'P1',\n  slaWindow: '15 mins',\n  routedAt: new Date().toISOString()\n};",
        },
      },
      {
        id: 'n_c6',
        kind: 'telegram_notify',
        category: 'action',
        label: 'Telegram Notify',
        subtitle: 'Alert sales operator',
        position: { x: 1520, y: 75 },
        config: {
          parseMode: 'HTML',
          message:
            '<b>Hot Lead ({{ $json.leadPriority }})</b>\nSummary: {{ $json.intentSummary }}',
        },
      },
      {
        id: 'n_c7',
        kind: 'rag_lookup',
        category: 'ai',
        label: 'FAQ Vector / RAG',
        subtitle: 'Match uploaded knowledge docs',
        position: { x: 940, y: 315 },
        config: { topK: 2 },
      },
      {
        id: 'n_c8',
        kind: 'whatsapp_reply',
        category: 'action',
        label: 'WhatsApp Cloud Reply',
        subtitle: 'Send grounded FAQ reply',
        position: { x: 1230, y: 315 },
        config: { isBulkBroadcast: false },
      },
    ],
    edges: [
      { id: 'e_c1', source: 'n_c1', target: 'n_c2', sourceHandle: 'main' },
      { id: 'e_c2', source: 'n_c2', target: 'n_c3', sourceHandle: 'main' },
      { id: 'e_c3', source: 'n_c3', target: 'n_c4', sourceHandle: 'true' },
      { id: 'e_c4', source: 'n_c4', target: 'n_c5', sourceHandle: 'main' },
      { id: 'e_c5', source: 'n_c5', target: 'n_c6', sourceHandle: 'main' },
      { id: 'e_c6', source: 'n_c3', target: 'n_c7', sourceHandle: 'false' },
      { id: 'e_c7', source: 'n_c7', target: 'n_c8', sourceHandle: 'main' },
    ],
    lastExecution: null,
    updatedAt: now,
  };

  db.prepare(`
    INSERT OR IGNORE INTO workflow_graphs (id, name, description, active, nodes_json, edges_json, last_execution_json, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, NULL, ?)
  `).run(
    showcase.id,
    showcase.name,
    showcase.description,
    1,
    JSON.stringify(showcase.nodes),
    JSON.stringify(showcase.edges),
    now
  );
  db.exec('PRAGMA user_version = 1;');
}

ensureCompleteShowcaseWorkflow();

function migrateExistingAiNodeLabels() {
  const rows = db.prepare('SELECT id, nodes_json FROM workflow_graphs').all() as Array<{
    id: string;
    nodes_json: string;
  }>;
  for (const row of rows) {
    try {
      const nodes = JSON.parse(row.nodes_json) as Array<{
        kind?: string;
        label?: string;
        subtitle?: string;
        config?: Record<string, unknown>;
      }>;
      let changed = false;
      for (const node of nodes) {
        if (node.kind !== 'gemini_ai_agent') continue;
        if (node.label?.includes('Gemini')) {
          node.label = 'AI Agent (Auto Router)';
          changed = true;
        }
        if (node.subtitle?.includes('gemini-4-hydrogen')) {
          node.subtitle = 'OpenRouter · 20-model fallback';
          changed = true;
        }
        if (node.config?.model === 'gemini-4-hydrogen') {
          delete node.config.model;
          changed = true;
        }
      }
      if (changed) {
        db.prepare('UPDATE workflow_graphs SET nodes_json = ? WHERE id = ?')
          .run(JSON.stringify(nodes), row.id);
      }
    } catch {
      // Leave malformed legacy workflow rows untouched; the workflow editor can still report them.
    }
  }
}

migrateExistingAiNodeLabels();

function seedInitialWorkflowVersions() {
  const rows = db.prepare(`
    SELECT id, name, description, active, nodes_json, edges_json, updated_at
    FROM workflow_graphs
  `).all() as Array<{
    id: string;
    name: string;
    description: string;
    active: number;
    nodes_json: string;
    edges_json: string;
    updated_at: string;
  }>;
  const hasVersion = db.prepare(
    'SELECT 1 as found FROM workflow_versions WHERE workflow_id = ? LIMIT 1'
  );
  const insertVersion = db.prepare(`
    INSERT OR IGNORE INTO workflow_versions (workflow_id, version_number, graph_json, created_at)
    VALUES (?, 1, ?, ?)
  `);
  for (const row of rows) {
    if (hasVersion.get(row.id)) continue;
    try {
      const snapshot = {
        name: row.name,
        description: row.description,
        active: Boolean(row.active),
        nodes: JSON.parse(row.nodes_json),
        edges: JSON.parse(row.edges_json),
      };
      insertVersion.run(row.id, JSON.stringify(snapshot), row.updated_at || new Date().toISOString());
    } catch {
      // Keep malformed legacy rows intact; they can be repaired in the workflow editor.
    }
  }
}

seedInitialWorkflowVersions();

export interface WorkflowVersionRecord {
  version: number;
  createdAt: string;
  name: string;
  description: string;
  active: boolean;
  nodeCount: number;
  edgeCount: number;
  graph: Pick<WorkflowGraph, 'name' | 'description' | 'active' | 'nodes' | 'edges'>;
}

export function saveWorkflowGraph(graph: WorkflowGraph): WorkflowGraph {
  const now = new Date().toISOString();
  const previous = db.prepare(
    'SELECT name, description, active, nodes_json, edges_json FROM workflow_graphs WHERE id = ?'
  ).get(graph.id) as {
    name: string;
    description: string;
    active: number;
    nodes_json: string;
    edges_json: string;
  } | undefined;
  const nextVersionPayload = {
    name: graph.name,
    description: graph.description,
    active: graph.active,
    nodes: graph.nodes,
    edges: graph.edges,
  };
  const previousPayload = previous ? {
    name: previous.name,
    description: previous.description,
    active: Boolean(previous.active),
    nodes: JSON.parse(previous.nodes_json),
    edges: JSON.parse(previous.edges_json),
  } : null;
  const versionChanged = !previousPayload || JSON.stringify(previousPayload) !== JSON.stringify(nextVersionPayload);

  db.prepare(`
    INSERT INTO workflow_graphs (id, name, description, active, nodes_json, edges_json, last_execution_json, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      description = excluded.description,
      active = excluded.active,
      nodes_json = excluded.nodes_json,
      edges_json = excluded.edges_json,
      last_execution_json = excluded.last_execution_json,
      updated_at = excluded.updated_at
  `).run(
    graph.id,
    graph.name,
    graph.description,
    graph.active ? 1 : 0,
    JSON.stringify(graph.nodes),
    JSON.stringify(graph.edges),
    graph.lastExecution ? JSON.stringify(graph.lastExecution) : null,
    now
  );

  if (versionChanged) {
    const maxRow = db.prepare(
      'SELECT COALESCE(MAX(version_number), 0) as current FROM workflow_versions WHERE workflow_id = ?'
    ).get(graph.id) as { current: number };
    const version = Number(maxRow.current || 0) + 1;
    db.prepare(`
      INSERT INTO workflow_versions (workflow_id, version_number, graph_json, created_at)
      VALUES (?, ?, ?, ?)
    `).run(graph.id, version, JSON.stringify(nextVersionPayload), now);
    db.prepare(`
      DELETE FROM workflow_versions
      WHERE workflow_id = ? AND version_number <= ?
    `).run(graph.id, Math.max(0, version - 50));
  }
  return { ...graph, updatedAt: now };
}

export function getWorkflowVersionHistory(workflowId: string): WorkflowVersionRecord[] {
  const rows = db.prepare(`
    SELECT version_number, graph_json, created_at
    FROM workflow_versions
    WHERE workflow_id = ?
    ORDER BY version_number DESC
    LIMIT 50
  `).all(workflowId) as Array<{
    version_number: number;
    graph_json: string;
    created_at: string;
  }>;
  return rows.map((row) => {
    const graph = JSON.parse(row.graph_json) as WorkflowVersionRecord['graph'];
    return {
      version: row.version_number,
      createdAt: row.created_at,
      name: graph.name,
      description: graph.description,
      active: graph.active,
      nodeCount: graph.nodes.length,
      edgeCount: graph.edges.length,
      graph,
    };
  });
}

export function getWorkflowVersionSnapshot(workflowId: string, version: number): WorkflowVersionRecord['graph'] | null {
  const row = db.prepare(`
    SELECT graph_json FROM workflow_versions WHERE workflow_id = ? AND version_number = ?
  `).get(workflowId, version) as { graph_json: string } | undefined;
  if (!row) return null;
  return JSON.parse(row.graph_json) as WorkflowVersionRecord['graph'];
}

export function deleteWorkflowGraph(id: string): void {
  db.prepare('DELETE FROM workflow_versions WHERE workflow_id = ?').run(id);
  db.prepare('DELETE FROM workflow_graphs WHERE id = ?').run(id);
}

export function getWorkflowGraphById(id: string): WorkflowGraph | null {
  const row = db.prepare('SELECT * FROM workflow_graphs WHERE id = ?').get(id) as
    | {
        id: string;
        name: string;
        description: string;
        active: number;
        nodes_json: string;
        edges_json: string;
        last_execution_json: string | null;
        updated_at: string;
      }
    | undefined;
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    active: Boolean(row.active),
    nodes: JSON.parse(row.nodes_json),
    edges: JSON.parse(row.edges_json),
    lastExecution: row.last_execution_json ? JSON.parse(row.last_execution_json) : null,
    updatedAt: row.updated_at,
  };
}

export function getAllWorkflowGraphs(): WorkflowGraph[] {
  const rows = db.prepare('SELECT * FROM workflow_graphs ORDER BY updated_at DESC').all() as Array<{
    id: string;
    name: string;
    description: string;
    active: number;
    nodes_json: string;
    edges_json: string;
    last_execution_json: string | null;
    updated_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    active: Boolean(r.active),
    nodes: JSON.parse(r.nodes_json),
    edges: JSON.parse(r.edges_json),
    lastExecution: r.last_execution_json ? JSON.parse(r.last_execution_json) : null,
    updatedAt: r.updated_at,
  }));
}

export function recordWorkflowExecution(rec: WorkflowExecutionRecord): void {
  db.prepare(`
    INSERT INTO workflow_executions (id, workflow_id, workflow_name, trigger_source, status, duration_ms, node_results_json, started_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    rec.id,
    rec.workflowId,
    rec.workflowName,
    rec.triggerSource,
    rec.status,
    rec.durationMs,
    JSON.stringify(rec.nodeResults),
    rec.startedAt
  );
}

export function getGuardrailConfig(): GuardrailConfig {
  const row = db.prepare('SELECT * FROM guardrails WHERE id = 1').get() as {
    max_daily_ad_spend: number;
    require_hitl_ads: number;
    require_hitl_jobs: number;
    require_hitl_bulk_messaging: number;
    max_jobs_per_run: number;
  };
  return {
    maxDailyAdSpend: row.max_daily_ad_spend,
    requireHitlAds: Boolean(row.require_hitl_ads),
    requireHitlJobs: Boolean(row.require_hitl_jobs),
    requireHitlBulkMessaging: Boolean(row.require_hitl_bulk_messaging),
    maxJobsPerRun: row.max_jobs_per_run,
  };
}

export function updateGuardrailConfig(next: GuardrailConfig): GuardrailConfig {
  db.prepare(`
    UPDATE guardrails
    SET max_daily_ad_spend = ?,
        require_hitl_ads = ?,
        require_hitl_jobs = ?,
        require_hitl_bulk_messaging = ?,
        max_jobs_per_run = ?
    WHERE id = 1
  `).run(
    next.maxDailyAdSpend,
    next.requireHitlAds ? 1 : 0,
    next.requireHitlJobs ? 1 : 0,
    next.requireHitlBulkMessaging ? 1 : 0,
    next.maxJobsPerRun
  );
  return getGuardrailConfig();
}

export function getVaultFieldStatuses(): VaultFieldStatus[] {
  const rows = db.prepare('SELECT * FROM credentials_vault').all() as Array<{
    platform: PlatformId;
    field_key: string;
    masked_preview: string;
    updated_at: string;
  }>;
  const rowMap = new Map(rows.map((r) => [`${r.platform}:${r.field_key}`, r]));

  return VAULT_SCHEMA.map((schema) => {
    const dbRow = rowMap.get(`${schema.platform}:${schema.fieldKey}`);
    const envVal = schema.envFallbackKey ? process.env[schema.envFallbackKey]?.trim() : '';
    if (dbRow) {
      return {
        platform: schema.platform,
        fieldKey: schema.fieldKey,
        label: schema.label,
        isSecret: schema.isSecret,
        configured: true,
        maskedPreview: dbRow.masked_preview,
        updatedAt: dbRow.updated_at,
      };
    }
    if (envVal) {
      return {
        platform: schema.platform,
        fieldKey: schema.fieldKey,
        label: schema.label,
        isSecret: schema.isSecret,
        configured: true,
        maskedPreview: schema.isSecret ? maskSecretValue(envVal) : envVal,
        updatedAt: 'Environment',
      };
    }
    return {
      platform: schema.platform,
      fieldKey: schema.fieldKey,
      label: schema.label,
      isSecret: schema.isSecret,
      configured: false,
      maskedPreview: '',
      updatedAt: null,
    };
  });
}

export function saveVaultField(
  platform: PlatformId,
  fieldKey: string,
  plaintextValue: string
): void {
  const schema = VAULT_SCHEMA.find(
    (f) => f.platform === platform && f.fieldKey === fieldKey
  );
  if (!schema) {
    throw new Error(`Unsupported vault field: ${platform}.${fieldKey}`);
  }
  const trimmed = plaintextValue.trim();
  if (!trimmed) {
    db.prepare('DELETE FROM credentials_vault WHERE platform = ? AND field_key = ?').run(
      platform,
      fieldKey
    );
    return;
  }
  const encrypted = encryptVaultSecret(trimmed);
  const masked = schema.isSecret ? maskSecretValue(trimmed) : trimmed;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO credentials_vault (platform, field_key, label, is_secret, encrypted_value, iv, auth_tag, masked_preview, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(platform, field_key) DO UPDATE SET
      encrypted_value = excluded.encrypted_value,
      iv = excluded.iv,
      auth_tag = excluded.auth_tag,
      masked_preview = excluded.masked_preview,
      updated_at = excluded.updated_at
  `).run(
    platform,
    fieldKey,
    schema.label,
    schema.isSecret ? 1 : 0,
    encrypted.encryptedValue,
    encrypted.iv,
    encrypted.authTag,
    masked,
    now
  );
}

export function getDecryptedVaultSecret(
  platform: PlatformId,
  fieldKey: string
): string | null {
  const row = db
    .prepare('SELECT encrypted_value, iv, auth_tag FROM credentials_vault WHERE platform = ? AND field_key = ?')
    .get(platform, fieldKey) as
    | { encrypted_value: string; iv: string; auth_tag: string }
    | undefined;
  if (row) {
    const val = decryptVaultSecret(row.encrypted_value, row.iv, row.auth_tag);
    if (val) return val;
  }
  const schema = VAULT_SCHEMA.find(
    (f) => f.platform === platform && f.fieldKey === fieldKey
  );
  if (schema?.envFallbackKey) {
    const envVal = process.env[schema.envFallbackKey]?.trim();
    if (envVal) return envVal;
  }
  return null;
}

export function getAiGatewayModelPriority(): string[] {
  const row = db.prepare('SELECT model_priority_json FROM ai_gateway_settings WHERE id = 1').get() as
    | { model_priority_json: string }
    | undefined;
  if (!row) return [];
  try {
    const parsed = JSON.parse(row.model_priority_json);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string').slice(0, 20) : [];
  } catch {
    return [];
  }
}

export function saveAiGatewayModelPriority(models: string[]): string[] {
  const clean = models
    .filter((item): item is string => typeof item === 'string' && /^[a-z0-9_.-]+\/[a-zA-Z0-9_.:/-]+$/.test(item))
    .filter((item, index, list) => list.indexOf(item) === index)
    .slice(0, 20);
  if (clean.length === 0) throw new Error('Select at least one valid OpenRouter model.');
  db.prepare(`
    INSERT INTO ai_gateway_settings (id, model_priority_json, updated_at)
    VALUES (1, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      model_priority_json = excluded.model_priority_json,
      updated_at = excluded.updated_at
  `).run(JSON.stringify(clean), new Date().toISOString());
  return clean;
}

export function appendAuditLog(
  level: AuditLog['level'],
  platform: AuditLog['platform'],
  event: string,
  details: string
): void {
  const id = `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  db.prepare(`
    INSERT INTO audit_logs (id, level, platform, event, details, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, level, platform, event, details, new Date().toISOString());
}

export function getDashboardSnapshot(): DashboardSnapshot {
  const tasksRows = db.prepare('SELECT * FROM tasks ORDER BY created_at DESC LIMIT 30').all() as Array<{
    id: string;
    instruction: string;
    source: AgentTask['source'];
    status: AgentTask['status'];
    summary: string;
    steps_json: string;
    created_at: string;
    updated_at: string;
  }>;

  const approvalsRows = db.prepare('SELECT * FROM approval_queue ORDER BY created_at DESC LIMIT 50').all() as Array<{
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
  }>;

  const jobsRows = db.prepare('SELECT * FROM job_applications ORDER BY applied_at DESC LIMIT 50').all() as Array<{
    id: string;
    company: string;
    role: string;
    location: string;
    match_score: number;
    status: JobApplication['status'];
    applied_url: string;
    resume_version: string;
    notes: string;
    applied_at: string;
  }>;

  const campaignRows = db.prepare('SELECT * FROM ad_campaigns ORDER BY created_at DESC LIMIT 50').all() as Array<{
    id: string;
    name: string;
    objective: AdCampaign['objective'];
    daily_budget: number;
    spent_today: number;
    target_audience: string;
    status: AdCampaign['status'];
    meta_campaign_id: string;
    created_at: string;
  }>;

  const waRows = db.prepare('SELECT * FROM whatsapp_threads ORDER BY updated_at DESC LIMIT 30').all() as Array<{
    id: string;
    contact_name: string;
    phone_number: string;
    intent: string;
    lead_status: WhatsAppThread['leadStatus'];
    messages_json: string;
    updated_at: string;
  }>;

  const docRows = db.prepare('SELECT * FROM knowledge_docs ORDER BY uploaded_at DESC LIMIT 30').all() as Array<{
    id: string;
    title: string;
    category: string;
    content: string;
    uploaded_at: string;
  }>;

  const workflowRows = db.prepare('SELECT * FROM scheduled_workflows ORDER BY name ASC').all() as Array<{
    id: string;
    name: string;
    cron_expr: string;
    platform: ScheduledWorkflow['platform'];
    command_template: string;
    enabled: number;
    last_run_at: string | null;
    next_run_at: string;
  }>;

  const workflowGraphRows = db
    .prepare('SELECT * FROM workflow_graphs ORDER BY updated_at DESC')
    .all() as Array<{
    id: string;
    name: string;
    description: string;
    active: number;
    nodes_json: string;
    edges_json: string;
    last_execution_json: string | null;
    updated_at: string;
  }>;

  const workflowExecRows = db
    .prepare('SELECT * FROM workflow_executions ORDER BY started_at DESC LIMIT 60')
    .all() as Array<{
    id: string;
    workflow_id: string;
    workflow_name: string;
    trigger_source: WorkflowExecutionRecord['triggerSource'];
    status: WorkflowExecutionRecord['status'];
    duration_ms: number;
    node_results_json: string;
    started_at: string;
  }>;

  const logRows = db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 60').all() as Array<{
    id: string;
    level: AuditLog['level'];
    platform: AuditLog['platform'];
    event: string;
    details: string;
    created_at: string;
  }>;

  return {
    tasks: tasksRows.map((r) => ({
      id: r.id,
      instruction: r.instruction,
      source: r.source,
      status: r.status,
      summary: r.summary,
      steps: JSON.parse(r.steps_json),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    })),
    approvals: approvalsRows.map((r) => ({
      id: r.id,
      taskId: r.task_id,
      platform: r.platform,
      actionType: r.action_type,
      riskLevel: r.risk_level,
      summary: r.summary,
      reason: r.reason,
      payload: JSON.parse(r.payload_json),
      status: r.status,
      telegramNotified: Boolean(r.telegram_notified),
      createdAt: r.created_at,
      resolvedAt: r.resolved_at,
    })),
    jobs: jobsRows.map((r) => ({
      id: r.id,
      company: r.company,
      role: r.role,
      location: r.location,
      matchScore: r.match_score,
      status: r.status,
      appliedUrl: r.applied_url,
      resumeVersion: r.resume_version,
      notes: r.notes,
      appliedAt: r.applied_at,
    })),
    campaigns: campaignRows.map((r) => ({
      id: r.id,
      name: r.name,
      objective: r.objective,
      dailyBudget: r.daily_budget,
      spentToday: r.spent_today,
      targetAudience: r.target_audience,
      status: r.status,
      metaCampaignId: r.meta_campaign_id,
      createdAt: r.created_at,
    })),
    whatsappThreads: waRows.map((r) => ({
      id: r.id,
      contactName: r.contact_name,
      phoneNumber: r.phone_number,
      intent: r.intent,
      leadStatus: r.lead_status,
      messages: JSON.parse(r.messages_json),
      updatedAt: r.updated_at,
    })),
    knowledgeDocs: docRows.map((r) => ({
      id: r.id,
      title: r.title,
      category: r.category,
      content: r.content,
      uploadedAt: r.uploaded_at,
    })),
    workflows: workflowRows.map((r) => ({
      id: r.id,
      name: r.name,
      cronExpr: r.cron_expr,
      platform: r.platform,
      commandTemplate: r.command_template,
      enabled: Boolean(r.enabled),
      lastRunAt: r.last_run_at,
      nextRunAt: r.next_run_at,
    })),
    workflowGraphs: workflowGraphRows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      active: Boolean(r.active),
      nodes: JSON.parse(r.nodes_json),
      edges: JSON.parse(r.edges_json),
      lastExecution: r.last_execution_json ? JSON.parse(r.last_execution_json) : null,
      updatedAt: r.updated_at,
    })),
    workflowExecutions: workflowExecRows.map((r) => ({
      id: r.id,
      workflowId: r.workflow_id,
      workflowName: r.workflow_name,
      triggerSource: r.trigger_source,
      status: r.status,
      durationMs: r.duration_ms,
      nodeResults: JSON.parse(r.node_results_json),
      startedAt: r.started_at,
    })),
    auditLogs: logRows.map((r) => ({
      id: r.id,
      level: r.level,
      platform: r.platform,
      event: r.event,
      details: r.details,
      createdAt: r.created_at,
    })),
    guardrails: getGuardrailConfig(),
    vaultFields: getVaultFieldStatuses(),
  };
}
