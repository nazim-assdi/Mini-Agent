import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Bot,
  Check,
  CheckCircle2,
  CircleAlert,
  Cpu,
  KeyRound,
  Loader2,
  MessageSquare,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Workflow,
  X,
} from 'lucide-react';
import type { DashboardSnapshot } from '../types/omniagent';

interface AIGatewayViewProps {
  snapshot: DashboardSnapshot;
  onRefreshSnapshot: (next: DashboardSnapshot) => void;
}

interface GatewayModel {
  id: string;
  name: string;
  contextLength: number;
  promptPricePerMillion: number | null;
  completionPricePerMillion: number | null;
  supportsTools: boolean;
  supportsJson: boolean;
  description: string;
}

interface ChatEntry {
  id: string;
  prompt: string;
  answer?: string;
  model?: string;
  provider?: string | null;
  usage?: Record<string, unknown> | null;
  fallbackUsed?: boolean;
  error?: string;
}

async function readJson<T>(response: Response): Promise<T> {
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Request failed.');
  return data as T;
}

function formatPrice(value: number | null): string {
  if (value === null) return 'Not listed';
  if (value === 0) return 'Free';
  return `$${value.toFixed(value < 0.01 ? 5 : 3)} / 1M`;
}

export function AIGatewayView({ snapshot, onRefreshSnapshot }: AIGatewayViewProps) {
  const [models, setModels] = useState<GatewayModel[]>([]);
  const [modelPriority, setModelPriority] = useState<string[]>([]);
  const [primaryModel, setPrimaryModel] = useState('');
  const [keyInput, setKeyInput] = useState('');
  const [configured, setConfigured] = useState(false);
  const [keyPreview, setKeyPreview] = useState('');
  const [loadingModels, setLoadingModels] = useState(true);
  const [savingKey, setSavingKey] = useState(false);
  const [savingRoute, setSavingRoute] = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);
  const [connectionResult, setConnectionResult] = useState<{ model: string; provider: string | null; usage: Record<string, unknown> | null } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [prompt, setPrompt] = useState('Explain how an n8n-style workflow can use AI agents, branching logic, retries, and human approval to automate customer support.');
  const [systemPrompt, setSystemPrompt] = useState('You are a precise and helpful automation assistant. Give practical, structured answers.');
  const [sending, setSending] = useState(false);
  const [history, setHistory] = useState<ChatEntry[]>([]);
  const [showKey, setShowKey] = useState(false);

  const keyField = snapshot.vaultFields.find(
    (field) => field.platform === 'openrouter' && field.fieldKey === 'api_key'
  );

  const orderedModels = useMemo(() => {
    const rest = modelPriority.filter((id) => id !== primaryModel);
    return primaryModel ? [primaryModel, ...rest] : rest;
  }, [modelPriority, primaryModel]);

  const selectedModels = useMemo(
    () => new Set(orderedModels),
    [orderedModels]
  );

  async function loadGateway(force = false) {
    setLoadingModels(true);
    try {
      const [statusResponse, modelsResponse] = await Promise.all([
        fetch('/api/ai/status'),
        fetch(`/api/ai/models${force ? '?refresh=1' : ''}`),
      ]);
      const status = await readJson<{ configured: boolean; keyPreview: string; modelPriority: string[] }>(statusResponse);
      const catalogue = await readJson<{ models: GatewayModel[]; modelPriority: string[] }>(modelsResponse);
      setConfigured(status.configured);
      setKeyPreview(status.keyPreview || keyField?.maskedPreview || '');
      setModels(catalogue.models);
      const ids = catalogue.models.map((model) => model.id);
      const saved = (catalogue.modelPriority?.length ? catalogue.modelPriority : status.modelPriority)
        .filter((id) => ids.includes(id));
      const initialOrder = [...saved, ...ids.filter((id) => !saved.includes(id))].slice(0, 20);
      setModelPriority(initialOrder);
      setPrimaryModel(initialOrder[0] || '');
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Could not load AI model catalogue.' });
    } finally {
      setLoadingModels(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    void loadGateway();
    // The gateway is intentionally loaded once when this view opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function saveApiKey(event: React.FormEvent) {
    event.preventDefault();
    if (!keyInput.trim()) {
      setBanner({ type: 'error', text: 'Paste your OpenRouter API key before saving.' });
      return;
    }
    setSavingKey(true);
    setBanner(null);
    try {
      const response = await fetch('/api/vault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform: 'openrouter', fields: { api_key: keyInput.trim() } }),
      });
      const data = await readJson<{ snapshot: DashboardSnapshot }>(response);
      onRefreshSnapshot(data.snapshot);
      const field = data.snapshot.vaultFields.find(
        (item) => item.platform === 'openrouter' && item.fieldKey === 'api_key'
      );
      setKeyPreview(field?.maskedPreview || '');
      setConfigured(true);
      setKeyInput('');
      setBanner({ type: 'ok', text: 'OpenRouter key encrypted and saved. It is never sent back to the browser.' });
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Could not save the API key.' });
    } finally {
      setSavingKey(false);
    }
  }

  function toggleFallback(modelId: string) {
    if (modelId === primaryModel) return;
    setModelPriority((current) => {
      const exists = current.includes(modelId);
      return exists ? current.filter((id) => id !== modelId) : [...current, modelId];
    });
  }

  function choosePrimary(modelId: string) {
    setModelPriority((current) => [modelId, ...current.filter((id) => id !== modelId)]);
    setPrimaryModel(modelId);
  }

  function moveFallback(modelId: string, direction: -1 | 1) {
    setModelPriority((current) => {
      const currentPrimary = primaryModel || current[0];
      const rest = current.filter((id) => id !== currentPrimary);
      const index = rest.indexOf(modelId);
      const nextIndex = index + direction;
      if (index < 0 || nextIndex < 0 || nextIndex >= rest.length) return current;
      [rest[index], rest[nextIndex]] = [rest[nextIndex], rest[index]];
      return [currentPrimary, ...rest];
    });
  }

  async function testConnection() {
    setTestingConnection(true);
    setConnectionResult(null);
    setBanner(null);
    try {
      const response = await fetch('/api/ai/test', { method: 'POST' });
      const data = await readJson<{
        ok: boolean;
        model: string;
        provider: string | null;
        usage: Record<string, unknown> | null;
      }>(response);
      setConnectionResult({ model: data.model, provider: data.provider, usage: data.usage });
      setBanner({ type: 'ok', text: `Live request succeeded with ${data.model}.` });
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'AI gateway connection test failed.' });
    } finally {
      setTestingConnection(false);
    }
  }

  async function saveRouting() {
    if (!primaryModel) {
      setBanner({ type: 'error', text: 'Choose a primary model first.' });
      return;
    }
    setSavingRoute(true);
    setBanner(null);
    try {
      const response = await fetch('/api/ai/routing', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ models: orderedModels }),
      });
      const data = await readJson<{ modelPriority: string[] }>(response);
      setModelPriority(data.modelPriority);
      setBanner({ type: 'ok', text: `Fallback routing saved: ${data.modelPriority.length} model(s), in priority order.` });
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Could not save fallback order.' });
    } finally {
      setSavingRoute(false);
    }
  }

  async function runPrompt(event: React.FormEvent) {
    event.preventDefault();
    if (!prompt.trim()) return;
    if (!configured) {
      setBanner({ type: 'error', text: 'Save an OpenRouter API key before running a live request.' });
      return;
    }
    const entryId = `chat_${Date.now()}`;
    const currentPrompt = prompt.trim();
    setHistory((items) => [...items, { id: entryId, prompt: currentPrompt }]);
    setPrompt('');
    setSending(true);
    setBanner(null);
    try {
      const response = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: currentPrompt,
          systemPrompt,
          models: orderedModels,
          temperature: 0.25,
          maxTokens: 1400,
        }),
      });
      const data = await readJson<{
        content: string;
        model: string;
        provider: string | null;
        usage: Record<string, unknown> | null;
        fallbackUsed: boolean;
      }>(response);
      setHistory((items) => items.map((item) => item.id === entryId
        ? { ...item, answer: data.content, model: data.model, provider: data.provider, usage: data.usage, fallbackUsed: data.fallbackUsed }
        : item));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI request failed.';
      setHistory((items) => items.map((item) => item.id === entryId ? { ...item, error: message } : item));
    } finally {
      setSending(false);
    }
  }

  const activeFallbackCount = orderedModels.length - 1;

  return (
    <div className="space-y-6 pb-8">
      <section className="relative overflow-hidden rounded-2xl border border-slate-700/70 bg-gradient-to-br from-[#17243b] via-[#111b2b] to-[#111723] p-5 sm:p-7">
        <div className="absolute -right-16 -top-24 h-64 w-64 rounded-full bg-blue-500/10 blur-3xl" />
        <div className="relative flex flex-wrap items-start justify-between gap-5">
          <div className="max-w-2xl space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-blue-400/25 bg-blue-400/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.15em] text-blue-200">
              <Sparkles className="h-3.5 w-3.5" />
              AI for your automations
            </div>
            <div>
              <h2 className="font-display text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                Connect AI once. Let Mini Agent choose a model.
              </h2>
              <p className="mt-2 max-w-xl text-sm leading-6 text-slate-300">
                Add one OpenRouter key. Choose a model you like, and Mini Agent can try your saved backups when that model is unavailable.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-slate-200"><Workflow className="h-3.5 w-3.5 text-blue-300" /> Available in automations</span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-slate-200"><ShieldCheck className="h-3.5 w-3.5 text-emerald-300" /> Securely saved key</span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-slate-200"><Activity className="h-3.5 w-3.5 text-violet-300" /> Automatic backup</span>
            </div>
          </div>
          <div className="min-w-[180px] rounded-xl border border-white/10 bg-black/15 p-4 backdrop-blur">
            <div className="flex items-center gap-2 text-xs text-slate-400"><Cpu className="h-4 w-4" /> Available models</div>
            <div className="mt-2 text-3xl font-semibold tabular-nums text-white">{models.length || '—'}<span className="ml-1 text-sm font-medium text-slate-400">/ 20</span></div>
            <div className="mt-1 text-xs text-slate-400">{activeFallbackCount} backup models saved</div>
          </div>
        </div>
      </section>

      {banner && (
        <div role={banner.type === 'error' ? 'alert' : 'status'} className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-sm ${banner.type === 'error' ? 'border-rose-500/30 bg-rose-950/30 text-rose-200' : 'border-emerald-500/30 bg-emerald-950/25 text-emerald-200'}`}>
          {banner.type === 'error' ? <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} aria-label="Dismiss notice" className="ml-auto rounded p-0.5 opacity-70 hover:opacity-100"><X className="h-4 w-4" /></button>
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(360px,0.9fr)]">
        <section className="rounded-2xl border border-slate-800 bg-[#111823] p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-100"><KeyRound className="h-4 w-4 text-blue-400" /> AI provider connection</div>
              <p className="mt-1 text-xs leading-5 text-slate-400">Use one OpenRouter API key for AI features. Mini Agent saves it securely on the server.</p>
            </div>
            <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${configured ? 'bg-emerald-500/10 text-emerald-300' : 'bg-amber-500/10 text-amber-300'}`}>{configured ? 'Connected' : 'Not connected'}</span>
          </div>
          <form onSubmit={saveApiKey} className="mt-4 space-y-3">
            <label htmlFor="openrouter-key" className="block text-xs font-medium text-slate-300">OpenRouter API key</label>
            <p className="text-[11px] leading-5 text-slate-500">Paste the key from your OpenRouter account. Keep it private; Mini Agent saves it on the server.</p>
            <div className="flex gap-2">
              <input
                id="openrouter-key"
                type={showKey ? 'text' : 'password'}
                value={keyInput}
                onChange={(event) => setKeyInput(event.target.value)}
                placeholder={configured ? 'Saved securely · enter a new key to replace' : 'sk-or-v1-…'}
                autoComplete="off"
                spellCheck={false}
                className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-[#0b111b] px-3.5 py-3 text-sm text-slate-100 outline-none transition focus:border-blue-500"
              />
              <button type="button" onClick={() => setShowKey((value) => !value)} className="rounded-xl border border-slate-700 bg-slate-800/60 px-3 text-xs text-slate-300 hover:bg-slate-700">{showKey ? 'Hide' : 'Show'}</button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] text-slate-500">{configured ? `Saved key: ${keyPreview || '••••••••'}` : 'The API key is never stored in browser storage.'}</p>
              <button type="submit" disabled={savingKey || !keyInput.trim()} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50">
                {savingKey ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Save key
              </button>
              <button type="button" onClick={() => void testConnection()} disabled={testingConnection || !configured} className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-40">
                {testingConnection ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Activity className="h-3.5 w-3.5" />} Test connection
              </button>
            </div>
          </form>
          {connectionResult && (
            <div className="mt-4 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.05] px-3.5 py-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-200">
                <CheckCircle2 className="h-4 w-4" /> Live API test successful
              </div>
              <p className="mt-1 text-[11px] text-slate-300">{connectionResult.model}{connectionResult.provider ? ` · ${connectionResult.provider}` : ''}</p>
              {connectionResult.usage?.cost !== undefined && (
                <p className="mt-1 text-[10px] text-slate-500">Test usage: ${Number(connectionResult.usage.cost).toFixed(6)}</p>
              )}
            </div>
          )}
          <details className="mt-4 rounded-xl border border-slate-700/70 bg-slate-900/60 p-3">
            <summary className="cursor-pointer text-[11px] font-medium text-slate-400">Advanced server security note</summary>
            <div className="mt-2 flex items-start gap-2 text-[11px] leading-5 text-slate-400">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              API requests are sent from your server. Avoid placing this key in frontend environment variables, workflow JSON, or public repositories. For restart-safe decryption, set a stable VAULT_MASTER_KEY in the server environment before saving credentials; otherwise the existing vault uses an in-memory fallback key.
            </div>
          </details>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-[#111823] p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-100"><Activity className="h-4 w-4 text-emerald-400" /> Backup model order</div>
              <p className="mt-1 text-xs text-slate-400">Mini Agent tries these models in this order when one is unavailable.</p>
            </div>
            <button type="button" onClick={() => void saveRouting()} disabled={savingRoute || !primaryModel} className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-2 text-xs font-semibold text-blue-200 hover:bg-blue-500/20 disabled:opacity-50">
              {savingRoute ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Save backup order
            </button>
          </div>
          <div className="mt-4 space-y-2">
            {orderedModels.slice(0, 6).map((id, index) => {
              const model = models.find((item) => item.id === id);
              return (
                <div key={id} className="flex items-center gap-2 rounded-lg border border-slate-700/70 bg-[#0b111b] px-3 py-2">
                  <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-bold ${index === 0 ? 'bg-blue-500/20 text-blue-200' : 'bg-slate-800 text-slate-400'}`}>{index + 1}</span>
                  <span className="min-w-0 flex-1 truncate text-xs text-slate-200">{model?.name || id}</span>
                  {index === 0 ? <span className="text-[10px] font-semibold uppercase tracking-wide text-blue-300">First choice</span> : (
                    <div className="flex gap-1">
                      <button type="button" onClick={() => moveFallback(id, -1)} disabled={index === 1} aria-label={`Move ${id} up`} className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-30"><ArrowUp className="h-3.5 w-3.5" /></button>
                      <button type="button" onClick={() => moveFallback(id, 1)} disabled={index === orderedModels.length - 1} aria-label={`Move ${id} down`} className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-30"><ArrowDown className="h-3.5 w-3.5" /></button>
                    </div>
                  )}
                </div>
              );
            })}
            {orderedModels.length > 6 && <p className="px-2 pt-1 text-[11px] text-slate-500">+ {orderedModels.length - 6} more backups in the saved chain</p>}
            {orderedModels.length === 0 && <p className="rounded-lg border border-dashed border-slate-700 p-5 text-center text-xs text-slate-500">Choose your first model and add optional backups below.</p>}
          </div>
          <p className="mt-4 text-[11px] leading-5 text-slate-500">OpenRouter also provides provider backups. This list controls which model Mini Agent tries first.</p>
        </section>
      </div>

      <section className="rounded-2xl border border-slate-800 bg-[#111823] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100"><Cpu className="h-4 w-4 text-violet-400" /> More AI models <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[10px] text-slate-400">20 LIVE MODELS</span></div>
            <p className="mt-1 text-xs text-slate-400">Choose a first-choice model and any backups. Check the prices before using a model, because providers may charge for requests.</p>
          </div>
          <button type="button" onClick={() => { setRefreshing(true); void loadGateway(true); }} disabled={loadingModels || refreshing} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-50">
            <RefreshCw className={`h-3.5 w-3.5 ${loadingModels || refreshing ? 'animate-spin' : ''}`} /> Refresh model list
          </button>
        </div>
        {loadingModels ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-400"><Loader2 className="h-4 w-4 animate-spin text-blue-400" /> Loading live model catalogue…</div>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {models.map((model) => {
              const active = selectedModels.has(model.id);
              const primary = primaryModel === model.id;
              return (
                <article key={model.id} className={`rounded-xl border p-3.5 transition ${primary ? 'border-blue-500/50 bg-blue-500/[0.07]' : active ? 'border-slate-600 bg-slate-900/70' : 'border-slate-800 bg-[#0b111b]'}`}>
                  <div className="flex items-start gap-2">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-slate-300"><Bot className="h-4 w-4" /></div>
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate text-xs font-semibold text-slate-100" title={model.name}>{model.name}</h3>
                      <p className="mt-0.5 truncate font-mono text-[10px] text-slate-500" title={model.id}>{model.id}</p>
                    </div>
                    {primary && <span className="rounded-md bg-blue-500/15 px-1.5 py-1 text-[9px] font-bold uppercase tracking-wide text-blue-300">First choice</span>}
                    {active && !primary && <Check className="h-4 w-4 text-emerald-400" />}
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2 text-[10px] text-slate-500">
                    <span>{model.contextLength ? `${Math.round(model.contextLength / 1000)}k context` : 'Context n/a'}</span>
                    <span>{model.supportsTools ? 'Tool capable' : 'Text chat'}{model.supportsJson ? ' · JSON' : ''}</span>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2 text-[10px]">
                    <div className="rounded-md bg-black/20 px-2 py-1.5"><span className="block text-slate-500">Input / million tokens</span><span className="text-slate-300">{formatPrice(model.promptPricePerMillion)}</span></div>
                    <div className="rounded-md bg-black/20 px-2 py-1.5"><span className="block text-slate-500">Output / million tokens</span><span className="text-slate-300">{formatPrice(model.completionPricePerMillion)}</span></div>
                  </div>
                  <div className="mt-3 flex gap-2">
                    <button type="button" onClick={() => choosePrimary(model.id)} className={`flex-1 rounded-lg px-2 py-2 text-[10px] font-semibold ${primary ? 'bg-blue-500/15 text-blue-200' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}>{primary ? 'Primary model' : 'Use first'}</button>
                    {!primary && <button type="button" onClick={() => toggleFallback(model.id)} className={`rounded-lg border px-2.5 py-2 text-[10px] font-semibold ${active ? 'border-emerald-500/30 text-emerald-300' : 'border-slate-700 text-slate-400 hover:text-slate-200'}`}>{active ? 'Backup on' : 'Add as backup'}</button>}
                  </div>
                </article>
              );
            })}
            {models.length === 0 && <div className="col-span-full rounded-xl border border-dashed border-slate-700 p-8 text-center text-xs text-slate-500">No models loaded. Check your network connection and refresh the catalogue.</div>}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-800 bg-[#111823] p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100"><MessageSquare className="h-4 w-4 text-cyan-400" /> AI playground</div>
            <p className="mt-1 text-xs text-slate-400">Send a live prompt through your saved fallback chain and see which model actually served it.</p>
          </div>
          {history.length > 0 && <button type="button" onClick={() => setHistory([])} className="text-xs text-slate-500 hover:text-slate-200">Clear history</button>}
        </div>
        <div className="mt-4 space-y-3">
          {history.map((entry) => (
            <div key={entry.id} className="space-y-2 rounded-xl border border-slate-800 bg-[#0b111b] p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">You</div>
              <p className="whitespace-pre-wrap text-sm text-slate-200">{entry.prompt}</p>
              {entry.answer && (
                <div className="border-t border-slate-800 pt-3">
                  <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
                    <span className="font-semibold uppercase tracking-wide text-emerald-300">Assistant</span>
                    <span>{entry.model}</span>
                    {entry.provider && <span>· {entry.provider}</span>}
                    {entry.fallbackUsed && <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-amber-300">Fallback used</span>}
                    {entry.usage?.cost !== undefined && <span>· ${Number(entry.usage.cost).toFixed(6)}</span>}
                    {entry.usage?.total_tokens !== undefined && <span>· {String(entry.usage.total_tokens)} tokens</span>}
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-200">{entry.answer}</p>
                </div>
              )}
              {entry.error && <p role="alert" className="rounded-lg border border-rose-500/30 bg-rose-950/20 p-3 text-xs text-rose-200">{entry.error}</p>}
              {!entry.answer && !entry.error && <div className="flex items-center gap-2 pt-2 text-xs text-slate-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Trying models in priority order…</div>}
            </div>
          ))}
        </div>
        <form onSubmit={runPrompt} className="mt-4 space-y-3">
          <label htmlFor="ai-system-prompt" className="block text-xs font-medium text-slate-400">System instruction</label>
          <textarea id="ai-system-prompt" value={systemPrompt} onChange={(event) => setSystemPrompt(event.target.value)} rows={2} className="w-full rounded-xl border border-slate-700 bg-[#0b111b] px-3.5 py-3 text-xs leading-5 text-slate-300 outline-none focus:border-blue-500" />
          <label htmlFor="ai-playground-prompt" className="block text-xs font-medium text-slate-400">Your prompt</label>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <textarea id="ai-playground-prompt" value={prompt} onChange={(event) => setPrompt(event.target.value)} rows={3} placeholder="Ask the AI gateway to do something…" className="min-h-[84px] min-w-0 flex-1 rounded-xl border border-slate-700 bg-[#0b111b] px-3.5 py-3 text-sm leading-5 text-slate-100 outline-none focus:border-blue-500" />
            <button type="submit" disabled={sending || !prompt.trim() || !configured || orderedModels.length === 0} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-xs font-semibold text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40">
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Run AI
            </button>
          </div>
          {!configured && <p className="text-[11px] text-amber-300">Connect your API key above to enable live model requests.</p>}
        </form>
      </section>

      <div className="flex items-start gap-2 rounded-xl border border-amber-500/20 bg-amber-500/[0.04] px-4 py-3 text-[11px] leading-5 text-amber-100/80">
        <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
        Model fallback covers model/provider rate limits, downtime, and compatible request failures. It cannot bypass a depleted OpenRouter account balance or exhausted gateway-wide credit; each successful fallback is billed at the price of the model that answered.
      </div>
    </div>
  );
}
