import { useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  Play,
  ShieldAlert,
  SquareTerminal,
} from 'lucide-react';
import type { AgentTask, DashboardSnapshot, PlatformId } from '../types/omniagent';
import { formatShortTime, PLATFORM_LABELS, PlatformIcon, StatusIndicator } from './PlatformMeta';
import type { NavTab } from './Sidebar';

interface CommandCenterViewProps {
  snapshot: DashboardSnapshot;
  onExecuteCommand: (instruction: string, source: 'dashboard' | 'voice') => Promise<void>;
  onNavigate: (tab: NavTab) => void;
  commandInputRef: React.RefObject<HTMLTextAreaElement | null>;
}

const QUICK_PRESETS = [
  {
    label: 'YouTube + Social + Jobs',
    command:
      'Upload our Q4 automation walkthrough video to YouTube with SEO tags, post a teaser on Facebook & LinkedIn, and apply to 3 remote Senior Accounting jobs.',
  },
  {
    label: 'Meta Traffic Campaign',
    command:
      'Launch a $25/day Meta Traffic ad campaign targeting US & UK SaaS founders.',
  },
  {
    label: 'Daily Ad Audit Cron',
    command:
      'Schedule a daily 18:00 UTC workflow to audit Facebook Ad spend and notify Telegram.',
  },
];

const PLATFORMS: PlatformId[] = ['telegram', 'youtube', 'facebook', 'linkedin', 'whatsapp'];

