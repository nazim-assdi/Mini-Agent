import type {
  WorkflowEdge,
  WorkflowGraph,
  WorkflowNodeCategory,
  WorkflowNodeData,
  WorkflowNodeKind,
} from '../src/types/omniagent.ts';

export interface NodeCatalogEntry {
  kind: WorkflowNodeKind;
  category: WorkflowNodeCategory;
  label: string;
  defaultSubtitle: string;
  n8nType: string;
  defaultConfig: Record<string, string | number | boolean>;
}

export const WORKFLOW_NODE_CATALOG: NodeCatalogEntry[] = [
  {
    kind: 'manual_trigger',
    category: 'trigger',
    label: 'Manual Trigger',
    defaultSubtitle: 'When clicking Execute',
    n8nType: 'n8n-nodes-base.manualTrigger',
    defaultConfig: { testPayloadJson: '{"query":"pricing","leadEmail":"alex@acme.io"}' },
  },
  {
    kind: 'webhook_trigger',
    category: 'trigger',
    label: 'Webhook Trigger',
    defaultSubtitle: 'POST /api/hooks/omniagent',
    n8nType: 'n8n-nodes-base.webhook',
    defaultConfig: { method: 'POST', path: 'omniagent-trigger' },
  },
  {
    kind: 'telegram_trigger',
    category: 'trigger',
    label: 'Telegram Bot Trigger',
    defaultSubtitle: 'On text or voice command',
    n8nType: 'n8n-nodes-base.telegramTrigger',
    defaultConfig: { updates: 'message,callback_query' },
  },
  {
    kind: 'cron_trigger',
    category: 'trigger',
    label: 'Schedule Trigger',
    defaultSubtitle: '0 9 * * 1-5 (UTC)',
    n8nType: 'n8n-nodes-base.scheduleTrigger',
    defaultConfig: { cronExpr: '0 9 * * 1-5' },
  },
  {
    kind: 'whatsapp_trigger',
    category: 'trigger',
    label: 'WhatsApp Inbound',
    defaultSubtitle: 'Cloud API message event',
    n8nType: 'n8n-nodes-base.whatsAppTrigger',
    defaultConfig: { event: 'messages' },
  },
  {
    kind: 'gemini_ai_agent',
    category: 'ai',
    label: 'AI Agent (Auto Router)',
    defaultSubtitle: 'OpenRouter · 20-model fallback',
    n8nType: '@n8n/n8n-nodes-langchain.agent',
    defaultConfig: {
      systemPrompt: 'Analyze {{ $json.query }} and generate structured platform outputs.',
    },
  },
  {
    kind: 'ai_classifier',
    category: 'ai',
    label: 'Text Classifier',
    defaultSubtitle: 'Classify intent using the AI Gateway',
    n8nType: '@n8n/n8n-nodes-langchain.textClassifier',
    defaultConfig: {
      categories: 'Hot Lead, Support, Billing, Spam',
      inputField: 'query',
    },
  },
  {
    kind: 'ai_extractor',
    category: 'ai',
    label: 'Info Extractor',
    defaultSubtitle: 'Extract structured JSON fields',
    n8nType: '@n8n/n8n-nodes-langchain.informationExtractor',
    defaultConfig: {
      fields: 'company, budgetUsd, contactEmail, urgency',
    },
  },
  {
    kind: 'rag_lookup',
    category: 'ai',
    label: 'FAQ Vector / RAG',
    defaultSubtitle: 'Match uploaded knowledge docs',
    n8nType: '@n8n/n8n-nodes-langchain.vectorStoreInMemory',
    defaultConfig: { topK: 2 },
  },
  {
    kind: 'set_fields',
    category: 'logic',
    label: 'Edit Fields (Set)',
    defaultSubtitle: 'Map & transform $json fields',
    n8nType: 'n8n-nodes-base.set',
    defaultConfig: {
      fieldName: 'normalizedSummary',
      fieldValue: 'Lead: {{ $json.intentSummary }}',
    },
  },
  {
    kind: 'code_js',
    category: 'logic',
    label: 'Code (JavaScript)',
    defaultSubtitle: 'Transform $json with JS',
    n8nType: 'n8n-nodes-base.code',
    defaultConfig: {
      jsCode: "return {\n  ...$json,\n  processedAt: new Date().toISOString(),\n  priority: $json.category === 'Hot Lead' ? 'P1' : 'P2'\n};",
    },
  },
  {
    kind: 'merge_items',
    category: 'logic',
    label: 'Merge Branches',
    defaultSubtitle: 'Combine active upstream inputs',
    n8nType: 'n8n-nodes-base.merge',
    defaultConfig: {
      mode: 'combine',
    },
  },
  {
    kind: 'guardrail_if',
    category: 'logic',
    label: 'IF / Condition Gate',
    defaultSubtitle: 'Spend cap or field condition',
    n8nType: 'n8n-nodes-base.if',
    defaultConfig: {
      maxDailySpendUsd: 50,
      field: '',
      operator: 'exists',
      value: '',
    },
  },
  {
    kind: 'switch_router',
    category: 'logic',
    label: 'Switch Router',
    defaultSubtitle: 'Route by category or score',
    n8nType: 'n8n-nodes-base.switch',
    defaultConfig: {
      routeField: 'category',
      matchValue: 'Hot Lead',
    },
  },
  {
    kind: 'wait_delay',
    category: 'logic',
    label: 'Wait / Delay',
    defaultSubtitle: 'Pause between API steps',
    n8nType: 'n8n-nodes-base.wait',
    defaultConfig: { delayMs: 500 },
  },
  {
    kind: 'hitl_approval',
    category: 'logic',
    label: 'HITL Approval Gate',
    defaultSubtitle: 'Pause for Telegram / UI sign-off',
    n8nType: 'n8n-nodes-base.wait',
    defaultConfig: { channel: 'Dashboard + Telegram', timeoutHours: 24 },
  },
  {
    kind: 'youtube_upload',
    category: 'action',
    label: 'YouTube SEO & Upload',
    defaultSubtitle: 'YouTube Data API v3',
    n8nType: 'n8n-nodes-base.youTube',
    defaultConfig: { visibility: 'Unlisted', generateSeo: true },
  },
  {
    kind: 'facebook_post',
    category: 'action',
    label: 'Facebook Page Post',
    defaultSubtitle: 'Meta Graph API /feed',
    n8nType: 'n8n-nodes-base.facebookGraphApi',
    defaultConfig: { postType: 'Reel Teaser' },
  },
  {
    kind: 'meta_ad_campaign',
    category: 'action',
    label: 'Meta Ads Campaign',
    defaultSubtitle: 'Traffic / Leads Marketing API',
    n8nType: 'n8n-nodes-base.facebookGraphApi',
    defaultConfig: { campaignName: 'Automated Growth Campaign', objective: 'Traffic', dailyBudgetUsd: 25, targetAudience: 'SaaS Founders · US & UK' },
  },
  {
    kind: 'linkedin_post',
    category: 'action',
    label: 'LinkedIn Share Post',
    defaultSubtitle: 'LinkedIn UGC API',
    n8nType: 'n8n-nodes-base.linkedIn',
    defaultConfig: { visibility: 'PUBLIC' },
  },
  {
    kind: 'linkedin_easy_apply',
    category: 'action',
    label: 'LinkedIn Easy Apply',
    defaultSubtitle: 'Playwright browser-use',
    n8nType: 'n8n-nodes-base.executeCommand',
    defaultConfig: { jobQuery: 'Remote Senior Accountant', count: 3, resumeVersion: 'CV_Senior_Accountant_2026.pdf' },
  },
  {
    kind: 'whatsapp_reply',
    category: 'action',
    label: 'WhatsApp Cloud Reply',
    defaultSubtitle: 'Send qualified response',
    n8nType: 'n8n-nodes-base.whatsApp',
    defaultConfig: { isBulkBroadcast: false },
  },
  {
    kind: 'telegram_notify',
    category: 'action',
    label: 'Telegram Notify',
    defaultSubtitle: 'Send inline summary',
    n8nType: 'n8n-nodes-base.telegram',
    defaultConfig: { parseMode: 'HTML' },
  },
  {
    kind: 'http_request',
    category: 'action',
    label: 'HTTP Request',
    defaultSubtitle: 'Live REST API call',
    n8nType: 'n8n-nodes-base.httpRequest',
    defaultConfig: {
      method: 'POST',
      url: 'https://httpbin.org/post',
      queryJson: '{}',
      headersJson: '{"Content-Type":"application/json"}',
      bodyJson: '{"source":"mini-agent","summary":"{{ $json.intentSummary }}"}',
      timeoutMs: 15000,
      failOnStatus: true,
      executeLive: false,
    },
  },
  {
    kind: 'filter_items',
    category: 'logic',
    label: 'Filter',
    defaultSubtitle: 'Keep items that match a condition',
    n8nType: 'n8n-nodes-base.filter',
    defaultConfig: { field: 'status', operator: 'equals', value: 'active' },
  },
  {
    kind: 'sort_items',
    category: 'logic',
    label: 'Sort',
    defaultSubtitle: 'Sort items by a field',
    n8nType: 'n8n-nodes-base.sort',
    defaultConfig: { field: 'createdAt', direction: 'asc' },
  },
  {
    kind: 'limit_items',
    category: 'logic',
    label: 'Limit',
    defaultSubtitle: 'Limit items and offset',
    n8nType: 'n8n-nodes-base.limit',
    defaultConfig: { maxItems: 10, keep: 'first' },
  },
  {
    kind: 'aggregate_items',
    category: 'logic',
    label: 'Aggregate',
    defaultSubtitle: 'Group and summarize items',
    n8nType: 'n8n-nodes-base.aggregate',
    defaultConfig: { operation: 'count', field: '', groupBy: '' },
  },
  {
    kind: 'split_out',
    category: 'logic',
    label: 'Split Out',
    defaultSubtitle: 'Split an array field into items',
    n8nType: 'n8n-nodes-base.splitOut',
    defaultConfig: { fieldToSplitOut: 'items', includeOtherFields: true },
  },
  {
    kind: 'unsupported_node',
    category: 'logic',
    label: 'Unsupported n8n Node',
    defaultSubtitle: 'Preserved for export · execution not available',
    n8nType: 'n8n-nodes-base.noOp',
    defaultConfig: { originalN8nType: '', originalTypeVersion: 1, originalParametersJson: '{}' },
  },
];

