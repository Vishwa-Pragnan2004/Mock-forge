# MockForge — Free AI CBT Studio

MockForge is a full-featured Computer-Based Test (CBT) mock exam generator and practice studio powered by free-tier AI providers. Design custom exam blueprints, generate syllabus-aligned question papers in parallel across multiple AI providers, take realistic timed mock tests, and review detailed performance analytics.

## Features

- **Custom Blueprint Builder:** Configure exam sections, syllabus topics, difficulty mix (Easy / Medium / Hard), question types (`single_mcq`, `multi_mcq`, `numerical`, comprehension passages), positive/negative marking, and overall or sectional timers.
- **Multi-Provider Parallel AI Generation:** Query multiple configured AI providers concurrently (`gemini`, `groq`, `openrouter`, `nvidia`, `ollama`, `custom`), automatically split large syllabi across providers, deduplicate questions, and top up shortfalls.
- **Optional Answer Verification Pass:** Independently re-solves generated questions in chunks to flag potential answer-key mismatches.
- **Realistic CBT Test Runner:** Full exam interface with question palette, mark-for-review, built-in scientific calculator widget, configurable strict mode, KaTeX math rendering, and Markdown support.
- **Question Browser & Remediation Drills:** Browse all generated questions (including overage pool) and generate targeted drill tests from weak topics.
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

### Client-side provider overrides (AI Settings)

When you set a provider in AI Settings:

- **With an API key** — The request uses your key only; no server `.env` key or failover is involved.
- **With `useEnvKey` enabled** — The server `.env` key for that provider is used; server-side failover stays enabled.
- **Keyless `ollama` or `custom`** — The override is honored and routed to the local/custom endpoint; it no longer silently falls back to a server-configured provider.

The AI proxy honors the upstream `Retry-After` header for rate-limited responses, aborts in-flight fetches on client disconnect, and preserves structured error codes (e.g. deadline-exceeded is not retried) when reporting failures to the client.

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

Add your provider environment variables (e.g., `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `NVIDIA_API_KEY`, `AI_PROVIDER`) in your Vercel project settings.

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
