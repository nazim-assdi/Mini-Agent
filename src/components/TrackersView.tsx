import { useState } from 'react';
import { BookOpen, Plus, Search } from 'lucide-react';
import type { DashboardSnapshot, JobApplication } from '../types/omniagent';
import { formatShortTime, PLATFORM_LABELS, StatusIndicator } from './PlatformMeta';

interface TrackersViewProps {
  snapshot: DashboardSnapshot;
  onRefreshSnapshot: (next: DashboardSnapshot) => void;
}

type TrackerTab = 'knowledge' | 'jobs' | 'ads' | 'whatsapp' | 'logs';

export function TrackersView({ snapshot, onRefreshSnapshot }: TrackersViewProps) {
  const [tab, setTab] = useState<TrackerTab>('knowledge');
  const [query, setQuery] = useState('');
  const [jobStatusFilter, setJobStatusFilter] = useState<string>('All');
  const [actionError, setActionError] = useState<string | null>(null);
  const [docTitle, setDocTitle] = useState('');
  const [docCategory, setDocCategory] = useState('FAQ');
  const [docContent, setDocContent] = useState('');
  const [addingDoc, setAddingDoc] = useState(false);

  const q = query.trim().toLowerCase();

  const filteredDocs = snapshot.knowledgeDocs.filter(
    (d) =>
      !q ||
      d.title.toLowerCase().includes(q) ||
      d.category.toLowerCase().includes(q) ||
      d.content.toLowerCase().includes(q)
  );

  const filteredJobs = snapshot.jobs.filter((job) => {
    const matchesQuery =
      !q ||
      job.company.toLowerCase().includes(q) ||
      job.role.toLowerCase().includes(q) ||
      job.notes.toLowerCase().includes(q);
    const matchesStatus = jobStatusFilter === 'All' || job.status === jobStatusFilter;
    return matchesQuery && matchesStatus;
  });

  const filteredCampaigns = snapshot.campaigns.filter(
    (c) =>
      !q ||
      c.name.toLowerCase().includes(q) ||
      c.targetAudience.toLowerCase().includes(q)
  );

  const filteredThreads = snapshot.whatsappThreads.filter(
    (t) =>
      !q ||
      t.contactName.toLowerCase().includes(q) ||
      t.intent.toLowerCase().includes(q)
  );

  const filteredLogs = snapshot.auditLogs.filter(
    (l) =>
      !q ||
      l.event.toLowerCase().includes(q) ||
      l.details.toLowerCase().includes(q) ||
      l.platform.toLowerCase().includes(q)
  );

  async function handleAddKnowledgeDoc(e: React.FormEvent) {
    e.preventDefault();
    if (!docTitle.trim() || !docContent.trim() || addingDoc) return;
    setAddingDoc(true);
    setActionError(null);
    try {
      const res = await fetch('/api/knowledge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: docTitle.trim(),
          category: docCategory.trim() || 'FAQ',
          content: docContent.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setActionError(data.error || 'Failed to add knowledge document.');
        return;
      }
      onRefreshSnapshot(data.snapshot);
      setDocTitle('');
      setDocContent('');
    } finally {
      setAddingDoc(false);
    }
  }

  async function handleJobStatusChange(id: string, status: JobApplication['status']) {
    setActionError(null);
    const res = await fetch(`/api/jobs/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (!res.ok) {
      setActionError(data.error || 'Failed to update job status.');
      return;
    }
    onRefreshSnapshot(data.snapshot);
  }

  async function handleToggleCampaign(id: string) {
    setActionError(null);
    const res = await fetch(`/api/campaigns/${id}/toggle`, { method: 'POST' });
    const data = await res.json();
    if (!res.ok) {
      setActionError(data.error || 'Cannot toggle campaign.');
      return;
    }
    onRefreshSnapshot(data.snapshot);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-[#121823] border border-slate-800 rounded-lg overflow-x-auto">
          {(
            [
              { id: 'knowledge', label: `Saved information (${snapshot.knowledgeDocs.length})` },
              { id: 'jobs', label: `Job search (${snapshot.jobs.length})` },
              { id: 'ads', label: `Ad campaigns (${snapshot.campaigns.length})` },
              { id: 'whatsapp', label: `Messages (${snapshot.whatsappThreads.length})` },
              { id: 'logs', label: `Activity (${snapshot.auditLogs.length})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                setActionError(null);
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                tab === item.id
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2.5">
          {tab === 'jobs' && (
            <select
              value={jobStatusFilter}
              onChange={(e) => setJobStatusFilter(e.target.value)}
              aria-label="Filter jobs by status"
              className="rounded-lg bg-[#121823] border border-slate-800 px-3 py-1.5 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
            >
              <option value="All">Any status</option>
              <option value="Applied">Applied</option>
              <option value="Interview">Interview</option>
              <option value="Awaiting Approval">Needs your review</option>
              <option value="Skipped">Skipped</option>
            </select>
          )}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name or keyword..."
              aria-label="Search information and activity"
              className="pl-8 pr-3 py-1.5 rounded-lg bg-[#121823] border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none w-52"
            />
          </div>
        </div>
      </div>

      {actionError && (
        <p className="text-xs text-rose-400 bg-rose-950/30 border border-rose-500/30 rounded-lg px-3.5 py-2" role="alert">
          {actionError}
        </p>
      )}

      {tab === 'knowledge' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleAddKnowledgeDoc}
            className="lg:col-span-4 bg-[#121823] border border-slate-800/80 rounded-xl p-5 space-y-3 self-start"
          >
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-blue-400" />
              <h2 className="font-display text-sm font-semibold text-slate-100">
                Add information for Mini Agent
              </h2>
            </div>
            <p className="text-xs text-slate-400">
              Mini Agent can use these notes to answer questions and prepare helpful replies. Add prices, policies, FAQs, or other information you want it to remember.
            </p>
            <div>
              <label htmlFor="kb-title" className="block text-xs text-slate-400 mb-1">
                Name
              </label>
              <input
                id="kb-title"
                type="text"
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder="e.g. Prices, opening hours, or refund policy"
                className="w-full rounded-lg bg-[#0B0F17] border border-slate-800 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="kb-cat" className="block text-xs text-slate-400 mb-1">
                Category
              </label>
              <input
                id="kb-cat"
                type="text"
                value={docCategory}
                onChange={(e) => setDocCategory(e.target.value)}
                placeholder="FAQ"
                className="w-full rounded-lg bg-[#0B0F17] border border-slate-800 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="kb-content" className="block text-xs text-slate-400 mb-1">
                Information
              </label>
              <textarea
                id="kb-content"
                rows={4}
                value={docContent}
                onChange={(e) => setDocContent(e.target.value)}
                placeholder="Write or paste the information Mini Agent should use..."
                className="w-full rounded-lg bg-[#0B0F17] border border-slate-800 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none resize-none"
              />
            </div>
            <button
              type="submit"
              disabled={addingDoc || !docTitle.trim() || !docContent.trim()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{addingDoc ? 'Saving...' : 'Save information'}</span>
            </button>
          </form>

          <div className="lg:col-span-8 space-y-3">
            {filteredDocs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-700 bg-[#121823]/60 px-5 py-10 text-center">
                <BookOpen className="mx-auto h-6 w-6 text-slate-500" />
                <p className="mt-2 text-sm font-medium text-slate-200">No saved information yet</p>
                <p className="mt-1 text-xs text-slate-500">Add a few notes on the left. Mini Agent can use them when answering questions.</p>
              </div>
            ) : filteredDocs.map((doc) => (
              <div
                key={doc.id}
                className="bg-[#121823] border border-slate-800/80 rounded-xl p-4 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <h3 className="text-sm font-medium text-slate-100 truncate">{doc.title}</h3>
                    <span className="text-[11px] text-blue-400">{doc.category}</span>
                  </div>
                  <span className="text-[11px] tabular-nums text-slate-500">
                    {formatShortTime(doc.uploadedAt)}
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">
                  {doc.content}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'jobs' && (
        <div className="bg-[#121823] border border-slate-800/80 rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="py-3 px-4">Company & Role</th>
                <th className="py-3 px-4">CV used</th>
                <th className="py-3 px-4 text-right">Profile match</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4 text-right">Change status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {filteredJobs.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-xs text-slate-500">{q ? 'No jobs match your search.' : 'Your job search activity will appear here.'}</td></tr>
              ) : filteredJobs.map((job) => (
                <tr key={job.id} className="hover:bg-slate-800/25">
                  <td className="py-3 px-4">
                    <p className="font-medium text-slate-100">{job.company}</p>
                    <p className="text-slate-400">{job.role} · {job.location}</p>
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px] text-slate-400">
                    {job.resumeVersion}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-200">
                    {job.matchScore}%
                  </td>
                  <td className="py-3 px-4">
                    <StatusIndicator status={job.status} />
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-400">
                    {formatShortTime(job.appliedAt)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <select
                      aria-label={`Update status for ${job.company}`}
                      value={job.status}
                      onChange={(e) =>
                        handleJobStatusChange(job.id, e.target.value as JobApplication['status'])
                      }
                      className="rounded bg-[#0B0F17] border border-slate-800 px-2 py-1 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
                    >
                      <option value="Applied">Applied</option>
                      <option value="Interview">Interview</option>
                      <option value="Queued">Queued</option>
                      <option value="Awaiting Approval">Awaiting Approval</option>
                      <option value="Skipped">Skipped</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'ads' && (
        <div className="bg-[#121823] border border-slate-800/80 rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="py-3 px-4">Campaign</th>
                <th className="py-3 px-4">Objective</th>
                <th className="py-3 px-4 text-right">Daily budget</th>
                <th className="py-3 px-4 text-right">Spent today</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {filteredCampaigns.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-xs text-slate-500">{q ? 'No campaigns match your search.' : 'Your ad campaigns will appear here when created.'}</td></tr>
              ) : filteredCampaigns.map((cmp) => (
                <tr key={cmp.id} className="hover:bg-slate-800/25">
                  <td className="py-3 px-4">
                    <p className="font-medium text-slate-100">{cmp.name}</p>
                    <p className="text-slate-400">{cmp.targetAudience}</p>
                  </td>
                  <td className="py-3 px-4 text-slate-300">{cmp.objective}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-200">
                    ${cmp.dailyBudget.toFixed(2)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-300">
                    ${cmp.spentToday.toFixed(2)}
                  </td>
                  <td className="py-3 px-4">
                    <StatusIndicator status={cmp.status} />
                  </td>
                  <td className="py-3 px-4 text-right">
                    {(cmp.status === 'Active' || cmp.status === 'Paused') && (
                      <button
                        type="button"
                        onClick={() => handleToggleCampaign(cmp.id)}
                        className="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 border border-slate-700"
                      >
                        {cmp.status === 'Active' ? 'Pause' : 'Resume'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'whatsapp' && (
        <div className="space-y-3">
          {filteredThreads.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-700 bg-[#121823]/60 px-5 py-10 text-center">
              <p className="text-sm font-medium text-slate-200">No messages to show yet</p>
              <p className="mt-1 text-xs text-slate-500">WhatsApp conversations will appear here when Mini Agent receives them.</p>
            </div>
          ) : filteredThreads.map((thread) => (
            <div
              key={thread.id}
              className="bg-[#121823] border border-slate-800/80 rounded-xl p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-slate-100">
                    {thread.contactName}{' '}
                    <span className="font-mono text-xs text-slate-400">· {thread.phoneNumber}</span>
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5">Message topic: {thread.intent}</p>
                </div>
                <StatusIndicator status={thread.leadStatus} />
              </div>
              <div className="space-y-2 border-t border-slate-800/70 pt-3">
                {thread.messages.map((m, idx) => (
                  <div key={idx} className="text-xs space-y-0.5">
                    <span className="font-semibold text-slate-300">
                      {m.sender === 'client' ? thread.contactName : 'Mini Agent'}:{' '}
                    </span>
                    <span className="text-slate-300">{m.text}</span>
                    {m.ragSource && (
                      <span className="block text-[11px] text-slate-500">
                        Saved information: {m.ragSource}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'logs' && (
        <div className="bg-[#121823] border border-slate-800/80 rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="py-3 px-4">Time</th>
                <th className="py-3 px-4">Service</th>
                <th className="py-3 px-4">Event</th>
                <th className="py-3 px-4">What happened</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {filteredLogs.length === 0 ? (
                <tr><td colSpan={4} className="px-4 py-10 text-center text-xs text-slate-500">{q ? 'No activity matches your search.' : 'Activity will appear here as Mini Agent works.'}</td></tr>
              ) : filteredLogs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-800/25">
                  <td className="py-2.5 px-4 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                    {formatShortTime(log.createdAt)}
                  </td>
                  <td className="py-2.5 px-4 text-slate-300 whitespace-nowrap">
                    {PLATFORM_LABELS[log.platform] || log.platform}
                  </td>
                  <td className="py-2.5 px-4 font-medium text-slate-200 whitespace-nowrap">
                    {log.event}
                  </td>
                  <td className="py-2.5 px-4 text-slate-400">{log.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