export function canConnectNodes(
  sourceId: string,
  targetId: string,
  existingEdges: WorkflowEdge[],
  sourceHandle: 'main' | 'true' | 'false' = 'main'
): { valid: boolean; reason?: string } {
  if (!sourceId || !targetId) {
    return { valid: false, reason: 'Source and target node IDs are required.' };
  }
  if (sourceId === targetId) {
    return { valid: false, reason: 'Cannot connect a node to itself.' };
  }
  const normalizedHandle = sourceHandle || 'main';
  const duplicate = existingEdges.some(
    (e) =>
      e.source === sourceId &&
      e.target === targetId &&
      (e.sourceHandle || 'main') === normalizedHandle
  );
  if (duplicate) {
    return { valid: false, reason: 'Connection already exists.' };
  }
  // Check if adding source -> target creates a cycle (target can already reach source)
  const adjacency = new Map<string, string[]>();
  for (const edge of existingEdges) {
    const list = adjacency.get(edge.source) ?? [];
    list.push(edge.target);
    adjacency.set(edge.source, list);
  }
  const visited = new Set<string>();
  const stack = [targetId];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current === sourceId) {
      return { valid: false, reason: 'Connection would introduce a cycle.' };
    }
    if (visited.has(current)) continue;
    visited.add(current);
    for (const next of adjacency.get(current) ?? []) {
      stack.push(next);
    }
  }
  return { valid: true };
}

