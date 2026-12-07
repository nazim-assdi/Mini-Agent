export type PlatformId =
  | 'telegram'
  | 'youtube'
  | 'facebook'
  | 'linkedin'
  | 'whatsapp'
  | 'openrouter';

export type TaskStatus =
  | 'Queued'
  | 'Running'
  | 'Awaiting Approval'
  | 'Completed'
  | 'Failed'
  | 'Rejected';

export type RiskLevel = 'low' | 'medium' | 'high';

export interface ExecutionStep {
  id: string;
  platform: PlatformId | 'orchestrator';
  title: string;
  detail: string;
  status: 'pending' | 'running' | 'awaiting_approval' | 'completed' | 'failed' | 'blocked';
  timestamp: string;
  browserLog?: string;
}

export interface AgentTask {
  id: string;
  instruction: string;
  source: 'dashboard' | 'voice' | 'telegram' | 'cron';
  status: TaskStatus;
  summary: string;
  steps: ExecutionStep[];
  createdAt: string;
  updatedAt: string;
}

export interface ApprovalItem {
  id: string;
  taskId: string;
  platform: PlatformId;
  actionType: string;
  riskLevel: RiskLevel;
  summary: string;
  reason: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'approved' | 'rejected';
  telegramNotified: boolean;
  createdAt: string;
  resolvedAt: string | null;
}

export interface JobApplication {
  id: string;
  company: string;
  role: string;
  location: string;
  matchScore: number;
  status: 'Applied' | 'Interview' | 'Queued' | 'Awaiting Approval' | 'Skipped';
  appliedUrl: string;
  resumeVersion: string;
  notes: string;
  appliedAt: string;
}

export interface AdCampaign {
  id: string;
  name: string;
  objective: 'Awareness' | 'Traffic' | 'Leads';
  dailyBudget: number;
  spentToday: number;
  targetAudience: string;
  status: 'Active' | 'Paused' | 'Awaiting Approval' | 'Guardrail Blocked';
  metaCampaignId: string;
  createdAt: string;
}

export interface WhatsAppMessage {
  sender: 'client' | 'agent';
  text: string;
  timestamp: string;
  ragSource?: string;
}

export interface WhatsAppThread {
  id: string;
  contactName: string;
  phoneNumber: string;
  intent: string;
  leadStatus: 'Qualified' | 'Booked' | 'Inquiry' | 'Escalated';
  messages: WhatsAppMessage[];
  updatedAt: string;
}

export interface KnowledgeDoc {
  id: string;
  title: string;
  category: string;
  content: string;
  uploadedAt: string;
}

export interface ScheduledWorkflow {
  id: string;
  name: string;
  cronExpr: string;
  platform: PlatformId | 'multi';
  commandTemplate: string;
  enabled: boolean;
  lastRunAt: string | null;
  nextRunAt: string;
}

export interface AuditLog {
  id: string;
  level: 'info' | 'warn' | 'error';
  platform: PlatformId | 'orchestrator' | 'guardrail';
  event: string;
  details: string;
  createdAt: string;
}

export interface GuardrailConfig {
  maxDailyAdSpend: number;
  requireHitlAds: boolean;
  requireHitlJobs: boolean;
  requireHitlBulkMessaging: boolean;
  maxJobsPerRun: number;
}

export interface VaultFieldStatus {
  platform: PlatformId;
  fieldKey: string;
  label: string;
  isSecret: boolean;
  configured: boolean;
  maskedPreview: string;
  updatedAt: string | null;
}

export type WorkflowNodeCategory = 'trigger' | 'ai' | 'logic' | 'action';

export type WorkflowNodeKind =
  | 'manual_trigger'
  | 'webhook_trigger'
  | 'telegram_trigger'
  | 'cron_trigger'
  | 'whatsapp_trigger'
  | 'gemini_ai_agent'
  | 'ai_classifier'
  | 'ai_extractor'
  | 'rag_lookup'
  | 'guardrail_if'
  | 'switch_router'
  | 'set_fields'
  | 'code_js'
  | 'merge_items'
  | 'wait_delay'
  | 'hitl_approval'
  | 'youtube_upload'
  | 'facebook_post'
  | 'meta_ad_campaign'
  | 'linkedin_post'
  | 'linkedin_easy_apply'
  | 'whatsapp_reply'
  | 'telegram_notify'
  | 'http_request'
  | 'filter_items'
  | 'sort_items'
  | 'limit_items'
  | 'aggregate_items'
  | 'split_out'
  | 'unsupported_node';

export interface WorkflowNodeSettings {
  retryOnFail?: boolean;
  maxTries?: number;
  waitBetweenTriesMs?: number;
  onError?: 'stopWorkflow' | 'continue' | 'continueErrorOutput';
  alwaysOutputData?: boolean;
  executeOnce?: boolean;
}

export interface WorkflowNodeData {
  id: string;
  kind: WorkflowNodeKind;
  category: WorkflowNodeCategory;
  label: string;
  subtitle: string;
  position: { x: number; y: number };
  config: Record<string, string | number | boolean>;
  disabled?: boolean;
  pinnedOutput?: Record<string, unknown>;
  notes?: string;
  settings?: WorkflowNodeSettings;
}

export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: 'main' | 'true' | 'false';
  label?: string;
}

export interface NodeExecutionOutput {
  nodeId: string;
  status: 'idle' | 'running' | 'success' | 'waiting_approval' | 'blocked' | 'skipped' | 'error';
  durationMs: number;
  itemsCount: number;
  input?: Record<string, unknown>;
  output: Record<string, unknown>;
  error?: string;
}

export interface WorkflowGraph {
  id: string;
  name: string;
  description: string;
  active: boolean;
  nodes: WorkflowNodeData[];
  edges: WorkflowEdge[];
  lastExecution: {
    runId: string;
    status: 'Completed' | 'Awaiting Approval' | 'Blocked' | 'Failed';
    executedAt: string;
    nodeResults: Record<string, NodeExecutionOutput>;
  } | null;
  updatedAt: string;
}

export interface WorkflowExecutionRecord {
  id: string;
  workflowId: string;
  workflowName: string;
  triggerSource: 'manual' | 'webhook' | 'schedule';
  status: 'Completed' | 'Awaiting Approval' | 'Blocked' | 'Failed';
  durationMs: number;
  nodeResults: Record<string, NodeExecutionOutput>;
  startedAt: string;
}

export interface DashboardSnapshot {
  tasks: AgentTask[];
  approvals: ApprovalItem[];
  jobs: JobApplication[];
  campaigns: AdCampaign[];
  whatsappThreads: WhatsAppThread[];
  knowledgeDocs: KnowledgeDoc[];
  workflows: ScheduledWorkflow[];
  workflowGraphs: WorkflowGraph[];
  workflowExecutions: WorkflowExecutionRecord[];
  auditLogs: AuditLog[];
  guardrails: GuardrailConfig;
  vaultFields: VaultFieldStatus[];
}
