import { GoogleGenAI, ThinkingLevel, Type, type FunctionDeclaration } from '@google/genai';
import type {
  KnowledgeDoc,
  WorkflowEdge,
  WorkflowGraph,
  WorkflowNodeData,
  WorkflowNodeKind,
} from '../src/types/omniagent.ts';
import { retrieveRelevantKnowledge } from './guardrails.ts';
import { layoutWorkflowNodes, WORKFLOW_NODE_CATALOG } from './workflowEngine.ts';
import { getAiGatewayModelPriority } from './db.ts';
import { hasOpenRouterApiKey, openRouterChat, openRouterTranscribe } from './aiGateway.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add your Gemini API key in Settings > Secrets to run live AI orchestration.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatGeminiErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string; code?: number } };
    if (parsed?.error?.message) {
      return `Gemini API (${parsed.error.code ?? 'error'}): ${parsed.error.message}`;
    }
  } catch {
    // plain string
  }
  return raw;
}

async function withTransientRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('429') ||
        msg.includes('high demand') ||
        msg.includes('RESOURCE_EXHAUSTED');
      if (!isTransient || attempt === maxAttempts) {
        throw new Error(formatGeminiErrorMessage(err));
      }
      await new Promise((r) => setTimeout(r, 900 * attempt));
    }
  }
  throw new Error(formatGeminiErrorMessage(lastErr));
}

export const OMNIAGENT_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'youtube_publish_video',
    description:
      'Generate high-CTR SEO title, description, tags, and upload/schedule a video on YouTube Data API v3.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        videoSource: {
          type: Type.STRING,
          description: 'Local file name or cloud URL of the video asset.',
        },
        seoTitle: {
          type: Type.STRING,
          description: 'High-CTR YouTube title under 70 characters.',
        },
        description: {
          type: Type.STRING,
          description: 'SEO-optimized video description with chapters and links.',
        },
        tags: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: '8-15 relevant YouTube SEO tags.',
        },
        visibility: {
          type: Type.STRING,
          description: 'One of: Public, Unlisted, Scheduled.',
        },
      },
      required: ['seoTitle', 'description', 'tags', 'visibility'],
    },
  },
  {
    name: 'facebook_manage_page_or_ad',
    description:
      'Publish a Facebook Page post/Reel, reply to comments, or create/manage a Meta Ads campaign (Awareness, Traffic, Leads) subject to the Max Spend Safety Guardrail.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        mode: {
          type: Type.STRING,
          description: 'Either "page_post", "comment_reply", or "ad_campaign".',
        },
        postCopy: {
          type: Type.STRING,
          description: 'Copy for the Facebook Page post or comment reply.',
        },
        campaignName: {
          type: Type.STRING,
          description: 'Campaign name when mode is ad_campaign.',
        },
        objective: {
          type: Type.STRING,
          description: 'One of: Awareness, Traffic, Leads.',
        },
        dailyBudgetUsd: {
          type: Type.NUMBER,
          description: 'Daily budget cap in USD for ad_campaign.',
        },
        targetAudience: {
          type: Type.STRING,
          description: 'Target demographics, geos, and interests.',
        },
      },
      required: ['mode'],
    },
  },
  {
    name: 'linkedin_post_or_apply',
    description:
      'Publish a professional LinkedIn post/article via API or run Playwright browser-use to search and Easy Apply to matching jobs.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        mode: {
          type: Type.STRING,
          description: 'Either "post" or "job_apply".',
        },
        postContent: {
          type: Type.STRING,
          description: 'Professional LinkedIn post text when mode is post.',
        },
        jobQuery: {
          type: Type.STRING,
          description: 'Job search keywords (e.g. "Remote Senior Accountant").',
        },
        count: {
          type: Type.INTEGER,
          description: 'Number of matching jobs to queue/apply (1-10).',
        },
        resumeVersion: {
          type: Type.STRING,
          description: 'Tailored resume filename to attach.',
        },
      },
      required: ['mode'],
    },
  },
  {
    name: 'whatsapp_rag_respond',
    description:
      'Respond to WhatsApp Business customer inquiries using uploaded FAQ knowledge docs or stage a broadcast.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        contactName: {
          type: Type.STRING,
          description: 'Client contact name or segment.',
        },
        incomingQuery: {
          type: Type.STRING,
          description: 'Customer question or campaign topic.',
        },
        isBulkBroadcast: {
          type: Type.BOOLEAN,
          description: 'True if sending to multiple contacts at once.',
        },
      },
      required: ['incomingQuery'],
    },
  },
  {
    name: 'telegram_notify_or_approval',
    description:
      'Send a status update or interactive Approve/Reject prompt to the operator via Telegram Bot API.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        message: {
          type: Type.STRING,
          description: 'Concise notification message for Telegram.',
        },
        includeApprovalButtons: {
          type: Type.BOOLEAN,
          description: 'Whether to attach inline Approve / Reject buttons.',
        },
      },
      required: ['message'],
    },
  },
  {
    name: 'schedule_automation_cron',
    description:
      'Create a recurring cron automation workflow across any platform.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: {
          type: Type.STRING,
          description: 'Short name for the recurring workflow.',
        },
        cronExpr: {
          type: Type.STRING,
          description: 'Standard 5-field cron expression (e.g. "0 9 * * 1-5").',
        },
        platform: {
          type: Type.STRING,
          description: 'One of: telegram, youtube, facebook, linkedin, whatsapp, multi.',
        },
        commandTemplate: {
          type: Type.STRING,
          description: 'Natural language instruction to run on each tick.',
        },
      },
      required: ['name', 'cronExpr', 'platform', 'commandTemplate'],
    },
  },
];

