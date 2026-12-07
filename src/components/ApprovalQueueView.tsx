import { useState } from 'react';
import { Check, Loader2, Send, ShieldAlert, X } from 'lucide-react';
import type { ApprovalItem, DashboardSnapshot } from '../types/omniagent';
import { formatShortTime, PLATFORM_LABELS, PlatformIcon, StatusIndicator } from './PlatformMeta';

interface ApprovalQueueViewProps {
  snapshot: DashboardSnapshot;
  onResolveApproval: (id: string, decision: 'approved' | 'rejected') => Promise<void>;
}

export function ApprovalQueueView({
  snapshot,
  onResolveApproval,
}: ApprovalQueueViewProps) {
  const [filter, setFilter] = useState<'pending' | 'resolved' | 'all'>('pending');
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const filtered = snapshot.approvals.filter((item) => {
    if (filter === 'pending') return item.status === 'pending';
    if (filter === 'resolved') return item.status !== 'pending';
    return true;
  });

  async function handleDecision(item: ApprovalItem, decision: 'approved' | 'rejected') {
    setErrorMsg(null);
    setResolvingId(item.id);
    try {
      await onResolveApproval(item.id, decision);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Approval action failed.');
    } finally {
      setResolvingId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-100">
            Actions waiting for your approval
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Review each action before it runs. Approve only when the details look right.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#121823] border border-slate-800 rounded-lg">
          {(['pending', 'resolved', 'all'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                filter === tab
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg bg-rose-950/40 border border-rose-500/30 px-4 py-3 text-xs text-rose-300"
        >
          <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="bg-[#121823] border border-slate-800/80 rounded-xl p-10 text-center space-y-2">
          <p className="text-sm font-medium text-slate-200">
            No {filter === 'all' ? '' : filter} approval items
          </p>
          <p className="text-xs text-slate-500">
            When an action needs your approval, it will appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((item) => {
            const isBusy = resolvingId === item.id;
            return (
              <article
                key={item.id}
                className="bg-[#121823] border border-slate-800/80 rounded-xl p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span className="inline-flex items-center gap-1.5 text-slate-200 font-medium">
                        <PlatformIcon platform={item.platform} className="w-3.5 h-3.5" />
                        <span>{PLATFORM_LABELS[item.platform]}</span>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{item.actionType}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-[11px]">{item.id}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatShortTime(item.createdAt)}</span>
                    </div>
                    <h3 className="text-base font-medium text-slate-100">{item.summary}</h3>
                    <p className="text-xs text-slate-400">{item.reason}</p>
                  </div>

                  <StatusIndicator status={item.status} />
                </div>

                <details className="rounded-lg border border-slate-800 bg-[#0B0F17]/50 px-3 py-2">
                  <summary className="cursor-pointer text-[11px] font-medium text-slate-400">Technical details (optional)</summary>
                  <pre className="mt-2 overflow-x-auto rounded-lg bg-[#0B0F17] p-3 text-xs font-mono text-slate-300">
                    {JSON.stringify(item.payload, null, 2)}
                  </pre>
                </details>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {item.telegramNotified
                        ? 'Approval request sent to Telegram'
                        : 'Waiting for your review here'}
                    </span>
                  </div>

                  {item.status === 'pending' ? (
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDecision(item, 'rejected')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 disabled:opacity-50 transition-colors whitespace-nowrap"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Reject</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDecision(item, 'approved')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 transition-colors whitespace-nowrap"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5" />
                        )}
                        <span>Approve and continue</span>
                      </button>
                    </div>
                  ) : (
                    <span className="text-xs text-slate-500 tabular-nums">
                      Resolved {item.resolvedAt ? formatShortTime(item.resolvedAt) : ''}
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