export function topologicalSortNodes(
  nodes: WorkflowNodeData[],
  edges: WorkflowEdge[]
): { ordered: WorkflowNodeData[]; hasCycle: boolean } {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const inDegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();

  for (const n of nodes) {
    inDegree.set(n.id, 0);
    outgoing.set(n.id, []);
  }

  for (const e of edges) {
    if (!nodeMap.has(e.source) || !nodeMap.has(e.target)) continue;
    inDegree.set(e.target, (inDegree.get(e.target) ?? 0) + 1);
    outgoing.get(e.source)!.push(e.target);
  }

  const queue: string[] = [];
  for (const n of nodes) {
    if ((inDegree.get(n.id) ?? 0) === 0) {
      queue.push(n.id);
    }
  }

  const ordered: WorkflowNodeData[] = [];
  while (queue.length > 0) {
    const id = queue.shift()!;
    const node = nodeMap.get(id);
    if (node) ordered.push(node);
    for (const next of outgoing.get(id) ?? []) {
      const deg = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, deg);
      if (deg === 0) queue.push(next);
    }
  }

  return {
    ordered,
    hasCycle: ordered.length !== nodes.length,
  };
}

export interface WorkflowValidationIssue {
  severity: 'error' | 'warning';
  nodeId?: string;
  title: string;
  message: string;
}