function convertGoogleSchemaForOpenRouter(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const schema = value as Record<string, unknown>;
  const result: Record<string, unknown> = { ...schema };
  if (typeof schema.type === 'string') {
    const mapped: Record<string, string> = {
      OBJECT: 'object',
      ARRAY: 'array',
      STRING: 'string',
      NUMBER: 'number',
      INTEGER: 'integer',
      BOOLEAN: 'boolean',
    };
    result.type = mapped[schema.type.toUpperCase()] || schema.type.toLowerCase();
  }
  if (schema.properties && typeof schema.properties === 'object' && !Array.isArray(schema.properties)) {
    result.properties = Object.fromEntries(
      Object.entries(schema.properties as Record<string, unknown>).map(([key, child]) => [
        key,
        convertGoogleSchemaForOpenRouter(child),
      ])
    );
  }
  if (schema.items) result.items = convertGoogleSchemaForOpenRouter(schema.items);
  return result;
}

function getOpenRouterToolDeclarations(): unknown[] {
  return OMNIAGENT_TOOL_DECLARATIONS.map((declaration) => {
    const item = declaration as unknown as Record<string, unknown>;
    return {
      type: 'function',
      function: {
        name: item.name,
        description: item.description,
        parameters: convertGoogleSchemaForOpenRouter(item.parameters),
      },
    };
  });
}

function parseModelJson<T>(text: string): T {
  const cleaned = text.trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  const jsonText = firstBrace >= 0 && lastBrace > firstBrace
    ? cleaned.slice(firstBrace, lastBrace + 1)
    : cleaned;
  return JSON.parse(jsonText) as T;
}

export interface PlannedToolCall {
  name: string;
  args: Record<string, unknown>;
}

export async function planCommandWithGemini(
  instruction: string,
  contextSummary: string
): Promise<{
  toolCalls: PlannedToolCall[];
  modelReply: string;
}> {
  if (hasOpenRouterApiKey()) {
    const routed = await openRouterChat(
      [
        {
          role: 'system',
          content: 'You are the OmniAgent AI Central Router. Analyze the user command and call one or more specialized sub-agent tools to fulfill every part of the instruction. Always extract concrete parameters (titles, tags, ad budgets, job counts, schedules).',
        },
        { role: 'user', content: `Workspace Context:\n${contextSummary}\n\nUser Command:\n${instruction}` },
      ],
      undefined,
      { tools: getOpenRouterToolDeclarations(), toolChoice: 'auto', maxTokens: 1800 }
    );
    const toolCalls: PlannedToolCall[] = routed.toolCalls.map((call) => ({
      name: call.name,
      args: call.arguments,
    }));
    return {
      toolCalls,
      modelReply: routed.content.trim() || (toolCalls.length
        ? `Delegated ${toolCalls.length} sub-agent action${toolCalls.length > 1 ? 's' : ''}.`
        : 'No sub-agent tool matched the command.'),
    };
  }

  const ai = getAiClient();
  const response = await withTransientRetry(() =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `Workspace Context:\n${contextSummary}\n\nUser Command:\n${instruction}`,
            },
          ],
        },
      ],
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction:
          'You are the OmniAgent AI Central Router. Analyze the user command and call one or more specialized sub-agent tools (youtube_publish_video, facebook_manage_page_or_ad, linkedin_post_or_apply, whatsapp_rag_respond, telegram_notify_or_approval, schedule_automation_cron) to fulfill every part of the instruction cleanly and accurately. Always extract concrete parameters (titles, tags, ad budgets, job counts, schedules).',
        tools: [{ functionDeclarations: OMNIAGENT_TOOL_DECLARATIONS }],
      },
    })
  );

  const functionCalls = response.functionCalls ?? [];
  const toolCalls: PlannedToolCall[] = functionCalls.map((fc) => ({
    name: fc.name ?? 'unknown',
    args: (fc.args ?? {}) as Record<string, unknown>,
  }));

  return {
    toolCalls,
    modelReply:
      response.text?.trim() ||
      (toolCalls.length > 0
        ? `Delegated ${toolCalls.length} sub-agent action${toolCalls.length > 1 ? 's' : ''}.`
        : 'No sub-agent tool matched the command.'),
  };
}

