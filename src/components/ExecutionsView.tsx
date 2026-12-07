import { useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  ShieldAlert,
  ShieldCheck,
  Webhook,
  Play,
  Bug,
  Loader2,
} from 'lucide-react';
import type {
  DashboardSnapshot,
  NodeExecutionOutput,
  WorkflowExecutionRecord,
} from '../types/omniagent';
import { formatShortTime } from './PlatformMeta';

interface ExecutionsViewProps {
  snapshot: DashboardSnapshot;
  onOpenWorkflow: (workflowId: string) => void;
  onDebugExecution: (runId: string, nodeId: string) => Promise<void>;
}

export function ExecutionsView({ snapshot, onOpenWorkflow, onDebugExecution }: ExecutionsViewProps) {
  const executions = snapshot.workflowExecutions ?? [];
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [sourceFilter, setSourceFilter] = useState<string>('All');
  const [selectedRunId, setSelectedRunId] = useState<string>(executions[0]?.id ?? '');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [jsonTab, setJsonTab] = useState<'output' | 'input'>('output');
  const [replaying, setReplaying] = useState(false);
  const [replayError, setReplayError] = useState<string | null>(null);

  const filtered = executions.filter((run) => {
    const matchStatus = statusFilter === 'All' || run.status === statusFilter;
    const matchSource = sourceFilter === 'All' || run.triggerSource === sourceFilter;
    return matchStatus && matchSource;
  });

  const activeRun: WorkflowExecutionRecord | undefined =
    filtered.find((r) => r.id === selectedRunId) ?? filtered[0];

  const nodeEntries: Array<[string, NodeExecutionOutput]> = activeRun
    ? Object.entries(activeRun.nodeResults || {})
    : [];

  const activeWorkflow = activeRun
    ? snapshot.workflowGraphs.find((g) => g.id === activeRun.workflowId)
    : undefined;

  const selectedNodeEntry =
    (selectedNodeId && activeRun?.nodeResults?.[selectedNodeId]) ||
    nodeEntries[0]?.[1];

  function getNodeLabel(nodeId: string): string {
    return activeWorkflow?.nodes.find((n) => n.id === nodeId)?.label || nodeId;
  }

  function renderStatus(status: WorkflowExecutionRecord['status']) {
    if (status === 'Completed') {
      return (
        <span className="inline-flex items-center gap-1.5 text-emerald-400">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>Completed</span>
        </span>
      );
    }
    if (status === 'Awaiting Approval') {
      return (
        <span className="inline-flex items-center gap-1.5 text-amber-400">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Needs your review</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-rose-400">
        <ShieldAlert className="w-3.5 h-3.5" />
        <span>{status === 'Blocked' ? 'Stopped by a safety check' : status === 'Failed' ? 'Could not finish' : status}</span>
      </span>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-[#121823] border border-slate-800 rounded-lg overflow-x-auto">
          {(['All', 'Completed', 'Awaiting Approval', 'Blocked', 'Failed'] as const).map(
            (st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {st === 'All' ? 'All runs' : st === 'Completed' ? 'Successful' : st === 'Awaiting Approval' ? 'Needs review' : st === 'Blocked' ? 'Stopped' : 'Failed'}
              </button>
            )
          )}
        </div>

        <div className="flex items-center gap-2.5">
          <label htmlFor="exec-source-filter" className="sr-only">
            Filter by trigger source
          </label>
          <select
            id="exec-source-filter"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="rounded-lg bg-[#121823] border border-slate-800 px-3 py-1.5 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
          >
            <option value="All">Started in any way</option>
            <option value="manual">Started by me</option>
            <option value="webhook">Started by another app</option>
            <option value="schedule">Started on a schedule</option>
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-[#121823] border border-slate-800/80 rounded-xl p-10 text-center space-y-2">
          <Activity className="w-6 h-6 text-slate-500 mx-auto" />
          <p className="text-sm font-medium text-slate-200">No runs to show yet</p>
          <p className="text-xs text-slate-400">
            When you run an automation, its progress and results will appear here.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Executions List */}
          <div className="lg:col-span-5 bg-[#121823] border border-slate-800/80 rounded-xl overflow-hidden divide-y divide-slate-800/70 self-start">
            {filtered.map((run) => {
              const isSelected = activeRun?.id === run.id;
              return (
                <button
                  key={run.id}
                  type="button"
                  onClick={() => {
                    setSelectedRunId(run.id);
                    setSelectedNodeId(null);
                  }}
                  className={`w-full text-left px-4 py-3.5 transition-colors flex items-start justify-between gap-3 ${
                    isSelected ? 'bg-blue-600/10' : 'hover:bg-slate-800/30'
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-medium text-slate-100 truncate">
                      {run.workflowName}
                    </p>
                    <div className="flex items-center gap-2.5 text-xs">
                      {renderStatus(run.status)}
                      <span className="text-slate-600">·</span>
                      <span className="inline-flex items-center gap-1 text-slate-400 capitalize">
                        {run.triggerSource === 'webhook' ? (
                          <Webhook className="w-3 h-3 text-amber-400" />
                        ) : run.triggerSource === 'schedule' ? (
                          <Clock className="w-3 h-3 text-blue-400" />
                        ) : (
                          <Play className="w-3 h-3 text-slate-400" />
                        )}
                        {run.triggerSource}
                      </span>
                    </div>
                  </div>
                  <div className="text-right shrink-0 space-y-1">
                    <p className="text-xs font-mono tabular-nums text-slate-300">
                      {run.durationMs}ms
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-slate-500">
                      {formatShortTime(run.startedAt)}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Execution Detail & Per-Node Input/Output Inspector */}
          {activeRun && (
            <div className="lg:col-span-7 bg-[#121823] border border-slate-800/80 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-100">
                    {activeRun.workflowName}
                  </h2>
                  <p className="text-xs font-mono text-slate-400 mt-0.5">
                    {Object.keys(activeRun.nodeResults).length} steps · {activeRun.durationMs} ms
                  </p>
                </div>
                {activeWorkflow && (
                  <button
                    type="button"
                    onClick={() => onOpenWorkflow(activeWorkflow.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 whitespace-nowrap"
                  >
                    <span>View automation</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
                <div className="sm:col-span-5 space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Steps in this run
                  </p>
                  {nodeEntries.map(([nodeId, res]) => {
                    const active = selectedNodeEntry?.nodeId === nodeId;
                    return (
                      <button
                        key={nodeId}
                        type="button"
                        onClick={() => setSelectedNodeId(nodeId)}
                        className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition-colors flex items-center justify-between gap-2 ${
                          active
                            ? 'bg-blue-600/15 border-blue-500/40 text-slate-100'
                            : 'bg-[#0B0F17] border-slate-800/80 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <span className="truncate font-medium">{getNodeLabel(nodeId)}</span>
                        <span
                          className={`font-mono tabular-nums text-[11px] shrink-0 ${
                            res.status === 'success'
                              ? 'text-emerald-400'
                              : res.status === 'waiting_approval'
                                ? 'text-amber-400'
                                : res.status === 'skipped'
                                  ? 'text-slate-500'
                                  : 'text-rose-400'
                          }`}
                        >
                          {res.status === 'skipped' ? 'Skipped' : `${res.durationMs}ms`}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="sm:col-span-7 space-y-2.5 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex rounded-lg bg-[#0B0F17] border border-slate-800 p-0.5">
                      <button
                        type="button"
                        onClick={() => setJsonTab('output')}
                        className={`px-3 py-1 rounded-md text-xs font-medium ${
                          jsonTab === 'output'
                            ? 'bg-blue-600 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Output data
                      </button>
                      <button
                        type="button"
                        onClick={() => setJsonTab('input')}
                        className={`px-3 py-1 rounded-md text-xs font-medium ${
                          jsonTab === 'input'
                            ? 'bg-blue-600 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Input data
                      </button>
                    </div>
                    {selectedNodeEntry && (
                      <span className="text-[11px] text-slate-400">
                        {selectedNodeEntry.itemsCount} {selectedNodeEntry.itemsCount === 1 ? 'item' : 'items'}
                      </span>
                    )}
                  </div>

                  {selectedNodeEntry?.error && (
                    <div className="space-y-2">
                      <p className="text-xs text-rose-300 bg-rose-950/40 border border-rose-500/30 rounded-lg px-3 py-2">
                        {selectedNodeEntry.error}
                      </p>
                      <button
                        type="button"
                        disabled={replaying || !activeRun}
                        onClick={async () => {
                          if (!activeRun || !selectedNodeEntry) return;
                          setReplaying(true);
                          setReplayError(null);
                          try {
                            await onDebugExecution(activeRun.id, selectedNodeEntry.nodeId);
                          } catch (err) {
                            setReplayError(err instanceof Error ? err.message : 'Debug replay failed.');
                          } finally {
                            setReplaying(false);
                          }
                        }}
                        className="inline-flex items-center gap-2 rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-2 text-xs font-semibold text-blue-200 hover:bg-blue-500/20 disabled:opacity-50"
                      >
                        {replaying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bug className="h-3.5 w-3.5" />}
                        Retry this failed step using its original input
                      </button>
                      {replayError && <p role="alert" className="text-[11px] text-rose-300">{replayError}</p>}
                    </div>
                  )}

                  <details className="rounded-xl border border-slate-800 bg-[#0B0F17]/50 px-3 py-2">
                    <summary className="cursor-pointer text-[11px] font-medium text-slate-400">Technical data (optional)</summary>
                    <pre className="mt-3 max-h-[380px] overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-slate-800/80 bg-[#0B0F17] p-3.5 text-[11px] font-mono text-slate-300">
                      {JSON.stringify(
                        jsonTab === 'input'
                          ? (selectedNodeEntry?.input ?? {})
                          : (selectedNodeEntry?.output ?? {}),
                        null,
                        2
                      )}
                    </pre>
                  </details>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