export function validateWorkflowGraph(graph: WorkflowGraph): WorkflowValidationIssue[] {
  const issues: WorkflowValidationIssue[] = [];
  const nodes = graph.nodes ?? [];
  const edges = graph.edges ?? [];
  const nodeIds = new Set(nodes.map((node) => node.id));
  const duplicates = nodes
    .map((node) => node.id)
    .filter((id, index, list) => list.indexOf(id) !== index);
  if (nodes.length === 0) {
    issues.push({ severity: 'error', title: 'Empty workflow', message: 'Add at least one node before running this workflow.' });
    return issues;
  }
  for (const id of [...new Set(duplicates)]) {
    issues.push({ severity: 'error', nodeId: id, title: 'Duplicate node ID', message: `Node ID "${id}" is used more than once.` });
  }
  if (!nodes.some((node) => node.category === 'trigger')) {
    issues.push({ severity: 'error', title: 'Missing trigger', message: 'Add a Manual, Webhook, Schedule, Telegram or WhatsApp trigger.' });
  }
  for (const edge of edges) {
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) {
      issues.push({ severity: 'error', title: 'Broken connection', message: `Connection ${edge.id} points to a node that no longer exists.` });
    }
    if (edge.source === edge.target) {
      issues.push({ severity: 'error', nodeId: edge.source, title: 'Self connection', message: 'A node cannot connect to itself.' });
    }
  }
  const sorted = topologicalSortNodes(nodes, edges);
  if (sorted.hasCycle) {
    issues.push({ severity: 'error', title: 'Circular connection', message: 'Remove circular wires; this workflow must be a directed acyclic graph.' });
  }
  for (const node of nodes) {
    const incoming = edges.filter((edge) => edge.target === node.id && nodeIds.has(edge.source));
    if (node.category !== 'trigger' && incoming.length === 0) {
      issues.push({ severity: 'warning', nodeId: node.id, title: 'Unconnected node', message: `"${node.label}" has no upstream connection and will not receive workflow data.` });
    }
    if (node.kind === 'http_request') {
      const url = String(node.config.url || '').trim();
      if (!url) issues.push({ severity: 'error', nodeId: node.id, title: 'Missing request URL', message: 'Set a URL for the HTTP Request node.' });
      const method = String(node.config.method || 'POST').toUpperCase();
      if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(method)) {
        issues.push({ severity: 'error', nodeId: node.id, title: 'Invalid HTTP method', message: `"${method}" is not supported by the HTTP Request node.` });
      }
    }
    if (node.kind === 'unsupported_node') {
      issues.push({
        severity: 'error',
        nodeId: node.id,
        title: 'Unsupported n8n node',
        message: `"${node.label}" uses "${String(node.config.originalN8nType || 'unknown')}", which Mini Agent cannot execute yet. Its type and parameters are preserved for export.`,
      });
    }
    if (node.kind === 'code_js' && !String(node.config.jsCode || '').trim()) {
      issues.push({ severity: 'warning', nodeId: node.id, title: 'Empty code node', message: 'The Code node has no JavaScript to execute.' });
    }
    if (node.kind === 'meta_ad_campaign' || node.kind === 'linkedin_easy_apply') {
      const ancestors = new Set<string>();
      const queue = incoming.map((edge) => edge.source);
      while (queue.length > 0) {
        const current = queue.shift()!;
        if (ancestors.has(current)) continue;
        ancestors.add(current);
        for (const edge of edges) if (edge.target === current && !ancestors.has(edge.source)) queue.push(edge.source);
      }
      if (![...ancestors].some((id) => nodes.find((candidate) => candidate.id === id)?.kind === 'hitl_approval')) {
        issues.push({
          severity: 'warning',
          nodeId: node.id,
          title: 'Approval gate recommended',
          message: `"${node.label}" is a high-impact action. Add a HITL Approval Gate before it.`,
        });
      }
    }
  }
  return issues;
}

