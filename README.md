# TestForge — Autonomous AI-Powered End-to-End Web Testing Platform

**TestForge** is an application-agnostic, multi-agent autonomous E2E testing platform. Given a target web application URL (along with optional testing instructions or target-site authentication), TestForge crawls interactive routes, synthesizes grounded functional and UI test plans using Google Gemini, executes isolated browser scenarios in Playwright with bounded transient-timeout retries and locator recovery, detects WAF/bot-protection blocks early, and renders plain-English **Human Summary** reports alongside toggleable **Developer Telemetry**.

---

## Key Features

- **Autonomous Multi-Page Exploration:** Controlled Playwright exploration that discovers routes, interactive controls, headings, and forms with configurable exploration depth, max pages, URL normalization, DOM state hashing, and realistic browser fingerprinting.
- **Grounded AI Test Planning & Objective Validation:** Generates Zod-validated test plans via Google Gemini strictly from observed DOM structures and validates step/assertion completeness before scoring to prevent false-positive passes.
- **Isolated Playwright Execution & Recovery:** Runs each test case in a fresh isolated `BrowserContext`, captures step-level and failure screenshots, retries transient navigation stalls, dynamically resolves semantic locators (`role`, `label`, `testid`, `placeholder`, `text`, semantic container tags, CSS fallbacks), and attempts safe bounded recovery when preconditions or locators drift.
- **WAF / Bot-Protection Detection:** Identifies HTTP `403`/`429` responses, Cloudflare interstitials, and CDN bot-protection challenges cleanly as environment/network blocks with actionable remediation guidance and visual proof.
- **Dual-Mode Reporting & Exports:** Defaults to a jargon-free **Human Summary** (executive verdict banner, page-by-page coverage breakdown, plain-English *Given / When / Then* test narratives, and suppressed cosmetic third-party noise) with a one-click **Show Developer Details** switch (`OFF` by default), plus `.md` (**Export Summary**), `.html`, and `.json` exports.
- **Authentication & Multi-User Isolation:** Built-in user accounts (`/api/auth/signup`, `/login`, `/logout`, `/me`) backed by `scrypt` password hashing, `HttpOnly` HMAC-signed session cookies (`Bearer` header also supported), and per-user `TestRun` scoping in PostgreSQL—plus target-site login support (**Form Login**, **Session Storage JSON**, and custom headers) with automatic credential redaction before persistence.

---

## Monorepo Architecture

TestForge is organized as an npm workspaces TypeScript monorepo:

```text
testforge/
├── apps/
│   ├── frontend/         # React + TypeScript + Vite + Tailwind CSS web UI
│   └── backend/          # Express + TypeScript REST API, SSE event bus, auth & run orchestrator
├── packages/
│   ├── agent/            # LangGraph 7-agent pipeline, Playwright runner, locator resolver & Gemini client
│   └── shared/           # Shared TypeScript types, Zod schemas, SSRF/URL guards & config redaction
├── prisma/
│   └── schema.prisma     # PostgreSQL schema (User, TestRun, DiscoveredPage/Element, TestCase/Step, Reports)
├── storage/              # Local runtime artifacts (screenshots, reports, JSONL logs)
├── .env.example          # Environment configuration template
├── package.json          # Workspace scripts and shared dev dependencies
├── tsconfig.base.json    # Base TypeScript compiler options
└── vitest.config.ts      # Monorepo Vitest test runner configuration
```

### Workspaces

- **`apps/frontend` (`@testforge/frontend`):** Single-page dashboard featuring a centered hero launch experience, authentication screens (`/login`, `/signup`), run monitor over Server-Sent Events (SSE), Human Summary / Developer Details report view, run history, and overview analytics.
- **`apps/backend` (`@testforge/backend`):** Express REST API handling user authentication, request validation, SSRF protection, PostgreSQL persistence via Prisma ORM, live SSE progress streaming, and report/screenshot file serving.
- **`packages/agent` (`@testforge/agent`):** 7-stage LangGraph workflow (`Explorer → Planner & Validator → Executor → Failure Analyzer → Recovery Planner → Recovery Executor → Reporter`), Playwright `BrowserManager`, semantic `DomInspector`, `LocatorResolver`, and retry-hardened `GeminiClient`.
- **`packages/shared` (`@testforge/shared`):** Strongly typed contracts, Zod output schemas, URL normalization & SSRF guards (`urlGuard.ts`), and credential sanitization utilities (`redactConfig.ts`).

---

## Tech Stack

- **Frontend:** React 18, TypeScript, Vite 6, Tailwind CSS 3, React Router 7, Lucide React, Recharts
- **Backend:** Node.js, Express 4, TypeScript, Zod, Helmet, CORS, Express Rate Limit, dotenv
- **AI & Orchestration:** LangGraph (`@langchain/langgraph`), LangChain Core (`@langchain/core`), Google GenAI SDK (`@google/genai`)
- **Browser Automation:** Playwright (Chromium) with accessibility/role-first locator resolution
- **Database & Storage:** PostgreSQL, Prisma ORM 6 (`@prisma/client`), local storage for PNG screenshots, HTML/JSON reports, and JSONL logs
- **Testing & Tooling:** Vitest, Supertest, `tsx`, `concurrently`

