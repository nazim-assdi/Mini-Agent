import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canConnectNodes,
  evaluateIfCondition,
  fromN8nWorkflowJson,
  layoutWorkflowNodes,
  matchesCronExpression,
  resolveExpressions,
  toN8nWorkflowJson,
  topologicalSortNodes,
  validateWorkflowGraph,
  WORKFLOW_NODE_CATALOG,
} from './workflowEngine.ts';
import type { WorkflowEdge, WorkflowGraph, WorkflowNodeData } from '../src/types/omniagent.ts';

const sampleNodes: WorkflowNodeData[] = [
  {
    id: 'n1',
    kind: 'webhook_trigger',
    category: 'trigger',
    label: 'Webhook Trigger',
    subtitle: 'POST /hook',
    position: { x: 0, y: 0 },
    config: {},
  },
  {
    id: 'n2',
    kind: 'gemini_ai_agent',
    category: 'ai',
    label: 'AI Agent',
    subtitle: 'gemini-4-hydrogen',
    position: { x: 0, y: 0 },
    config: { model: 'gemini-4-hydrogen' },
  },
  {
    id: 'n3',
    kind: 'telegram_notify',
    category: 'action',
    label: 'Telegram Notify',
    subtitle: 'Send alert',
    position: { x: 0, y: 0 },
    config: {},
  },
];

const sampleEdges: WorkflowEdge[] = [
  { id: 'e1', source: 'n1', target: 'n2' },
  { id: 'e2', source: 'n2', target: 'n3' },
];

test('topologicalSortNodes orders DAG nodes cleanly without cycles', () => {
  const res = topologicalSortNodes(sampleNodes, sampleEdges);
  assert.equal(res.hasCycle, false);
  assert.deepEqual(
    res.ordered.map((n) => n.id),
    ['n1', 'n2', 'n3']
  );
});

test('canConnectNodes rejects self-loops, duplicates, and cycles, while allowing distinct handles', () => {
  assert.equal(canConnectNodes('n1', 'n1', sampleEdges).valid, false);
  assert.equal(canConnectNodes('n1', 'n2', sampleEdges).valid, false);
  assert.equal(canConnectNodes('n3', 'n1', sampleEdges).valid, false);
  assert.equal(canConnectNodes('n1', 'n3', sampleEdges).valid, true);
  assert.equal(canConnectNodes('n1', 'n2', sampleEdges, 'false').valid, true);
});

test('layoutWorkflowNodes assigns distinct non-overlapping column positions', () => {
  const laidOut = layoutWorkflowNodes(sampleNodes, sampleEdges);
  assert.ok(laidOut[0].position.x < laidOut[1].position.x);
  assert.ok(laidOut[1].position.x < laidOut[2].position.x);
});

test('toN8nWorkflowJson and fromN8nWorkflowJson round-trip standard and branching n8n workflows', () => {
  const branchingGraph: WorkflowGraph = {
    id: 'wf_branch',
    name: 'Branching Pipeline',
    description: 'Unit test graph',
    active: true,
    nodes: [
      sampleNodes[0],
      {
        id: 'n_sw',
        kind: 'switch_router',
        category: 'logic',
        label: 'Switch Router',
        subtitle: 'Route lead',
        position: { x: 250, y: 0 },
        config: { routeField: 'category', matchValue: 'Hot Lead' },
      },
      sampleNodes[1],
      { ...sampleNodes[2], disabled: true },
    ],
    edges: [
      { id: 'e1', source: 'n1', target: 'n_sw', sourceHandle: 'main' },
      { id: 'e2', source: 'n_sw', target: 'n2', sourceHandle: 'true' },
      { id: 'e3', source: 'n_sw', target: 'n3', sourceHandle: 'false' },
    ],
    lastExecution: null,
    updatedAt: '2026-12-03T10:00:00Z',
  };
  const exported = toN8nWorkflowJson(branchingGraph) as {
    name: string;
    nodes: Array<{ name: string; type: string; disabled?: boolean }>;
    connections: Record<string, { main: Array<Array<{ node: string }>> }>;
  };

  assert.equal(exported.name, 'Branching Pipeline');
  assert.equal(exported.nodes.length, 4);
  assert.equal(exported.nodes[3].disabled, true);
  assert.equal(exported.connections['Switch Router'].main[0][0].node, 'AI Agent');
  assert.equal(exported.connections['Switch Router'].main[1][0].node, 'Telegram Notify');

  const reimported = fromN8nWorkflowJson(exported);
  assert.equal(reimported.edges.length, 3);
  const falseEdge = reimported.edges.find((e) => e.sourceHandle === 'false');
  assert.ok(falseEdge);
  assert.equal(reimported.nodes[3].disabled, true);
});