export async function transcribeAudioWithGemini(
  base64Audio: string,
  mimeType: string
): Promise<string> {
  if (hasOpenRouterApiKey()) {
    const result = await openRouterTranscribe(base64Audio, mimeType);
    return result.transcript;
  }

  const ai = getAiClient();
  const response = await withTransientRetry(() =>
    ai.models.generateContent({
      model: 'gemini-3.5-transcribe',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType,
              data: base64Audio,
            },
          },
          {
            text: 'Transcribe this voice command accurately into plain text. Return only the transcription.',
          },
        ],
      },
    })
  );
  return (response.text ?? '').trim();
}

export async function generateRagAnswerWithGemini(
  query: string,
  docs: KnowledgeDoc[]
): Promise<{ reply: string; matchedDocTitle: string; leadStatus: 'Qualified' | 'Booked' | 'Inquiry' }> {
  const matches = retrieveRelevantKnowledge(query, docs, 2);
  const contextText = matches
    .map((m) => `[${m.doc.title} (${m.doc.category})]: ${m.doc.content}`)
    .join('\n\n');
  const topTitle = matches[0]?.doc.title || 'General Knowledge Base';

  if (hasOpenRouterApiKey()) {
    const routed = await openRouterChat(
      [
        {
          role: 'system',
          content: 'You are the OmniAgent WhatsApp Business Auto-Responder. Be polite, concise (2-4 sentences), accurate to the provided knowledge base, and never invent unverified prices or policies.',
        },
        {
          role: 'user',
          content: `Knowledge Base Excerpts:\n${contextText}\n\nCustomer WhatsApp Message:\n"${query}"\n\nWrite a concise, helpful WhatsApp Business reply grounded strictly in the knowledge base excerpts above. Include a booking link if appropriate.`,
        },
      ],
      undefined,
      { maxTokens: 450 }
    );
    const reply = routed.content.trim();
    const lower = `${query} ${reply}`.toLowerCase();
    const leadStatus: 'Qualified' | 'Booked' | 'Inquiry' =
      lower.includes('book') || lower.includes('cal.example.com') || lower.includes('schedule')
        ? 'Booked'
        : lower.includes('price') || lower.includes('retainer') || lower.includes('cost') || lower.includes('ad')
          ? 'Qualified'
          : 'Inquiry';
    return { reply, matchedDocTitle: topTitle, leadStatus };
  }

  const ai = getAiClient();
  const response = await withTransientRetry(() =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Knowledge Base Excerpts:\n${contextText}\n\nCustomer WhatsApp Message:\n"${query}"\n\nWrite a concise, helpful WhatsApp Business reply grounded strictly in the knowledge base excerpts above. Include a booking link if appropriate.`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction:
          'You are the OmniAgent WhatsApp Business Auto-Responder. Be polite, concise (2-4 sentences), accurate to the provided knowledge base, and never invent unverified prices or policies.',
      },
    })
  );

  const reply = (response.text ?? '').trim();
  const lower = `${query} ${reply}`.toLowerCase();
  const leadStatus: 'Qualified' | 'Booked' | 'Inquiry' =
    lower.includes('book') || lower.includes('cal.example.com') || lower.includes('schedule')
      ? 'Booked'
      : lower.includes('price') || lower.includes('retainer') || lower.includes('cost') || lower.includes('ad')
        ? 'Qualified'
        : 'Inquiry';

  return { reply, matchedDocTitle: topTitle, leadStatus };
}

export async function generateN8nWorkflowFromPrompt(
  prompt: string
): Promise<WorkflowGraph> {
  const validKinds = WORKFLOW_NODE_CATALOG.map((c) => `${c.kind} (${c.category}: ${c.label})`).join(', ');
  let generatedText = '';

  if (hasOpenRouterApiKey()) {
    const routed = await openRouterChat(
      [
        {
          role: 'system',
          content: 'You are an n8n workflow architect. Return valid JSON only, no markdown fences. Design a clean connected DAG that starts with one trigger, uses AI/logic nodes as needed, adds human approval before paid ads, job applications or bulk messaging, and ends with action nodes.',
        },
        {
          role: 'user',
          content: `Build an n8n-style AI automation workflow graph for this requirement:\n"${prompt}"\n\nAllowed node kinds: ${validKinds}. Return JSON with name, description, nodes, and edges.`,
        },
      ],
      undefined,
      { jsonMode: true, maxTokens: 3000 }
    );
    generatedText = routed.content;
  } else {
    const ai = getAiClient();
    const response = await withTransientRetry(() =>
      ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Build an n8n-style AI automation workflow graph for this requirement:\n"${prompt}"\n\nAllowed node kinds: ${validKinds}.`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction:
          'You are an n8n AI workflow architect. Design a clean, connected DAG workflow starting with 1 trigger node, routing through AI/logic nodes (gemini_ai_agent, rag_lookup, guardrail_if, hitl_approval when paid ads or job applications or bulk messaging are involved), and ending in platform action nodes. Keep node IDs short like n1, n2, n3.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING, description: 'Short workflow title' },
            description: { type: Type.STRING, description: '1-sentence summary' },
            nodes: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  kind: { type: Type.STRING },
                  label: { type: Type.STRING },
                  subtitle: { type: Type.STRING },
                  paramKey: { type: Type.STRING },
                  paramValue: { type: Type.STRING },
                },
                required: ['id', 'kind', 'label', 'subtitle'],
              },
            },
            edges: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  source: { type: Type.STRING },
                  target: { type: Type.STRING },
                },
                required: ['source', 'target'],
              },
            },
          },
          required: ['name', 'description', 'nodes', 'edges'],
        },
      },
    })
    );
    generatedText = response.text ?? '{}';
  }

  const parsed = parseModelJson<{
    name?: string;
    description?: string;
    nodes?: Array<{
      id: string;
      kind: string;
      label: string;
      subtitle: string;
      paramKey?: string;
      paramValue?: string;
    }>;
    edges?: Array<{ source: string; target: string }>;
  }>(generatedText);

  const rawNodes: WorkflowNodeData[] = (parsed.nodes ?? []).map((n, idx) => {
    const catalog =
      WORKFLOW_NODE_CATALOG.find((c) => c.kind === n.kind) ??
      WORKFLOW_NODE_CATALOG.find((c) => c.kind === 'gemini_ai_agent')!;
    const config: Record<string, string | number | boolean> = { ...catalog.defaultConfig };
    if (n.paramKey && n.paramValue !== undefined) {
      config[n.paramKey] = n.paramValue;
    }
    return {
      id: n.id || `n_${idx + 1}`,
      kind: catalog.kind as WorkflowNodeKind,
      category: catalog.category,
      label: n.label || catalog.label,
      subtitle: n.subtitle || catalog.defaultSubtitle,
      position: { x: 60 + idx * 260, y: 180 },
      config,
    };
  });

  const validIds = new Set(rawNodes.map((n) => n.id));
  const edges: WorkflowEdge[] = (parsed.edges ?? [])
    .filter((e) => validIds.has(e.source) && validIds.has(e.target) && e.source !== e.target)
    .map((e, idx) => ({
      id: `e_${Date.now().toString(36)}_${idx}`,
      source: e.source,
      target: e.target,
    }));

  const positionedNodes = layoutWorkflowNodes(rawNodes, edges);
  return {
    id: `wfg_${Date.now().toString(36)}`,
    name: parsed.name || 'AI Generated Workflow',
    description: parsed.description || prompt,
    active: true,
    nodes: positionedNodes,
    edges,
    lastExecution: null,
    updatedAt: new Date().toISOString(),
  };
}

