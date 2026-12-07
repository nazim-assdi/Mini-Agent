import { useState } from 'react';
import { CheckCircle2, KeyRound, Loader2, Send, ShieldCheck } from 'lucide-react';
import type { DashboardSnapshot, PlatformId } from '../types/omniagent';
import { PLATFORM_LABELS, PlatformIcon } from './PlatformMeta';

interface CredentialsVaultViewProps {
  snapshot: DashboardSnapshot;
  onRefreshSnapshot: (next: DashboardSnapshot) => void;
}

const PLATFORMS: PlatformId[] = ['telegram', 'youtube', 'facebook', 'linkedin', 'whatsapp'];

export function CredentialsVaultView({
  snapshot,
  onRefreshSnapshot,
}: CredentialsVaultViewProps) {
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [savingPlatform, setSavingPlatform] = useState<PlatformId | null>(null);
  const [vaultBanner, setVaultBanner] = useState<string | null>(null);
  const [tgPingStatus, setTgPingStatus] = useState<string | null>(null);

  const [maxDailyAdSpend, setMaxDailyAdSpend] = useState(
    String(snapshot.guardrails.maxDailyAdSpend)
  );
  const [maxJobsPerRun, setMaxJobsPerRun] = useState(
    String(snapshot.guardrails.maxJobsPerRun)
  );
  const [requireHitlAds, setRequireHitlAds] = useState(snapshot.guardrails.requireHitlAds);
  const [requireHitlJobs, setRequireHitlJobs] = useState(snapshot.guardrails.requireHitlJobs);
  const [requireHitlBulk, setRequireHitlBulk] = useState(
    snapshot.guardrails.requireHitlBulkMessaging
  );
  const [savingGuardrails, setSavingGuardrails] = useState(false);

  async function savePlatformCredentials(platform: PlatformId) {
    setSavingPlatform(platform);
    setVaultBanner(null);
    try {
      const fieldsForPlatform = snapshot.vaultFields.filter((f) => f.platform === platform);
      const payload: Record<string, string> = {};
      for (const f of fieldsForPlatform) {
        const key = `${platform}:${f.fieldKey}`;
        if (typeof draftValues[key] === 'string' && draftValues[key].trim() !== '') {
          payload[f.fieldKey] = draftValues[key].trim();
        }
      }
      const res = await fetch('/api/vault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform, fields: payload }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save vault credentials.');

      onRefreshSnapshot(data.snapshot);
      // Clear sensitive inputs from React state after encryption on server
      setDraftValues((prev) => {
        const next = { ...prev };
        for (const f of fieldsForPlatform) {
          delete next[`${platform}:${f.fieldKey}`];
        }
        return next;
      });
      setVaultBanner(`Encrypted credentials saved for ${PLATFORM_LABELS[platform]}.`);
    } catch (err) {
      setVaultBanner(err instanceof Error ? err.message : 'Vault error.');
    } finally {
      setSavingPlatform(null);
    }
  }

  async function testTelegramPing() {
    setTgPingStatus('Sending...');
    const res = await fetch('/api/vault/telegram-test', { method: 'POST' });
    const data = await res.json();
    setTgPingStatus(data.detail || 'Test completed.');
    if (data.snapshot) {
      onRefreshSnapshot(data.snapshot);
    }
  }

  async function saveGuardrails(e: React.FormEvent) {
    e.preventDefault();
    setSavingGuardrails(true);
    setVaultBanner(null);
    try {
      const res = await fetch('/api/guardrails', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          maxDailyAdSpend: Number(maxDailyAdSpend),
          maxJobsPerRun: Number(maxJobsPerRun),
          requireHitlAds,
          requireHitlJobs,
          requireHitlBulkMessaging: requireHitlBulk,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save guardrails.');
      onRefreshSnapshot(data.snapshot);
      setVaultBanner('Safety limits and approval settings updated.');
    } catch (err) {
      setVaultBanner(err instanceof Error ? err.message : 'Guardrail error.');
    } finally {
      setSavingGuardrails(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-100">
            Connect your apps & set safety limits
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Add the connection details for the services you want Mini Agent to use. Saved details are encrypted and hidden after you save them.
          </p>
        </div>
      </div>

      {vaultBanner && (
        <div className="rounded-lg bg-emerald-950/40 border border-emerald-500/30 px-4 py-2.5 text-xs text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{vaultBanner}</span>
        </div>
      )}

      {/* Safety Guardrails Panel */}
      <section className="bg-[#121823] border border-slate-800/80 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <h3 className="font-display text-sm font-semibold text-slate-100">
            Safety limits and approvals
          </h3>
        </div>

        <form onSubmit={saveGuardrails} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="guard-max-spend" className="block text-xs text-slate-400 mb-1">
                Maximum daily ad budget (USD)
              </label>
              <input
                id="guard-max-spend"
                type="number"
                min="1"
                step="1"
                value={maxDailyAdSpend}
                onChange={(e) => setMaxDailyAdSpend(e.target.value)}
                className="w-full rounded-lg bg-[#0B0F17] border border-slate-800 px-3 py-2 text-xs font-mono tabular-nums text-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="guard-max-jobs" className="block text-xs text-slate-400 mb-1">
                Maximum job applications per run
              </label>
              <input
                id="guard-max-jobs"
                type="number"
                min="1"
                max="25"
                value={maxJobsPerRun}
                onChange={(e) => setMaxJobsPerRun(e.target.value)}
                className="w-full rounded-lg bg-[#0B0F17] border border-slate-800 px-3 py-2 text-xs font-mono tabular-nums text-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
            <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={requireHitlAds}
                onChange={(e) => setRequireHitlAds(e.target.checked)}
                className="rounded border-slate-700 bg-[#0B0F17] text-blue-600"
              />
              <span>Ask me before paid ads are launched</span>
            </label>

            <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={requireHitlJobs}
                onChange={(e) => setRequireHitlJobs(e.target.checked)}
                className="rounded border-slate-700 bg-[#0B0F17] text-blue-600"
              />
              <span>Ask me before job applications are submitted</span>
            </label>

            <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={requireHitlBulk}
                onChange={(e) => setRequireHitlBulk(e.target.checked)}
                className="rounded border-slate-700 bg-[#0B0F17] text-blue-600"
              />
              <span>Ask me before bulk WhatsApp messages are sent</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={savingGuardrails}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white transition-colors"
          >
            {savingGuardrails && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Save safety settings</span>
          </button>
        </form>
      </section>

      {/* External Platform Tokens Vault */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {PLATFORMS.map((platform) => {
          const fields = snapshot.vaultFields.filter((f) => f.platform === platform);
          const isSaving = savingPlatform === platform;
          return (
            <section
              key={platform}
              className="bg-[#121823] border border-slate-800/80 rounded-xl p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <PlatformIcon platform={platform} className="w-4 h-4 text-blue-400" />
                  <h3 className="font-display text-sm font-semibold text-slate-100">
                    {PLATFORM_LABELS[platform]}
                  </h3>
                </div>
                <span className="text-xs text-slate-400">
                  {fields.filter((f) => f.configured).length}/{fields.length} configured
                </span>
              </div>

              <div className="space-y-3">
                {fields.map((field) => {
                  const key = `${platform}:${field.fieldKey}`;
                  return (
                    <div key={key}>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <label htmlFor={key} className="text-slate-300">
                          {field.label}
                        </label>
                        {field.configured && (
                          <span className="font-mono text-[11px] text-emerald-400">
                            Stored: {field.maskedPreview}
                          </span>
                        )}
                      </div>
                      <input
                        id={key}
                        type={field.isSecret ? 'password' : 'text'}
                        value={draftValues[key] ?? ''}
                        onChange={(e) =>
                          setDraftValues((prev) => ({ ...prev, [key]: e.target.value }))
                        }
                        placeholder={
                          field.configured
                            ? 'Enter new value to rotate credential'
                            : `Enter ${field.label}`
                        }
                        className="w-full rounded-lg bg-[#0B0F17] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => savePlatformCredentials(platform)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 disabled:opacity-50"
                >
                  {isSaving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <KeyRound className="w-3.5 h-3.5" />
                  )}
                  <span>Encrypt & Save</span>
                </button>

                {platform === 'telegram' && (
                  <button
                    type="button"
                    onClick={testTelegramPing}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-blue-400 hover:text-blue-300"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Test Telegram Ping</span>
                  </button>
                )}
              </div>

              {platform === 'telegram' && tgPingStatus && (
                <p className="text-xs text-slate-400">{tgPingStatus}</p>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
