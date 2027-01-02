# MockForge — Free AI CBT Studio

MockForge is a full-featured Computer-Based Test (CBT) mock exam generator and practice studio powered by free-tier AI providers. Design custom exam blueprints, generate syllabus-aligned question papers in parallel across multiple AI providers, take realistic timed mock tests, and review detailed performance analytics.

## Features

- **Custom Blueprint Builder:** Configure exam sections, syllabus topics, difficulty mix (Easy / Medium / Hard), question types (`single_mcq`, `multi_mcq`, `numerical`, comprehension passages), positive/negative marking, and overall or sectional timers.
- **Multi-Provider Parallel AI Generation:** Query multiple configured AI providers concurrently (`gemini`, `groq`, `openrouter`, `nvidia`, `ollama`, `custom`), automatically split large syllabi across providers, deduplicate questions, and top up shortfalls.
- **Optional Answer Verification Pass:** Independently re-solves generated questions in chunks to flag potential answer-key mismatches.
- **Realistic CBT Test Runner:** Full exam interface with question palette, mark-for-review, built-in scientific calculator widget, configurable strict mode, KaTeX math rendering, and Markdown support.
- **Question Browser & Remediation Drills:** Browse saved questions and generate targeted drill tests from weak topics.
- **Analytics Dashboard:** Accuracy, time-per-question efficiency buckets, section/topic/provider breakdowns, and on-demand AI performance analysis cached per attempt.
- **Zero-Database Persistence:** Blueprints, generated tests, attempts, and browser AI settings are stored locally in `localStorage`.

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, React Router v7, KaTeX, `react-markdown`, Lucide icons
- **Backend Proxy:** Node HTTP / Vite middleware / Vercel Serverless Function (`server/aiProxy.mjs`, `api/[...route].mjs`)
- **Tooling:** Vitest, Oxlint

## Supported AI Providers

Configure one or more providers via server `.env` (zero browser setup required) or override them in the **AI Settings** page (`/settings`):

| Provider | Env Variable | Default Model |
| --- | --- | --- |
| **Google Gemini** | `GEMINI_API_KEY` | `gemini-3.5-flash` |
| **Groq Cloud** | `GROQ_API_KEY` | `openai/gpt-oss-120b` |
| **OpenRouter** | `OPENROUTER_API_KEY` | `meta-llama/llama-3.2-3b-instruct` |
| **NVIDIA NIM** | `NVIDIA_API_KEY` | `nvidia/nemotron-3.5-lightning-30b-a3b` |
| **Ollama (Local)** | `OLLAMA_ENABLED=true` | `qwen2.5:7b` |
| **Custom OpenAI-Compatible** | `CUSTOM_AI_BASE_URL` / `CUSTOM_AI_MODEL` | — |

### Proxy access and provider selection

Direct loopback requests can use the API without a token during development. For Vercel, remote access or any reverse proxy, set `MOCKFORGE_ACCESS_TOKEN` to a long random secret in the server environment and use HTTPS. Enter the same token under **AI Settings > Server access token**, then save. API clients must send `Authorization: Bearer <token>` on every API request, including health checks. Only share this token with trusted users who should have access to the server's AI providers and custom endpoint settings.

The default budget is 60 POST requests per minute per running instance, shared across connection tests and completions. Adjust `MOCKFORGE_REQUESTS_PER_MINUTE` for larger papers. Restarts reset the counter. For a quota across serverless instances, configure an additional shared limit at the gateway.

Browser-entered keys and the token are held in memory until reload. Legacy browser keys are removed from saved preferences when the app loads. Re-enter them in AI Settings or configure them on the server. Provider names, URLs and model preferences remain local. Keep credentials out of URLs.

An active browser key or a configured keyless endpoint takes priority. Otherwise the server preference comes first. The client manages provider fallback within the selected set, including subsequent top-ups. Explicit requests and connection tests stay on the requested provider. Only unpinned completions in auto mode can switch providers on the server.

## Generating and recovering a paper

The generation page lists configured providers. **Check connections** sends a test request to each configured provider outside cooldown. It is optional and uses provider quota. A successful check or generation marks the provider verified in this tab for five minutes. Provider verification means the endpoint responded. Answer-key verification is a separate, best-effort second pass.

| Mode | How requests are scheduled |
| --- | --- |
| Smart Auto | Up to two providers at once. Adjust the next batch based on latency, failures and accepted questions. |
| Fast | Up to three providers at once. Start a backup after eight seconds when another provider is idle. |
| Quality | Up to four questions per request, followed by answer-key verification. |
| Economy | One provider at a time, without speculative backups. |
| Manual | Select at least one provider. Scheduling stays within the selection. |