export function layoutWorkflowNodes(
  nodes: WorkflowNodeData[],
  edges: WorkflowEdge[]
): WorkflowNodeData[] {
  if (nodes.length === 0) return [];
  const depth = new Map<string, number>();
  const { ordered } = topologicalSortNodes(nodes, edges);
  const working = ordered.length === nodes.length ? ordered : nodes;

  for (const n of working) {
    depth.set(n.id, 0);
  }
  for (const n of working) {
    const d = depth.get(n.id) ?? 0;
    for (const e of edges) {
      if (e.source === n.id) {
        depth.set(e.target, Math.max(depth.get(e.target) ?? 0, d + 1));
      }
    }
  }

  const columns = new Map<number, WorkflowNodeData[]>();
  for (const n of working) {
    const col = depth.get(n.id) ?? 0;
    const list = columns.get(col) ?? [];
    list.push(n);
    columns.set(col, list);
  }

  const positioned = new Map<string, { x: number; y: number }>();
  for (const [col, colNodes] of columns.entries()) {
    const startY = Math.max(70, 220 - ((colNodes.length - 1) * 145) / 2);
    colNodes.forEach((n, idx) => {
      positioned.set(n.id, {
        x: 60 + col * 290,
        y: Math.round(startY + idx * 145),
      });
    });
  }

  return nodes.map((n) => ({
    ...n,
    position: positioned.get(n.id) ?? n.position,
  }));
}

function exportNodeSettings(settings: WorkflowNodeData['settings']): Record<string, unknown> | undefined {
  if (!settings) return undefined;
  const exported: Record<string, unknown> = {};
  if (settings.alwaysOutputData !== undefined) exported.alwaysOutputData = settings.alwaysOutputData;
  if (settings.executeOnce !== undefined) exported.executeOnce = settings.executeOnce;
  if (settings.retryOnFail !== undefined) exported.retryOnFail = settings.retryOnFail;
  if (settings.maxTries !== undefined) exported.maxTries = settings.maxTries;
  if (settings.waitBetweenTriesMs !== undefined) exported.waitBetweenTries = settings.waitBetweenTriesMs;
  if (settings.onError) {
    exported.onError = settings.onError === 'continue'
      ? 'continueRegularOutput'
      : settings.onError;
  }
  return Object.keys(exported).length ? exported : undefined;
}

function importNodeSettings(raw: unknown): WorkflowNodeData['settings'] | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const settings = raw as Record<string, unknown>;
  const rawOnError = String(settings.onError || 'stopWorkflow');
  const onError: NonNullable<WorkflowNodeData['settings']>['onError'] =
    rawOnError === 'continueRegularOutput' || rawOnError === 'continue'
      ? 'continue'
      : rawOnError === 'continueErrorOutput'
        ? 'continueErrorOutput'
        : 'stopWorkflow';
  const imported: NonNullable<WorkflowNodeData['settings']> = {
    onError,
  };
  if (settings.retryOnFail !== undefined) imported.retryOnFail = Boolean(settings.retryOnFail);
  if (settings.maxTries !== undefined) imported.maxTries = Math.min(5, Math.max(1, Number(settings.maxTries) || 1));
  if (settings.waitBetweenTries !== undefined || settings.waitBetweenTriesMs !== undefined) {
    imported.waitBetweenTriesMs = Math.min(10000, Math.max(100, Number(settings.waitBetweenTries ?? settings.waitBetweenTriesMs) || 1000));
  }
  if (settings.alwaysOutputData !== undefined) imported.alwaysOutputData = Boolean(settings.alwaysOutputData);
  if (settings.executeOnce !== undefined) imported.executeOnce = Boolean(settings.executeOnce);
  return imported;
}