export function CommandCenterView({
  snapshot,
  onExecuteCommand,
  onNavigate,
  commandInputRef,
}: CommandCenterViewProps) {
  const [instruction, setInstruction] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string>(snapshot.tasks[0]?.id ?? '');
  const [thumbError, setThumbError] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  const activeTask: AgentTask | undefined =
    snapshot.tasks.find((t) => t.id === selectedTaskId) ?? snapshot.tasks[0];

  const pendingApprovals = snapshot.approvals.filter((a) => a.status === 'pending').length;
  const activeAdDailyBudget = snapshot.campaigns
    .filter((c) => c.status === 'Active')
    .reduce((acc, c) => acc + c.dailyBudget, 0);
  const appliedJobsCount = snapshot.jobs.filter(
    (j) => j.status === 'Applied' || j.status === 'Interview'
  ).length;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = instruction.trim();
    if (!trimmed || submitting) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await onExecuteCommand(trimmed, 'dashboard');
      setInstruction('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to execute command.');
    } finally {
      setSubmitting(false);
    }
  }

  async function toggleVoiceRecording() {
    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      return;
    }

    setErrorMsg(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('Browser audio capture is unavailable in this environment.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size === 0) return;

        setTranscribing(true);
        try {
          const reader = new FileReader();
          const base64: string = await new Promise((resolve, reject) => {
            reader.onloadend = () => {
              const result = String(reader.result || '');
              resolve(result.split(',')[1] || '');
            };
            reader.onerror = () => reject(new Error('Failed to read audio recording.'));
            reader.readAsDataURL(blob);
          });

          const res = await fetch('/api/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              audioBase64: base64,
              mimeType: recorder.mimeType || 'audio/webm',
            }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Transcription failed');
          if (data.transcript) {
            setInstruction((prev) => (prev ? `${prev} ${data.transcript}` : data.transcript));
          }
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : 'Voice transcription failed.');
        } finally {
          setTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Microphone permission is required for voice commands.'
      );
    }
  }

  return (
    <div className="space-y-6">
      {/* 4-Column KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-[#121823] border border-slate-800/80 rounded-xl p-4">
          <p className="text-xs text-slate-400">Orchestrated Tasks</p>
          <p className="mt-1.5 text-2xl font-display font-semibold tabular-nums text-slate-100">
            {snapshot.tasks.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Gemini Function Calling · 6 Sub-Agents
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('approvals')}
          className="text-left bg-[#121823] border border-slate-800/80 hover:border-amber-500/40 rounded-xl p-4 transition-colors"
        >
          <p className="text-xs text-slate-400">Pending HITL Approvals</p>
          <p className="mt-1.5 text-2xl font-display font-semibold tabular-nums text-amber-400">
            {pendingApprovals}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            High-risk actions awaiting sign-off
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('trackers')}
          className="text-left bg-[#121823] border border-slate-800/80 hover:border-slate-700 rounded-xl p-4 transition-colors"
        >
          <p className="text-xs text-slate-400">Active Daily Ad Spend</p>
          <p className="mt-1.5 text-2xl font-display font-semibold tabular-nums text-slate-100">
            ${activeAdDailyBudget.toFixed(2)}{' '}
            <span className="text-sm font-normal text-slate-500">
              / ${snapshot.guardrails.maxDailyAdSpend.toFixed(0)}
            </span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Hard Spend Guardrail active
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('trackers')}
          className="text-left bg-[#121823] border border-slate-800/80 hover:border-slate-700 rounded-xl p-4 transition-colors"
        >
          <p className="text-xs text-slate-400">LinkedIn Jobs Applied</p>
          <p className="mt-1.5 text-2xl font-display font-semibold tabular-nums text-emerald-400">
            {appliedJobsCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Playwright Easy Apply tracker
          </p>
        </button>
      </div>

      {/* Central AI Command Console */}
      <section className="bg-[#121823] border border-slate-800/80 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-100">
              Central AI Command Console
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Issue natural language instructions across YouTube, Meta Ads, LinkedIn, WhatsApp, and Telegram.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {QUICK_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => setInstruction(preset.command)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800/70 hover:bg-slate-800 text-slate-300 border border-slate-700/60 transition-colors whitespace-nowrap"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <label htmlFor="omni-command-input" className="sr-only">
            Command instruction
          </label>
          <textarea
            id="omni-command-input"
            ref={commandInputRef}
            rows={3}
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder='e.g. "Upload this video to YouTube with SEO tags, post a teaser on Facebook & LinkedIn, and apply to 5 remote accounting jobs"'
            className="w-full rounded-lg bg-[#0B0F17] border border-slate-800 focus:border-blue-500 focus:outline-none px-4 py-3 text-sm text-slate-100 placeholder:text-slate-500 resize-y"
          />

          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg bg-rose-950/40 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-300"
            >
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={toggleVoiceRecording}
                disabled={transcribing}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                  recording
                    ? 'bg-rose-600/20 border-rose-500/50 text-rose-300'
                    : 'bg-slate-800/70 border-slate-700/70 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {transcribing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : recording ? (
                  <MicOff className="w-3.5 h-3.5" />
                ) : (
                  <Mic className="w-3.5 h-3.5" />
                )}
                <span>
                  {transcribing
                    ? 'Transcribing...'
                    : recording
                      ? 'Stop Recording'
                      : 'Voice Command'}
                </span>
              </button>
              <span className="text-xs text-slate-500">
                HITL pauses high-risk ad spend & Easy Apply submissions
              </span>
            </div>

            <button
              type="submit"
              disabled={submitting || !instruction.trim()}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed text-white transition-colors whitespace-nowrap"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Orchestrating...</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>Run Orchestrator</span>
                </>
              )}
            </button>
          </div>
        </form>
      </section>

      {/* Live Execution Monitor + Browser / Media Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* Left: Task Queue & Step-by-Step Thought Trace */}
        <section className="xl:col-span-7 bg-[#121823] border border-slate-800/80 rounded-xl flex flex-col overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between gap-4">
            <h2 className="font-display text-sm font-semibold text-slate-100">
              Live Execution Monitor
            </h2>
            <span className="text-xs text-slate-400 tabular-nums">
              {snapshot.tasks.length} recorded runs
            </span>
          </div>

          <div className="divide-y divide-slate-800/70 max-h-60 overflow-y-auto">
            {snapshot.tasks.map((task) => {
              const isSelected = activeTask?.id === task.id;
              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => setSelectedTaskId(task.id)}
                  className={`w-full text-left px-5 py-3.5 transition-colors flex items-start justify-between gap-4 ${
                    isSelected ? 'bg-slate-800/45' : 'hover:bg-slate-800/25'
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-medium text-slate-100 truncate">
                      {task.instruction}
                    </p>
                    <p className="text-xs text-slate-400 flex items-center gap-2">
                      <span className="font-mono text-[11px]">{task.id}</span>
                      <span aria-hidden="true">·</span>
                      <span>Source: {task.source}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatShortTime(task.createdAt)}</span>
                    </p>
                  </div>
                  <StatusIndicator status={task.status} />
                </button>
              );
            })}
          </div>

          {activeTask && (
            <div className="border-t border-slate-800/80 p-5 bg-[#0E131D] flex-1 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Execution Trace · {activeTask.id}
                </h3>
                {activeTask.status === 'Awaiting Approval' && (
                  <button
                    type="button"
                    onClick={() => onNavigate('approvals')}
                    className="inline-flex items-center gap-1 text-xs font-medium text-amber-400 hover:text-amber-300"
                  >
                    <span>Review in Approval Queue</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="space-y-3">
                {activeTask.steps.map((step) => (
                  <div
                    key={step.id}
                    className="flex items-start justify-between gap-3 pb-3 border-b border-slate-800/60 last:border-b-0 last:pb-0"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="mt-0.5 text-slate-400 shrink-0">
                        <PlatformIcon platform={step.platform} className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 space-y-1">
                        <p className="text-xs font-semibold text-slate-200">
                          {PLATFORM_LABELS[step.platform]} · {step.title}
                        </p>
                        <p className="text-xs text-slate-400 leading-relaxed">{step.detail}</p>
                        {step.browserLog && (
                          <p className="font-mono text-[11px] text-slate-400 bg-[#0B0F17] px-2.5 py-1.5 rounded">
                            {step.browserLog}
                          </p>
                        )}
                      </div>
                    </div>
                    <StatusIndicator status={step.status.replace('_', ' ')} />
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Right: Playwright Browser & YouTube Studio Preview */}
        <section className="xl:col-span-5 bg-[#121823] border border-slate-800/80 rounded-xl flex flex-col overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <SquareTerminal className="w-4 h-4 text-blue-400" />
              <h2 className="font-display text-sm font-semibold text-slate-100">
                Agent Surface Preview
              </h2>
            </div>
            <span className="text-xs text-slate-400">Playwright & YouTube Asset</span>
          </div>

          <div className="p-5 flex-1 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="relative rounded-lg overflow-hidden bg-[#0B0F17] aspect-video">
                {!thumbError ? (
                  <img
                    src="/src/assets/images/youtube_preview_thumb_1796293258525.jpg"
                    alt="YouTube walkthrough studio asset preview"
                    referrerPolicy="no-referrer"
                    onError={() => setThumbError(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center text-slate-500 text-xs">
                    <span>YouTube Video Thumbnail Preview</span>
                  </div>
                )}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent p-3.5">
                  <p className="text-xs font-semibold text-slate-100">
                    Automated Financial Workflows in 2026 | Full Walkthrough
                  </p>
                  <p className="text-[11px] text-slate-300 mt-0.5">
                    YouTube Data API v3 · Unlisted Draft · 14 SEO tags attached
                  </p>
                </div>
              </div>

              <div className="rounded-lg bg-[#0B0F17] p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-300">Playwright Easy Apply Session</span>
                  <span className="font-mono text-[11px] text-amber-400">HITL Paused</span>
                </div>
                <p className="font-mono text-[11px] text-slate-400 leading-relaxed">
                  [chromium] navigated to linkedin.com/jobs/search/?keywords=Remote+Senior+Accountant
                  <br />
                  [dom-parser] matched 2 high-fit roles (94%, 91%) · attached CV_Senior_Accountant_2026.pdf
                  <br />
                  [checkpoint] waiting for operator Approve/Reject signal
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-800/80 text-xs">
              <span className="text-slate-400">
                {pendingApprovals > 0
                  ? `${pendingApprovals} action(s) ready for review`
                  : 'All queued actions resolved'}
              </span>
              <button
                type="button"
                onClick={() => onNavigate('approvals')}
                className="text-blue-400 hover:text-blue-300 font-medium whitespace-nowrap"
              >
                Open Approval Queue
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* 5 Platform Sub-Agent Connection Grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-slate-200">
            Connected Sub-Agent Integrations
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('vault')}
            className="text-xs font-medium text-blue-400 hover:text-blue-300"
          >
            Manage Credentials Vault
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {PLATFORMS.map((pid) => {
            const fields = snapshot.vaultFields.filter((f) => f.platform === pid);
            const configuredCount = fields.filter((f) => f.configured).length;
            const isLive = configuredCount === fields.length && fields.length > 0;

            return (
              <button
                key={pid}
                type="button"
                onClick={() => onNavigate(isLive ? 'studio' : 'vault')}
                className="text-left bg-[#121823] border border-slate-800/80 hover:border-slate-700 rounded-xl p-4 transition-colors space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-slate-300">
                    <PlatformIcon platform={pid} className="w-4 h-4" />
                  </span>
                  {isLive ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">
                      <CheckCircle2 className="w-3 h-3" />
                      Live API
                    </span>
                  ) : (
                    <span className="text-[11px] font-medium text-slate-400">
                      Sandbox ({configuredCount}/{fields.length})
                    </span>
                  )}
                </div>
                <div>
                  <p className="text-sm font-medium text-slate-100">{PLATFORM_LABELS[pid]}</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {isLive ? 'Credentials verified' : 'Configure token in Vault'}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
