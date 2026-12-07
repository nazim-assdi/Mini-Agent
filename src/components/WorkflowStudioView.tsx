import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Braces,
  Briefcase,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Code2,
  Copy,
  Database,
  Download,
  GitBranch,
  GitMerge,
  Globe,
  Loader2,
  Megaphone,
  Menu,
  MoreHorizontal,
  MessageSquare,
  MousePointerClick,
  Pause,
  Pencil,
  Pin,
  PinOff,
  Play,
  Plus,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Tags,
  Timer,
  Trash2,
  Upload,
  Video,
  Webhook,
  X,
} from 'lucide-react';
import type {
  DashboardSnapshot,
  NodeExecutionOutput,
  WorkflowEdge,
  WorkflowGraph,
  WorkflowNodeData,
  WorkflowNodeKind,
} from '../types/omniagent';
import {
  canConnectNodes,
  layoutWorkflowNodes,
  toN8nWorkflowJson,
  validateWorkflowGraph,
  WORKFLOW_NODE_CATALOG,
} from '../../server/workflowEngine';
import type { NavTab } from './Sidebar';

interface WorkflowStudioViewProps {
  snapshot: DashboardSnapshot;
  onRefreshSnapshot: (next: DashboardSnapshot) => void;
  onNavigate: (tab: NavTab) => void;
  onOpenMobileMenu?: () => void;
  requestedWorkflowId?: string | null;
  requestedNodeId?: string | null;
  onClearRequestedWorkflow?: () => void;
}

const NODE_WIDTH = 228;
const NODE_HEIGHT = 96;

function isBranchingNode(kind: WorkflowNodeKind): boolean {
  return kind === 'guardrail_if' || kind === 'switch_router';
}

function getOutputPortCoords(
  node: WorkflowNodeData,
  handle: 'main' | 'true' | 'false' = 'main'
): { x: number; y: number } {
  const x = node.position.x + NODE_WIDTH;
  if (isBranchingNode(node.kind)) {
    return {
      x,
      y: handle === 'false' ? node.position.y + NODE_HEIGHT - 24 : node.position.y + 28,
    };
  }
  return { x, y: node.position.y + NODE_HEIGHT / 2 };
}

function getNodeIcon(kind: WorkflowNodeKind) {
  switch (kind) {
    case 'manual_trigger':
      return <MousePointerClick className="w-4 h-4 text-amber-400" />;
    case 'webhook_trigger':
      return <Webhook className="w-4 h-4 text-amber-400" />;
    case 'telegram_trigger':
    case 'telegram_notify':
      return <Send className="w-4 h-4 text-sky-400" />;
    case 'cron_trigger':
      return <Clock className="w-4 h-4 text-amber-400" />;
    case 'whatsapp_trigger':
    case 'whatsapp_reply':
      return <MessageSquare className="w-4 h-4 text-emerald-400" />;
    case 'gemini_ai_agent':
      return <Bot className="w-4 h-4 text-blue-400" />;
    case 'ai_classifier':
      return <Tags className="w-4 h-4 text-blue-400" />;
    case 'ai_extractor':
      return <Braces className="w-4 h-4 text-blue-400" />;
    case 'rag_lookup':
      return <Database className="w-4 h-4 text-blue-400" />;
    case 'set_fields':
      return <SlidersHorizontal className="w-4 h-4 text-emerald-400" />;
    case 'code_js':
      return <Code2 className="w-4 h-4 text-emerald-400" />;
    case 'merge_items':
      return <GitMerge className="w-4 h-4 text-emerald-400" />;
    case 'guardrail_if':
      return <GitBranch className="w-4 h-4 text-emerald-400" />;
    case 'switch_router':
      return <Shuffle className="w-4 h-4 text-emerald-400" />;
    case 'wait_delay':
      return <Timer className="w-4 h-4 text-slate-300" />;
    case 'hitl_approval':
      return <ShieldCheck className="w-4 h-4 text-amber-400" />;
    case 'youtube_upload':
      return <Video className="w-4 h-4 text-rose-400" />;
    case 'facebook_post':
    case 'meta_ad_campaign':
      return <Megaphone className="w-4 h-4 text-blue-400" />;
    case 'linkedin_post':
    case 'linkedin_easy_apply':
      return <Briefcase className="w-4 h-4 text-sky-400" />;
    case 'http_request':
      return <Globe className="w-4 h-4 text-slate-300" />;
    case 'filter_items':
      return <SlidersHorizontal className="w-4 h-4 text-emerald-400" />;
    case 'sort_items':
      return <Shuffle className="w-4 h-4 text-emerald-400" />;
    case 'limit_items':
      return <Tags className="w-4 h-4 text-emerald-400" />;
    case 'aggregate_items':
      return <Database className="w-4 h-4 text-emerald-400" />;
    case 'split_out':
      return <GitBranch className="w-4 h-4 text-emerald-400" />;
    case 'unsupported_node':
      return <ShieldAlert className="w-4 h-4 text-rose-400" />;
  }
}

const BEGINNER_PROMPTS = [
  { label: 'Reply to a new message', prompt: 'When a new customer message arrives, draft a helpful reply and ask me before sending it.' },
  { label: 'Send a daily summary', prompt: 'Every weekday morning, prepare a short summary of new tasks and send it to my Telegram.' },
  { label: 'Organize new leads', prompt: 'When a new lead arrives, sort it by priority and notify me about important leads.' },
];

const NODE_UI: Partial<Record<WorkflowNodeKind, { label: string; help: string }>> = {
  manual_trigger: { label: 'Start manually', help: 'Start this workflow whenever you click Run.' },
  webhook_trigger: { label: 'When another app sends data', help: 'Start when a website or another app sends information.' },
  telegram_trigger: { label: 'When a Telegram message arrives', help: 'Start when your Telegram bot receives a message.' },
  cron_trigger: { label: 'Run on a schedule', help: 'Run automatically at a time you choose.' },
  whatsapp_trigger: { label: 'When a WhatsApp message arrives', help: 'Start when someone messages your WhatsApp account.' },
  gemini_ai_agent: { label: 'AI assistant', help: 'Let AI understand information and prepare a useful result.' },
  ai_classifier: { label: 'Sort text into categories', help: 'Label incoming text, such as Support, Sales, or Spam.' },
  ai_extractor: { label: 'Extract details from text', help: 'Find names, dates, amounts, and other details in text.' },
  rag_lookup: { label: 'Search saved information', help: 'Look up answers in information you have saved.' },
  set_fields: { label: 'Set or change information', help: 'Create or update values for the next step.' },
  code_js: { label: 'Run custom code', help: 'Use JavaScript for a custom task. Best for advanced users.' },
  merge_items: { label: 'Combine results', help: 'Bring results from different steps together.' },
  guardrail_if: { label: 'Make a yes / no decision', help: 'Continue down a Yes or No path based on a condition.' },
  switch_router: { label: 'Choose a path', help: 'Send information down a path based on its value.' },
  wait_delay: { label: 'Wait before continuing', help: 'Pause for a short time before the next step.' },
  hitl_approval: { label: 'Ask me before continuing', help: 'Pause so you can review and approve an action.' },
  youtube_upload: { label: 'Upload a YouTube video', help: 'Upload a video using your connected YouTube account.' },
  facebook_post: { label: 'Publish a Facebook post', help: 'Publish content to your connected Facebook Page.' },
  meta_ad_campaign: { label: 'Create an ad campaign', help: 'Create a campaign. Review the budget before running it.' },
  linkedin_post: { label: 'Publish a LinkedIn post', help: 'Share an update on your LinkedIn account.' },
  linkedin_easy_apply: { label: 'Find and apply to jobs', help: 'Search for jobs and prepare applications for review.' },
  whatsapp_reply: { label: 'Send a WhatsApp reply', help: 'Send a reply using your connected WhatsApp account.' },
  telegram_notify: { label: 'Send a Telegram message', help: 'Send a message to your Telegram chat.' },
  http_request: { label: 'Connect to another service', help: 'Send information to a website or API. Best for advanced users.' },
  filter_items: { label: 'Keep matching information', help: 'Keep only information that matches a condition.' },
  sort_items: { label: 'Put information in order', help: 'Sort a list by a field, such as date or name.' },
  limit_items: { label: 'Keep a selected number', help: 'Choose how many items continue to the next step.' },
  aggregate_items: { label: 'Summarize information', help: 'Count or calculate values across a list.' },
  split_out: { label: 'Split a list into separate items', help: 'Turn a list inside your data into separate items.' },
};

function getFriendlyNodeLabel(kind: WorkflowNodeKind, fallback: string): string {
  return NODE_UI[kind]?.label || fallback;
}

function getFriendlyNodeHelp(kind: WorkflowNodeKind, fallback: string): string {
  return NODE_UI[kind]?.help || fallback;
}

function getCategoryLabel(category: WorkflowNodeData['category']): string {
  switch (category) {
    case 'trigger': return 'When it starts';
    case 'ai': return 'AI helpers';
    case 'logic': return 'Organize information';
    case 'action': return 'Do something';
  }
}

const CONFIG_LABELS: Record<string, string> = {
  testPayloadJson: 'Example information',
  systemPrompt: 'Instructions for the AI',
  categories: 'Categories to recognize',
  inputField: 'Text to analyze',
  fields: 'Details to extract',
  topK: 'Number of results',
  fieldName: 'New field name',
  fieldValue: 'New field value',
  jsCode: 'JavaScript code',
  maxDailySpendUsd: 'Maximum daily spend (USD)',
  field: 'Field to check',
  operator: 'Condition',
  value: 'Value to compare',
  routeField: 'Choose based on this field',
  matchValue: 'Value for this path',
  delayMs: 'Wait time (milliseconds)',
  channel: 'Where to ask for approval',
  timeoutHours: 'Approval time limit (hours)',
  visibility: 'Who can see the video',
  campaignName: 'Campaign name',
  objective: 'Campaign goal',
  dailyBudgetUsd: 'Daily budget (USD)',
  targetAudience: 'Who should see this ad',
  jobQuery: 'Job title or keywords',
  count: 'Number of jobs',
  resumeVersion: 'Resume to use',
  method: 'Request method',
  url: 'Website or API URL',
  queryJson: 'URL parameters',
  headersJson: 'Request headers',
  bodyJson: 'Request body',
  timeoutMs: 'Request time limit (milliseconds)',
  failOnStatus: 'Stop if the service returns an error',
  executeLive: 'Send this request when the workflow runs',
  direction: 'Sort order',
  keep: 'Which items to keep',
  operation: 'Summary calculation',
  maxItems: 'Maximum number of items',
  fieldToSplitOut: 'List field to split',
  includeOtherFields: 'Keep the other information',
  originalN8nType: 'Original imported node type',
  originalTypeVersion: 'Original node version',
  originalParametersJson: 'Original settings',
};

const CONFIG_HELP: Record<string, string> = {
  systemPrompt: 'Tell the AI what result you need. You can write this in everyday language.',
  categories: 'Separate each category with a comma, for example: Sales, Support, Spam.',
  inputField: 'The name of the field that contains the text you want to analyze.',
  fields: 'List the details you want to find, separated by commas.',
  cronExpr: 'Choose when this should run. Schedule times use UTC.',
  maxDailySpendUsd: 'Set a maximum so a campaign cannot exceed your planned budget.',
  delayMs: '1000 milliseconds equals 1 second.',
  timeoutHours: 'The workflow waits this long for your approval.',
  dailyBudgetUsd: 'Review this budget carefully before approving the campaign.',
  jobQuery: 'Use a job title, skill, or keyword, such as Remote Accountant.',
  url: 'Enter the full web address, starting with https://.',
  bodyJson: 'Optional information to send to the service. It must be valid JSON.',
  headersJson: 'Only change this when the service requires extra request headers.',
  queryJson: 'Optional values added to the web address. It must be valid JSON.',
  jsCode: 'This is custom JavaScript. Only edit it if you are comfortable with code.',
};

function getConfigLabel(key: string): string {
  return CONFIG_LABELS[key] || key.replace(/([A-Z])/g, ' $1').replace(/^./, (letter) => letter.toUpperCase());
}