export function toN8nWorkflowJson(graph: WorkflowGraph): Record<string, unknown> {
  const nameById = new Map(graph.nodes.map((n) => [n.id, n.label]));

  const n8nNodes = graph.nodes.map((node) => {
    const catalog = WORKFLOW_NODE_CATALOG.find((c) => c.kind === node.kind);
    let exportedParameters: unknown = node.config;
    let exportedType = catalog?.n8nType ?? 'n8n-nodes-base.noOp';
    let exportedTypeVersion = 1;
    if (node.kind === 'unsupported_node') {
      exportedType = String(node.config.originalN8nType || 'n8n-nodes-base.noOp');
      exportedTypeVersion = Math.max(1, Number(node.config.originalTypeVersion || 1));
      try {
        const original = JSON.parse(String(node.config.originalParametersJson || '{}'));
        if (original && typeof original === 'object' && !Array.isArray(original)) exportedParameters = original;
      } catch {
        exportedParameters = {};
      }
    }
    return {
      id: node.id,
      name: node.label,
      type: exportedType,
      typeVersion: exportedTypeVersion,
      position: [Math.round(node.position.x), Math.round(node.position.y)],
      parameters: exportedParameters,
      ...(node.disabled ? { disabled: true } : {}),
      ...(node.notes ? { notes: node.notes } : {}),
      ...(exportNodeSettings(node.settings) ? { settings: exportNodeSettings(node.settings) } : {}),
    };
  });

  const connections: Record<string, { main: Array<Array<{ node: string; type: string; index: number }>> }> = {};
  for (const edge of graph.edges) {
    const sourceName = nameById.get(edge.source);
    const targetName = nameById.get(edge.target);
    if (!sourceName || !targetName) continue;
    const branchIdx = edge.sourceHandle === 'false' ? 1 : 0;
    if (!connections[sourceName]) {
      connections[sourceName] = { main: [[]] };
    }
    while (connections[sourceName].main.length <= branchIdx) {
      connections[sourceName].main.push([]);
    }
    connections[sourceName].main[branchIdx].push({
      node: targetName,
      type: 'main',
      index: 0,
    });
  }

  return {
    name: graph.name,
    active: graph.active,
    nodes: n8nNodes,
    connections,
    settings: {
      executionOrder: 'v1',
    },
    meta: {
      templateCredsSetupCompleted: true,
      exportedFrom: 'OmniAgent n8n AI Studio',
    },
  };
}

function getNestedPathValue(obj: unknown, dotPath: string): unknown {
  const parts = dotPath.split('.').map((p) => p.trim()).filter(Boolean);
  let cur: unknown = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') {
      return undefined;
    }
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

export function resolveExpressions(
  template: string,
  jsonPayload: Record<string, unknown>,
  nodeOutputsByName: Record<string, Record<string, unknown>> = {}
): string {
  return template.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_full, exprRaw: string) => {
    const expr = exprRaw.trim();
    if (expr.startsWith('$json.')) {
      const val = getNestedPathValue(jsonPayload, expr.slice(6));
      if (val === undefined || val === null) return '';
      return typeof val === 'object' ? JSON.stringify(val) : String(val);
    }
    const nodeMatch = expr.match(/^\$node\[["']([^"']+)["']\]\.json\.(.+)$/);
    if (nodeMatch) {
      const [, nodeName, pathStr] = nodeMatch;
      const val = getNestedPathValue(nodeOutputsByName[nodeName], pathStr);
      if (val === undefined || val === null) return '';
      return typeof val === 'object' ? JSON.stringify(val) : String(val);
    }
    return '';
  });
}