export async function runAiAgentNodeWithGemini(
  systemPrompt: string,
  inputContext: Record<string, unknown>,
  preferredModel?: string
): Promise<Record<string, unknown>> {
  if (hasOpenRouterApiKey()) {
    const savedPriority = getAiGatewayModelPriority();
    const requestedModels = preferredModel
      ? [preferredModel, ...savedPriority.filter((model) => model !== preferredModel)]
      : undefined;
    const routed = await openRouterChat(
      [
        {
          role: 'system',
          content: 'You are a workflow AI agent. Return a concise JSON object with keys intentSummary, generatedCopy, recommendedTags (array), confidenceNote.',
        },
        {
          role: 'user',
          content: `System Objective: ${systemPrompt}\n\nUpstream Node Payload:\n${JSON.stringify(inputContext, null, 2)}`,
        },
      ],
      requestedModels,
      { jsonMode: true, maxTokens: 1200 }
    );
    return parseModelJson<Record<string, unknown>>(routed.content);
  }

  const ai = getAiClient();
  const response = await withTransientRetry(() =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `System Objective: ${systemPrompt}\n\nUpstream Node Payload:\n${JSON.stringify(inputContext, null, 2)}\n\nProduce a concise JSON summary object with keys: intentSummary, generatedCopy, recommendedTags, confidenceNote.`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            intentSummary: { type: Type.STRING },
            generatedCopy: { type: Type.STRING },
            recommendedTags: { type: Type.ARRAY, items: { type: Type.STRING } },
            confidenceNote: { type: Type.STRING },
          },
          required: ['intentSummary', 'generatedCopy'],
        },
      },
    })
  );
  return JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
}