---

## Prerequisites & Quick Start

### Prerequisites

- **Node.js** >= 20
- **PostgreSQL** >= 15 (create a database named `testforge`, or update `DATABASE_URL`)
- **Google Gemini API Key**

### 1. Install Dependencies & Playwright Browser

```bash
npm install
npx playwright install chromium
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env` in the repository root and update values as needed:

```bash
cp .env.example .env
```

| Variable | Description | Example / Default |
| :--- | :--- | :--- |
| `DATABASE_URL` | PostgreSQL connection string used by Prisma | `postgresql://postgres:postgres@localhost:5432/testforge?schema=public` |
| `GEMINI_API_KEY` | Server-side Google Gemini API key | `your_gemini_api_key` |
| `GEMINI_MODEL` | Primary Gemini model identifier | `gemini-3.5-flash-lite` |
| `TESTFORGE_FALLBACK_MODEL` | Comma-separated fallback models on transient `503`/`429` | `gemini-3-flash-preview,gemini-3.1-flash-lite-preview` |
| `SESSION_SECRET` | Secret for signing `HttpOnly` user session cookies (`AUTH_SECRET` also supported) | `replace_with_a_long_random_secret` |
| `PORT` | Backend HTTP port | `4000` |
| `CORS_ORIGIN` | Allowed frontend origin | `http://localhost:5173` |
| `NODE_ENV` | Runtime environment (`development`, `production`, `test`) | `development` |
| `STORAGE_DIR` | Directory for screenshots, reports, and logs | `./storage` |
| `PLAYWRIGHT_HEADLESS` | Run Chromium headlessly | `true` |
| `DEFAULT_TIMEOUT_MS` | Default action timeout (ms) | `25000` |
| `TESTFORGE_NAV_TIMEOUT_MS` | Navigation timeout (ms) | `25000` |
| `MAX_EXPLORATION_DEPTH` | Default BFS crawl depth | `2` |
| `MAX_EXPLORATION_PAGES` | Maximum pages to inspect per run | `8` |
| `MAX_RECOVERY_RETRIES` | Bounded recovery retries per failed test | `2` |
| `ALLOW_LOCAL_TEST_TARGETS` | Set `false` in production to block localhost/private-IP SSRF; set `true` only when testing local apps | `false` |

### 3. Initialize the Database

```bash
npm run prisma:generate
npm run prisma:push
```

### 4. Start Development Servers

Run both backend (`http://localhost:4000`) and frontend (`http://localhost:5173`) concurrently:

```bash
npm run dev
```

You can also start them individually with `npm run dev:backend` and `npm run dev:frontend`.

### 5. Build, Typecheck & Test

```bash
# Typecheck all 4 workspaces
npm run typecheck

# Run full automated test suite (shared, backend, agent, frontend)
npm test

# Build shared, agent, backend, and frontend for production
npm run build
```

---

## Usage Guide

1. **Create an Account & Sign In:** Open `http://localhost:5173`, navigate to **Sign Up** (`/signup`) to create a user account, and sign in (`/login`). Your test runs and reports are scoped to your account and persisted across sessions.
2. **Launch a Test Run:** On the home screen (`/`), enter your target web application URL in the hero bar (`https://your-app.com`) and click **Run Tests**.
   - Use **Add instructions** to guide test focus (e.g., validation rules, search flows, critical paths).
   - Use **Settings** to tune browser options, exploration depth, max pages, and max test cases.
3. **Configure Optional Target-Site Authentication:** Click **Target site login** below the hero bar if your target application requires login:
   - **Public (No Auth):** Explore and test publicly accessible pages.
   - **Form Login:** Provide the login URL (optional, defaults to target URL), username, password, and optional field hints; TestForge authenticates once and reuses an isolated in-memory Playwright storage state while keeping credentials redacted in storage and reports.
   - **Session Storage JSON:** Paste or upload a Playwright `storageState` JSON payload (plus optional extra HTTP headers) to start authenticated directly.
4. **Review & Export Reports:** Watch live agent progress on the run page, then inspect the completed run report:
   - The default **Human Summary** view shows the plain-English verdict, pass/completeness bars, page-by-page breakdown, and step-by-step *Given / When / Then* narratives with inline failure/recovery screenshots.
   - Toggle **Show Developer Details** (`ON`) when you need raw Playwright locator strategies, attempted candidates, DOM snapshot snippets, or console/network diagnostics.
   - Download reports anytime using **Export Summary (.md)**, **HTML**, or **JSON**.
