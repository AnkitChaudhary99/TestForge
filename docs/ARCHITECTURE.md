# TestForge Architecture

## 1. LangGraph Multi-Agent State Machine

TestForge orchestrates execution through a strongly typed LangGraph `StateGraph` defined in `packages/agent/src/graph/workflow.ts`:

```text
START
  │
  ▼
websiteExplorer
  │
  ├── (error / cancelled / 0 pages) ──────────────────────────┐
  ▼                                                           │
testPlanner                                                   │
  │                                                           │
  ▼                                                           │
planValidation                                                │
  │                                                           │
  ├── (error / cancelled / 0 valid tests) ────────────────────┤
  ▼                                                           │
testExecutor                                                  │
  │                                                           │
  ├── (no failures) ──────────────────────────────────────────┤
  ▼ (failures detected)                                       │
failureAnalyzer                                               │
  │                                                           │
  ▼                                                           │
recoveryPlanner                                               │
  │                                                           │
  ▼                                                           │
recoveryExecutor                                              │
  │                                                           │
  ▼ (recovered or unrecoverable)                              │
reportGenerator ◄─────────────────────────────────────────────┘
  │
  ▼
END
```

Non-serializable runtime dependencies (`BrowserManager`, `LlmClient`, `AbortSignal`, Prisma persistence hooks, and SSE emitters) are injected via `RunnableConfig.configurable` rather than stored inside the graph state.

## 2. Semantic Element Identification & Dynamic Re-Exploration

The DOM Inspector (`packages/agent/src/browser/domInspector.ts`) extracts an accessibility-first representation of visible interactive controls and builds ranked `LocatorCandidate`s:
1. `role` + `accessibleName` (confidence `0.95`)
2. Associated `<label>` or `aria-label` / `aria-labelledby` (confidence `0.92`)
3. `data-testid` / `data-test` / `data-cy` (confidence `0.90`)
4. `placeholder` (confidence `0.86`)
5. Visible text (confidence `0.78`)
6. Structural CSS selector fallback (confidence `0.55`)

During `testExecutor` and `recoveryExecutor`, state-changing actions (`click`, `submit`, `navigate`, `select_option`, `Enter` key press, or `reExploreAfter: true`) trigger `inspectPage()` on the live Playwright page so newly rendered elements are resolved dynamically without hardcoded selectors.

## 3. Security Boundaries

- **SSRF Protection (`packages/shared/src/security/urlGuard.ts`)**: Validates target URLs and intercepts Playwright network requests via `context.route('**/*', ...)`. Blocks cloud metadata hosts (`169.254.169.254`, `metadata.google.internal`), non-HTTP schemes, embedded URL credentials, and private/loopback ranges (unless `ALLOW_LOCAL_TEST_TARGETS=true` is explicitly set in server environment).
- **Prompt Injection Defense**: Website-derived DOM text, labels, and HTML snippets are sanitized and fenced inside `<UNTRUSTED_PAGE_CONTENT>` blocks with explicit system instructions treating them strictly as untrusted data.
- **No Arbitrary Execution**: The LLM outputs only declarative JSON matching strict Zod schemas (`TestPlanSchema`, `FailureAnalysisOutputSchema`, `RecoveryPlanOutputSchema`), validated before any browser action executes.