export async function runAiClassifierNodeWithGemini(
  categoriesCsv: string,
  inputPayload: Record<string, unknown>
): Promise<Record<string, unknown>> {
  if (hasOpenRouterApiKey()) {
    const routed = await openRouterChat(
      [
        {
          role: 'system',
          content: 'Classify the supplied data into exactly one of the provided categories. Return JSON only with category, confidence (0 to 1), and reasoning.',
        },
        {
          role: 'user',
          content: `Categories: ${categoriesCsv}\n\nPayload:\n${JSON.stringify(inputPayload, null, 2)}`,
        },
      ],
      undefined,
      { jsonMode: true, maxTokens: 700 }
    );
    return parseModelJson<Record<string, unknown>>(routed.content);
  }

  const ai = getAiClient();
  const response = await withTransientRetry(() =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Classify this payload into exactly one of these categories: ${categoriesCsv}\n\nPayload:\n${JSON.stringify(inputPayload, null, 2)}`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            category: { type: Type.STRING },
            confidence: { type: Type.NUMBER },
            reasoning: { type: Type.STRING },
          },
          required: ['category', 'confidence', 'reasoning'],
        },
      },
    })
  );
  return JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
}

export async function runAiExtractorNodeWithGemini(
  fieldsCsv: string,
  inputPayload: Record<string, unknown>
): Promise<Record<string, unknown>> {
  if (hasOpenRouterApiKey()) {
    const routed = await openRouterChat(
      [
        {
          role: 'system',
          content: 'Extract the requested fields from the supplied payload. Return JSON only with extractedSummary and fieldsJson (a JSON string containing the extracted key-value object). Do not invent missing values.',
        },
        {
          role: 'user',
          content: `Fields to extract: ${fieldsCsv}\n\nPayload:\n${JSON.stringify(inputPayload, null, 2)}`,
        },
      ],
      undefined,
      { jsonMode: true, maxTokens: 900 }
    );
    const parsed = parseModelJson<{ extractedSummary?: string; fieldsJson?: string }>(routed.content);
    let fieldsObj: Record<string, unknown> = {};
    try {
      fieldsObj = parsed.fieldsJson ? JSON.parse(parsed.fieldsJson) : {};
    } catch {
      fieldsObj = { raw: parsed.fieldsJson ?? '' };
    }
    return { extractedSummary: parsed.extractedSummary ?? '', ...fieldsObj };
  }

  const ai = getAiClient();
  const response = await withTransientRetry(() =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Extract these requested fields (${fieldsCsv}) from the payload below. Return JSON with an "extracted" object containing key-value pairs.\n\nPayload:\n${JSON.stringify(inputPayload, null, 2)}`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            extractedSummary: { type: Type.STRING },
            fieldsJson: { type: Type.STRING, description: 'JSON string of extracted key/value pairs' },
          },
          required: ['extractedSummary', 'fieldsJson'],
        },
      },
    })
  );
  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    extractedSummary?: string;
    fieldsJson?: string;
  };
  let fieldsObj: Record<string, unknown> = {};
  try {
    fieldsObj = parsed.fieldsJson ? JSON.parse(parsed.fieldsJson) : {};
  } catch {
    fieldsObj = { raw: parsed.fieldsJson ?? '' };
  }
  return {
    extractedSummary: parsed.extractedSummary ?? '',
    ...fieldsObj,
  };
}