export function evaluateIfCondition(
  field: string,
  operator: string,
  expected: string,
  payload: Record<string, unknown>
): { passed: boolean; actual: unknown; reason: string } {
  const actual = getNestedPathValue(payload, field);
  const actualStr = actual === undefined || actual === null ? '' : String(actual);
  let passed = false;

  switch (operator) {
    case 'equals':
      passed = actualStr.toLowerCase() === expected.toLowerCase();
      break;
    case 'notEquals':
      passed = actualStr.toLowerCase() !== expected.toLowerCase();
      break;
    case 'contains':
      passed = actualStr.toLowerCase().includes(expected.toLowerCase());
      break;
    case 'gt':
      passed = Number(actual) > Number(expected);
      break;
    case 'lt':
      passed = Number(actual) < Number(expected);
      break;
    case 'exists':
    default:
      passed = actual !== undefined && actual !== null && actualStr !== '';
      break;
  }

  return {
    passed,
    actual,
    reason: `Condition ${field} ${operator} ${expected ? `"${expected}"` : ''} -> ${passed ? 'TRUE' : 'FALSE'}`,
  };
}

export function fromN8nWorkflowJson(rawInput: unknown): WorkflowGraph {
  if (!rawInput || typeof rawInput !== 'object') {
    throw new Error('Invalid workflow JSON object.');
  }
  const obj = rawInput as {
    name?: string;
    description?: string;
    active?: boolean;
    nodes?: Array<{
      id?: string;
      name?: string;
      kind?: string;
      type?: string;
      typeVersion?: number;
      disabled?: boolean;
      position?: [number, number] | { x: number; y: number };
      parameters?: Record<string, string | number | boolean>;
      config?: Record<string, string | number | boolean>;
      subtitle?: string;
      notes?: string;
      settings?: Record<string, unknown>;
    }>;
    connections?: Record<
      string,
      { main?: Array<Array<{ node: string; type?: string; index?: number }>> }
    >;
    edges?: Array<{ id?: string; source: string; target: string; sourceHandle?: 'main' | 'true' | 'false' }>;
  };

  if (!Array.isArray(obj.nodes) || obj.nodes.length === 0) {
    throw new Error('Workflow JSON must contain at least one node in "nodes".');
  }

  const mappedNodes: WorkflowNodeData[] = obj.nodes.map((n, idx) => {
    const matchedCatalog =
      WORKFLOW_NODE_CATALOG.find((c) => c.kind === n.kind) ??
      WORKFLOW_NODE_CATALOG.find((c) => c.n8nType === n.type);
    const isUnsupported = !matchedCatalog;
    const catalog = matchedCatalog ??
      WORKFLOW_NODE_CATALOG.find((c) => c.kind === 'unsupported_node')!;

    const pos = Array.isArray(n.position)
      ? { x: Number(n.position[0] ?? 80 + idx * 270), y: Number(n.position[1] ?? 180) }
      : n.position && typeof n.position.x === 'number'
        ? { x: n.position.x, y: n.position.y }
        : { x: 80 + idx * 270, y: 180 };

    const rawCfg = n.parameters ?? n.config ?? {};
    const config: Record<string, string | number | boolean> = {
      ...catalog.defaultConfig,
      ...(isUnsupported
        ? {
            originalN8nType: String(n.type || 'unknown'),
            originalTypeVersion: Number(n.typeVersion || 1),
            originalParametersJson: JSON.stringify(rawCfg),
          }
        : rawCfg),
    };

    return {
      id: n.id || `n_imp_${idx + 1}`,
      kind: catalog.kind,
      category: catalog.category,
      label: n.name || catalog.label,
      subtitle: n.subtitle || catalog.defaultSubtitle,
      position: pos,
      config,
      ...(n.disabled ? { disabled: true } : {}),
      ...(typeof n.notes === 'string' ? { notes: n.notes } : {}),
      ...(importNodeSettings(n.settings) ? { settings: importNodeSettings(n.settings) } : {}),
    };
  });

  const idByName = new Map(mappedNodes.map((n) => [n.label, n.id]));
  const nodeById = new Map(mappedNodes.map((n) => [n.id, n]));
  const validIds = new Set(mappedNodes.map((n) => n.id));
  const edges: WorkflowEdge[] = [];

  if (Array.isArray(obj.edges)) {
    obj.edges.forEach((e, idx) => {
      if (validIds.has(e.source) && validIds.has(e.target) && e.source !== e.target) {
        edges.push({
          id: e.id || `e_imp_${idx}`,
          source: e.source,
          target: e.target,
          ...(e.sourceHandle ? { sourceHandle: e.sourceHandle } : {}),
        });
      }
    });
  } else if (obj.connections && typeof obj.connections === 'object') {
    let edgeCounter = 0;
    for (const [srcName, conn] of Object.entries(obj.connections)) {
      const srcId = idByName.get(srcName);
      if (!srcId || !Array.isArray(conn?.main)) continue;
      const srcNode = nodeById.get(srcId);
      const isBranching = srcNode?.kind === 'guardrail_if' || srcNode?.kind === 'switch_router';

      conn.main.forEach((group, branchIdx) => {
        if (!Array.isArray(group)) return;
        const sourceHandle: WorkflowEdge['sourceHandle'] =
          branchIdx === 1 ? 'false' : isBranching ? 'true' : 'main';
        for (const item of group) {
          const tgtId = idByName.get(item.node);
          if (tgtId && srcId !== tgtId) {
            edges.push({
              id: `e_imp_${edgeCounter++}`,
              source: srcId,
              target: tgtId,
              sourceHandle,
            });
          }
        }
      });
    }
  }

  return {
    id: `wfg_${Date.now().toString(36)}`,
    name: String(obj.name || 'Imported n8n Workflow').trim(),
    description: String(obj.description || 'Imported from n8n JSON').trim(),
    active: obj.active !== undefined ? Boolean(obj.active) : true,
    nodes: mappedNodes,
    edges,
    lastExecution: null,
    updatedAt: new Date().toISOString(),
  };
}

