import { getAiGatewayModelPriority, getDecryptedVaultSecret } from './db.ts';

export interface OpenRouterModel {
  id: string;
  name: string;
  contextLength: number;
  promptPricePerMillion: number | null;
  completionPricePerMillion: number | null;
  supportsTools: boolean;
  supportsJson: boolean;
  description: string;
}

interface OpenRouterRawModel {
  id?: string;
  name?: string;
  description?: string;
  context_length?: number;
  pricing?: { prompt?: string; completion?: string };
  architecture?: { output_modalities?: string[] };
  supported_parameters?: string[];
}

interface OpenRouterChatResult {
  content: string;
  model: string;
  provider: string | null;
  usage: Record<string, unknown> | null;
  toolCalls: Array<{ id?: string; name: string; arguments: Record<string, unknown> }>;
}

let catalogCache: { expiresAt: number; models: OpenRouterModel[] } | null = null;

export function hasOpenRouterApiKey(): boolean {
  return Boolean(getDecryptedVaultSecret('openrouter', 'api_key'));
}

function toPerMillion(value: string | undefined): number | null {
  if (value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed * 1_000_000 : null;
}

export async function getOpenRouterModelCatalog(forceRefresh = false): Promise<OpenRouterModel[]> {
  if (!forceRefresh && catalogCache && catalogCache.expiresAt > Date.now()) {
    return catalogCache.models;
  }

  const apiKey = getDecryptedVaultSecret('openrouter', 'api_key');
  const response = await fetch('https://openrouter.ai/api/v1/models?limit=100&sort=most-popular', {
    headers: {
      Accept: 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    signal: AbortSignal.timeout(20000),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    data?: OpenRouterRawModel[];
    error?: { message?: string };
  };
  if (!response.ok) {
    throw new Error(payload.error?.message || `OpenRouter model catalogue unavailable (HTTP ${response.status}).`);
  }

  const models = (payload.data ?? [])
    .filter((item): item is OpenRouterRawModel & { id: string } => {
      return Boolean(item.id) && (item.architecture?.output_modalities ?? ['text']).includes('text');
    })
    .slice(0, 20)
    .map((item) => ({
      id: item.id,
      name: item.name || item.id,
      contextLength: Number(item.context_length || 0),
      promptPricePerMillion: toPerMillion(item.pricing?.prompt),
      completionPricePerMillion: toPerMillion(item.pricing?.completion),
      supportsTools: (item.supported_parameters ?? []).includes('tools'),
      supportsJson: (item.supported_parameters ?? []).includes('response_format'),
      description: (item.description || '').slice(0, 240),
    }));

  if (models.length === 0) {
    throw new Error('OpenRouter returned no text models. Refresh the model catalogue and try again.');
  }

  catalogCache = { models, expiresAt: Date.now() + 10 * 60_000 };
  return models;
}

function extractMessageText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (part && typeof part === 'object' && 'text' in part ? String(part.text ?? '') : ''))
      .filter(Boolean)
      .join('\n');
  }
  return '';
}

export async function openRouterChat(
  messages: Array<{ role: 'system' | 'user' | 'assistant' | 'tool'; content: string }>,
  requestedModels?: string[],
  options: {
    temperature?: number;
    maxTokens?: number;
    jsonMode?: boolean;
    tools?: unknown[];
    toolChoice?: 'auto' | 'none' | 'required';
  } = {}
): Promise<OpenRouterChatResult> {
  const apiKey = getDecryptedVaultSecret('openrouter', 'api_key');
  if (!apiKey) {
    throw new Error('OpenRouter API key is not configured. Add it in AI Gateway settings.');
  }

  const catalog = await getOpenRouterModelCatalog();
  const allowedIds = new Set(catalog.map((model) => model.id));
  const savedPriority = getAiGatewayModelPriority();
  const compatibleIds = new Set(
    catalog
      .filter((model) => (!options.tools?.length || model.supportsTools) && (!options.jsonMode || model.supportsJson))
      .map((model) => model.id)
  );
  const requested = (requestedModels?.length ? requestedModels : savedPriority.length ? savedPriority : catalog.map((m) => m.id))
    .filter((id, index, all) => typeof id === 'string' && all.indexOf(id) === index && allowedIds.has(id) && compatibleIds.has(id))
    .slice(0, 20);

  if (requested.length === 0) {
    throw new Error('No compatible models are active in the fallback chain. Enable a model that supports this request type.');
  }

  const body: Record<string, unknown> = {
    models: requested,
    messages,
    temperature: options.temperature ?? 0.25,
    max_tokens: options.maxTokens ?? 1400,
  };
  if (options.jsonMode) body.response_format = { type: 'json_object' };
  if (options.tools?.length) {
    body.tools = options.tools;
    body.tool_choice = options.toolChoice ?? 'auto';
  }

  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'HTTP-Referer': process.env.APP_URL || 'https://github.com/nazim-assdi/Mini-Agent',
      'X-Title': 'Mini-Agent AI Automation',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90000),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    error?: { message?: string; code?: number | string };
    choices?: Array<{ message?: { content?: unknown; tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: string } }> } }>;
    model?: string;
    provider?: string;
    usage?: Record<string, unknown>;
  };

  if (!response.ok) {
    const providerMessage = payload.error?.message || `HTTP ${response.status}`;
    const lower = providerMessage.toLowerCase();
    if (response.status === 402 || lower.includes('insufficient credit') || lower.includes('credits exhausted') || lower.includes('balance')) {
      throw new Error('OpenRouter account balance or API-key credit limit is exhausted. Model fallback cannot bypass the shared gateway balance; add credits or change the key.');
    }
    throw new Error(`OpenRouter could not complete the request after trying the configured fallback models: ${providerMessage}`);
  }

  const message = payload.choices?.[0]?.message;
  const toolCalls = (message?.tool_calls ?? []).flatMap((call) => {
    const name = call.function?.name;
    if (!name) return [];
    let args: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(call.function?.arguments || '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) args = parsed as Record<string, unknown>;
    } catch {
      args = { rawArguments: call.function?.arguments || '' };
    }
    return [{ id: call.id, name, arguments: args }];
  });

  return {
    content: extractMessageText(message?.content),
    model: payload.model || 'unknown',
    provider: payload.provider || null,
    usage: payload.usage || null,
    toolCalls,
  };
}