export function WorkflowStudioView({
  snapshot,
  onRefreshSnapshot,
  onNavigate,
  onOpenMobileMenu,
  requestedWorkflowId,
  requestedNodeId,
  onClearRequestedWorkflow,
}: WorkflowStudioViewProps) {
  const graphs = snapshot.workflowGraphs ?? [];
  const [activeGraphId, setActiveGraphId] = useState<string>(graphs[0]?.id ?? '');
  const [draftGraph, setDraftGraph] = useState<WorkflowGraph | null>(graphs[0] ?? null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [connectingFrom, setConnectingFrom] = useState<{
    nodeId: string;
    sourceHandle: 'main' | 'true' | 'false';
  } | null>(null);
  const [cursorWorldPos, setCursorWorldPos] = useState<{ x: number; y: number } | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [showBeginnerGuide, setShowBeginnerGuide] = useState(() => {
    try { return window.localStorage.getItem('mini-agent.hide-studio-guide') !== '1'; } catch { return true; }
  });
  const [nodeSearchQuery, setNodeSearchQuery] = useState('');
  const [inspectorTab, setInspectorTab] = useState<'parameters' | 'settings'>('parameters');
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [commandSearch, setCommandSearch] = useState('');
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [flowMenuOpen, setFlowMenuOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [generatingAi, setGeneratingAi] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [executingNodeId, setExecutingNodeId] = useState<string | null>(null);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importJsonText, setImportJsonText] = useState('');
  const [importing, setImporting] = useState(false);
  const [validationModalOpen, setValidationModalOpen] = useState(false);
  const [validationIssues, setValidationIssues] = useState<ReturnType<typeof validateWorkflowGraph>>([]);
  const [versionModalOpen, setVersionModalOpen] = useState(false);
  const [workflowVersions, setWorkflowVersions] = useState<Array<{ version: number; createdAt: string; name: string; description: string; active: boolean; nodeCount: number; edgeCount: number; graph: Pick<WorkflowGraph, 'name' | 'description' | 'active' | 'nodes' | 'edges'> }>>([]);
  const [selectedVersionNumber, setSelectedVersionNumber] = useState<number | null>(null);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [restoringVersion, setRestoringVersion] = useState<number | null>(null);
  const [renameModalOpen, setRenameModalOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [copiedJson, setCopiedJson] = useState(false);
  const [canvasZoom, setCanvasZoom] = useState<number>(1);
  const [canvasPan, setCanvasPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [inspectorIoTab, setInspectorIoTab] = useState<'output' | 'input'>('output');
  const [aiModelOptions, setAiModelOptions] = useState<Array<{ id: string; name: string }>>([]);

  const canvasViewportRef = useRef<HTMLDivElement | null>(null);
  const canvasZoomRef = useRef(canvasZoom);
  const canvasPanRef = useRef(canvasPan);
  canvasZoomRef.current = canvasZoom;
  canvasPanRef.current = canvasPan;

  const dragStateRef = useRef<{
    nodeId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const panStateRef = useRef<{
    startClientX: number;
    startClientY: number;
    origPanX: number;
    origPanY: number;
    moved: boolean;
  } | null>(null);




  const initialFitDoneRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/ai/models')
      .then(async (response) => {
        if (!response.ok) return null;
        return response.json();
      })
      .then((data) => {
        if (!cancelled && Array.isArray(data?.models)) {
          setAiModelOptions(data.models.map((model: { id: string; name?: string }) => ({
            id: model.id,
            name: model.name || model.id,
          })));
        }
      })
      .catch(() => {
        // The AI Gateway page explains connection and model catalogue errors in detail.
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (requestedWorkflowId) {
      const target = graphs.find((g) => g.id === requestedWorkflowId);
      if (target) {
        setActiveGraphId(target.id);
        setDraftGraph(target);
        setSelectedNodeId(requestedNodeId && target.nodes.some((node) => node.id === requestedNodeId) ? requestedNodeId : null);
        setSelectedEdgeId(null);
        setInspectorTab('parameters');
        fitWorkflowToView(target);
      }
      onClearRequestedWorkflow?.();
    }
  }, [requestedWorkflowId, graphs, onClearRequestedWorkflow]);

  useEffect(() => {
    const found = graphs.find((g) => g.id === activeGraphId) ?? graphs[0] ?? null;
    if (found) {
      setDraftGraph(found);
      if (!initialFitDoneRef.current) {
        initialFitDoneRef.current = true;
        requestAnimationFrame(() => fitWorkflowToView(found));
      }
      if (selectedNodeId && !found.nodes.some((n) => n.id === selectedNodeId)) {
        setSelectedNodeId(null);
      }
      if (selectedEdgeId && !found.edges.some((e) => e.id === selectedEdgeId)) {
        setSelectedEdgeId(null);
      }
    }
  }, [activeGraphId, snapshot.workflowGraphs]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(true);
        setCommandSearch('');
        return;
      }
      if (e.key === 'Escape' && commandPaletteOpen) {
        setCommandPaletteOpen(false);
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'Escape') {
        setConnectingFrom(null);
        setCursorWorldPos(null);
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedEdgeId) {
          e.preventDefault();
          removeEdge(selectedEdgeId);
          setSelectedEdgeId(null);
        } else if (selectedNodeId) {
          e.preventDefault();
          deleteSelectedNode();
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  useEffect(() => {
    const el = canvasViewportRef.current;
    if (!el) return;

    function handleWheel(e: WheelEvent) {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const rect = el!.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;
        const prevZoom = canvasZoomRef.current;
        const prevPan = canvasPanRef.current;
        const factor = e.deltaY < 0 ? 1.1 : 0.9;
        const nextZoom = Number(Math.min(1.75, Math.max(0.35, prevZoom * factor)).toFixed(2));
        const worldX = (mouseX - prevPan.x) / prevZoom;
        const worldY = (mouseY - prevPan.y) / prevZoom;
        setCanvasZoom(nextZoom);
        setCanvasPan({
          x: Math.round(mouseX - worldX * nextZoom),
          y: Math.round(mouseY - worldY * nextZoom),
        });
      } else {
        setCanvasPan((prev) => ({
          x: Math.round(prev.x - e.deltaX),
          y: Math.round(prev.y - e.deltaY),
        }));
      }
    }

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  function fitWorkflowToView(targetGraph?: WorkflowGraph | null) {
    const g = targetGraph ?? draftGraph;
    if (!g || g.nodes.length === 0) {
      setCanvasZoom(1);
      setCanvasPan({ x: 0, y: 0 });
      return;
    }
    const rect = canvasViewportRef.current?.getBoundingClientRect();
    const vw = rect?.width || 1100;
    const vh = rect?.height || 640;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of g.nodes) {
      minX = Math.min(minX, n.position.x);
      minY = Math.min(minY, n.position.y);
      maxX = Math.max(maxX, n.position.x + NODE_WIDTH);
      maxY = Math.max(maxY, n.position.y + NODE_HEIGHT);
    }
    const boxW = Math.max(NODE_WIDTH, maxX - minX);
    const boxH = Math.max(NODE_HEIGHT, maxY - minY);
    const nextZoom = Number(
      Math.min(1, Math.max(0.45, Math.min((vw - 120) / boxW, (vh - 120) / boxH))).toFixed(2)
    );
    setCanvasZoom(nextZoom);
    setCanvasPan({
      x: Math.round((vw - boxW * nextZoom) / 2 - minX * nextZoom),
      y: Math.round((vh - boxH * nextZoom) / 2 - minY * nextZoom),
    });
  }

  function stepZoom(delta: number) {
    const rect = canvasViewportRef.current?.getBoundingClientRect();
    const cx = (rect?.width ?? 1000) / 2;
    const cy = (rect?.height ?? 600) / 2;
    const prevZoom = canvasZoom;
    const nextZoom = Number(Math.min(1.75, Math.max(0.35, prevZoom + delta)).toFixed(2));
    const worldX = (cx - canvasPan.x) / prevZoom;
    const worldY = (cy - canvasPan.y) / prevZoom;
    setCanvasZoom(nextZoom);
    setCanvasPan({
      x: Math.round(cx - worldX * nextZoom),
      y: Math.round(cy - worldY * nextZoom),
    });
  }

  function selectWorkflow(id: string) {
    setActiveGraphId(id);
    setConnectingFrom(null);
    setCursorWorldPos(null);
    setSelectedEdgeId(null);
    setStatusNotice(null);
    const next = graphs.find((g) => g.id === id) ?? null;
    setDraftGraph(next);
    setSelectedNodeId(null);
    fitWorkflowToView(next);
  }

  function addNodeToCanvas(kind: WorkflowNodeKind) {
    if (!draftGraph) return;
    const entry = WORKFLOW_NODE_CATALOG.find((c) => c.kind === kind);
    if (!entry) return;

    const anchorNode =
      (selectedNodeId ? draftGraph.nodes.find((n) => n.id === selectedNodeId) : null) ??
      draftGraph.nodes[draftGraph.nodes.length - 1] ??
      null;
    const nextX = anchorNode ? anchorNode.position.x + 280 : 80;
    const nextY = anchorNode ? anchorNode.position.y : 180;

    const idx = draftGraph.nodes.length;
    const newNode: WorkflowNodeData = {
      id: `n_${Date.now().toString(36)}_${idx}`,
      kind: entry.kind,
      category: entry.category,
      label: getFriendlyNodeLabel(entry.kind, entry.label),
      subtitle: getFriendlyNodeHelp(entry.kind, entry.defaultSubtitle),
      position: { x: nextX, y: nextY },
      config: { ...entry.defaultConfig },
    };

    const nextEdges = [...draftGraph.edges];
    if (selectedNodeId && draftGraph.nodes.some((n) => n.id === selectedNodeId)) {
      const parentNode = draftGraph.nodes.find((n) => n.id === selectedNodeId);
      const sourceHandle: WorkflowEdge['sourceHandle'] =
        parentNode && isBranchingNode(parentNode.kind) ? 'true' : 'main';
      const check = canConnectNodes(selectedNodeId, newNode.id, nextEdges, sourceHandle);
      if (check.valid) {
        nextEdges.push({
          id: `e_${Date.now().toString(36)}`,
          source: selectedNodeId,
          target: newNode.id,
          sourceHandle,
        });
      }
    }

    setDraftGraph({
      ...draftGraph,
      nodes: [...draftGraph.nodes, newNode],
      edges: nextEdges,
    });
    setSelectedNodeId(newNode.id);
    setSelectedEdgeId(null);
    setPaletteOpen(false);
    setStatusNotice({ type: 'ok', text: `Added "${entry.label}" node to canvas.` });
  }

  function handleStartConnect(
    node: WorkflowNodeData,
    sourceHandle: 'main' | 'true' | 'false'
  ) {
    if (
      connectingFrom &&
      connectingFrom.nodeId === node.id &&
      connectingFrom.sourceHandle === sourceHandle
    ) {
      setConnectingFrom(null);
      setCursorWorldPos(null);
      return;
    }
    setConnectingFrom({ nodeId: node.id, sourceHandle });
    setCursorWorldPos(getOutputPortCoords(node, sourceHandle));
  }

  function handlePortConnect(targetNodeId: string) {
    if (!draftGraph || !connectingFrom) return;
    if (connectingFrom.nodeId === targetNodeId) {
      setConnectingFrom(null);
      setCursorWorldPos(null);
      return;
    }
    const check = canConnectNodes(
      connectingFrom.nodeId,
      targetNodeId,
      draftGraph.edges,
      connectingFrom.sourceHandle
    );
    if (!check.valid) {
      setStatusNotice({ type: 'err', text: check.reason || 'Invalid connection.' });
      setConnectingFrom(null);
      setCursorWorldPos(null);
      return;
    }
    const newEdge: WorkflowEdge = {
      id: `e_${Date.now().toString(36)}`,
      source: connectingFrom.nodeId,
      target: targetNodeId,
      sourceHandle: connectingFrom.sourceHandle,
    };
    setDraftGraph({
      ...draftGraph,
      edges: [...draftGraph.edges, newEdge],
    });
    setConnectingFrom(null);
    setCursorWorldPos(null);
    setStatusNotice(null);
  }

  function removeEdge(edgeId: string) {
    if (!draftGraph) return;
    setDraftGraph({
      ...draftGraph,
      edges: draftGraph.edges.filter((e) => e.id !== edgeId),
    });
    if (selectedEdgeId === edgeId) {
      setSelectedEdgeId(null);
    }
  }

  function deleteSelectedNode() {
    if (!draftGraph || !selectedNodeId) return;
    const remainingNodes = draftGraph.nodes.filter((n) => n.id !== selectedNodeId);
    const remainingEdges = draftGraph.edges.filter(
      (e) => e.source !== selectedNodeId && e.target !== selectedNodeId
    );
    setDraftGraph({
      ...draftGraph,
      nodes: remainingNodes,
      edges: remainingEdges,
    });
    setSelectedNodeId(remainingNodes[0]?.id ?? null);
  }

  function updateSelectedNode(patch: Partial<WorkflowNodeData>) {
    if (!draftGraph || !selectedNodeId) return;
    setDraftGraph({
      ...draftGraph,
      nodes: draftGraph.nodes.map((n) =>
        n.id === selectedNodeId ? { ...n, ...patch } : n
      ),
    });
  }

  function updateSelectedNodeSettings(patch: NonNullable<WorkflowNodeData['settings']>) {
    if (!draftGraph || !selectedNodeId) return;
    const node = draftGraph.nodes.find((n) => n.id === selectedNodeId);
    if (!node) return;
    updateSelectedNode({
      settings: {
        retryOnFail: false,
        maxTries: 3,
        waitBetweenTriesMs: 1000,
        onError: 'stopWorkflow',
        alwaysOutputData: false,
        executeOnce: false,
        ...(node.settings || {}),
        ...patch,
      },
    });
  }

  function updateSelectedNodeConfig(key: string, rawVal: string | boolean) {
    if (!draftGraph || !selectedNodeId) return;
    const node = draftGraph.nodes.find((n) => n.id === selectedNodeId);
    if (!node) return;
    const existingVal = node.config[key];
    let parsed: string | number | boolean = rawVal;
    if (typeof existingVal === 'boolean') {
      parsed = typeof rawVal === 'boolean' ? rawVal : rawVal === 'true';
    } else if (typeof existingVal === 'number') {
      const n = Number(rawVal);
      parsed = Number.isFinite(n) ? n : 0;
    } else {
      parsed = String(rawVal);
    }
    updateSelectedNode({
      config: {
        ...node.config,
        [key]: parsed,
      },
    });
  }

  function handleAutoLayout() {
    if (!draftGraph) return;
    setDraftGraph({
      ...draftGraph,
      nodes: layoutWorkflowNodes(draftGraph.nodes, draftGraph.edges),
    });
  }

  async function persistGraph(graphToSave: WorkflowGraph): Promise<WorkflowGraph> {
    const res = await fetch(`/api/workflow-graphs/${graphToSave.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(graphToSave),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to save workflow graph.');
    }
    onRefreshSnapshot(data.snapshot);
    return data.workflowGraph as WorkflowGraph;
  }

  async function handleSaveGraph() {
    if (!draftGraph) return;
    setSaving(true);
    setStatusNotice(null);
    try {
      await persistGraph(draftGraph);
      setStatusNotice({ type: 'ok', text: 'Workflow graph saved.' });
    } catch (err) {
      setStatusNotice({ type: 'err', text: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateBlankWorkflow() {
    setFlowMenuOpen(false);
    setStatusNotice(null);
    const blank: Partial<WorkflowGraph> = {
      name: `Custom Flow ${graphs.length + 1}`,
      description: 'Visual n8n AI automation flow',
      active: true,
      nodes: [
        {
          id: 'n_start',
          kind: 'webhook_trigger',
          category: 'trigger',
          label: 'When another app sends data',
          subtitle: 'Starts when a connected app sends information',
          position: { x: 80, y: 180 },
          config: { method: 'POST', path: 'custom-hook' },
        },
        {
          id: 'n_agent',
          kind: 'gemini_ai_agent',
          category: 'ai',
          label: 'AI assistant',
          subtitle: 'Understands the information and prepares a result',
          position: { x: 370, y: 180 },
          config: { systemPrompt: 'Process {{ $json.query }} cleanly.' },
        },
      ],
      edges: [{ id: 'e_init', source: 'n_start', target: 'n_agent' }],
    };

    const res = await fetch('/api/workflow-graphs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(blank),
    });
    const data = await res.json();
    if (res.ok && data.workflowGraph) {
      onRefreshSnapshot(data.snapshot);
      setActiveGraphId(data.workflowGraph.id);
      setDraftGraph(data.workflowGraph);
      setSelectedNodeId('n_start');
    }
  }

  async function handleDuplicateWorkflow() {
    if (!draftGraph) return;
    setFlowMenuOpen(false);
    setStatusNotice(null);
    const res = await fetch(`/api/workflow-graphs/${draftGraph.id}/duplicate`, {
      method: 'POST',
    });
    const data = await res.json();
    if (res.ok && data.workflowGraph) {
      onRefreshSnapshot(data.snapshot);
      setActiveGraphId(data.workflowGraph.id);
      setDraftGraph(data.workflowGraph);
      setStatusNotice({ type: 'ok', text: `Duplicated as "${data.workflowGraph.name}".` });
    } else {
      setStatusNotice({ type: 'err', text: data.error || 'Duplicate failed.' });
    }
  }

  async function handleDeleteWorkflow() {
    if (!draftGraph || graphs.length <= 1) return;
    setFlowMenuOpen(false);
    setStatusNotice(null);
    const deletedName = draftGraph.name;
    const res = await fetch(`/api/workflow-graphs/${draftGraph.id}`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (res.ok && data.snapshot) {
      const nextGraphs = (data.snapshot as DashboardSnapshot).workflowGraphs;
      onRefreshSnapshot(data.snapshot);
      const nextId = nextGraphs[0]?.id ?? '';
      setActiveGraphId(nextId);
      setDraftGraph(nextGraphs[0] ?? null);
      setSelectedNodeId(null);
      setStatusNotice({ type: 'ok', text: `Deleted "${deletedName}".` });
    } else {
      setStatusNotice({ type: 'err', text: data.error || 'Delete failed.' });
    }
  }

  async function handleRenameWorkflowSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!draftGraph || !renameDraft.trim()) return;
    const updated = { ...draftGraph, name: renameDraft.trim() };
    try {
      const saved = await persistGraph(updated);
      setDraftGraph(saved);
      setRenameModalOpen(false);
      setStatusNotice({ type: 'ok', text: `Renamed workflow to "${saved.name}".` });
    } catch (err) {
      setStatusNotice({ type: 'err', text: err instanceof Error ? err.message : 'Rename failed.' });
    }
  }

  async function handleImportWorkflowSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!importJsonText.trim() || importing) return;
    setImporting(true);
    setStatusNotice(null);
    try {
      const res = await fetch('/api/workflow-graphs/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workflowJson: importJsonText.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Invalid n8n workflow JSON.');
      onRefreshSnapshot(data.snapshot);
      const imported = data.workflowGraph as WorkflowGraph;
      setActiveGraphId(imported.id);
      setDraftGraph(imported);
      setSelectedNodeId(null);
      setImportJsonText('');
      setImportModalOpen(false);
      setStatusNotice({
        type: 'ok',
        text: `Imported "${imported.name}" (${imported.nodes.length} nodes).`,
      });
    } catch (err) {
      setStatusNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Import failed.',
      });
    } finally {
      setImporting(false);
    }
  }

  async function handleGenerateAiWorkflow(e: React.FormEvent) {
    e.preventDefault();
    const prompt = aiPrompt.trim();
    if (!prompt || generatingAi) return;
    setGeneratingAi(true);
    setStatusNotice(null);
    try {
      const res = await fetch('/api/workflow-graphs/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI workflow generation failed.');
      onRefreshSnapshot(data.snapshot);
      const next = data.workflowGraph as WorkflowGraph;
      setActiveGraphId(next.id);
      setDraftGraph(next);
      setSelectedNodeId(null);
      setAiPrompt('');
      setAiPanelOpen(false);
      setStatusNotice({
        type: 'ok',
        text: `Generated "${next.name}" with ${next.nodes.length} connected nodes.`,
      });
    } catch (err) {
      setStatusNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to generate workflow.',
      });
    } finally {
      setGeneratingAi(false);
    }
  }

  async function handleOpenVersionHistory() {
    if (!draftGraph) return;
    setVersionModalOpen(true);
    setLoadingVersions(true);
    try {
      const response = await fetch(`/api/workflow-graphs/${draftGraph.id}/versions`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not load version history.');
      const versions = Array.isArray(data.versions) ? data.versions : [];
      setWorkflowVersions(versions);
      setSelectedVersionNumber(versions[0]?.version ?? null);
    } catch (err) {
      setStatusNotice({ type: 'err', text: err instanceof Error ? err.message : 'Version history could not be loaded.' });
      setVersionModalOpen(false);
    } finally {
      setLoadingVersions(false);
    }
  }

  async function handleRestoreWorkflowVersion(version: number) {
    if (!draftGraph) return;
    setRestoringVersion(version);
    setStatusNotice(null);
    try {
      const response = await fetch(`/api/workflow-graphs/${draftGraph.id}/versions/${version}/restore`, {
        method: 'POST',
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not restore workflow version.');
      if (data.snapshot) onRefreshSnapshot(data.snapshot);
      setDraftGraph(data.workflowGraph as WorkflowGraph);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setVersionModalOpen(false);
      setStatusNotice({ type: 'ok', text: `Restored version V${version}. A new version checkpoint was created.` });
    } catch (err) {
      setStatusNotice({ type: 'err', text: err instanceof Error ? err.message : 'Workflow restore failed.' });
    } finally {
      setRestoringVersion(null);
    }
  }

  async function handleExecuteWorkflow(triggerSource: 'manual' | 'schedule' = 'manual') {
    if (!draftGraph || executing) return;
    setExecuting(true);
    setStatusNotice(null);
    try {
      const saved = await persistGraph(draftGraph);
      const res = await fetch(`/api/workflow-graphs/${saved.id}/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          triggerInput: triggerSource === 'schedule' ? { scheduledManualTick: true } : { manualRun: true },
          triggerSource,
        }),
      });
      const data = await res.json();
      if (data.snapshot) {
        onRefreshSnapshot(data.snapshot);
      }
      if (!res.ok) {
        throw new Error(data.error || 'Workflow execution failed.');
      }
      const executed = data.workflowGraph as WorkflowGraph;
      setDraftGraph(executed);
      const execStatus = executed.lastExecution?.status ?? 'Completed';
      setStatusNotice({
        type: execStatus === 'Blocked' ? 'err' : 'ok',
        text:
          execStatus === 'Awaiting Approval'
            ? 'Workflow paused at HITL Approval Gate. Review in Approval Queue or Telegram.'
            : execStatus === 'Blocked'
              ? 'Workflow blocked by Max Spend Safety Guardrail.'
              : `Workflow run completed (${Object.keys(executed.lastExecution?.nodeResults ?? {}).length} nodes).`,
      });
    } catch (err) {
      setStatusNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Execution error.',
      });
    } finally {
      setExecuting(false);
    }
  }

  async function handleExecuteSingleNode(nodeId: string) {
    if (!draftGraph || executingNodeId || executing) return;
    setExecutingNodeId(nodeId);
    setStatusNotice(null);
    try {
      const saved = await persistGraph(draftGraph);
      const res = await fetch(`/api/workflow-graphs/${saved.id}/execute-node/${nodeId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ triggerInput: { stepTest: true } }),
      });
      const data = await res.json();
      if (data.snapshot) {
        onRefreshSnapshot(data.snapshot);
      }
      if (!res.ok) {
        throw new Error(data.error || 'Step execution failed.');
      }
      const executed = data.workflowGraph as WorkflowGraph;
      setDraftGraph(executed);
      const nodeLabel = executed.nodes.find((n) => n.id === nodeId)?.label ?? 'Node';
      setStatusNotice({
        type: 'ok',
        text: `Executed step "${nodeLabel}" cleanly.`,
      });
    } catch (err) {
      setStatusNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Step execution error.',
      });
    } finally {
      setExecutingNodeId(null);
    }
  }

  async function handleTestWebhook(hookPathRaw: string) {
    if (!draftGraph || testingWebhook) return;
    setTestingWebhook(true);
    setStatusNotice(null);
    const cleanPath = hookPathRaw.replace(/^\/+/, '') || 'omniagent-trigger';
    try {
      const activeCopy = draftGraph.active ? draftGraph : { ...draftGraph, active: true };
      await persistGraph(activeCopy);
      const res = await fetch(`/api/hooks/${encodeURIComponent(cleanPath)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: 'Live webhook test event',
          source: 'webhook-tester',
          triggeredAt: new Date().toISOString(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Webhook call failed.');
      if (data.snapshot) {
        onRefreshSnapshot(data.snapshot);
      }
      setStatusNotice({
        type: 'ok',
        text: `Webhook POST /api/hooks/${cleanPath} triggered ${data.triggered} active workflow(s).`,
      });
    } catch (err) {
      setStatusNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Webhook test failed.',
      });
    } finally {
      setTestingWebhook(false);
    }
  }

  function handlePointerDownNode(e: React.PointerEvent, node: WorkflowNodeData) {
    e.stopPropagation();
    if ((e.target as HTMLElement).closest('button')) return;
    setSelectedNodeId(node.id);
    setSelectedEdgeId(null);
    dragStateRef.current = {
      nodeId: node.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: node.position.x,
      origY: node.position.y,
    };
  }

  function handlePointerDownCanvas(e: React.PointerEvent) {
    const target = e.target as HTMLElement;
    if (
      e.button !== 1 &&
      (target.closest('[data-workflow-node="true"]') ||
        target.closest('[data-workflow-edge="true"]'))
    ) {
      return;
    }
    panStateRef.current = {
      startClientX: e.clientX,
      startClientY: e.clientY,
      origPanX: canvasPan.x,
      origPanY: canvasPan.y,
      moved: false,
    };
    setIsPanning(true);
  }

  function handlePointerMoveCanvas(e: React.PointerEvent) {
    if (connectingFrom) {
      const rect = canvasViewportRef.current?.getBoundingClientRect();
      if (rect) {
        setCursorWorldPos({
          x: Math.round((e.clientX - rect.left - canvasPan.x) / canvasZoom),
          y: Math.round((e.clientY - rect.top - canvasPan.y) / canvasZoom),
        });
      }
    }

    const drag = dragStateRef.current;
    if (drag && draftGraph) {
      const dx = (e.clientX - drag.startClientX) / canvasZoom;
      const dy = (e.clientY - drag.startClientY) / canvasZoom;
      setDraftGraph({
        ...draftGraph,
        nodes: draftGraph.nodes.map((n) =>
          n.id === drag.nodeId
            ? {
                ...n,
                position: {
                  x: Math.round(drag.origX + dx),
                  y: Math.round(drag.origY + dy),
                },
              }
            : n
        ),
      });
      return;
    }

    const pan = panStateRef.current;
    if (pan) {
      const dx = e.clientX - pan.startClientX;
      const dy = e.clientY - pan.startClientY;
      if (Math.hypot(dx, dy) > 3) {
        pan.moved = true;
      }
      setCanvasPan({
        x: Math.round(pan.origPanX + dx),
        y: Math.round(pan.origPanY + dy),
      });
    }
  }

  function handlePointerUpCanvas() {
    if (panStateRef.current && !panStateRef.current.moved) {
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setConnectingFrom(null);
      setCursorWorldPos(null);
      setPaletteOpen(false);
      setFlowMenuOpen(false);
    }
    dragStateRef.current = null;
    panStateRef.current = null;
    setIsPanning(false);
  }

  const selectedNode = draftGraph?.nodes.find((n) => n.id === selectedNodeId) ?? null;
  const selectedNodeResult: NodeExecutionOutput | undefined = selectedNode
    ? draftGraph?.lastExecution?.nodeResults?.[selectedNode.id]
    : undefined;

  const exportedJsonText = draftGraph
    ? JSON.stringify(toN8nWorkflowJson(draftGraph), null, 2)
    : '{}';
  const commandActions = [
    { label: 'Add node', hint: 'Open the searchable node library', run: () => { setPaletteOpen(true); setAiPanelOpen(false); setCommandPaletteOpen(false); } },
    { label: 'Create workflow with AI', hint: 'Describe an automation in plain language', run: () => { setAiPanelOpen(true); setPaletteOpen(false); setCommandPaletteOpen(false); } },
    { label: 'Save workflow', hint: 'Persist the current canvas', run: () => { setCommandPaletteOpen(false); void handleSaveGraph(); } },
    { label: 'Execute workflow', hint: 'Run the active workflow', run: () => { setCommandPaletteOpen(false); void handleExecuteWorkflow('manual'); } },
    { label: 'Auto layout', hint: 'Arrange nodes and connections', run: () => { setCommandPaletteOpen(false); handleAutoLayout(); } },
    { label: 'Import workflow JSON', hint: 'Import an n8n workflow', run: () => { setCommandPaletteOpen(false); setImportModalOpen(true); } },
    { label: 'Export workflow JSON', hint: 'Export a workflow file', run: () => { setCommandPaletteOpen(false); setExportModalOpen(true); } },
    { label: 'Open executions', hint: 'Review past workflow runs', run: () => { setCommandPaletteOpen(false); onNavigate('executions'); } },
  ];
  const filteredCommands = commandActions.filter((action) =>
    `${action.label} ${action.hint}`.toLowerCase().includes(commandSearch.toLowerCase())
  );

  return (
    <div className="relative flex-1 min-h-0 overflow-hidden bg-[#0B0F17]">
      {/* Focused workflow toolbar */}
      <header
        data-testid="workflow-topbar"
        onPointerDown={(event) => event.stopPropagation()}
        className="absolute inset-x-0 top-0 z-30 border-b border-slate-800/80 bg-[#0E131D]/95 px-3 py-2 shadow-lg shadow-black/10 backdrop-blur-xl"
      >
        <div className="mx-auto flex min-h-10 max-w-[1700px] items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {onOpenMobileMenu && (
              <button
                type="button"
                onClick={onOpenMobileMenu}
                aria-label="Open navigation menu"
                className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-800/70 hover:text-slate-100 lg:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>
            )}
            <div className="flex min-w-0 items-center gap-2">
              <label htmlFor="workflow-switcher" className="sr-only">Select workflow</label>
              <select
                id="workflow-switcher"
                value={draftGraph?.id ?? ''}
                onChange={(event) => selectWorkflow(event.target.value)}
                className="max-w-[132px] rounded-lg border border-slate-700/80 bg-[#111823] px-2.5 py-2 text-xs font-semibold text-slate-100 outline-none transition focus:border-blue-500 sm:max-w-[220px] sm:px-3"
              >
                {graphs.map((graph) => (
                  <option key={graph.id} value={graph.id}>{graph.name}</option>
                ))}
              </select>
              {draftGraph && (
                <button
                  type="button"
                  onClick={() => setDraftGraph({ ...draftGraph, active: !draftGraph.active })}
                  title={draftGraph.active ? 'Deactivate workflow' : 'Activate workflow'}
                  aria-label={draftGraph.active ? 'Deactivate workflow' : 'Activate workflow'}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[10px] font-semibold transition ${draftGraph.active
                    ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                    : 'border-slate-700 bg-slate-800/70 text-slate-400'}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${draftGraph.active ? 'bg-emerald-400' : 'bg-slate-500'}`} />
                  <span className="hidden sm:inline">{draftGraph.active ? 'Active' : 'Inactive'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => {
                setPaletteOpen((value) => !value);
                setAiPanelOpen(false);
                setFlowMenuOpen(false);
              }}
              aria-label="Add a step"
              title="Add a step"
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition sm:px-3 ${paletteOpen
                ? 'border-blue-500/40 bg-blue-500/15 text-blue-200'
                : 'border-slate-700/80 bg-slate-800/60 text-slate-200 hover:bg-slate-800'}`}
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Add node</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAiPanelOpen((value) => !value);
                setPaletteOpen(false);
                setFlowMenuOpen(false);
              }}
              aria-label="Build workflow with AI"
              title="Build workflow with AI"
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition sm:px-3 ${aiPanelOpen
                ? 'border-blue-500/40 bg-blue-500/15 text-blue-200'
                : 'border-slate-700/80 bg-slate-800/60 text-slate-200 hover:bg-slate-800'}`}
            >
              <Sparkles className="h-3.5 w-3.5 text-blue-400" />
              <span className="hidden sm:inline">Create with AI</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setFlowMenuOpen((value) => !value);
                setPaletteOpen(false);
                setAiPanelOpen(false);
              }}
              aria-haspopup="menu"
              aria-expanded={flowMenuOpen}
              aria-label="More workflow actions"
              title="More workflow actions"
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition ${flowMenuOpen
                ? 'border-slate-600 bg-slate-700/70 text-white'
                : 'border-slate-700/80 bg-slate-800/60 text-slate-300 hover:bg-slate-800'}`}
            >
              <MoreHorizontal className="h-4 w-4" />
              <span className="hidden sm:inline">More</span>
            </button>
            <span className="mx-0.5 hidden h-6 w-px bg-slate-800 sm:block" aria-hidden="true" />
            <button
              type="button"
              disabled={saving || !draftGraph}
              onClick={handleSaveGraph}
              title="Save workflow"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-800/60 px-2.5 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50 sm:px-3"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">Save</span>
            </button>
            <button
              type="button"
              disabled={executing || !draftGraph}
              onClick={() => handleExecuteWorkflow('manual')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white shadow-sm shadow-blue-950/30 transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50 sm:px-4"
            >
              {executing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              <span>Run workflow</span>
            </button>
          </div>
        </div>
      </header>

        {versionModalOpen && (
          <div
            className="absolute inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-[2px]"
            onMouseDown={(event) => { if (event.target === event.currentTarget) setVersionModalOpen(false); }}
          >
            <div role="dialog" aria-modal="true" aria-label="Workflow version history" className="w-full max-w-3xl overflow-hidden rounded-2xl border border-slate-700 bg-[#101722] shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">Version history</h3>
                  <p className="mt-1 text-[11px] text-slate-500">Up to 50 saved workflow revisions · execution-only updates do not create versions</p>
                </div>
                <button type="button" onClick={() => setVersionModalOpen(false)} aria-label="Close version history" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"><X className="h-4 w-4"/></button>
              </div>
              {loadingVersions ? (
                <div className="flex items-center justify-center gap-2 py-14 text-xs text-slate-400"><Loader2 className="h-4 w-4 animate-spin"/> Loading saved revisions…</div>
              ) : workflowVersions.length === 0 ? (
                <div className="p-10 text-center">
                  <Clock className="mx-auto h-7 w-7 text-slate-500"/>
                  <p className="mt-2 text-sm font-medium text-slate-200">No saved versions yet</p>
                  <p className="mt-1 text-xs text-slate-500">Save a workflow structure change to create the first checkpoint.</p>
                </div>
              ) : (
                <div className="grid max-h-[65vh] grid-cols-1 overflow-y-auto md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
                  <div className="space-y-1 border-b border-slate-800 p-3 md:border-b-0 md:border-r">
                    {workflowVersions.map((version) => {
                      const currentGraph = draftGraph ? {
                        name: draftGraph.name,
                        description: draftGraph.description,
                        active: draftGraph.active,
                        nodes: draftGraph.nodes,
                        edges: draftGraph.edges,
                      } : null;
                      const isCurrent = Boolean(currentGraph && JSON.stringify(version.graph) === JSON.stringify(currentGraph));
                      return (
                        <button
                          key={version.version}
                          type="button"
                          onClick={() => setSelectedVersionNumber(version.version)}
                          className={`w-full rounded-xl border px-3 py-3 text-left transition ${selectedVersionNumber === version.version ? 'border-blue-500/50 bg-blue-500/[0.08]' : 'border-transparent hover:bg-slate-800/60'}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-100">Version {version.version}</span>
                            {isCurrent && <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-emerald-300">Current</span>}
                          </div>
                          <p className="mt-1 text-[10px] text-slate-500">{new Date(version.createdAt).toLocaleString()}</p>
                          <p className="mt-1.5 text-[10px] text-slate-400">{version.nodeCount} nodes · {version.edgeCount} connections · {version.active ? 'Published' : 'Inactive'}</p>
                        </button>
                      );
                    })}
                  </div>
                  <div className="p-4">
                    {(() => {
                      const selected = workflowVersions.find((version) => version.version === selectedVersionNumber);
                      if (!selected || !draftGraph) return <p className="py-8 text-center text-xs text-slate-500">Select a revision to inspect it.</p>;
                      const currentIds = new Map(draftGraph.nodes.map((node) => [node.id, node]));
                      const priorIds = new Map(selected.graph.nodes.map((node) => [node.id, node]));
                      const added = selected.graph.nodes.filter((node) => !currentIds.has(node.id));
                      const removed = draftGraph.nodes.filter((node) => !priorIds.has(node.id));
                      const changed = selected.graph.nodes.filter((node) => {
                        const current = currentIds.get(node.id);
                        return current && JSON.stringify(current) !== JSON.stringify(node);
                      });
                      const selectedIsCurrent = JSON.stringify(selected.graph) === JSON.stringify({
                        name: draftGraph.name,
                        description: draftGraph.description,
                        active: draftGraph.active,
                        nodes: draftGraph.nodes,
                        edges: draftGraph.edges,
                      });
                      return (
                        <div className="space-y-4">
                          <div>
                            <p className="text-xs font-semibold text-slate-100">V{selected.version} · {selected.name}</p>
                            <p className="mt-1 text-[11px] leading-5 text-slate-400">{selected.description}</p>
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            <div className="rounded-lg border border-slate-800 bg-[#0B0F17] p-2.5"><p className="text-[9px] uppercase text-slate-500">Added</p><p className="mt-1 text-lg font-semibold text-emerald-300">{added.length}</p></div>
                            <div className="rounded-lg border border-slate-800 bg-[#0B0F17] p-2.5"><p className="text-[9px] uppercase text-slate-500">Removed</p><p className="mt-1 text-lg font-semibold text-rose-300">{removed.length}</p></div>
                            <div className="rounded-lg border border-slate-800 bg-[#0B0F17] p-2.5"><p className="text-[9px] uppercase text-slate-500">Changed</p><p className="mt-1 text-lg font-semibold text-amber-300">{changed.length}</p></div>
                          </div>
                          <div className="space-y-1">
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Revision nodes</p>
                            <div className="max-h-40 space-y-1 overflow-y-auto">
                              {selected.graph.nodes.map((node) => (
                                <div key={node.id} className="flex items-center justify-between gap-2 rounded-lg bg-[#0B0F17] px-2.5 py-2 text-[11px]">
                                  <span className="truncate text-slate-300">{node.label}</span>
                                  <span className="shrink-0 text-slate-600">{node.category}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={selectedIsCurrent || restoringVersion === selected.version}
                            onClick={() => void handleRestoreWorkflowVersion(selected.version)}
                            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            {restoringVersion === selected.version ? <Loader2 className="h-3.5 w-3.5 animate-spin"/> : <Clock className="h-3.5 w-3.5"/>}
                            {selectedIsCurrent ? 'This is the current version' : 'Restore this version'}
                          </button>
                          <p className="text-[10px] leading-4 text-slate-500">Restoring creates a new checkpoint. It does not erase newer versions or execution history.</p>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              )}
              <div className="flex items-center justify-between border-t border-slate-800 px-5 py-3 text-[10px] text-slate-500">
                <span>Version snapshots are stored locally in the workspace database.</span>
                <span>{workflowVersions.length} / 50 retained</span>
              </div>
            </div>
          </div>
        )}

        {validationModalOpen && (
          <div
            className="absolute inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-[2px]"
            onMouseDown={(event) => { if (event.target === event.currentTarget) setValidationModalOpen(false); }}
          >
            <div role="dialog" aria-modal="true" aria-label="Workflow validation" className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-700 bg-[#101722] shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">Workflow preflight</h3>
                  <p className="mt-1 text-[11px] text-slate-500">Check structure before execution</p>
                </div>
                <button type="button" onClick={() => setValidationModalOpen(false)} aria-label="Close validation report" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"><X className="h-4 w-4"/></button>
              </div>
              <div className="max-h-[55vh] space-y-2 overflow-y-auto p-4">
                {validationIssues.length === 0 ? (
                  <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.05] p-4 text-center">
                    <CheckCircle2 className="mx-auto h-7 w-7 text-emerald-400"/>
                    <p className="mt-2 text-sm font-semibold text-emerald-200">Ready to execute</p>
                    <p className="mt-1 text-xs text-slate-400">No structural errors or safety warnings were detected.</p>
                  </div>
                ) : validationIssues.map((issue, index) => (
                  <div key={`${issue.nodeId || 'graph'}-${issue.title}-${index}`} className={`rounded-xl border p-3 ${issue.severity === 'error' ? 'border-rose-500/25 bg-rose-500/[0.05]' : 'border-amber-500/25 bg-amber-500/[0.04]'}`}>
                    <div className="flex items-center gap-2">
                      {issue.severity === 'error' ? <ShieldAlert className="h-4 w-4 text-rose-300"/> : <ShieldCheck className="h-4 w-4 text-amber-300"/>}
                      <span className={`text-xs font-semibold ${issue.severity === 'error' ? 'text-rose-200' : 'text-amber-200'}`}>{issue.title}</span>
                      <span className="ml-auto text-[9px] uppercase tracking-wide text-slate-500">{issue.severity}</span>
                    </div>
                    <p className="mt-1.5 text-xs leading-5 text-slate-300">{issue.message}</p>
                    {issue.nodeId && (
                      <button
                        type="button"
                        onClick={() => { setSelectedNodeId(issue.nodeId || null); setInspectorTab('settings'); setValidationModalOpen(false); }}
                        className="mt-2 text-[10px] font-semibold text-blue-300 hover:text-blue-200"
                      >Open node settings</button>
                    )}
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between border-t border-slate-800 px-5 py-3">
                <span className="text-[10px] text-slate-500">{validationIssues.filter((issue) => issue.severity === 'error').length} errors · {validationIssues.filter((issue) => issue.severity === 'warning').length} warnings</span>
                <button type="button" onClick={() => setValidationModalOpen(false)} className="rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700">Done</button>
              </div>
            </div>
          </div>
        )}

        {commandPaletteOpen && (
          <div
            className="absolute inset-0 z-50 flex items-start justify-center bg-black/60 px-3 pt-[12vh] backdrop-blur-[2px]"
            onMouseDown={(event) => { if (event.target === event.currentTarget) setCommandPaletteOpen(false); }}
          >
            <div role="dialog" aria-modal="true" aria-label="Command palette" className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-700 bg-[#101722] shadow-2xl">
              <div className="border-b border-slate-800 p-3">
                <div className="flex items-center gap-2 rounded-xl border border-slate-700 bg-[#0B0F17] px-3">
                  <SlidersHorizontal className="h-4 w-4 shrink-0 text-blue-400"/>
                  <input
                    autoFocus
                    type="search"
                    value={commandSearch}
                    onChange={(event) => setCommandSearch(event.target.value)}
                    placeholder="Search actions, workflows, nodes…"
                    className="h-12 min-w-0 flex-1 bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
                  />
                  <kbd className="rounded border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-500">ESC</kbd>
                </div>
              </div>
              <div className="max-h-[55vh] overflow-y-auto p-2">
                <p className="px-2 py-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">Quick actions</p>
                {filteredCommands.length === 0 ? (
                  <p className="px-3 py-8 text-center text-xs text-slate-500">No actions match your search.</p>
                ) : filteredCommands.map((action) => (
                  <button
                    key={action.label}
                    type="button"
                    onClick={action.run}
                    className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-3 text-left transition hover:bg-slate-800/80"
                  >
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-slate-100">{action.label}</span>
                      <span className="mt-0.5 block text-[11px] text-slate-500">{action.hint}</span>
                    </span>
                    <span className="text-slate-600">↵</span>
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between border-t border-slate-800 px-4 py-2.5 text-[10px] text-slate-500">
                <span>Mini Agent command center</span>
                <span>Navigate · Build · Run</span>
              </div>
            </div>
          </div>
        )}

        {showBeginnerGuide && !selectedNode && !paletteOpen && !aiPanelOpen && !flowMenuOpen && (
          <section className="absolute left-3 top-[68px] z-20 w-[min(390px,calc(100%-24px))] space-y-3 rounded-2xl border border-slate-700/90 bg-[#101722]/96 p-4 shadow-2xl shadow-black/30 backdrop-blur-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-blue-300">Quick start</p>
                <h3 className="mt-1 text-sm font-semibold text-slate-100">Create your first automation</h3>
                <p className="mt-1 text-[11px] leading-5 text-slate-400">You do not need to know how workflows work. Just describe the task and Mini Agent will build the steps for you.</p>
              </div>
              <button type="button" onClick={() => { setShowBeginnerGuide(false); try { window.localStorage.setItem('mini-agent.hide-studio-guide', '1'); } catch { /* Keep the guide hidden for this visit. */ } }} aria-label="Hide quick start guide" title="Hide guide" className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-800 hover:text-slate-200"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-2">
              <div className="flex items-start gap-2.5"><span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-500/15 text-[10px] font-semibold text-blue-300">1</span><p className="text-[11px] leading-5 text-slate-300">Describe what should happen in <span className="font-semibold text-slate-100">Create with AI</span>.</p></div>
              <div className="flex items-start gap-2.5"><span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-500/15 text-[10px] font-semibold text-blue-300">2</span><p className="text-[11px] leading-5 text-slate-300">Review the suggested steps and connect any services you need.</p></div>
              <div className="flex items-start gap-2.5"><span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-500/15 text-[10px] font-semibold text-blue-300">3</span><p className="text-[11px] leading-5 text-slate-300">Check the workflow, then press <span className="font-semibold text-slate-100">Run workflow</span> when you are ready.</p></div>
            </div>
            <div className="border-t border-slate-800 pt-3">
              <p className="mb-2 text-[10px] font-medium text-slate-500">Try an example</p>
              <div className="flex flex-wrap gap-1.5">
                {BEGINNER_PROMPTS.map((item) => (
                  <button key={item.label} type="button" onClick={() => { setAiPrompt(item.prompt); setAiPanelOpen(true); setPaletteOpen(false); setFlowMenuOpen(false); }} className="rounded-lg border border-slate-700 bg-slate-800/60 px-2.5 py-1.5 text-[10px] text-slate-300 transition hover:border-blue-500/40 hover:bg-blue-500/10 hover:text-blue-200">{item.label}</button>
                ))}
              </div>
            </div>
            <button type="button" onClick={() => { setAiPanelOpen(true); setAiPrompt(''); }} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 py-2.5 text-xs font-semibold text-white transition hover:bg-blue-500"><Sparkles className="h-3.5 w-3.5" /> Describe my automation</button>
            <p className="text-center text-[10px] text-slate-600">Nothing runs until you choose Run workflow.</p>
          </section>
        )}

        {/* Secondary actions stay out of the primary toolbar */}
        {flowMenuOpen && draftGraph && (
          <div
            role="menu"
            aria-label="More workflow actions"
            className="absolute right-3 top-[62px] z-30 max-h-[min(75vh,620px)] w-64 overflow-y-auto rounded-xl border border-slate-700/90 bg-[#121823]/98 p-2 text-xs shadow-2xl shadow-black/40 backdrop-blur-xl"
          >
            <p className="px-2 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">Canvas</p>
            <button type="button" onClick={() => { setShowBeginnerGuide(true); setFlowMenuOpen(false); try { window.localStorage.removeItem('mini-agent.hide-studio-guide'); } catch { /* Guide is visible for this visit. */ } }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-slate-200 transition hover:bg-slate-800/80">
              <Sparkles className="h-3.5 w-3.5 text-blue-400" /> Show quick start guide
            </button>
            <button type="button" onClick={() => { setValidationIssues(validateWorkflowGraph(draftGraph)); setValidationModalOpen(true); setFlowMenuOpen(false); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-slate-200 transition hover:bg-slate-800/80">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" /> Validate workflow
            </button>
            <button type="button" onClick={() => { handleAutoLayout(); setFlowMenuOpen(false); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-slate-200 transition hover:bg-slate-800/80">
              <GitMerge className="h-3.5 w-3.5 text-slate-400" /> Auto arrange nodes
            </button>
            <button type="button" onClick={() => { setCommandPaletteOpen(true); setCommandSearch(''); setFlowMenuOpen(false); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-slate-200 transition hover:bg-slate-800/80">
              <SlidersHorizontal className="h-3.5 w-3.5 text-slate-400" /> Quick actions <kbd className="ml-auto rounded border border-slate-700 px-1 py-0.5 text-[9px] text-slate-500">Ctrl K</kbd>
            </button>
            <div className="my-2 border-t border-slate-800" />
            <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">Import & export</p>
            <button type="button" onClick={() => { setImportModalOpen(true); setFlowMenuOpen(false); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-slate-200 transition hover:bg-slate-800/80">
              <Upload className="h-3.5 w-3.5 text-slate-400" /> Import n8n workflow
            </button>
            <button type="button" onClick={() => { setExportModalOpen(true); setFlowMenuOpen(false); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-slate-200 transition hover:bg-slate-800/80">
              <Download className="h-3.5 w-3.5 text-slate-400" /> Export workflow JSON
            </button>
            <div className="my-2 border-t border-slate-800" />
            <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">Workflow</p>
            <button type="button" onClick={handleCreateBlankWorkflow} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-slate-200 transition hover:bg-slate-800/80">
              <Plus className="h-3.5 w-3.5 text-blue-400" /> New blank workflow
            </button>
            <button type="button" onClick={() => { setRenameDraft(draftGraph.name); setRenameModalOpen(true); setFlowMenuOpen(false); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-slate-200 transition hover:bg-slate-800/80">
              <Pencil className="h-3.5 w-3.5 text-slate-400" /> Rename workflow
            </button>
            <button type="button" onClick={handleDuplicateWorkflow} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-slate-200 transition hover:bg-slate-800/80">
              <Copy className="h-3.5 w-3.5 text-slate-400" /> Duplicate workflow
            </button>
            <button type="button" onClick={() => { setFlowMenuOpen(false); void handleOpenVersionHistory(); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-slate-200 transition hover:bg-slate-800/80">
              <Clock className="h-3.5 w-3.5 text-blue-400" /> Version history
            </button>
            <button type="button" disabled={graphs.length <= 1} onClick={handleDeleteWorkflow} className="mt-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-rose-400 transition hover:bg-rose-950/40 disabled:cursor-not-allowed disabled:opacity-40">
              <Trash2 className="h-3.5 w-3.5" /> Delete workflow
            </button>
          </div>
        )}

        {/* Floating AI Prompt-to-Workflow Popover */}
        {aiPanelOpen && (
          <form
            onSubmit={handleGenerateAiWorkflow}
            className="absolute top-[70px] left-1/2 -translate-x-1/2 z-30 w-[min(640px,calc(100%-24px))] bg-[#121823]/95 backdrop-blur border border-slate-700/80 rounded-xl shadow-2xl p-2.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
          >
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <Sparkles className="w-4 h-4 text-blue-400 shrink-0 ml-1" />
              <label htmlFor="ai-workflow-prompt" className="sr-only">
                Generate workflow with AI
              </label>
              <input
                id="ai-workflow-prompt"
                type="text"
                autoFocus
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder="Example: When a customer messages me, draft a reply and ask me before sending."
                className="w-full bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none py-1.5"
              />
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="submit"
                disabled={generatingAi || !aiPrompt.trim()}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                {generatingAi ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bot className="w-3.5 h-3.5" />}
                <span>Create workflow</span>
              </button>
              <button
                type="button"
                onClick={() => setAiPanelOpen(false)}
                aria-label="Close AI workflow generator"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800/70"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>
        )}

        {/* Floating Left Node Library Drawer */}
        {paletteOpen && (
          <aside
            aria-label="Node Library"
            className="absolute top-[70px] left-3 bottom-16 z-20 w-[236px] bg-[#121823]/95 backdrop-blur border border-slate-800 rounded-xl shadow-2xl p-3 space-y-3 overflow-y-auto"
          >
            <div className="flex items-center justify-between px-1">
              <div><p className="text-xs font-semibold text-slate-100">Add a step</p><p className="mt-0.5 text-[10px] text-slate-500">Choose what should happen next.</p></div>
              <button
                type="button"
                onClick={() => setPaletteOpen(false)}
                aria-label="Close node library"
                className="p-1 rounded text-slate-400 hover:text-slate-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="relative">
              <input
                type="search"
                value={nodeSearchQuery}
                onChange={(event) => setNodeSearchQuery(event.target.value)}
                placeholder="Search steps, e.g. message or schedule…"
                aria-label="Search workflow nodes"
                className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 outline-none placeholder:text-slate-500 focus:border-blue-500"
              />
            </div>
            {(['trigger', 'ai', 'logic', 'action'] as const).map((cat) => {
              const filtered = WORKFLOW_NODE_CATALOG.filter((node) =>
                node.kind !== 'unsupported_node' && node.category === cat && `${getFriendlyNodeLabel(node.kind, node.label)} ${getFriendlyNodeHelp(node.kind, node.defaultSubtitle)} ${node.label} ${node.kind}`.toLowerCase().includes(nodeSearchQuery.toLowerCase())
              );
              if (filtered.length === 0) return null;
              return (
              <div key={cat} className="space-y-1">
                <p className="text-[11px] font-medium text-slate-500 px-1">
                  {getCategoryLabel(cat)}
                </p>
                {filtered.map((entry) => (
                  <button
                    key={entry.kind}
                    type="button"
                    onClick={() => addNodeToCanvas(entry.kind)}
                    className="w-full text-left flex items-center gap-2 px-2 py-2 rounded-lg text-xs text-slate-300 hover:text-slate-100 hover:bg-slate-800/70 transition-colors"
                  >
                    <span className="mt-0.5 shrink-0">{getNodeIcon(entry.kind)}</span>
                    <span className="min-w-0">
                      <span className="block truncate text-[11px] font-medium text-slate-200">{getFriendlyNodeLabel(entry.kind, entry.label)}</span>
                      <span className="mt-0.5 block text-[10px] leading-4 text-slate-500">{getFriendlyNodeHelp(entry.kind, entry.defaultSubtitle)}</span>
                    </span>
                  </button>
                ))}
              </div>
              );
            })}
            {WORKFLOW_NODE_CATALOG.filter((node) =>
              node.kind !== 'unsupported_node' && `${getFriendlyNodeLabel(node.kind, node.label)} ${getFriendlyNodeHelp(node.kind, node.defaultSubtitle)} ${node.label} ${node.kind}`.toLowerCase().includes(nodeSearchQuery.toLowerCase())
            ).length === 0 && (
              <p className="rounded-lg border border-dashed border-slate-700 px-3 py-5 text-center text-[11px] text-slate-500">No matching steps. Try another word.</p>
            )}
          </aside>
        )}

        {/* Scrollbar-Free Infinite Pannable Dot-Grid Canvas */}
        <div
          ref={canvasViewportRef}
          data-testid="workflow-canvas"
          className={`w-full h-full overflow-hidden relative select-none touch-none ${
            isPanning ? 'cursor-grabbing' : 'cursor-grab'
          }`}
          style={{
            backgroundImage: 'radial-gradient(#1E293B 1px, transparent 1px)',
            backgroundSize: `${Math.max(10, 20 * canvasZoom)}px ${Math.max(10, 20 * canvasZoom)}px`,
            backgroundPosition: `${canvasPan.x}px ${canvasPan.y}px`,
          }}
          onPointerDown={handlePointerDownCanvas}
          onPointerMove={handlePointerMoveCanvas}
          onPointerUp={handlePointerUpCanvas}
          onPointerCancel={handlePointerUpCanvas}
          onPointerLeave={handlePointerUpCanvas}
        >
          <div
            data-canvas-bg="true"
            className="absolute top-0 left-0"
            style={{
              width: '1px',
              height: '1px',
              overflow: 'visible',
              transform: `translate(${canvasPan.x}px, ${canvasPan.y}px) scale(${canvasZoom})`,
              transformOrigin: '0 0',
            }}
          >
            {/* SVG Edges Layer with Direct Click Selection & Delete */}
            <svg
              className="absolute top-0 left-0 pointer-events-none"
              width="1"
              height="1"
              style={{ overflow: 'visible' }}
            >
                <defs>
                  <marker
                    id="n8n-arrow"
                    markerWidth="8"
                    markerHeight="8"
                    refX="7"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M0,1 L7,4 L0,7 Z" fill="#64748B" />
                  </marker>
                  <marker
                    id="n8n-arrow-selected"
                    markerWidth="8"
                    markerHeight="8"
                    refX="7"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M0,1 L7,4 L0,7 Z" fill="#3B82F6" />
                  </marker>
                </defs>
                {(draftGraph?.edges ?? []).map((edge) => {
                  const src = draftGraph?.nodes.find((n) => n.id === edge.source);
                  const tgt = draftGraph?.nodes.find((n) => n.id === edge.target);
                  if (!src || !tgt) return null;
                  const srcPt = getOutputPortCoords(src, edge.sourceHandle || 'main');
                  const x1 = srcPt.x;
                  const y1 = srcPt.y;
                  const x2 = tgt.position.x;
                  const y2 = tgt.position.y + NODE_HEIGHT / 2;
                  const dx = Math.max(60, Math.abs(x2 - x1) * 0.5);
                  const pathD = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
                  const srcRes = draftGraph?.lastExecution?.nodeResults?.[src.id];
                  const tgtRes = draftGraph?.lastExecution?.nodeResults?.[tgt.id];
                  const isEdgeSelected = selectedEdgeId === edge.id;
                  const isSkippedBranch = tgtRes?.status === 'skipped';
                  const wireStroke = isEdgeSelected
                    ? '#3B82F6'
                    : srcRes?.status === 'blocked'
                      ? '#EF4444'
                      : isSkippedBranch
                        ? '#334155'
                        : srcRes?.status === 'success'
                          ? '#10B981'
                          : edge.sourceHandle === 'false'
                            ? '#D97706'
                            : '#475569';

                  const midX = (x1 + x2) / 2;
                  const midY = (y1 + y2) / 2;

                  return (
                    <g
                      key={edge.id}
                      data-workflow-edge="true"
                      className="cursor-pointer"
                      style={{ pointerEvents: 'auto' }}
                    >
                      <path
                        d={pathD}
                        fill="none"
                        stroke="transparent"
                        strokeWidth="14"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedEdgeId(edge.id);
                          setSelectedNodeId(null);
                        }}
                      />
                      <path
                        d={pathD}
                        fill="none"
                        stroke={wireStroke}
                        strokeWidth={isEdgeSelected ? '2.5' : '2'}
                        strokeDasharray={isSkippedBranch ? '4 4' : undefined}
                        markerEnd={isEdgeSelected ? 'url(#n8n-arrow-selected)' : 'url(#n8n-arrow)'}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedEdgeId(edge.id);
                          setSelectedNodeId(null);
                        }}
                      />
                      {isEdgeSelected && (
                        <g
                          transform={`translate(${midX}, ${midY})`}
                          onClick={(e) => {
                            e.stopPropagation();
                            removeEdge(edge.id);
                          }}
                        >
                          <circle r="10" fill="#1E293B" stroke="#EF4444" strokeWidth="1.5" />
                          <text
                            textAnchor="middle"
                            dominantBaseline="central"
                            fill="#FCA5A5"
                            fontSize="12"
                            fontWeight="bold"
                          >
                            ×
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}
                {connectingFrom &&
                  cursorWorldPos &&
                  (() => {
                    const src = draftGraph?.nodes.find((n) => n.id === connectingFrom.nodeId);
                    if (!src) return null;
                    const start = getOutputPortCoords(src, connectingFrom.sourceHandle);
                    const dx = Math.max(50, Math.abs(cursorWorldPos.x - start.x) * 0.5);
                    const previewPath = `M ${start.x} ${start.y} C ${start.x + dx} ${start.y}, ${cursorWorldPos.x - dx} ${cursorWorldPos.y}, ${cursorWorldPos.x} ${cursorWorldPos.y}`;
                    return (
                      <path
                        data-testid="live-wire-preview"
                        d={previewPath}
                        fill="none"
                        stroke="#3B82F6"
                        strokeWidth="2"
                        strokeDasharray="5 4"
                        markerEnd="url(#n8n-arrow-selected)"
                      />
                    );
                  })()}
              </svg>

              {/* Draggable HTML Nodes */}
              {(draftGraph?.nodes ?? []).map((node) => {
                const isSelected = node.id === selectedNodeId;
                const branching = isBranchingNode(node.kind);
                const exec = draftGraph?.lastExecution?.nodeResults?.[node.id];

                const statusBorder = node.disabled
                  ? 'border-slate-700/60 border-dashed opacity-55'
                  : exec?.status === 'success'
                    ? 'border-emerald-500/60'
                    : exec?.status === 'waiting_approval'
                      ? 'border-amber-500/70'
                      : exec?.status === 'skipped'
                        ? 'border-slate-700/60 opacity-65'
                        : exec?.status === 'blocked' || exec?.status === 'error'
                          ? 'border-rose-500/70'
                          : isSelected
                            ? 'border-blue-500'
                            : 'border-slate-700/80';

                const isTrueConnecting =
                  connectingFrom?.nodeId === node.id && connectingFrom.sourceHandle === 'true';
                const isFalseConnecting =
                  connectingFrom?.nodeId === node.id && connectingFrom.sourceHandle === 'false';
                const isMainConnecting =
                  connectingFrom?.nodeId === node.id && connectingFrom.sourceHandle === 'main';

                return (
                  <div
                    key={node.id}
                    data-workflow-node="true"
                    data-testid={`workflow-node-${node.id}`}
                    onPointerDown={(e) => handlePointerDownNode(e, node)}
                    style={{
                      left: `${node.position.x}px`,
                      top: `${node.position.y}px`,
                      width: `${NODE_WIDTH}px`,
                      height: `${NODE_HEIGHT}px`,
                    }}
                    className={`absolute rounded-xl bg-[#121823] border ${statusBorder} shadow-lg cursor-grab active:cursor-grabbing flex flex-col justify-between p-3 transition-colors`}
                  >
                    {node.category !== 'trigger' && (
                      <button
                        type="button"
                        aria-label={`Connect input to ${node.label}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePortConnect(node.id);
                        }}
                        className={`absolute -left-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full border flex items-center justify-center text-[10px] transition-colors ${
                          connectingFrom && connectingFrom.nodeId !== node.id
                            ? 'bg-blue-600 border-blue-300 text-white scale-110'
                            : 'bg-[#0B0F17] border-slate-600 text-slate-400 hover:border-blue-400'
                        }`}
                      >
                        •
                      </button>
                    )}

                    {branching ? (
                      <>
                        <button
                          type="button"
                          data-testid={`port-true-${node.id}`}
                          aria-label={`Start True branch from ${node.label}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleStartConnect(node, 'true');
                          }}
                          className={`absolute -right-2.5 top-[18px] w-5 h-5 rounded-full border flex items-center justify-center text-[10px] font-mono font-bold transition-colors ${
                            isTrueConnecting
                              ? 'bg-emerald-600 border-emerald-300 text-white'
                              : 'bg-[#0B0F17] border-emerald-500/60 text-emerald-400 hover:border-emerald-300'
                          }`}
                        >
                          T
                        </button>
                        <button
                          type="button"
                          data-testid={`port-false-${node.id}`}
                          aria-label={`Start False branch from ${node.label}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleStartConnect(node, 'false');
                          }}
                          className={`absolute -right-2.5 bottom-[14px] w-5 h-5 rounded-full border flex items-center justify-center text-[10px] font-mono font-bold transition-colors ${
                            isFalseConnecting
                              ? 'bg-amber-600 border-amber-300 text-white'
                              : 'bg-[#0B0F17] border-amber-500/60 text-amber-400 hover:border-amber-300'
                          }`}
                        >
                          F
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Start connection from ${node.label}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleStartConnect(node, 'main');
                        }}
                        className={`absolute -right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full border flex items-center justify-center text-xs transition-colors ${
                          isMainConnecting
                            ? 'bg-blue-600 border-blue-300 text-white'
                            : 'bg-[#0B0F17] border-slate-600 text-slate-300 hover:border-blue-400 hover:text-blue-300'
                        }`}
                      >
                        +
                      </button>
                    )}

                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="mt-0.5 shrink-0">{getNodeIcon(node.kind)}</div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-100 truncate">
                          {node.label}
                        </p>
                        <p className="text-[11px] text-slate-400 truncate mt-0.5">
                          {node.subtitle}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-slate-800/70">
                      <span className="text-slate-500 truncate">
                        {node.pinnedOutput ? 'Pinned' : getCategoryLabel(node.category)}
                      </span>
                      {node.disabled ? (
                        <span className="font-mono text-slate-500">Disabled</span>
                      ) : exec ? (
                        <span
                          className={`font-mono tabular-nums ${
                            exec.status === 'success'
                              ? 'text-emerald-400'
                              : exec.status === 'waiting_approval'
                                ? 'text-amber-400'
                                : exec.status === 'skipped'
                                  ? 'text-slate-500'
                                  : 'text-rose-400'
                          }`}
                        >
                          {exec.status === 'waiting_approval'
                            ? 'HITL Wait'
                            : exec.status === 'blocked'
                              ? 'Blocked'
                              : exec.status === 'skipped'
                                ? 'Skipped'
                                : exec.status === 'error'
                                  ? 'Error'
                                  : `${exec.durationMs}ms · ${exec.itemsCount} item`}
                        </span>
                      ) : (
                        <span className="text-slate-600 font-mono">Ready</span>
                      )}
                    </div>
                  </div>
                );
              })}
          </div>
        </div>

        {/* Floating Right Node Inspector Drawer */}
        {selectedNode && (
          <aside
            aria-label="Step settings"
            className="absolute top-[70px] right-3 bottom-16 z-20 w-[calc(100%-24px)] sm:w-[320px] bg-[#121823]/95 backdrop-blur border border-slate-800 rounded-xl shadow-2xl p-4 space-y-4 overflow-y-auto"
          >
            <div className="space-y-3 pb-3 border-b border-slate-800/80">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {getNodeIcon(selectedNode.kind)}
                  <h3 className="font-display text-sm font-semibold text-slate-100 truncate">
                    {selectedNode.label}
                  </h3>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={deleteSelectedNode}
                    aria-label={`Delete node ${selectedNode.label}`}
                    className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-slate-800/70"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedNodeId(null)}
                    aria-label="Close inspector"
                    className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800/70"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={executingNodeId === selectedNode.id || executing}
                  onClick={() => handleExecuteSingleNode(selectedNode.id)}
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-semibold bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50"
                >
                  {executingNodeId === selectedNode.id ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Play className="w-3 h-3" />
                  )}
                  <span>Test step</span>
                </button>
                <button
                  type="button"
                  onClick={() => updateSelectedNode({ disabled: !selectedNode.disabled })}
                  className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-medium border transition-colors ${
                    selectedNode.disabled
                      ? 'bg-amber-950/40 border-amber-500/40 text-amber-300'
                      : 'bg-[#0B0F17] border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <Pause className="w-3 h-3" />
                  <span>{selectedNode.disabled ? 'Enable' : 'Disable'}</span>
                </button>

              </div>
            </div>

            {selectedNode.kind === 'unsupported_node' && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-3 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-rose-200">
                  <ShieldAlert className="h-4 w-4" />
                  Unsupported n8n node
                </div>
                <p className="break-all font-mono text-[11px] text-slate-300">
                  {String(selectedNode.config.originalN8nType || 'Unknown node type')}
                </p>
                <p className="text-[10px] leading-4 text-slate-400">
                  This imported node is preserved for re-export, but Mini Agent cannot execute it yet. Replace it with a supported node or keep it unchanged for export back to n8n.
                </p>
                <p className="text-[10px] text-slate-500">Original node parameters are retained in this workflow.</p>
              </div>
            )}

            {selectedNode.kind !== 'unsupported_node' && (
              <details className="rounded-lg border border-slate-800 bg-[#0B0F17]/60 px-3 py-2">
                <summary className="cursor-pointer list-none text-[11px] font-semibold text-slate-300">Test data</summary>
                <div className="mt-2 space-y-2">
                  <p className="text-[10px] leading-4 text-slate-500">
                    Pin the latest successful output so this node can be tested without repeating earlier steps.
                  </p>
                  {selectedNode.pinnedOutput ? (
                    <button
                      type="button"
                      onClick={() => updateSelectedNode({ pinnedOutput: undefined })}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-2 text-[11px] font-medium text-blue-200 transition hover:bg-blue-500/15"
                    >
                      <PinOff className="h-3.5 w-3.5" /> Unpin test data
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={selectedNodeResult?.status !== 'success' || !selectedNodeResult.output || Object.keys(selectedNodeResult.output).length === 0}
                      onClick={() => {
                        const output = selectedNodeResult?.output;
                        if (output && Object.keys(output).length > 0) updateSelectedNode({ pinnedOutput: output });
                      }}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-2 text-[11px] font-medium text-slate-200 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Pin className="h-3.5 w-3.5" /> Pin latest output
                    </button>
                  )}
                </div>
              </details>
            )}

            {selectedNode.kind === 'webhook_trigger' && (
              <div className="rounded-lg bg-[#0B0F17] border border-slate-800/80 p-3 space-y-2">
                <p className="text-[11px] font-medium text-slate-400">Live Webhook Endpoint</p>
                <p className="text-[11px] font-mono text-amber-300 break-all">
                  POST /api/hooks/
                  {String(selectedNode.config.path || 'omniagent-trigger').replace(/^\/+/, '')}
                </p>
                <button
                  type="button"
                  disabled={testingWebhook}
                  onClick={() =>
                    handleTestWebhook(String(selectedNode.config.path || 'omniagent-trigger'))
                  }
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/30 text-amber-300 disabled:opacity-50"
                >
                  {testingWebhook ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Webhook className="w-3.5 h-3.5" />
                  )}
                  <span>{testingWebhook ? 'Triggering...' : 'Test Webhook Now'}</span>
                </button>
              </div>
            )}

            {selectedNode.kind === 'cron_trigger' && (
              <div className="rounded-lg bg-[#0B0F17] border border-slate-800/80 p-3 space-y-2">
                <p className="text-[11px] text-slate-400">
                  Cron ticks every minute in UTC (e.g.{' '}
                  <span className="font-mono text-slate-200">0 9 * * 1-5</span>).
                </p>
                <button
                  type="button"
                  disabled={executing}
                  onClick={() => handleExecuteWorkflow('schedule')}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/30 text-amber-300 disabled:opacity-50"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Run Schedule Now</span>
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-800 bg-[#0B0F17] p-1">
              <button
                type="button"
                onClick={() => setInspectorTab('parameters')}
                className={`rounded-md px-3 py-2 text-xs font-semibold transition ${inspectorTab === 'parameters' ? 'bg-blue-600/20 text-blue-200' : 'text-slate-500 hover:text-slate-200'}`}
              >Setup</button>
              <button
                type="button"
                onClick={() => setInspectorTab('settings')}
                className={`rounded-md px-3 py-2 text-xs font-semibold transition ${inspectorTab === 'settings' ? 'bg-blue-600/20 text-blue-200' : 'text-slate-500 hover:text-slate-200'}`}
              >Advanced options</button>
            </div>
            {inspectorTab === 'parameters' ? (
            <div className="space-y-3">
              <div>
                <label htmlFor="node-label-input" className="block text-xs text-slate-400 mb-1">
                  Step name
                </label>
                <input
                  id="node-label-input"
                  type="text"
                  value={selectedNode.label}
                  onChange={(e) => updateSelectedNode({ label: e.target.value })}
                  className="w-full rounded-lg bg-[#0B0F17] border border-slate-800 px-3 py-1.5 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <details className="rounded-lg border border-slate-800 bg-[#0B0F17]/60 px-3 py-2">
                <summary className="cursor-pointer list-none text-[11px] font-medium text-slate-400">Display options</summary>
                <div className="pt-3">
                <div>
                  <label htmlFor="node-subtitle-input" className="block text-xs text-slate-400 mb-1">
                    Subtitle
                  </label>
                  <input
                    id="node-subtitle-input"
                    type="text"
                    value={selectedNode.subtitle}
                    onChange={(e) => updateSelectedNode({ subtitle: e.target.value })}
                    className="w-full rounded-lg bg-[#0B0F17] border border-slate-800 px-3 py-1.5 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                  />
                </div>
                </div>
              </details>

              {selectedNode.kind === 'gemini_ai_agent' && (
                <div>
                  <label htmlFor="cfg-ai-model" className="mb-1 block text-xs text-slate-400">
                    Preferred AI Model
                  </label>
                  <select
                    id="cfg-ai-model"
                    value={String(selectedNode.config.model || '')}
                    onChange={(event) => updateSelectedNodeConfig('model', event.target.value)}
                    className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 outline-none focus:border-blue-500"
                  >
                    <option value="">Use global AI fallback route</option>
                    {aiModelOptions.map((model) => (
                      <option key={model.id} value={model.id}>{model.name}</option>
                    ))}
                  </select>
                  <p className="mt-1 text-[10px] leading-4 text-slate-500">
                    This model is tried first. Saved backup models are automatically appended after it.
                  </p>
                </div>
              )}

              {Object.entries(selectedNode.config).filter(([key]) => key !== 'model').map(([key, val]) => {
                const isCode = key === 'jsCode';
                const label = getConfigLabel(key);
                const isMultiline = isCode || key === 'systemPrompt' || key === 'testPayloadJson' ||
                  key === 'bodyJson' || key === 'headersJson' || key === 'queryJson' ||
                  key === 'message' || key === 'categories' || key === 'fields';
                const isAdvancedField = isCode || key === 'testPayloadJson' ||
                  (selectedNode.kind === 'http_request' && ['queryJson', 'headersJson', 'bodyJson', 'timeoutMs', 'failOnStatus', 'executeLive'].includes(key)) ||
                  key.startsWith('original');
                const fieldContents = (
                  <div className="space-y-1.5">
                    <label htmlFor={`cfg-${key}`} className="block text-xs text-slate-300">{label}</label>
                    {typeof val === 'boolean' ? (
                      <button
                        id={`cfg-${key}`}
                        type="button"
                        onClick={() => updateSelectedNodeConfig(key, !val)}
                        className={`w-full rounded-lg border px-3 py-2 text-left text-xs transition-colors ${val ? 'border-emerald-500/30 bg-emerald-950/30 text-emerald-300' : 'border-slate-800 bg-[#0B0F17] text-slate-400'}`}
                      >{val ? 'On' : 'Off'}</button>
                    ) : key === 'operator' ? (
                      <select id={`cfg-${key}`} value={String(val)} onChange={(event) => updateSelectedNodeConfig(key, event.target.value)} className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 outline-none focus:border-blue-500">
                        <option value="exists">Is set</option><option value="equals">Is equal to</option><option value="notEquals">Is not equal to</option><option value="contains">Contains</option><option value="gt">Is greater than</option><option value="lt">Is less than</option>
                      </select>
                    ) : key === 'direction' ? (
                      <select id={`cfg-${key}`} value={String(val)} onChange={(event) => updateSelectedNodeConfig(key, event.target.value)} className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 outline-none focus:border-blue-500">
                        <option value="asc">Oldest / A to Z first</option><option value="desc">Newest / Z to A first</option>
                      </select>
                    ) : key === 'keep' ? (
                      <select id={`cfg-${key}`} value={String(val)} onChange={(event) => updateSelectedNodeConfig(key, event.target.value)} className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 outline-none focus:border-blue-500">
                        <option value="first">Keep the first items</option><option value="last">Keep the last items</option>
                      </select>
                    ) : key === 'operation' ? (
                      <select id={`cfg-${key}`} value={String(val)} onChange={(event) => updateSelectedNodeConfig(key, event.target.value)} className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 outline-none focus:border-blue-500">
                        <option value="count">Count items</option><option value="sum">Add values</option><option value="average">Calculate average</option><option value="min">Find smallest value</option><option value="max">Find largest value</option>
                      </select>
                    ) : key === 'method' ? (
                      <select id={`cfg-${key}`} value={String(val)} onChange={(event) => updateSelectedNodeConfig(key, event.target.value)} className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 outline-none focus:border-blue-500">
                        <option value="GET">GET — read information</option><option value="POST">POST — send information</option><option value="PUT">PUT — replace information</option><option value="PATCH">PATCH — update information</option><option value="DELETE">DELETE — remove information</option>
                      </select>
                    ) : isMultiline ? (
                      <textarea id={`cfg-${key}`} rows={isCode ? 6 : 3} value={String(val)} onChange={(event) => updateSelectedNodeConfig(key, event.target.value)} className="w-full resize-y rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-100 outline-none focus:border-blue-500" />
                    ) : (
                      <input id={`cfg-${key}`} type={typeof val === 'number' ? 'number' : 'text'} value={String(val)} onChange={(event) => updateSelectedNodeConfig(key, event.target.value)} className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 outline-none focus:border-blue-500" />
                    )}
                    {CONFIG_HELP[key] && <p className="text-[10px] leading-4 text-slate-500">{CONFIG_HELP[key]}</p>}
                    {isCode && <p className="text-[10px] font-mono text-slate-500">Available: $json, $input.item.json, $node[&quot;Name&quot;].json</p>}
                  </div>
                );
                return isAdvancedField ? (
                  <details key={key} className="rounded-lg border border-slate-800 bg-[#0B0F17]/50 px-3 py-2">
                    <summary className="cursor-pointer list-none text-[11px] font-medium text-slate-300">{label} <span className="ml-1 text-[10px] font-normal text-slate-500">Advanced</span></summary>
                    <div className="pt-3">{fieldContents}</div>
                  </details>
                ) : (
                  <div key={key}>{fieldContents}</div>
                );
              })}
            </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <label htmlFor="node-notes" className="mb-1 block text-xs font-medium text-slate-400">Node notes</label>
                  <textarea
                    id="node-notes"
                    value={selectedNode.notes || ''}
                    onChange={(event) => updateSelectedNode({ notes: event.target.value })}
                    rows={3}
                    placeholder="Document what this node does, expected input, or why this step exists…"
                    className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs leading-5 text-slate-100 outline-none focus:border-blue-500"
                  />
                  <p className="mt-1 text-[10px] text-slate-500">Notes travel with n8n JSON exports.</p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#0B0F17] p-3 space-y-3">
                  <div>
                    <p className="text-xs font-semibold text-slate-200">Retry on failure</p>
                    <p className="mt-0.5 text-[10px] leading-4 text-slate-500">Retry this node before applying its error policy. Use caution with non-idempotent actions.</p>
                  </div>
                  <label className="flex items-center justify-between gap-3 text-xs text-slate-300">
                    <span>Enable retries</span>
                    <input
                      type="checkbox"
                      checked={Boolean(selectedNode.settings?.retryOnFail)}
                      onChange={(event) => updateSelectedNodeSettings({ retryOnFail: event.target.checked })}
                      className="h-4 w-4 accent-blue-500"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="node-max-tries" className="mb-1 block text-[10px] text-slate-500">Maximum attempts</label>
                      <input
                        id="node-max-tries"
                        type="number"
                        min={1}
                        max={5}
                        value={selectedNode.settings?.maxTries ?? 3}
                        onChange={(event) => updateSelectedNodeSettings({ maxTries: Math.min(5, Math.max(1, Number(event.target.value) || 1)) })}
                        className="w-full rounded-lg border border-slate-800 bg-[#111823] px-2.5 py-2 text-xs text-slate-100 outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label htmlFor="node-retry-delay" className="mb-1 block text-[10px] text-slate-500">Retry delay (ms)</label>
                      <input
                        id="node-retry-delay"
                        type="number"
                        min={100}
                        max={10000}
                        step={100}
                        value={selectedNode.settings?.waitBetweenTriesMs ?? 1000}
                        onChange={(event) => updateSelectedNodeSettings({ waitBetweenTriesMs: Math.min(10000, Math.max(100, Number(event.target.value) || 100)) })}
                        className="w-full rounded-lg border border-slate-800 bg-[#111823] px-2.5 py-2 text-xs text-slate-100 outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#0B0F17] p-3 space-y-2">
                  <label htmlFor="node-on-error" className="block text-xs font-semibold text-slate-200">On error</label>
                  <select
                    id="node-on-error"
                    value={selectedNode.settings?.onError || 'stopWorkflow'}
                    onChange={(event) => updateSelectedNodeSettings({ onError: event.target.value as NonNullable<WorkflowNodeData['settings']>['onError'] })}
                    className="w-full rounded-lg border border-slate-800 bg-[#111823] px-3 py-2 text-xs text-slate-100 outline-none focus:border-blue-500"
                  >
                    <option value="stopWorkflow">Stop workflow</option>
                    <option value="continue">Continue with previous input</option>
                    <option value="continueErrorOutput">Continue and include error details</option>
                  </select>
                  <p className="text-[10px] leading-4 text-slate-500">Continue keeps the workflow moving; the error-output option also adds structured error details to downstream data.</p>
                  <label className="flex items-center justify-between gap-3 text-xs text-slate-300">
                    <span>Always output data</span>
                    <input type="checkbox" checked={Boolean(selectedNode.settings?.alwaysOutputData)} onChange={(event) => updateSelectedNodeSettings({ alwaysOutputData: event.target.checked })} className="h-4 w-4 accent-blue-500"/>
                  </label>
                </div>
              </div>
            )}

            <details className="border-t border-slate-800/80 pt-3">
              <summary className="cursor-pointer list-none text-xs font-semibold text-slate-300">Connected steps <span className="ml-1 text-[10px] font-normal text-slate-500">({(draftGraph?.edges ?? []).filter((edge) => edge.source === selectedNode.id || edge.target === selectedNode.id).length})</span></summary>
              <div className="pt-2 space-y-2">
              {(draftGraph?.edges ?? []).filter(
                (e) => e.source === selectedNode.id || e.target === selectedNode.id
              ).length === 0 ? (
                <p className="text-xs text-slate-500">No wires connected to this node.</p>
              ) : (
                <div className="space-y-1.5">
                  {(draftGraph?.edges ?? [])
                    .filter(
                      (e) => e.source === selectedNode.id || e.target === selectedNode.id
                    )
                    .map((edge) => {
                      const peerId =
                        edge.source === selectedNode.id ? edge.target : edge.source;
                      const peer = draftGraph?.nodes.find((n) => n.id === peerId);
                      return (
                        <div
                          key={edge.id}
                          className="flex items-center justify-between gap-2 text-xs bg-[#0B0F17] px-2.5 py-1.5 rounded-md"
                        >
                          <span className="truncate text-slate-300">
                            {edge.source === selectedNode.id ? 'To' : 'From'}:{' '}
                            {peer?.label || peerId}
                            {edge.sourceHandle === 'true'
                              ? ' (True)'
                              : edge.sourceHandle === 'false'
                                ? ' (False)'
                                : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeEdge(edge.id)}
                            aria-label={`Disconnect ${peer?.label || peerId}`}
                            className="text-slate-500 hover:text-rose-400"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                </div>
              )}
              </div>
            </details>

            {selectedNodeResult && (
              <details className="border-t border-slate-800/80 pt-3" open={selectedNodeResult.status === 'error'}>
                <summary className="cursor-pointer list-none text-xs font-semibold text-slate-300">Execution data <span className="ml-1 text-[10px] font-normal text-slate-500">({selectedNodeResult.status})</span></summary>
                <div className="pt-2 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-slate-300">Latest result</p>
                  <div className="inline-flex rounded bg-[#0B0F17] border border-slate-800 p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setInspectorIoTab('output')}
                      className={`px-2 py-0.5 rounded ${
                        inspectorIoTab === 'output'
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Output
                    </button>
                    <button
                      type="button"
                      onClick={() => setInspectorIoTab('input')}
                      className={`px-2 py-0.5 rounded ${
                        inspectorIoTab === 'input'
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Input
                    </button>
                  </div>
                </div>
                {selectedNodeResult.error && (
                  <p className="text-[11px] text-rose-300 bg-rose-950/40 border border-rose-500/30 rounded px-2.5 py-1.5">
                    {selectedNodeResult.error}
                  </p>
                )}
                <pre className="bg-[#0B0F17] rounded-lg p-3 text-[11px] font-mono text-slate-300 whitespace-pre-wrap break-words max-h-52 overflow-y-auto">
                  {JSON.stringify(
                    inspectorIoTab === 'input'
                      ? (selectedNodeResult.input ?? {})
                      : selectedNodeResult.output,
                    null,
                    2
                  )}
                </pre>
                </div>
              </details>
            )}
          </aside>
        )}

        {/* Floating Bottom-Left Zoom, Pan & Node Counter */}
        <div className="absolute bottom-3 left-3 z-20 flex items-center gap-2.5 bg-[#121823]/95 backdrop-blur border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs shadow-lg">
          <div className="inline-flex items-center rounded bg-[#0B0F17] border border-slate-800 p-0.5">
            <button
              type="button"
              onClick={() => stepZoom(-0.15)}
              aria-label="Zoom out"
              className="px-2 py-0.5 rounded text-[11px] font-mono text-slate-400 hover:text-slate-100 transition-colors"
            >
              -
            </button>
            <button
              type="button"
              onClick={() => {
                setCanvasZoom(1);
                setCanvasPan({ x: 0, y: 0 });
              }}
              className="px-2 py-0.5 rounded text-[11px] font-mono tabular-nums text-slate-200 hover:bg-slate-800 transition-colors"
            >
              {Math.round(canvasZoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => stepZoom(0.15)}
              aria-label="Zoom in"
              className="px-2 py-0.5 rounded text-[11px] font-mono text-slate-400 hover:text-slate-100 transition-colors"
            >
              +
            </button>
            <button
              type="button"
              onClick={() => fitWorkflowToView()}
              className="px-2 py-0.5 rounded text-[11px] font-mono text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
            >
              Fit
            </button>
          </div>
          <span className="text-[11px] font-mono tabular-nums text-slate-400 hidden sm:inline">
            {draftGraph?.nodes.length ?? 0} steps · {draftGraph?.edges.length ?? 0} connections
          </span>
          {connectingFrom && (
            <span className="text-[11px] text-blue-400">
              Click a node left port to wire ({connectingFrom.sourceHandle}) · Esc to cancel
            </span>
          )}
        </div>

        {/* Floating Bottom-Right Status Notice */}
        {statusNotice && (
          <div
            role={statusNotice.type === 'err' ? 'alert' : 'status'}
            className={`absolute bottom-3 right-3 z-30 max-w-md flex items-center gap-3 rounded-lg px-3.5 py-2 text-xs border shadow-xl backdrop-blur ${
              statusNotice.type === 'err'
                ? 'bg-rose-950/90 border-rose-500/40 text-rose-200'
                : 'bg-[#121823]/95 border-emerald-500/40 text-emerald-300'
            }`}
          >
            {statusNotice.type === 'err' ? (
              <ShieldAlert className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span>{statusNotice.text}</span>
            {statusNotice.type === 'ok' &&
              draftGraph?.lastExecution?.status === 'Awaiting Approval' && (
                <button
                  type="button"
                  onClick={() => onNavigate('approvals')}
                  className="underline font-medium text-amber-300 hover:text-amber-200 whitespace-nowrap"
                >
                  Open Approvals
                </button>
              )}
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              aria-label="Dismiss notice"
              className="p-0.5 rounded text-slate-400 hover:text-slate-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

      {/* Rename Workflow Modal */}
      {renameModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Rename Workflow"
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleRenameWorkflowSubmit}
            className="bg-[#121823] border border-slate-800 rounded-xl max-w-md w-full p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-100">
                Rename Workflow
              </h3>
              <button
                type="button"
                onClick={() => setRenameModalOpen(false)}
                aria-label="Close rename modal"
                className="p-1 text-slate-400 hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label htmlFor="rename-flow-input" className="block text-xs text-slate-400 mb-1.5">
                Workflow Name
              </label>
              <input
                id="rename-flow-input"
                type="text"
                autoFocus
                value={renameDraft}
                onChange={(e) => setRenameDraft(e.target.value)}
                className="w-full rounded-lg bg-[#0B0F17] border border-slate-800 px-3 py-2 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenameModalOpen(false)}
                className="px-3.5 py-1.5 rounded-lg text-xs text-slate-300 bg-slate-800 hover:bg-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!renameDraft.trim()}
                className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50"
              >
                Save Name
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Import n8n JSON Modal */}
      {importModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Import n8n Workflow JSON"
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleImportWorkflowSubmit}
            className="bg-[#121823] border border-slate-800 rounded-xl max-w-2xl w-full flex flex-col max-h-[85vh]"
          >
            <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-4">
              <h3 className="font-display text-sm font-semibold text-slate-100">
                Import n8n Workflow JSON
              </h3>
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                aria-label="Close import modal"
                className="p-1.5 rounded-md text-slate-400 hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-2 flex-1 overflow-auto">
              <label htmlFor="import-n8n-json" className="block text-xs text-slate-400">
                Paste exported n8n workflow JSON (`nodes` + `connections`)
              </label>
              <textarea
                id="import-n8n-json"
                rows={12}
                value={importJsonText}
                onChange={(e) => setImportJsonText(e.target.value)}
                placeholder='{"name":"My n8n Flow","nodes":[...],"connections":{...}}'
                className="w-full rounded-lg bg-[#0B0F17] border border-slate-800 p-3 text-xs font-mono text-slate-200 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div className="px-5 py-3 border-t border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="px-3.5 py-2 rounded-lg text-xs text-slate-300 bg-slate-800 hover:bg-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={importing || !importJsonText.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50"
              >
                {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                <span>{importing ? 'Importing...' : 'Import to Canvas'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* n8n JSON Export Dialog */}
      {exportModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Export n8n Workflow JSON"
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <div className="bg-[#121823] border border-slate-800 rounded-xl max-w-2xl w-full flex flex-col max-h-[85vh]">
            <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-4">
              <h3 className="font-display text-sm font-semibold text-slate-100">
                n8n Compatible Workflow JSON
              </h3>
              <button
                type="button"
                onClick={() => setExportModalOpen(false)}
                aria-label="Close export modal"
                className="p-1.5 rounded-md text-slate-400 hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="p-4 text-xs font-mono text-slate-300 bg-[#0B0F17] overflow-auto flex-1">
              {exportedJsonText}
            </pre>
            <div className="px-5 py-3 border-t border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(exportedJsonText);
                  setCopiedJson(true);
                  setTimeout(() => setCopiedJson(false), 1800);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white"
              >
                {copiedJson ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedJson ? 'Copied JSON' : 'Copy n8n JSON'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