function matchCronField(expr: string, value: number, min: number, max: number, normalizeSeven = false): boolean {
  const parts = expr.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return false;

  for (const part of parts) {
    const [rangeRaw, stepRaw] = part.split('/');
    const step = stepRaw !== undefined ? Number(stepRaw) : 1;
    if (!Number.isInteger(step) || step <= 0) continue;

    if (rangeRaw === '*') {
      if ((value - min) % step === 0) return true;
      continue;
    }

    if (rangeRaw.includes('-')) {
      const [startRaw, endRaw] = rangeRaw.split('-');
      let start = Number(startRaw);
      let end = Number(endRaw);
      if (!Number.isInteger(start) || !Number.isInteger(end)) continue;
      if (normalizeSeven && end === 7 && start <= 6) {
        if (value === 0) return (7 - start) % step === 0;
      }
      start = Math.max(min, start);
      end = Math.min(max, end);
      if (value >= start && value <= end && (value - start) % step === 0) {
        return true;
      }
      continue;
    }

    let num = Number(rangeRaw);
    if (!Number.isInteger(num)) continue;
    if (normalizeSeven && num === 7) num = 0;
    if (num >= min && num <= max && value === num) {
      return true;
    }
  }
  return false;
}

export function matchesCronExpression(cronExpr: string, date: Date): boolean {
  const trimmed = cronExpr.trim();
  const normalized =
    trimmed === '@hourly'
      ? '0 * * * *'
      : trimmed === '@daily'
        ? '0 0 * * *'
        : trimmed === '@weekly'
          ? '0 0 * * 0'
          : trimmed;

  const fields = normalized.split(/\s+/);
  if (fields.length !== 5) return false;

  const [minExpr, hourExpr, domExpr, monthExpr, dowExpr] = fields;
  const minute = date.getUTCMinutes();
  const hour = date.getUTCHours();
  const dom = date.getUTCDate();
  const month = date.getUTCMonth() + 1;
  const dow = date.getUTCDay();

  return (
    matchCronField(minExpr, minute, 0, 59) &&
    matchCronField(hourExpr, hour, 0, 23) &&
    matchCronField(domExpr, dom, 1, 31) &&
    matchCronField(monthExpr, month, 1, 12) &&
    matchCronField(dowExpr, dow, 0, 6, true)
  );
}