The queue divides work by section, question type and syllabus focus. Use semicolons, newlines or vertical bars to separate topics for larger sections. Failed and incomplete tasks keep their assigned focus and marking rules. The difficulty mix is included in prompts. The model's difficulty labels and topic coverage still need human review.

The dashboard counts accepted questions toward the target. It shows current requests, elapsed times, discarded items, duplicates and per-section progress. Request counts include calls from the browser to the proxy. A provider can make additional model attempts inside one proxy request. The queue respects provider cooldowns and pauses all providers on a shared proxy limit. If no provider is available within 65 seconds, retry later using the saved work.

Completed batches are saved in IndexedDB on this browser, one draft per blueprint. **Pause** cancels in-flight requests. **Stop** ends the run and keeps the draft. Reopen the same generation page to resume missing questions, change providers, save a shorter paper, or discard the draft. Editing the blueprint changes its revision, so resume before editing. Credentials are excluded from checkpoints. Browser-entered keys and access tokens must be re-entered after reload. A shorter paper uses the original timing for retained sections and skips automatic top-ups.

## API Report

Open **API Report** in the main navigation to compare providers or individual models. Rank by accepted questions per minute of request time, success rate, average response time, or questions accepted. The first two highlights require at least three measured calls and one accepted question. Expand a row to see why calls failed. A successful request produced at least one usable question. This measures generation performance, not the factual accuracy of answers.

The report keeps the last 2,000 completed generation requests in IndexedDB on this browser. It stores provider and model names, timestamps, durations, item counts and outcome categories. No prompts, keys, exam titles or error text are recorded in this history. Cancelled calls, verification, connection checks and analysis are excluded. Shared proxy limits appear separately. Older papers contribute to the library totals when their questions have provider attribution. Clearing history leaves papers intact.

**Retrying** means a temporary failure, duplicate-only batch or unusable response. Repeated transient failures stop that worker for the current run. **Cooldown** means the provider or the shared proxy reported a request limit. The scheduler follows the supplied delay, falling back to 60 seconds if there is none.

## Quick Start

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Configure environment variables**

   Copy `.env.example` to `.env` and add at least one API key (or enable local Ollama):

   ```bash
   cp .env.example .env
   ```

   Optional routing control:
   - `AI_PROVIDER=auto` (default) uses configured providers in order with automatic fallback. Set it to `gemini`, `groq`, `openrouter`, `nvidia`, or `ollama` to prefer a specific provider.

3. **Start the development server**

   ```bash
   npm run dev
   ```

   Vite runs the frontend and mounts the `/api/*` AI proxy middleware automatically (`vite.config.ts`).

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Vite dev server with `/api/*` AI proxy middleware |
| `npm run build` | Type-check (`tsc -b`) and build production assets to `dist/` |
| `npm start` | Build-served Node.js production server (`server/index.mjs`, default port `3000`) |
| `npm test` | Run Vitest unit tests (`vitest run`) |
| `npm run lint` | Run Oxlint across the codebase |

## Deployment

### Vercel

The project includes `vercel.json` and `api/[...route].mjs` to serve the Vite SPA and handle `/api/health`, `/api/ai-complete`, and `/api/test-connection` as serverless routes (`maxDuration: 60`).

Set `MOCKFORGE_ACCESS_TOKEN` and add your provider environment variables (e.g., `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `NVIDIA_API_KEY`, `AI_PROVIDER`) in your Vercel project settings.

### Self-Hosted Node.js

```bash
npm run build
npm start
```

Set `PORT` to customize the listening port (defaults to `3000`).

## Project Structure

```text
├── api/
│   └── [...route].mjs        # Vercel serverless catch-all for /api/*
├── server/
│   ├── aiProxy.mjs           # Provider resolution, retries, model fallbacks & API middleware
│   └── index.mjs             # Standalone Node.js production server
├── src/
│   ├── components/           # UI views (BlueprintBuilder, GenerateTestPage, TestRunner, AnalyticsDashboard, etc.)
│   ├── data/                 # Demo tests and exam presets
│   ├── lib/                  # AI client orchestration, prompt/parser engine, analytics & storage
│   ├── types/                # TypeScript domain models
│   └── App.tsx               # App shell and routing
├── .env.example              # Sample AI provider configuration
└── vercel.json               # Vercel build, SPA rewrites & function config
```
