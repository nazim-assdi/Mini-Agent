# Mini Agent

Mini Agent is a self-hosted AI workflow automation workspace with a visual canvas, n8n JSON import/export, command orchestration, human approval gates, execution history, encrypted credentials, and a unified 20-model AI gateway.

## Highlights

- **Visual workflow studio:** searchable node library, command palette (Ctrl/Cmd+K), drag-and-wire canvas, auto-layout, AI workflow generation, node input/output inspection, preflight validation, and n8n JSON import/export.
- **Workflow lifecycle:** structural version history (up to 50 checkpoints), revision comparison, safe restore, execution history, and failed-node debug replay with captured input plus cached successful upstream outputs.
- **Node execution controls:** retry policy, bounded retry delays, stop/continue/error-output policies, always-output-data setting, node notes, and per-node AI model preference.
- **Data shaping nodes:** Filter, Sort, Limit, Aggregate, and Split Out are implemented as actual workflow transformations.
- **HTTP Request node:** configurable method, URL, headers, query parameters, JSON body, timeout, dry-run, bounded response capture, and response-status handling.
- **Unified AI gateway:** connect one OpenRouter API key and choose a live list of 20 popular text models.
- **Ordered model failover:** pass a primary model and backup model IDs in priority order. OpenRouter attempts the next model if a model cannot answer because of provider downtime, rate limits, or other eligible request failures.
- **Workflow-specific model selection:** each AI Agent node can select its own preferred model; the saved global backup list is appended after it.
- **AI command router:** command planning, AI Agent, classifier, extractor, RAG answers, and AI workflow generation use the configured OpenRouter gateway. Existing Gemini paths remain available when no OpenRouter key is configured.
- **Voice commands:** speech-to-text uses OpenRouter Whisper models when configured, with model-level retries. Gemini transcription remains the fallback when OpenRouter is not configured.
- **Live AI playground:** test the saved API key, try prompts through the active route, and inspect the actual model, provider, token count, and returned cost.
- **Safety and control:** encrypted platform credentials, ad-spend guardrails, human-in-the-loop approvals, and basic per-IP AI request throttles.
- **Existing integrations:** Telegram, YouTube, Facebook/Meta, LinkedIn, and WhatsApp features remain in the workspace.

## Requirements

- Node.js 22 or newer
- npm
- An OpenRouter API key for the unified gateway
- A stable VAULT_MASTER_KEY for persistent decryption of saved credentials

## Local setup

1. Clone the repository and install dependencies:

   ~~~bash
   git clone https://github.com/nazim-assdi/Mini-Agent.git
   cd Mini-Agent
   npm install
   ~~~

2. Copy .env.example to .env and set a stable vault key:

   ~~~dotenv
   VAULT_MASTER_KEY=your-stable-64-character-hex-key
   ~~~

   Keep the same value across restarts and deployments. Do not commit .env or share this key.

3. Start the development server:

   ~~~bash
   npm run dev
   ~~~

4. Open the local address printed by the server. Go to **AI Gateway · 20 Models**, paste your OpenRouter key, save it, refresh the model catalogue, choose a primary model and backups, and press **Save order**.

You can alternatively set OPENROUTER_API_KEY in the server environment. The UI's encrypted vault takes precedence over the environment fallback.

## Production checks

Run the same checks used by GitHub Actions:

~~~bash
npm install
npm run lint
npm test
npm run build
npm start
~~~

The CI workflow runs TypeScript validation, unit tests, and a Vite production build on pushes and pull requests to main.

## AI gateway API

| Endpoint | Purpose |
| --- | --- |
| GET /api/ai/status | Key status and saved model priority (secret value is never returned) |
| GET /api/ai/models | Refresh and return the 20-model text catalogue |
| PUT /api/ai/routing | Save the ordered primary and fallback models |
| POST /api/ai/test | Run a small live inference test |
| POST /api/ai/chat | Send a prompt through the ordered fallback list |
| POST /api/transcribe | Transcribe a base64 audio payload |

Chat responses include the actual responding model/provider and usage data when the provider returns it.

## Fallback behavior and billing

The selected route is sent through OpenRouter's models array in priority order. OpenRouter handles provider routing and can move to the next requested model when the current model fails for an eligible reason. The UI displays the actual responding model.

Fallback does **not** create additional credit. If the OpenRouter account or API key has no remaining balance, all models using that same account/key are unable to run until the balance or key limits are resolved. Requests are billed at the rate of the model that actually responds.

Voice transcription uses the OpenRouter speech-to-text endpoint and tries Whisper model IDs in sequence; provider routing is handled by OpenRouter for each selected transcription model.

## Security notes

- Set a stable VAULT_MASTER_KEY **before saving credentials**. Without it, the existing vault encryption uses a process-memory fallback key, and saved credentials may no longer decrypt after a server restart.
- Keep OPENROUTER_API_KEY, VAULT_MASTER_KEY, OAuth tokens, bot tokens, and webhook secrets out of source control and workflow JSON.
- AI inference and speech-to-text are performed server-side; the browser only sends prompts/audio to this app's backend.
- Basic per-IP request throttles protect the AI chat/test and transcription endpoints. They are not a replacement for an authenticated login or a private network. Do not expose an untrusted public deployment without adding access control.
- External actions such as publishing, ads, job submissions, and bulk messaging should remain subject to the app's approval and guardrail settings.

## Scope

Mini Agent is an n8n-inspired workflow automation app with a supported node catalog and n8n JSON compatibility layer. It is not a drop-in n8n server and does not implement every n8n node, community package, credential type, item/binary data semantic, queue mode, worker execution, or all deployment and collaboration features. Imported workflows are mapped to the node types supported by this application; unsupported node types cannot be assumed to execute equivalently.

## License

No license file is currently specified in this repository. Contact the repository owner before redistributing the project.