test('resolveExpressions interpolates $json and $node references safely', () => {
  const out = resolveExpressions(
    'Hello {{ $json.user.name }} from {{ $node["Webhook Trigger"].json.source }}!',
    { user: { name: 'Elena' } },
    { 'Webhook Trigger': { source: 'Telegram' } }
  );
  assert.equal(out, 'Hello Elena from Telegram!');
});

test('evaluateIfCondition evaluates numeric and text operators accurately', () => {
  assert.equal(
    evaluateIfCondition('budget', 'gt', '20', { budget: 35 }).passed,
    true
  );
  assert.equal(
    evaluateIfCondition('category', 'contains', 'lead', { category: 'Hot Lead' }).passed,
    true
  );
  assert.equal(
    evaluateIfCondition('category', 'equals', 'Spam', { category: 'Hot Lead' }).passed,
    false
  );
});

test('catalog includes code_js and merge_items nodes', () => {
  assert.ok(WORKFLOW_NODE_CATALOG.some((c) => c.kind === 'code_js'));
  assert.ok(WORKFLOW_NODE_CATALOG.some((c) => c.kind === 'merge_items'));
});

test('catalog includes practical data shaping nodes for common automation flows', () => {
  for (const kind of ['filter_items', 'sort_items', 'limit_items', 'aggregate_items', 'split_out']) {
    assert.ok(WORKFLOW_NODE_CATALOG.some((entry) => entry.kind === kind), `Missing ${kind}`);
  }
});

test('workflow preflight detects missing triggers, cycles and risky actions without approval gates', () => {
  const noTrigger: WorkflowGraph = {
    id: 'wf_invalid',
    name: 'No Trigger',
    description: '',
    active: true,
    nodes: [{ ...sampleNodes[2] }],
    edges: [],
    lastExecution: null,
    updatedAt: new Date().toISOString(),
  };
  const noTriggerIssues = validateWorkflowGraph(noTrigger);
  assert.ok(noTriggerIssues.some((issue) => issue.severity === 'error' && issue.title === 'Missing trigger'));
  assert.ok(noTriggerIssues.some((issue) => issue.severity === 'warning' && issue.title === 'Unconnected node'));

  const risky: WorkflowGraph = {
    id: 'wf_risky',
    name: 'Risky action',
    description: '',
    active: true,
    nodes: [
      sampleNodes[0],
      {
        id: 'ads',
        kind: 'meta_ad_campaign',
        category: 'action',
        label: 'Launch Campaign',
        subtitle: 'Meta Ads',
        position: { x: 300, y: 0 },
        config: { dailyBudgetUsd: 25 },
      },
    ],
    edges: [{ id: 'e_ads', source: 'n1', target: 'ads' }],
    lastExecution: null,
    updatedAt: new Date().toISOString(),
  };
  assert.ok(validateWorkflowGraph(risky).some((issue) => issue.title === 'Approval gate recommended'));

  const cyclic: WorkflowGraph = {
    ...risky,
    edges: [
      { id: 'e1', source: 'n1', target: 'ads' },
      { id: 'e2', source: 'ads', target: 'n1' },
    ],
  };
  assert.ok(validateWorkflowGraph(cyclic).some((issue) => issue.title === 'Circular connection'));
});

