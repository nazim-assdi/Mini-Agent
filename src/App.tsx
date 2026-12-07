import { useEffect, useRef, useState } from 'react';
import { Loader2, Menu, Plus, ShieldAlert } from 'lucide-react';
import type { DashboardSnapshot } from './types/omniagent';
import { Sidebar, type NavTab } from './components/Sidebar';
import { CommandCenterView } from './components/CommandCenterView';
import { ApprovalQueueView } from './components/ApprovalQueueView';
import { TrackersView } from './components/TrackersView';
import { CredentialsVaultView } from './components/CredentialsVaultView';
import { WorkflowStudioView } from './components/WorkflowStudioView';
import { AIGatewayView } from './components/AIGatewayView';
import { ExecutionsView } from './components/ExecutionsView';

const TAB_TITLES: Record<NavTab, string> = {
  studio: 'Workflow Studio',
  executions: 'Executions History',
  command: 'Command Center',
  approvals: 'Approval Queue',
  trackers: 'Knowledge & CRM',
  vault: 'Credentials Vault',
  'ai-gateway': 'Unified AI Gateway',
};

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('studio');
  const [requestedWorkflowId, setRequestedWorkflowId] = useState<string | null>(null);
  const [requestedNodeId, setRequestedNodeId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const commandInputRef = useRef<HTMLTextAreaElement | null>(null);

  async function fetchDashboard() {
    setLoadError(null);
    try {
      const res = await fetch('/api/dashboard');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load workspace.');
      setSnapshot(data as DashboardSnapshot);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to reach backend API.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchDashboard();
  }, []);

  async function handleExecuteCommand(instruction: string, source: 'dashboard' | 'voice') {
    const res = await fetch('/api/command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instruction, source }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Command orchestration failed.');
    }
    if (data.snapshot) {
      setSnapshot(data.snapshot as DashboardSnapshot);
    }
  }

  async function handleResolveApproval(id: string, decision: 'approved' | 'rejected') {
    const res = await fetch(`/api/approvals/${id}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to resolve approval.');
    }
    if (data.snapshot) {
      setSnapshot(data.snapshot as DashboardSnapshot);
    }
  }

  function handleFocusNewCommand() {
    setActiveTab('command');
    setTimeout(() => {
      commandInputRef.current?.focus();
    }, 50);
  }

  function handleOpenWorkflowFromExecutions(workflowId: string) {
    setRequestedWorkflowId(workflowId);
    setRequestedNodeId(null);
    setActiveTab('studio');
  }

  async function handleDebugExecution(runId: string, nodeId: string) {
    const response = await fetch(`/api/workflow-executions/${runId}/debug-replay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nodeId }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Debug replay failed.');
    if (data.snapshot) setSnapshot(data.snapshot as DashboardSnapshot);
    setRequestedWorkflowId(data.workflowGraph.id);
    setRequestedNodeId(nodeId);
    setActiveTab('studio');
  }

  const pendingApprovalsCount =
    snapshot?.approvals.filter((a) => a.status === 'pending').length ?? 0;
  const activeAdSpend =
    snapshot?.campaigns
      .filter((c) => c.status === 'Active')
      .reduce((acc, c) => acc + c.dailyBudget, 0) ?? 0;

  const isCanvasView = activeTab === 'studio';

  return (
    <div
      className={`${
        isCanvasView ? 'h-screen overflow-hidden' : 'min-h-screen'
      } flex bg-[#0B0F17] text-slate-100`}
    >
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        pendingApprovalsCount={pendingApprovalsCount}
        dailyAdSpend={activeAdSpend}
        maxDailyAdSpend={snapshot?.guardrails.maxDailyAdSpend ?? 50}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col min-h-0">
        {!isCanvasView && (
          <header className="h-16 px-4 sm:px-6 border-b border-slate-800/80 bg-[#0B0F17]/95 backdrop-blur sticky top-0 z-30 flex items-center justify-between gap-8">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800/60"
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="text-slate-500 hidden sm:inline whitespace-nowrap">
                  Workspace
                </span>
                <span className="text-slate-600 hidden sm:inline" aria-hidden="true">
                  /
                </span>
                <h1 className="font-display font-semibold text-slate-100 truncate">
                  {TAB_TITLES[activeTab]}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {activeTab !== 'command' && (
                <button
                  type="button"
                  onClick={handleFocusNewCommand}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New Command</span>
                </button>
              )}
            </div>
          </header>
        )}

        <main
          className={
            isCanvasView
              ? 'flex-1 min-h-0 flex flex-col w-full overflow-hidden'
              : 'flex-1 p-4 sm:p-6 max-w-[1360px] w-full mx-auto'
          }
        >
          {loading ? (
            <div className="m-6 bg-[#121823] border border-slate-800/80 rounded-xl p-12 flex items-center justify-center gap-3 text-sm text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
              <span>Loading Mini Agent workspace...</span>
            </div>
          ) : loadError || !snapshot ? (
            <div className="m-6 bg-[#121823] border border-rose-500/30 rounded-xl p-8 text-center space-y-3">
              <ShieldAlert className="w-6 h-6 text-rose-400 mx-auto" />
              <p className="text-sm text-rose-300">{loadError || 'Workspace unavailable.'}</p>
              <button
                type="button"
                onClick={fetchDashboard}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200"
              >
                Retry Connection
              </button>
            </div>
          ) : (
            <>
              {activeTab === 'studio' && (
                <WorkflowStudioView
                  snapshot={snapshot}
                  onRefreshSnapshot={setSnapshot}
                  onNavigate={setActiveTab}
                  onOpenMobileMenu={() => setMobileMenuOpen(true)}
                  requestedWorkflowId={requestedWorkflowId}
                  requestedNodeId={requestedNodeId}
                  onClearRequestedWorkflow={() => { setRequestedWorkflowId(null); setRequestedNodeId(null); }}
                />
              )}
              {activeTab === 'executions' && (
                <ExecutionsView
                  snapshot={snapshot}
                  onOpenWorkflow={handleOpenWorkflowFromExecutions}
                  onDebugExecution={handleDebugExecution}
                />
              )}
              {activeTab === 'command' && (
                <CommandCenterView
                  snapshot={snapshot}
                  onExecuteCommand={handleExecuteCommand}
                  onNavigate={setActiveTab}
                  commandInputRef={commandInputRef}
                />
              )}
              {activeTab === 'approvals' && (
                <ApprovalQueueView
                  snapshot={snapshot}
                  onResolveApproval={handleResolveApproval}
                />
              )}
              {activeTab === 'trackers' && (
                <TrackersView snapshot={snapshot} onRefreshSnapshot={setSnapshot} />
              )}
              {activeTab === 'vault' && (
                <CredentialsVaultView snapshot={snapshot} onRefreshSnapshot={setSnapshot} />
              )}
              {activeTab === 'ai-gateway' && (
                <AIGatewayView snapshot={snapshot} onRefreshSnapshot={setSnapshot} />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