test('unknown n8n node types are preserved and reported as unsupported instead of becoming AI Agents', () => {
  const imported = fromN8nWorkflowJson({
    name: 'Community Node Import',
    active: true,
    nodes: [
      {
        id: 'trigger',
        name: 'Manual Trigger',
        type: 'n8n-nodes-base.manualTrigger',
        typeVersion: 1,
        position: [0, 0],
        parameters: {},
      },
      {
        id: 'community',
        name: 'Community Enrichment',
        type: 'n8n-nodes-some-community.enrich',
        typeVersion: 3,
        position: [280, 0],
        parameters: { endpoint: 'https://example.com/enrich', nested: { mode: 'strict' } },
      },
    ],
    connections: {
      'Manual Trigger': { main: [[{ node: 'Community Enrichment', type: 'main', index: 0 }]] },
    },
  });
  const unknown = imported.nodes.find((node) => node.id === 'community');
  assert.ok(unknown);
  assert.equal(unknown.kind, 'unsupported_node');
  assert.equal(unknown.config.originalN8nType, 'n8n-nodes-some-community.enrich');
  assert.equal(unknown.config.originalTypeVersion, 3);
  assert.deepEqual(JSON.parse(String(unknown.config.originalParametersJson)), {
    endpoint: 'https://example.com/enrich',
    nested: { mode: 'strict' },
  });
  assert.ok(validateWorkflowGraph(imported).some((issue) => issue.title === 'Unsupported n8n node'));

  const exported = toN8nWorkflowJson(imported) as {
    nodes: Array<{ id: string; type: string; typeVersion: number; parameters: Record<string, unknown> }>;
  };
  const exportedUnknown = exported.nodes.find((node) => node.id === 'community');
  assert.ok(exportedUnknown);
  assert.equal(exportedUnknown.type, 'n8n-nodes-some-community.enrich');
  assert.equal(exportedUnknown.typeVersion, 3);
  assert.deepEqual(exportedUnknown.parameters, {
    endpoint: 'https://example.com/enrich',
    nested: { mode: 'strict' },
  });
});

test('n8n JSON round-trip preserves node notes and retry/error settings', () => {
  const graph: WorkflowGraph = {
    id: 'wf_settings',
    name: 'Settings Pipeline',
    description: 'Round-trip settings test',
    active: true,
    nodes: [
      {
        ...sampleNodes[0],
        notes: 'Validate the incoming payload before routing.',
        settings: {
          retryOnFail: true,
          maxTries: 4,
          waitBetweenTriesMs: 800,
          onError: 'continueErrorOutput',
          alwaysOutputData: true,
          executeOnce: false,
        },
      },
    ],
    edges: [],
    lastExecution: null,
    updatedAt: '2026-12-07T00:00:00Z',
  };
  const exported = toN8nWorkflowJson(graph);
  const imported = fromN8nWorkflowJson(exported);
  assert.equal(imported.nodes[0].notes, graph.nodes[0].notes);
  assert.deepEqual(imported.nodes[0].settings, graph.nodes[0].settings);
});

test('matchesCronExpression matches UTC dates, ranges, steps, and lists accurately', () => {
  // 2026-12-03 is a Thursday (UTC day 4) at 09:00 UTC
  const thuMorning = new Date(Date.UTC(2026, 11, 3, 9, 0, 0));
  assert.equal(matchesCronExpression('0 9 * * 1-5', thuMorning), true);
  assert.equal(matchesCronExpression('0 10 * * 1-5', thuMorning), false);
  assert.equal(matchesCronExpression('*/15 * * * *', thuMorning), true);
  assert.equal(matchesCronExpression('@hourly', thuMorning), true);
  assert.equal(matchesCronExpression('0 9 * * 0', thuMorning), false);
  assert.equal(matchesCronExpression('invalid cron', thuMorning), false);
});
