import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_RUN_CONFIG,
  FailureAnalysisOutputSchema,
  RecoveryPlanOutputSchema,
  sanitizeRunConfigForStorage,
  StepAssertionSchema,
  TestPlanSchema,
  type TestCaseDefinition,
} from '@testforge/shared';
import {
  AuthenticationError,
  BrowserManager,
  classifyConsoleErrorDiagnostic,
  classifyNetworkFailureDiagnostic,
  createInitialAgentStatuses,
  detectCloudflareOrQueuePage,
  ensureRecoveryEntryState,
  executeSingleStep,
  extractNetworkErrorCode,
  GeminiClient,
  getDefaultNavigationTimeoutMs,
  inspectPage,
  invokeWithRetry,
  isBlockedAdVignetteHost,
  planValidationNode,
  recoveryPlannerNode,
  resolveTargetLocator,
  runTestForgeWorkflow,
  sanitizeRecoveryAlternativeTarget,
  sanitizeRoleAccessibleName,
  targetsReferToSameControl,
  validateTestCaseCompleteness,
  type LlmClient,
  type StructuredLlmRequest,
} from '../index.js';
import { z } from 'zod';

function makeBaseTestCase(
  overrides: Partial<TestCaseDefinition> = {}
): TestCaseDefinition {
  return {
    testId: 'TC-001',
    name: 'Base test case',
    description: 'Verify base behavior',
    category: 'functional',
    priority: 'High',
    startUrl: 'http://127.0.0.1:4000/',
    preconditions: ['Application is loaded'],
    setupSteps: [],
    steps: [
      {
        stepNumber: 1,
        action: 'navigate',
        url: 'http://127.0.0.1:4000/',
        description: 'Open home page',
        expectedResult: 'Home page loads',
      },
      {
        stepNumber: 2,
        action: 'assert',
        assertion: {
          type: 'text_visible',
          expectedValue: 'Welcome',
        },
        description: 'Welcome text is visible',
        expectedResult: 'Welcome visible',
      },
    ],
    cleanupSteps: [],
    expectedOutcome: 'Home page displays welcome message',
    ...overrides,
  };
}

describe('Phase 4 & 5 Objective Completeness Validation & Element-State Regressions', () => {
  it('flags a form submission test with fill actions and zero submit action as incomplete', () => {
    const tc = makeBaseTestCase({
      testId: 'TC-FORM-01',
      name: 'Submit Contact Us form successfully',
      description: 'Fill all fields and submit the contact form',
      category: 'functional',
      steps: [
        {
          stepNumber: 1,
          action: 'fill',
          input: 'Alice',
          target: { description: 'Name input', label: 'Name' },
          description: 'Fill Name field',
          expectedResult: 'Name entered',
        },
        {
          stepNumber: 2,
          action: 'fill',
          input: 'alice@example.com',
          target: { description: 'Email input', label: 'Email' },
          description: 'Fill Email field',
          expectedResult: 'Email entered',
        },
      ],
      expectedOutcome: 'Form is submitted successfully',
    });

    const res = validateTestCaseCompleteness(tc);
    expect(res.completenessStatus).toBe('incomplete_test_specification');
    expect(res.issues.some((i) => /submit action/i.test(i))).toBe(true);
    expect(res.issues.some((i) => /no assertions/i.test(i))).toBe(true);
  });

  it('allows form_field_verification tests without form submission when enabled/editable states are verified', () => {
    const tc = makeBaseTestCase({
      testId: 'TC-FORM-VERIFY-01',
      name: 'Verify Contact Us form fields are visible, enabled, and editable',
      description: 'Verify input fields without submitting the form',
      testType: 'form_field_verification',
      steps: [
        {
          stepNumber: 1,
          action: 'assert',
          assertion: {
            type: 'element_enabled',
            target: { description: 'Name input', label: 'Name' },
          },
          description: 'Verify Name input is enabled',
          expectedResult: 'Enabled',
        },
        {
          stepNumber: 2,
          action: 'assert',
          assertion: {
            type: 'element_editable',
            target: { description: 'Name input', label: 'Name' },
          },
          description: 'Verify Name input is editable',
          expectedResult: 'Editable',
        },
      ],
      expectedOutcome: 'Form fields are ready for input',
    });

    const res = validateTestCaseCompleteness(tc);
    expect(res.completenessStatus).toBe('complete');
  });

  it('flags a form submission test with submit action but no post-submit success assertion as incomplete', () => {
    const tc = makeBaseTestCase({
      testId: 'TC-FORM-02',
      name: 'Submit Contact Us form',
      description: 'Submit contact form and verify success feedback',
      steps: [
        {
          stepNumber: 1,
          action: 'fill',
          input: 'Alice',
          target: { description: 'Name input', label: 'Name' },
          description: 'Fill Name',
          expectedResult: 'Name filled',
        },
        {
          stepNumber: 2,
          action: 'click',
          target: {
            description: 'Submit button',
            role: 'button',
            accessibleName: 'Submit',
          },
          description: 'Click Submit button',
          expectedResult: 'Form submits',
        },
      ],
      expectedOutcome: 'Confirmation message displayed',
    });

    const res = validateTestCaseCompleteness(tc);
    expect(res.completenessStatus).toBe('incomplete_test_specification');
    expect(res.issues.length).toBeGreaterThan(0);
  });

  it('rejects/flags a search test whose only assertion is a generic chrome label like Category', () => {
    const tc = makeBaseTestCase({
      testId: 'TC-SEARCH-01',
      name: 'Search products for T-Shirt',
      description: 'Search catalog for T-Shirt and verify search results',
      steps: [
        {
          stepNumber: 1,
          action: 'fill',
          input: 'T-Shirt',
          target: {
            description: 'Search Product input',
            placeholder: 'Search Product',
          },
          description: 'Enter search query T-Shirt',
          expectedResult: 'Search query entered',
        },
        {
          stepNumber: 2,
          action: 'click',
          target: {
            description: 'Search submit button',
            cssFallback: '#submit_search',
          },
          description: 'Click search button',
          expectedResult: 'Search executes',
        },
        {
          stepNumber: 3,
          action: 'assert',
          assertion: {
            type: 'text_visible',
            expectedValue: 'Category',
          },
          description: 'Verify Category heading is visible',
          expectedResult: 'Category heading is visible',
        },
      ],
      expectedOutcome: 'Search results matching T-Shirt are shown',
    });

    const res = validateTestCaseCompleteness(tc);
    expect(res.completenessStatus).toBe('weak_assertion');
    expect(res.issues.some((i) => /generic/i.test(i))).toBe(true);
  });

  it('allows live-filter search tests with visibility assertions without submit/Enter, while flagging assertion-less search fills', () => {
    const tcFillOnly = makeBaseTestCase({
      testId: 'TC-SEARCH-NOTRIGGER',
      name: 'Search catalog for Jackets',
      description: 'Verify product search workflow',
      testType: 'search',
      steps: [
        {
          stepNumber: 1,
          action: 'fill',
          input: 'Jackets',
          target: { description: 'Search input', placeholder: 'Search' },
          description: 'Type search query Jackets',
          expectedResult: 'Query entered',
        },
      ],
      expectedOutcome: 'Jackets shown',
    });

    const fillOnlyRes = validateTestCaseCompleteness(tcFillOnly);
    expect(fillOnlyRes.completenessStatus).toBe('incomplete_test_specification');
    expect(fillOnlyRes.issues.some((i) => /without triggering/i.test(i))).toBe(true);

    const tcLiveFilter = makeBaseTestCase({
      testId: 'TC-SEARCH-LIVEFILTER',
      name: 'Filter list live for Alpha',
      description: 'Verify searchbox live-filters items on input without pressing Enter',
      testType: 'search',
      steps: [
        {
          stepNumber: 1,
          action: 'fill',
          input: 'Alpha',
          target: {
            description: 'Filter searchbox',
            role: 'searchbox',
            placeholder: 'Filter items',
          },
          description: 'Type Alpha into live filter input',
          expectedResult: 'Results filter immediately',
        },
        {
          stepNumber: 2,
          action: 'assert',
          assertion: { type: 'text_visible', expectedValue: 'Alpha' },
          description: 'Verify Alpha remains visible',
          expectedResult: 'Alpha visible',
        },
        {
          stepNumber: 3,
          action: 'assert',
          assertion: { type: 'text_not_visible', expectedValue: 'Beta' },
          description: 'Verify Beta is hidden by filter',
          expectedResult: 'Beta filtered out',
        },
      ],
      expectedOutcome: 'Matching Alpha row shown and Beta row hidden',
    });

    const liveRes = validateTestCaseCompleteness(tcLiveFilter);
    expect(liveRes.completenessStatus).toBe('complete');
    expect(liveRes.issues).toHaveLength(0);
  });

  it('accepts a search test with query-specific result assertions', () => {
    const tc = makeBaseTestCase({
      testId: 'TC-SEARCH-02',
      name: 'Search products for T-Shirt',
      description: 'Search catalog for T-Shirt and verify matching results',
      steps: [
        {
          stepNumber: 1,
          action: 'fill',
          input: 'T-Shirt',
          target: {
            description: 'Search Product input',
            placeholder: 'Search Product',
          },
          description: 'Enter search query T-Shirt',
          expectedResult: 'Search query entered',
        },
        {
          stepNumber: 2,
          action: 'click',
          target: {
            description: 'Search submit button',
            cssFallback: '#submit_search',
          },
          description: 'Click search button',
          expectedResult: 'Search executes',
        },
        {
          stepNumber: 3,
          action: 'assert',
          assertion: {
            type: 'text_visible',
            expectedValue: 'T-Shirt',
          },
          description: 'Verify T-Shirt appears in search results',
          expectedResult: 'T-Shirt displayed',
        },
        {
          stepNumber: 4,
          action: 'assert',
          assertion: {
            type: 'url_matches',
            expectedValue: 'search=T-Shirt',
          },
          description: 'Verify URL includes search parameter',
          expectedResult: 'URL contains search query',
        },
      ],
      expectedOutcome: 'Search results matching T-Shirt are shown',
    });

    const res = validateTestCaseCompleteness(tc);
    expect(res.completenessStatus).toBe('complete');
    expect(res.issues).toHaveLength(0);
  });

  it('flags tests claiming enabled/editable checks when only visibility is asserted', () => {
    const tc = makeBaseTestCase({
      testId: 'TC-STATE-01',
      name: 'Verify login button is visible and enabled',
      description: 'Confirm login button is visible and enabled',
      steps: [
        {
          stepNumber: 1,
          action: 'assert',
          assertion: {
            type: 'element_visible',
            target: {
              description: 'Login button',
              role: 'button',
              accessibleName: 'Login',
            },
          },
          description: 'Check Login button visibility only',
          expectedResult: 'Login button visible',
        },
      ],
      expectedOutcome: 'Login button is visible and enabled',
    });

    const res = validateTestCaseCompleteness(tc);
    expect(res.completenessStatus).toBe('incomplete_test_specification');
    expect(res.issues.some((i) => /element_enabled/i.test(i))).toBe(true);
  });

  it('detects Cloudflare queue-full, HTTP 403/503 challenge markers, and OS network error codes accurately', () => {
    expect(
      detectCloudflareOrQueuePage(
        503,
        'Just a moment...',
        'Cloudflare Waiting Room queue is full. Please try again shortly.'
      )
    ).toBe(true);
    expect(
      detectCloudflareOrQueuePage(
        403,
        'Attention Required! | Cloudflare',
        'Please enable cookies. Cloudflare Ray ID: cf-ray-98765'
      )
    ).toBe(true);
    expect(
      detectCloudflareOrQueuePage(
        200,
        'Catalog Home',
        'Featured Items Category Women Men'
      )
    ).toBe(false);
    expect(extractNetworkErrorCode('net::ERR_CONNECTION_RESET at https://example.com')).toBe(
      'ERR_CONNECTION_RESET'
    );
    expect(extractNetworkErrorCode('net::ERR_NAME_NOT_RESOLVED')).toBe(
      'ERR_NAME_NOT_RESOLVED'
    );
  });
});

describe('Phase 4 & 5 Live Browser Regressions (Element States, URL Deduplication, 503/Timeouts, Mixed Content, Reporting)', () => {
  let server: http.Server;
  let baseUrl: string;
  let storageDir: string;
  let transient503Count = 0;

  beforeAll(async () => {
    storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'testforge-p45-'));

    server = http.createServer((req, res) => {
      const urlObj = new URL(req.url ?? '/', 'http://127.0.0.1');
      const pathname = urlObj.pathname;

      if (pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html>
        <html>
          <head><title>App Home</title></head>
          <body>
            <h1>Catalog Home</h1>
            <nav>
              <a href="/?utm_source=chatgpt.com">Tracked Home</a>
              <a href="/products?search=shirt">Search Shirt</a>
              <a href="/products?search=dress">Search Dress</a>
              <a href="/abtest">A/B Testing</a>
            </nav>
            <div style="margin-top:12px;">
              <input id="editable-field" aria-label="Editable Name" value="Initial" />
              <input id="readonly-field" aria-label="Readonly Code" value="ABC-123" readonly />
              <button id="enabled-btn" type="button">Active Action</button>
              <button id="disabled-btn" type="button" disabled>Disabled Action</button>
              <div id="hidden-banner" style="display:none;">Hidden Details</div>
              <input id="agree-cb" type="checkbox" aria-label="Accept Terms" />
            </div>
            <form id="contact-form">
              <input id="msg-input" aria-label="Message" />
              <input id="attach-input" type="file" aria-label="Attachment" />
              <button type="submit">Send</button>
            </form>
            <div id="form-result"></div>
            <script>
              document.getElementById('contact-form').addEventListener('submit', (e) => {
                e.preventDefault();
                if (confirm('Confirm contact submission?')) {
                  document.getElementById('form-result').textContent = 'Form submitted successfully';
                }
              });
            </script>
          </body>
        </html>`);
        return;
      }

      if (pathname === '/abtest') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html>
        <html>
          <head><title>A/B Testing</title></head>
          <body>
            <h2>A/B Test Variation 1</h2>
            <p>Variation content active</p>
          </body>
        </html>`);
        return;
      }

      if (pathname === '/form_validation') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html>
        <html>
          <head><title>Form Validation</title></head>
          <body>
            <h1>Form Validation Demo</h1>
            <p>Reserved note: do not use the usernames tomsmith or admin when registering.</p>
            <form>
              <label for="username">Username (lowercase letters and digits, 3 to 20)</label>
              <input id="username" type="text" name="username" />
            </form>
          </body>
        </html>`);
        return;
      }

      if (pathname === '/products') {
        const search = urlObj.searchParams.get('search') ?? '';
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html>
        <html>
          <head><title>Products - ${search}</title></head>
          <body>
            <h1>Results for ${search}</h1>
            <p>${search === 'dress' ? 'Floral Dress' : 'Cotton Shirt'}</p>
          </body>
        </html>`);
        return;
      }

      if (pathname === '/mixed-content-page') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html>
        <html>
          <head><title>Mixed Content Demo</title></head>
          <body>
            <h1>Ready Content</h1>
            <p id="status">Loaded fine</p>
            <script>
              console.error("Mixed Content: The page at 'https://example.com/' was loaded over HTTPS, but requested an insecure stylesheet 'http://fonts.googleapis.com/css?family=Roboto'.");
            </script>
          </body>
        </html>`);
        return;
      }

      if (pathname === '/unavailable-503') {
        res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html>
        <html>
          <head><title>503 Service Temporarily Unavailable</title></head>
          <body>
            <h1>Cloudflare Queue Full</h1>
            <p>Sorry, the queue is currently full. Error 503 - Too many requests.</p>
          </body>
        </html>`);
        return;
      }

      if (pathname === '/transient-503') {
        transient503Count += 1;
        if (transient503Count === 1) {
          res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(
            `<html><head><title>503</title></head><body><h1>503 Temporary Busy</h1></body></html>`
          );
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          `<html><head><title>Recovered Page</title></head><body><h1>Welcome Back</h1></body></html>`
        );
        return;
      }

      if (pathname === '/fingerprint') {
        const acceptLang = req.headers['accept-language'] || '';
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html>
        <html>
          <head><title>Fingerprint Probe</title></head>
          <body>
            <div id="accept-lang">${acceptLang}</div>
            <div id="webdriver-type"></div>
            <div id="ua"></div>
            <script>
              document.getElementById('webdriver-type').textContent = String(typeof navigator.webdriver);
              document.getElementById('ua').textContent = navigator.userAgent;
            </script>
          </body>
        </html>`);
        return;
      }

      if (pathname === '/waf-block') {
        res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html>
        <html>
          <head><title>Access Denied</title></head>
          <body>
            <h1>Access Denied</h1>
            <p>You don't have permission to access this server. Reference #18.abc123</p>
          </body>
        </html>`);
        return;
      }

      if (pathname === '/slow-timeout') {
        // Delay longer than timeoutMs + retry + screenshot so Playwright navigation times out cleanly
        const timer = setTimeout(() => {
          if (!res.writableEnded) {
            res.writeHead(504);
            res.end('Gateway Timeout');
          }
        }, 12000);
        timer.unref?.();
        return;
      }

      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(storageDir, { recursive: true, force: true }).catch(() => undefined);
  });

  it('verifies independent Playwright element-state assertions (visible vs enabled, editable vs readonly, hidden, unchecked)', async () => {
    const bm = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 8000,
      targetOrigin: baseUrl,
      allowLocalTargets: true,
      storageDir,
    });
    const { context, page, telemetry } = await bm.createIsolatedContext();

    try {
      await bm.navigateWithDiagnostics(page, `${baseUrl}/`, { timeoutMs: 8000 });
      const ctx = {
        page,
        browserManager: bm,
        telemetry,
        elements: [],
        targetOrigin: baseUrl,
        allowLocalTargets: true,
        timeoutMs: 4000,
      };

      const visOnDisabled = await executeSingleStep(
        {
          stepNumber: 1,
          action: 'assert',
          assertion: {
            type: 'element_visible',
            target: {
              description: 'Disabled button',
              role: 'button',
              accessibleName: 'Disabled Action',
            },
          },
          description: 'Verify disabled button visibility',
          expectedResult: 'Visible',
        },
        ctx
      );
      expect(visOnDisabled.result.status).toBe('passed');

      const disabledCheck = await executeSingleStep(
        {
          stepNumber: 2,
          action: 'assert',
          assertion: {
            type: 'element_disabled',
            target: {
              description: 'Disabled button',
              role: 'button',
              accessibleName: 'Disabled Action',
            },
          },
          description: 'Verify disabled button is disabled',
          expectedResult: 'Disabled',
        },
        ctx
      );
      expect(disabledCheck.result.status).toBe('passed');

      const enabledOnDisabled = await executeSingleStep(
        {
          stepNumber: 3,
          action: 'assert',
          assertion: {
            type: 'element_enabled',
            target: {
              description: 'Disabled button',
              role: 'button',
              accessibleName: 'Disabled Action',
            },
          },
          description: 'Verify visible does NOT pass element_enabled',
          expectedResult: 'Fails',
        },
        ctx
      );
      expect(enabledOnDisabled.result.status).toBe('failed');

      const interactableOnDisabled = await executeSingleStep(
        {
          stepNumber: 4,
          action: 'assert',
          assertion: {
            type: 'element_interactable',
            target: {
              description: 'Disabled button',
              role: 'button',
              accessibleName: 'Disabled Action',
            },
          },
          description: 'Check interactable state on disabled button',
          expectedResult: 'Fails',
        },
        ctx
      );
      expect(interactableOnDisabled.result.status).toBe('failed');

      const interactableOnEnabled = await executeSingleStep(
        {
          stepNumber: 5,
          action: 'assert',
          assertion: {
            type: 'element_interactable',
            target: {
              description: 'Active button',
              role: 'button',
              accessibleName: 'Active Action',
            },
          },
          description: 'Check interactable on enabled button',
          expectedResult: 'Interactable',
        },
        ctx
      );
      expect(interactableOnEnabled.result.status).toBe('passed');

      const editablePass = await executeSingleStep(
        {
          stepNumber: 6,
          action: 'assert',
          assertion: {
            type: 'element_editable',
            target: {
              description: 'Editable Name input',
              label: 'Editable Name',
            },
          },
          description: 'Check editable field',
          expectedResult: 'Editable',
        },
        ctx
      );
      expect(editablePass.result.status).toBe('passed');

      const readonlyPass = await executeSingleStep(
        {
          stepNumber: 7,
          action: 'assert',
          assertion: {
            type: 'element_readonly',
            target: {
              description: 'Readonly Code input',
              label: 'Readonly Code',
            },
          },
          description: 'Check readonly field',
          expectedResult: 'Readonly',
        },
        ctx
      );
      expect(readonlyPass.result.status).toBe('passed');

      const hiddenPass = await executeSingleStep(
        {
          stepNumber: 8,
          action: 'assert',
          assertion: {
            type: 'element_hidden',
            target: {
              description: 'Hidden banner',
              cssFallback: '#hidden-banner',
            },
          },
          description: 'Check hidden banner',
          expectedResult: 'Hidden',
        },
        ctx
      );
      expect(hiddenPass.result.status).toBe('passed');

      const uncheckedPass = await executeSingleStep(
        {
          stepNumber: 9,
          action: 'assert',
          assertion: {
            type: 'checkbox_unchecked',
            target: {
              description: 'Accept Terms checkbox',
              label: 'Accept Terms',
            },
          },
          description: 'Check checkbox is initially unchecked',
          expectedResult: 'Unchecked',
        },
        ctx
      );
      expect(uncheckedPass.result.status).toBe('passed');
    } finally {
      await context.close();
      await bm.close();
    }
  }, 30000);

  it('deduplicates tracking-only URLs during exploration while preserving functional query params', async () => {
    const bm = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 8000,
      targetOrigin: baseUrl,
      allowLocalTargets: true,
      storageDir,
    });

    const mockLlm: LlmClient = {
      async generateStructured<T>(req: StructuredLlmRequest<T>): Promise<T> {
        const schemaObj = req.schema as unknown;
        if (schemaObj === TestPlanSchema) {
          return req.schema.parse({
            applicationSummary: 'Catalog app',
            inferredDomain: 'E-commerce',
            coverageNotes: 'Covers navigation',
            testCases: [
              // 2. Incomplete fill-only form test (must be flagged incomplete and NOT counted as pass)
              makeBaseTestCase({
                testId: 'TC-NAV-01',
                name: 'Verify home heading',
                startUrl: `${baseUrl}/`,
                steps: [
                  {
                    stepNumber: 1,
                    action: 'assert',
                    assertion: {
                      type: 'text_visible',
                      expectedValue: 'Catalog Home',
                    },
                    description: 'Catalog Home visible',
                    expectedResult: 'Catalog Home visible',
                  },
                ],
              }),
            ],
          }) as T;
        }
        throw new Error('Unexpected schema call');
      },
    };

    const result = await runTestForgeWorkflow(
      {
        runId: 'run-dedup-test',
        config: {
          ...DEFAULT_RUN_CONFIG,
          targetUrl: `${baseUrl}/`,
          explorationDepth: 2,
          maxPages: 5,
          maxTestCases: 1,
          enableRecovery: false,
          timeoutMs: 8000,
        },
        allowLocalTargets: true,
      },
      {
        browserManager: bm,
        llmClient: mockLlm,
        storageDir,
      }
    );

    const urls = result.discoveredPages.map((p) => p.url);
    const homeCount = urls.filter(
      (u) => u === `${baseUrl}/` || u.includes('utm_source')
    ).length;
    expect(homeCount).toBe(1);
    expect(urls.some((u) => u === `${baseUrl}/products?search=shirt`)).toBe(
      true
    );
    expect(urls.some((u) => u === `${baseUrl}/products?search=dress`)).toBe(
      true
    );
  }, 45000);

  it('preserves initial transient failure diagnostics during bounded retry while recording mixed-content diagnostics without failing passing tests', async () => {
    const bm = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 8000,
      targetOrigin: baseUrl,
      allowLocalTargets: true,
      storageDir,
    });
    const { context, page, telemetry } = await bm.createIsolatedContext();

    try {
      transient503Count = 0;
      const diag = await bm.navigateWithDiagnostics(
        page,
        `${baseUrl}/transient-503`,
        { timeoutMs: 8000, maxTransientRetries: 1 }
      );
      expect(diag.failureMessage).toBeUndefined();
      expect(diag.retried).toBe(true);
      expect(diag.statusCode).toBe(200);
      expect(diag.initialFailureMessage).toContain('503');

      await bm.navigateWithDiagnostics(page, `${baseUrl}/mixed-content-page`, {
        timeoutMs: 8000,
      });
      await page.waitForTimeout(100);
      expect(
        telemetry.diagnostics.some(
          (d) =>
            d.category === 'mixed_content' && d.isCosmeticThirdParty === true
        )
      ).toBe(true);
    } finally {
      await context.close();
      await bm.close();
    }
  }, 30000);

  it('handles HTTP 503 Cloudflare queue, navigation timeout, incomplete form test, mixed-content test, screenshots, and honest report metrics', async () => {
    const bm = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 1800,
      targetOrigin: baseUrl,
      allowLocalTargets: true,
      storageDir,
    });

    const mockLlm: LlmClient = {
      async generateStructured<T>(req: StructuredLlmRequest<T>): Promise<T> {
        const schemaObj = req.schema as unknown;
        if (schemaObj === TestPlanSchema) {
          return req.schema.parse({
            applicationSummary: 'Multi-scenario regression app',
            inferredDomain: 'Web App',
            coverageNotes: 'Covers mixed content, incomplete form, 503, and timeout',
            testCases: [
              // 1. Passing test on mixed-content page (should PASS despite mixed-content console error)
              // 2. Incomplete fill-only form test (must be flagged incomplete and NOT counted as pass)
              makeBaseTestCase({
                testId: 'TC-MIXED-PASS',
                name: 'Verify page loads despite mixed-content warning',
                startUrl: `${baseUrl}/mixed-content-page`,
                steps: [
                  {
                    stepNumber: 1,
                    action: 'assert',
                    assertion: {
                      type: 'text_visible',
                      expectedValue: 'Ready Content',
                    },
                    description: 'Ready Content heading visible',
                    expectedResult: 'Ready Content visible',
                  },
                ],
              }),
              // 1b. Complete form submission with file input + confirm() dialog handled cleanly
              makeBaseTestCase({
                testId: 'TC-FORM-DIALOG-PASS',
                name: 'Submit Contact form with attachment and confirmation dialog',
                testType: 'form_submission',
                startUrl: `${baseUrl}/`,
                steps: [
                  {
                    stepNumber: 1,
                    action: 'fill',
                    input: 'Hello support team',
                    target: { description: 'Message input', label: 'Message' },
                    description: 'Fill message input',
                    expectedResult: 'Message filled',
                  },
                  {
                    stepNumber: 2,
                    action: 'fill',
                    input: 'evidence.txt',
                    target: { description: 'Attachment input', label: 'Attachment' },
                    description: 'Attach synthetic file',
                    expectedResult: 'File attached',
                  },
                  {
                    stepNumber: 3,
                    action: 'click',
                    target: {
                      description: 'Send button',
                      role: 'button',
                      accessibleName: 'Send',
                    },
                    description: 'Submit form',
                    expectedResult: 'Dialog accepted and form submitted',
                  },
                  {
                    stepNumber: 4,
                    action: 'assert',
                    assertion: {
                      type: 'text_visible',
                      expectedValue: 'Form submitted successfully',
                    },
                    description: 'Verify confirmation text after dialog acceptance',
                    expectedResult: 'Form submitted successfully displayed',
                  },
                ],
                expectedOutcome: 'Form submits cleanly after confirm dialog',
              }),
              // 2. Incomplete fill-only form test (must be flagged incomplete and NOT counted as pass)
              makeBaseTestCase({
                testId: 'TC-INCOMPLETE-FORM',
                name: 'Submit Contact Us form successfully',
                description: 'Fill message field and submit form',
                startUrl: `${baseUrl}/`,
                steps: [
                  {
                    stepNumber: 1,
                    action: 'fill',
                    input: 'Hello world',
                    target: { description: 'Message input', label: 'Message' },
                    description: 'Fill message field only',
                    expectedResult: 'Message entered',
                  },
                ],
                expectedOutcome: 'Form submitted successfully',
              }),
              // 3. HTTP 503 Cloudflare queue endpoint (environment_or_network_failure + noTestInteractionExecuted + screenshot)
              // 2. Incomplete fill-only form test (must be flagged incomplete and NOT counted as pass)
              makeBaseTestCase({
                testId: 'TC-503-CF',
                name: 'Load unavailable Cloudflare queue page',
                startUrl: `${baseUrl}/unavailable-503`,
                steps: [
                  {
                    stepNumber: 1,
                    action: 'assert',
                    assertion: {
                      type: 'text_visible',
                      expectedValue: 'Welcome',
                    },
                    description: 'Check welcome text',
                    expectedResult: 'Welcome visible',
                  },
                ],
              }),
              // 4. Navigation timeout endpoint (navigation_timeout + noTestInteractionExecuted + screenshot)
              // 2. Incomplete fill-only form test (must be flagged incomplete and NOT counted as pass)
              makeBaseTestCase({
                testId: 'TC-NAV-TIMEOUT',
                name: 'Load hanging endpoint',
                startUrl: `${baseUrl}/slow-timeout`,
                steps: [
                  {
                    stepNumber: 1,
                    action: 'assert',
                    assertion: {
                      type: 'text_visible',
                      expectedValue: 'Never',
                    },
                    description: 'Check body',
                    expectedResult: 'Never visible',
                  },
                ],
              }),
            ],
          }) as T;
        }
        if (schemaObj === FailureAnalysisOutputSchema) {
          throw new Error(
            'LLM Analyzer must NOT be called when deterministic environment/network rules match!'
          );
        }
        if (schemaObj === RecoveryPlanOutputSchema) {
          throw new Error(
            'LLM Recovery Planner must NOT be called for unrecoverable environment/network outages!'
          );
        }
        throw new Error('Unexpected schema call');
      },
    };

    const result = await runTestForgeWorkflow(
      {
        runId: 'run-p45-regressions',
        config: {
          ...DEFAULT_RUN_CONFIG,
          targetUrl: `${baseUrl}/`,
          explorationDepth: 1,
          maxPages: 1,
          maxTestCases: 5,
          enableRecovery: true,
          timeoutMs: 1800,
        },
        allowLocalTargets: true,
      },
      {
        browserManager: bm,
        llmClient: mockLlm,
        storageDir,
      }
    );

    const mixedPass = result.executionResults.find(
      (r) => r.testId === 'TC-MIXED-PASS'
    );
    const dialogFormPass = result.executionResults.find(
      (r) => r.testId === 'TC-FORM-DIALOG-PASS'
    );
    const incompleteForm = result.executionResults.find(
      (r) => r.testId === 'TC-INCOMPLETE-FORM'
    );
    const cf503 = result.executionResults.find((r) => r.testId === 'TC-503-CF');
    const navTimeout = result.executionResults.find(
      (r) => r.testId === 'TC-NAV-TIMEOUT'
    );

    // Mixed content test passed despite cosmetic console error, and kept diagnostic record
    expect(mixedPass?.finalStatus).toBe('passed');
    expect(
      mixedPass?.diagnostics?.some((d) => d.category === 'mixed_content')
    ).toBe(true);

    // File upload + confirm() dialog form test completed cleanly without hanging
    expect(dialogFormPass?.finalStatus).toBe('passed');
    expect(dialogFormPass?.dialogsHandled?.[0]).toContain('Confirm contact submission');

    // Incomplete fill-only form test was blocked from passing
    expect(incompleteForm?.completenessStatus).toBe('incomplete_test_specification');
    expect(incompleteForm?.finalStatus).toBe('incomplete');

    // HTTP 503 / Cloudflare queue failure classified deterministically as environment_network_failure before LLM
    expect(cf503?.finalStatus).toBe('failed');
    expect(cf503?.completenessStatus).toBe('not_evaluated');
    expect(cf503?.environmentBlocked).toBe(true);
    expect(cf503?.noTestInteractionExecuted).toBe(true);
    expect(cf503?.navigationDiagnostics?.httpStatus).toBe(503);
    expect(cf503?.navigationDiagnostics?.providerBlockDetected).toBe(true);
    expect(cf503?.screenshotPaths.length).toBeGreaterThan(0);

    const cfAnalysis = result.failureAnalyses.find(
      (f) => f.testId === 'TC-503-CF'
    );
    expect(cfAnalysis?.category).toBe('environment_network_failure');
    expect(cfAnalysis?.httpStatus).toBe(503);
    expect(cfAnalysis?.providerBlockDetected).toBe(true);
    expect(cfAnalysis?.timeoutPhase).toBe('none');

    // Navigation timeout failure classified deterministically with timeoutPhase='navigation'
    expect(navTimeout?.finalStatus).toBe('failed');
    expect(navTimeout?.environmentBlocked).toBe(true);
    expect(navTimeout?.noTestInteractionExecuted).toBe(true);
    expect(navTimeout?.navigationDiagnostics?.timeoutPhase).toBe('navigation');

    const navTimeoutAnalysis = result.failureAnalyses.find(
      (f) => f.testId === 'TC-NAV-TIMEOUT'
    );
    expect(navTimeoutAnalysis?.category).toBe('environment_network_failure');
    expect(navTimeoutAnalysis?.timeoutPhase).toBe('navigation');

    // Recovery Planner skipped upstream outages without calling LLM recovery
    const cfPlan = result.recoveryPlans.find((p) => p.testId === 'TC-503-CF');
    expect(cfPlan?.shouldAttempt).toBe(false);
    expect(cfPlan?.strategy).toBe('not_recoverable');
    expect(result.agentStatuses.recovery_executor?.status).toBe('skipped');
    expect(result.recoveryAttempts).toHaveLength(0);

    // Screenshots accurately bound to failing tests
    const cfShots = result.screenshots.filter((s) => s.testId === 'TC-503-CF');
    expect(cfShots.length).toBeGreaterThan(0);
    expect(cfShots[0]?.stepNumber).toBe(1);

    // Summary metrics must not inflate pass rate using incomplete tests (2/5 = 40%)
    const summary = result.reportData?.summary;
    expect(summary?.generatedTestCases).toBe(5);
    expect(summary?.finalPassesAfterRecovery).toBe(2);
    expect(summary?.incompleteTests).toBe(1);
    expect(summary?.environmentBlockedTests).toBe(2);
    expect(summary?.passRatePercent).toBe(40);
    expect(summary?.completenessRatePercent).toBe(80);
    expect(summary?.passRateFormula).toContain('incompleteTests');
  }, 60000);

  it('planValidationNode validates and annotates completenessStatus on every generated test case', async () => {
    const bm = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 4000,
      targetOrigin: baseUrl,
      allowLocalTargets: true,
      storageDir,
    });

    const tcComplete = makeBaseTestCase({
      testId: 'TC-PLAN-OK',
      startUrl: `${baseUrl}/`,
      steps: [
        {
          stepNumber: 1,
          action: 'assert',
          assertion: {
            type: 'text_visible',
            expectedValue: 'Catalog Home',
          },
          description: 'Verify catalog heading',
          expectedResult: 'Heading visible',
        },
      ],
    });
    const tcIncomplete = makeBaseTestCase({
      testId: 'TC-PLAN-BAD',
      name: 'Submit Contact form',
      startUrl: `${baseUrl}/`,
      steps: [
        {
          stepNumber: 1,
          action: 'fill',
          input: 'abc',
          target: { description: 'Name', label: 'Name' },
          description: 'Fill name only',
          expectedResult: 'Entered',
        },
      ],
    });

    const out = await planValidationNode(
      {
        runId: 'plan-val-1',
        startedAt: new Date().toISOString(),
        config: {
          ...DEFAULT_RUN_CONFIG,
          targetUrl: `${baseUrl}/`,
        },
        targetOrigin: baseUrl,
        allowLocalTargets: true,
        discoveredPages: [],
        visitedUrls: [],
        testPlan: {
          applicationSummary: 'Demo application summary for completeness validation',
          inferredDomain: 'Demo Domain',
          coverageNotes: 'Demo coverage notes for validation test',
          testCases: [tcComplete, tcIncomplete],
        },
        planValidationErrors: [],
        validatedTestCases: [],
        executionResults: [],
        failureAnalyses: [],
        recoveryPlans: [],
        recoveryAttempts: [],
        screenshots: [],
        logs: [],
        agentStatuses: createInitialAgentStatuses(),
        reportData: null,
        reportFiles: null,
        error: null,
        cancelled: false,
      },
      {
        configurable: {
          browserManager: bm,
          llmClient: {
            generateStructured: async () => {
              throw new Error('unused');
            },
          },
          storageDir,
        },
      }
    );

    expect(out.validatedTestCases?.[0]?.completenessStatus).toBe('complete');
    expect(out.validatedTestCases?.[1]?.completenessStatus).toBe(
      'incomplete_test_specification'
    );
  });

  it('requires target on input_value assertions in schema and falls back to prior fill step at runtime', async () => {
    const missingTargetSchema = StepAssertionSchema.safeParse({
      type: 'input_value',
      expectedValue: 'T-Shirt',
    });
    expect(missingTargetSchema.success).toBe(false);

    const withTargetSchema = StepAssertionSchema.safeParse({
      type: 'input_value',
      target: { description: 'Search input', label: 'Editable Name' },
      expectedValue: 'T-Shirt',
    });
    expect(withTargetSchema.success).toBe(true);

    const bm = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 8000,
      targetOrigin: baseUrl,
      allowLocalTargets: true,
      storageDir,
    });
    const { context, page, telemetry } = await bm.createIsolatedContext();
    try {
      await bm.navigateWithDiagnostics(page, `${baseUrl}/`, { timeoutMs: 8000 });
      const fillTarget = {
        description: 'Editable Name input',
        label: 'Editable Name',
      };
      const lastFillTargets = [
        { target: fillTarget, targetSummary: 'Editable Name input' },
      ];
      const ctx = {
        page,
        browserManager: bm,
        telemetry,
        elements: [],
        targetOrigin: baseUrl,
        allowLocalTargets: true,
        timeoutMs: 4000,
        lastFillTargets,
      };

      const fillRes = await executeSingleStep(
        {
          stepNumber: 1,
          action: 'fill',
          input: 'T-Shirt',
          target: fillTarget,
          description: 'Fill Editable Name input',
          expectedResult: 'Filled',
        },
        ctx
      );
      expect(fillRes.result.status).toBe('passed');

      // Omitted assertion.target inherits prior matching fill step target instead of throwing
      const assertRes = await executeSingleStep(
        {
          stepNumber: 2,
          action: 'assert',
          assertion: {
            type: 'input_value',
            expectedValue: 'T-Shirt',
          },
          description: 'Verify Editable Name input contains T-Shirt',
          expectedResult: 'Value matches T-Shirt',
        },
        ctx
      );
      expect(assertRes.result.status).toBe('passed');
    } finally {
      await context.close();
      await bm.close();
    }
  }, 25000);

  it('aligns field state assertions, navigation disambiguation, and strips link helper text during planValidationNode', async () => {
    const bm = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 4000,
      targetOrigin: baseUrl,
      allowLocalTargets: true,
      storageDir,
    });

    const tcFieldAlign = makeBaseTestCase({
      testId: 'TC-FIELD-ALIGN',
      name: 'Verify Message input is visible, enabled, and editable',
      description: 'Confirm Message input field is visible, enabled, and editable',
      testType: 'form_field_verification',
      startUrl: `${baseUrl}/`,
      steps: [
        {
          stepNumber: 1,
          action: 'assert',
          assertion: {
            type: 'element_visible',
            target: {
              description: 'Message input',
              role: 'textbox',
              label: 'Message',
            },
          },
          description: 'Check Message input visibility',
          expectedResult: 'Message input visible',
        },
      ],
      expectedOutcome: 'Message input is visible, enabled, and editable',
    });

    const tcNavAlign = makeBaseTestCase({
      testId: 'TC-NAV-ALIGN',
      name: 'Navigate to Contact Us page',
      description: 'Verify clicking the Contact Us link opens the destination page',
      startUrl: `${baseUrl}/`,
      steps: [
        {
          stepNumber: 1,
          action: 'click',
          target: {
            elementId: 'link-2fa',
            role: 'link',
            accessibleName: 'Two-Factor Login (user: tomsmith / pass: SuperSecretPassword!)',
            description: 'Two-Factor Login link',
          },
          description: 'Click Two-Factor Login link',
          expectedResult: 'Navigates cleanly',
        },
        {
          stepNumber: 2,
          action: 'assert',
          assertion: {
            type: 'url_matches',
            expectedValue: '/two_factor',
          },
          description: 'Verify destination URL',
          expectedResult: 'URL matches',
        },
      ],
      expectedOutcome: 'Contact Us / Two-Factor destination page loads',
    });

    const out = await planValidationNode(
      {
        runId: 'plan-align-1',
        startedAt: new Date().toISOString(),
        config: {
          ...DEFAULT_RUN_CONFIG,
          targetUrl: `${baseUrl}/`,
        },
        targetOrigin: baseUrl,
        allowLocalTargets: true,
        discoveredPages: [
          {
            url: `${baseUrl}/`,
            title: 'App Home',
            depth: 0,
            discoveredAt: new Date().toISOString(),
            metadata: {
              headings: [],
              landmarks: [],
              formCount: 1,
              linkCount: 1,
              buttonCount: 1,
              inputCount: 1,
              tableCount: 0,
              domHash: 'abc',
              loadTimeMs: 10,
              consoleErrors: [],
              networkErrors: [],
            },
            elements: [
              {
                elementId: 'link-2fa',
                pageUrl: `${baseUrl}/`,
                elementType: 'link',
                tagName: 'a',
                role: 'link',
                accessibleName: 'Two-Factor Login',
                label: null,
                placeholder: null,
                visibleText: 'Two-Factor Login',
                testId: null,
                isVisible: true,
                isEnabled: true,
                isRequired: false,
                isEditable: false,
                currentValue: null,
                checked: null,
                containerInfo: 'li',
                containerText: 'Two-Factor Login (user: tomsmith / pass: SuperSecretPassword!)',
                href: `${baseUrl}/two_factor`,
                inputType: null,
                locators: [],
              },
            ],
          },
        ],
        visitedUrls: [`${baseUrl}/`],
        testPlan: {
          applicationSummary: 'Demo alignment test suite summary',
          inferredDomain: 'Web App',
          coverageNotes: 'Alignment validation checks',
          testCases: [tcFieldAlign, tcNavAlign],
        },
        planValidationErrors: [],
        validatedTestCases: [],
        executionResults: [],
        failureAnalyses: [],
        recoveryPlans: [],
        recoveryAttempts: [],
        screenshots: [],
        logs: [],
        agentStatuses: createInitialAgentStatuses(),
        reportData: null,
        reportFiles: null,
        error: null,
        cancelled: false,
      },
      {
        configurable: {
          browserManager: bm,
          llmClient: {
            generateStructured: async () => {
              throw new Error('unused');
            },
          },
          storageDir,
        },
      }
    );

    const fieldAligned = out.validatedTestCases?.[0];
    expect(fieldAligned?.completenessStatus).toBe('complete');
    const fieldAssertTypes = fieldAligned?.steps.map((s) => s.assertion?.type);
    expect(fieldAssertTypes).toContain('element_visible');
    expect(fieldAssertTypes).toContain('element_enabled');
    expect(fieldAssertTypes).toContain('element_editable');

    const navAligned = out.validatedTestCases?.[1];
    expect(navAligned?.testType).toBe('navigation');
    expect(navAligned?.completenessStatus).toBe('complete');
    expect(navAligned?.steps[0]?.target?.accessibleName).toBe('Two-Factor Login');
  });

  it('blocks third-party ad/vignette domains while preserving first-party requests and classifies optimizely analytics as cosmetic third-party', async () => {
    expect(
      isBlockedAdVignetteHost('pagead2.googlesyndication.com', 'https://automationexercise.com')
    ).toBe(true);
    expect(
      isBlockedAdVignetteHost('googleads.g.doubleclick.net', 'https://automationexercise.com')
    ).toBe(true);
    expect(
      isBlockedAdVignetteHost('adservice.google.com', 'https://automationexercise.com')
    ).toBe(true);
    expect(
      isBlockedAdVignetteHost('automationexercise.com', 'https://automationexercise.com')
    ).toBe(false);

    const optDiag = classifyNetworkFailureDiagnostic(
      'https://298279967.log.optimizely.com/event',
      'POST',
      'net::ERR_NAME_NOT_RESOLVED',
      {
        targetOrigin: 'https://the-internet.herokuapp.com',
        isTopNav: false,
        resourceType: 'xhr',
      }
    );
    expect(optDiag.category).toBe('third_party_resource_failure');
    expect(optDiag.isCosmeticThirdParty).toBe(true);
    expect(optDiag.isRelevantToTest).toBe(false);

    // Live context route blocks googlesyndication without polluting networkErrors
    const bm = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 8000,
      targetOrigin: baseUrl,
      allowLocalTargets: true,
      blockAdNetworks: true,
      storageDir,
    });
    const { context, page, telemetry } = await bm.createIsolatedContext();
    try {
      await bm.navigateWithDiagnostics(page, `${baseUrl}/`, { timeoutMs: 8000 });
      const adStatus = await page.evaluate(async () => {
        try {
          await fetch('https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js');
          return 'fetched';
        } catch {
          return 'blocked';
        }
      });
      expect(adStatus).toBe('blocked');
      expect(telemetry.networkErrors).toHaveLength(0);
      expect(
        telemetry.diagnostics.some(
          (d) =>
            d.category === 'third_party_resource_failure' &&
            d.isCosmeticThirdParty &&
            !d.isRelevantToTest &&
            d.url?.includes('googlesyndication.com')
        )
      ).toBe(true);
    } finally {
      await context.close();
      await bm.close();
    }
  }, 25000);

  it('fails fast cleanly as environment_network_failure on ERR_NAME_NOT_RESOLVED without recording chrome-error or running Planner', async () => {
    const unreachableUrl = 'http://nonexistent-invalid-testforge-domain.invalid/';
    const bm = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 5000,
      targetOrigin: 'http://nonexistent-invalid-testforge-domain.invalid',
      allowLocalTargets: true,
      storageDir,
    });

    let plannerCalled = false;
    const mockLlm: LlmClient = {
      async generateStructured<T>(): Promise<T> {
        plannerCalled = true;
        throw new Error('Planner should NOT run when root exploration fails DNS!');
      },
    };

    const result = await runTestForgeWorkflow(
      {
        runId: 'run-dns-failfast',
        config: {
          ...DEFAULT_RUN_CONFIG,
          targetUrl: unreachableUrl,
          explorationDepth: 1,
          maxPages: 3,
          maxTestCases: 5,
          enableRecovery: false,
          timeoutMs: 5000,
        },
        allowLocalTargets: true,
      },
      {
        browserManager: bm,
        llmClient: mockLlm,
        storageDir,
      }
    );

    expect(plannerCalled).toBe(false);
    expect(result.discoveredPages).toHaveLength(0);
    expect(
      result.visitedUrls.some((u) => u.startsWith('chrome-error://'))
    ).toBe(false);
    expect(result.agentStatuses.explorer?.status).toBe('failed');
    expect(result.agentStatuses.planner?.status).toBe('skipped');
    expect(result.agentStatuses.executor?.status).toBe('skipped');
    expect(result.failureAnalyses[0]?.category).toBe(
      'environment_network_failure'
    );
    expect(result.failureAnalyses[0]?.networkErrorCode).toBe(
      'ERR_NAME_NOT_RESOLVED'
    );
    expect(result.reportData?.failureAnalyses[0]?.category).toBe(
      'environment_network_failure'
    );
  }, 30000);

  it('retries 503 UNAVAILABLE and 429 RESOURCE_EXHAUSTED with exponential backoff/fallback and fails fast on 400/403', async () => {
    const sleepCalls: number[] = [];
    let transientCalls = 0;

    const recoveredResult = await invokeWithRetry(
      async () => {
        transientCalls += 1;
        if (transientCalls === 1) {
          throw new Error(
            'got status: 503 Service Unavailable. {"error":{"code":503,"status":"UNAVAILABLE"}}'
          );
        }
        if (transientCalls === 2) {
          throw new Error('429 RESOURCE_EXHAUSTED rate limit exceeded');
        }
        return 'ok-after-retry';
      },
      {
        maxRetries: 3,
        baseDelaysMs: [1500, 3500, 7500],
        maxJitterMs: 100,
        sleepFn: async (ms) => {
          sleepCalls.push(ms);
        },
      }
    );

    expect(recoveredResult).toBe('ok-after-retry');
    expect(transientCalls).toBe(3);
    expect(sleepCalls).toHaveLength(2);
    expect(sleepCalls[0]).toBeGreaterThanOrEqual(1500);
    expect(sleepCalls[1]).toBeGreaterThanOrEqual(3500);

    // Exhausted retries trigger optional model fallback
    let primaryAttempts = 0;
    const fallbackRes = await invokeWithRetry(
      async () => {
        primaryAttempts += 1;
        throw new Error('503 UNAVAILABLE');
      },
      {
        maxRetries: 3,
        maxJitterMs: 0,
        sleepFn: async () => {},
        fallbackFn: async () => 'fallback-ok',
      }
    );
    expect(primaryAttempts).toBe(4);
    expect(fallbackRes).toBe('fallback-ok');

    // Non-transient 400 and 403 fail immediately on attempt 1 without retries
    let calls400 = 0;
    await expect(
      invokeWithRetry(
        async () => {
          calls400 += 1;
          throw new Error('400 INVALID_ARGUMENT: Malformed prompt');
        },
        { sleepFn: async () => {} }
      )
    ).rejects.toThrow(/400 INVALID_ARGUMENT/);
    expect(calls400).toBe(1);

    let calls403 = 0;
    await expect(
      invokeWithRetry(
        async () => {
          calls403 += 1;
          throw new Error('403 PERMISSION_DENIED: API key invalid');
        },
        { sleepFn: async () => {} }
      )
    ).rejects.toThrow(/403 PERMISSION_DENIED/);
    expect(calls403).toBe(1);
  });

  it('classifies ERR_BLOCKED_BY_CLIENT.Inspector and non-relevant asset 503 console messages without marking javascript_runtime_error', async () => {
    const blockedDiag = classifyConsoleErrorDiagnostic(
      'Failed to load resource: net::ERR_BLOCKED_BY_CLIENT.Inspector'
    );
    expect(blockedDiag.category).toBe('third_party_resource_failure');
    expect(blockedDiag.isCosmeticThirdParty).toBe(true);
    expect(blockedDiag.isRelevantToTest).toBe(false);

    const recentNonRelevant = new Map([[503, 'third_party_resource_failure' as const]]);
    const dup503Diag = classifyConsoleErrorDiagnostic(
      'Failed to load resource: the server responded with a status of 503 ()',
      { recentNonRelevantHttpStatuses: recentNonRelevant }
    );
    expect(dup503Diag.category).toBe('third_party_resource_failure');
    expect(dup503Diag.isRelevantToTest).toBe(false);

    // Live browser verification: blocked script tag triggers no relevant/runtime errors
    const bm = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 8000,
      targetOrigin: baseUrl,
      allowLocalTargets: true,
      blockAdNetworks: true,
      storageDir,
    });
    const { context, page, telemetry } = await bm.createIsolatedContext();
    try {
      await bm.navigateWithDiagnostics(page, `${baseUrl}/`, { timeoutMs: 8000 });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            const s = document.createElement('script');
            s.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js';
            s.onerror = () => resolve();
            s.onload = () => resolve();
            document.head.appendChild(s);
          })
      );
      await page.waitForTimeout(100);
      expect(
        telemetry.diagnostics.some(
          (d) => d.category === 'javascript_runtime_error' && d.isRelevantToTest
        )
      ).toBe(false);
    } finally {
      await context.close();
      await bm.close();
    }
  }, 20000);

  it('classifies initial seed-page smoke checks without link clicks as smoke instead of rejecting as incomplete navigation', async () => {
    const bm = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 4000,
      targetOrigin: baseUrl,
      allowLocalTargets: true,
      storageDir,
    });

    const tcSmoke = makeBaseTestCase({
      testId: 'TC-SMOKE-01',
      name: 'Navigate to Home Page and Verify Header',
      description: 'Verify initial home page loads cleanly and displays header text',
      startUrl: `${baseUrl}/`,
      steps: [
        {
          stepNumber: 1,
          action: 'assert',
          assertion: {
            type: 'text_visible',
            expectedValue: 'Catalog Home',
          },
          description: 'Verify Catalog Home header is visible',
          expectedResult: 'Header is displayed',
        },
      ],
      expectedOutcome: 'Home page loads and displays header',
    });

    const out = await planValidationNode(
      {
        runId: 'plan-smoke-1',
        startedAt: new Date().toISOString(),
        config: {
          ...DEFAULT_RUN_CONFIG,
          targetUrl: `${baseUrl}/`,
        },
        targetOrigin: baseUrl,
        allowLocalTargets: true,
        discoveredPages: [],
        visitedUrls: [],
        testPlan: {
          applicationSummary: 'Demo seed page smoke test validation',
          inferredDomain: 'Web App',
          coverageNotes: 'Smoke test alignment check',
          testCases: [tcSmoke],
        },
        planValidationErrors: [],
        validatedTestCases: [],
        executionResults: [],
        failureAnalyses: [],
        recoveryPlans: [],
        recoveryAttempts: [],
        screenshots: [],
        logs: [],
        agentStatuses: createInitialAgentStatuses(),
        reportData: null,
        reportFiles: null,
        error: null,
        cancelled: false,
      },
      {
        configurable: {
          browserManager: bm,
          llmClient: {
            generateStructured: async () => {
              throw new Error('unused');
            },
          },
          storageDir,
        },
      }
    );

    const validated = out.validatedTestCases?.[0];
    expect(validated?.testType).toBe('smoke');
    expect(validated?.name).not.toMatch(/^\s*Navigate to/i);
    expect(validated?.completenessStatus).toBe('complete');

    const contentVerify = makeBaseTestCase({
      testId: 'TC-CONTENT-01',
      name: 'Verify Home Page Displays Subtitle',
      testType: 'content_verification',
      steps: [
        {
          stepNumber: 1,
          action: 'assert',
          assertion: { type: 'text_visible', expectedValue: 'Catalog Home' },
          description: 'Verify heading',
          expectedResult: 'Heading visible',
        },
      ],
    });
    expect(validateTestCaseCompleteness(contentVerify).completenessStatus).toBe(
      'complete'
    );
  });

  it('deduplicates ERR_HTTP2_PING_FAILED and ERR_CONNECTION_RESET console messages for non-navigation asset failures', () => {
    const recentErrorCodes = new Map([
      ['ERR_HTTP2_PING_FAILED', 'other_network_error' as const],
      ['ERR_CONNECTION_RESET', 'third_party_resource_failure' as const],
    ]);
    const recentAssetUrls = new Map([
      ['https://the-internet.herokuapp.com/css/app.css', 'other_network_error' as const],
    ]);

    const http2AssetDiag = classifyConsoleErrorDiagnostic(
      'Failed to load resource: net::ERR_HTTP2_PING_FAILED',
      {
        locationUrl: 'https://the-internet.herokuapp.com/css/app.css',
        recentNonRelevantErrorCodes: recentErrorCodes,
        recentNonRelevantAssetUrls: recentAssetUrls,
      }
    );
    expect(http2AssetDiag.isRelevantToTest).toBe(false);
    expect(http2AssetDiag.category).toBe('other_network_error');

    const resetDiag = classifyConsoleErrorDiagnostic(
      'Failed to load resource: net::ERR_CONNECTION_RESET',
      {
        recentNonRelevantErrorCodes: recentErrorCodes,
      }
    );
    expect(resetDiag.isRelevantToTest).toBe(false);
    expect(resetDiag.isCosmeticThirdParty).toBe(true);
    expect(resetDiag.category).toBe('third_party_resource_failure');
  });

  it('GeminiClient automatically falls back to Gemini 3 models without TESTFORGE_FALLBACK_MODEL set and skips retired 404 fallbacks', async () => {
    const prevFallback = process.env.TESTFORGE_FALLBACK_MODEL;
    delete process.env.TESTFORGE_FALLBACK_MODEL;

    try {
      const client = new GeminiClient(
        'test-key-synthetic',
        'gemini-3.5-flash-lite',
        undefined,
        { sleepFn: async () => {}, maxRetries: 2 }
      );
      expect(client.fallbackModels).toEqual([
        'gemini-3-flash-preview',
        'gemini-3.1-flash-lite-preview',
        'gemini-3-pro-preview',
      ]);
      expect(client.fallbackModels).not.toContain('gemini-2.5-flash');

      const calledModels: string[] = [];
      (client as unknown as {
        ai: { models: { generateContent: (args: { model: string }) => Promise<{ text: string }> } };
      }).ai = {
        models: {
          generateContent: async ({ model }) => {
            calledModels.push(model);
            if (model === 'gemini-3.5-flash-lite') {
              throw new Error(
                'got status: 503 Service Unavailable. {"error":{"code":503,"status":"UNAVAILABLE"}}'
              );
            }
            if (model === 'gemini-3-flash-preview') {
              throw new Error(
                'got status: 404 Not Found. {"error":{"code":404,"status":"NOT_FOUND","message":"model is no longer available"}}'
              );
            }
            return { text: JSON.stringify({ ok: true }) };
          },
        },
      };

      const warnings: string[] = [];
      const res = await client.generateStructured({
        systemInstruction: 'Return ok JSON',
        userPrompt: 'Ping',
        schema: z.object({ ok: z.boolean() }),
        onFallback: (info) => {
          warnings.push(`${info.fromModel}->${info.toModel}`);
        },
      });

      expect(res).toEqual({ ok: true });
      expect(calledModels).toEqual([
        'gemini-3.5-flash-lite',
        'gemini-3.5-flash-lite',
        'gemini-3.5-flash-lite',
        'gemini-3-flash-preview',
        'gemini-3.1-flash-lite-preview',
      ]);
      expect(warnings).toEqual([
        'gemini-3.5-flash-lite->gemini-3-flash-preview',
        'gemini-3.5-flash-lite->gemini-3.1-flash-lite-preview',
      ]);

      // Comma-separated override excludes primary model
      process.env.TESTFORGE_FALLBACK_MODEL =
        'gemini-3-flash-preview, gemini-3.1-flash-lite-preview, gemini-3.5-flash-lite';
      const multiClient = new GeminiClient(
        'test-key-synthetic',
        'gemini-3.5-flash-lite',
        undefined,
        { sleepFn: async () => {} }
      );
      expect(multiClient.fallbackModels).toEqual([
        'gemini-3-flash-preview',
        'gemini-3.1-flash-lite-preview',
      ]);
    } finally {
      if (prevFallback === undefined) {
        delete process.env.TESTFORGE_FALLBACK_MODEL;
      } else {
        process.env.TESTFORGE_FALLBACK_MODEL = prevFallback;
      }
    }
  });

  it('preserves primary 503 diagnostic in RUN-PLANNER failureAnalyses when fallback models return 404 NOT_FOUND', async () => {
    const bm = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 6000,
      targetOrigin: baseUrl,
      allowLocalTargets: true,
      storageDir,
    });

    const failingClient = new GeminiClient(
      'test-key-synthetic',
      'gemini-3.5-flash-lite',
      'gemini-3-flash-preview',
      { sleepFn: async () => {}, maxRetries: 1 }
    );
    (failingClient as unknown as {
      ai: { models: { generateContent: (args: { model: string }) => Promise<never> } };
    }).ai = {
      models: {
        generateContent: async ({ model }) => {
          if (model === 'gemini-3.5-flash-lite') {
            throw new Error(
              'got status: 503 Service Unavailable. {"error":{"code":503,"status":"UNAVAILABLE"}}'
            );
          }
          throw new Error(
            'got status: 404 Not Found. {"error":{"code":404,"status":"NOT_FOUND"}}'
          );
        },
      },
    };

    const result = await runTestForgeWorkflow(
      {
        runId: 'run-planner-503-outage',
        config: {
          ...DEFAULT_RUN_CONFIG,
          targetUrl: `${baseUrl}/`,
          explorationDepth: 0,
          maxPages: 1,
          maxTestCases: 3,
          enableRecovery: false,
          timeoutMs: 6000,
        },
        allowLocalTargets: true,
      },
      {
        browserManager: bm,
        llmClient: failingClient,
        storageDir,
      }
    );

    expect(result.agentStatuses.planner?.status).toBe('failed');
    expect(result.agentStatuses.executor?.status).toBe('skipped');
    const plannerFail = result.failureAnalyses.find(
      (f) => f.testId === 'RUN-PLANNER'
    );
    expect(plannerFail).toBeDefined();
    expect(plannerFail?.category).toBe('environment_network_failure');
    expect(plannerFail?.certainty).toBe('confirmed_failure');
    expect(plannerFail?.httpStatus).toBe(503);
    expect(plannerFail?.explanation).toContain('503 Service Unavailable');
    expect(plannerFail?.rootCause).toContain(
      '503 Service Unavailable after retries and model fallback'
    );
    expect(
      result.reportData?.failureAnalyses.some((f) => f.testId === 'RUN-PLANNER')
    ).toBe(true);
    expect(
      result.logs.some(
        (l) => l.level === 'warn' && l.message.includes('switching to fallback model')
      )
    ).toBe(true);
  }, 30000);

  it('prioritizes form-control role/label locators over ambiguous prose text and propagates recovered locators to companion assertions', async () => {
    expect(
      targetsReferToSameControl(
        {
          description: 'Username validation input',
          role: 'textbox',
          accessibleName: 'Wrong placeholder name',
        },
        {
          description: 'Username input',
          text: 'Username',
        }
      )
    ).toBe(true);

    // 1. Live Playwright form-control role/label priority on /form_validation
    const bm = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 8000,
      targetOrigin: baseUrl,
      allowLocalTargets: true,
      storageDir,
    });
    const { context, page, telemetry } = await bm.createIsolatedContext();
    try {
      await bm.navigateWithDiagnostics(page, `${baseUrl}/form_validation`, {
        timeoutMs: 8000,
      });
      // "Username input" with text="Username" would hit 2 matches if getByText ran first
      // (body prose "the usernames tomsmith" + label), so role/label must win cleanly.
      const resolved = await resolveTargetLocator(
        page,
        { description: 'Username input', text: 'Username' },
        []
      );
      expect(resolved.matchedCount).toBe(1);
      expect(resolved.strategyUsed).toMatch(/role=textbox|label\(Username\)/i);
    } finally {
      await context.close();
      await bm.close();
    }

    // 2. End-to-end recovery propagation from failed Step 1 ("Username validation input")
    // to Step 2 companion assertion ("Username input") using exact CSS fallback in recovery
    const workflowBm = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 8000,
      targetOrigin: baseUrl,
      allowLocalTargets: true,
      storageDir,
    });

    const recoveryLlm: LlmClient = {
      async generateStructured<T>(req: StructuredLlmRequest<T>): Promise<T> {
        const schemaObj = req.schema as unknown;
        if (schemaObj === TestPlanSchema) {
          return req.schema.parse({
            applicationSummary: 'Form validation page with Username input',
            inferredDomain: 'Forms',
            coverageNotes: 'Tests recovery propagation across companion assertions',
            testCases: [
              makeBaseTestCase({
                testId: 'TC-PROP-01',
                name: 'Fill Username input and verify enabled state',
                description: 'Fill Username validation input and check Username input is enabled',
                startUrl: `${baseUrl}/form_validation`,
                steps: [
                  {
                    stepNumber: 1,
                    action: 'fill',
                    input: 'alice99',
                    target: {
                      description: 'Username validation input',
                      role: 'textbox',
                      accessibleName: 'Nonexistent Field Label',
                    },
                    description: 'Fill Username validation input',
                    expectedResult: 'Username filled',
                  },
                  {
                    stepNumber: 2,
                    action: 'assert',
                    assertion: {
                      type: 'element_enabled',
                      target: {
                        description: 'Username input',
                        role: 'textbox',
                        accessibleName: 'Nonexistent Field Label',
                      },
                    },
                    description: 'Verify Username input is enabled',
                    expectedResult: 'Username input is enabled',
                  },
                ],
                expectedOutcome: 'Username filled and verified enabled',
              }),
            ],
          }) as T;
        }
        if (schemaObj === FailureAnalysisOutputSchema) {
          return req.schema.parse({
            category: 'locator_resolution_failure',
            certainty: 'confirmed_failure',
            explanation: 'Initial Username validation input label did not match actual label.',
            expected: 'Username textbox resolves',
            actual: 'Nonexistent label timed out',
            rootCause: 'Guessed label mismatch',
            evidence: ['DOM has label "Username (lowercase letters and digits, 3 to 20)"'],
            recommendation: 'Use exact observed textbox accessibleName',
            confidence: 'High',
          }) as T;
        }
        if (schemaObj === RecoveryPlanOutputSchema) {
          return req.schema.parse({
            shouldAttempt: true,
            strategy: 'alternative_locator',
            recoveryScope: 'locator',
            reason: 'Resolve actual Username textbox from DOM',
            alternativeTarget: {
              role: 'textbox',
              accessibleName: 'Username (lowercase letters and digits, 3 to 20)',
              description: 'Username textbox',
            },
            setupSteps: [],
            requiresReExplore: false,
          }) as T;
        }
        throw new Error('Unexpected schema');
      },
    };

    const wfRes = await runTestForgeWorkflow(
      {
        runId: 'run-prop-recovery',
        config: {
          ...DEFAULT_RUN_CONFIG,
          targetUrl: `${baseUrl}/form_validation`,
          explorationDepth: 0,
          maxPages: 1,
          maxTestCases: 1,
          enableRecovery: true,
          timeoutMs: 6000,
        },
        allowLocalTargets: true,
      },
      {
        browserManager: workflowBm,
        llmClient: recoveryLlm,
        storageDir,
      }
    );

    const tcProp = wfRes.executionResults.find((r) => r.testId === 'TC-PROP-01');
    expect(tcProp?.status).toBe('failed');
    expect(tcProp?.recoveryStatus).toBe('recovered');
    expect(tcProp?.finalStatus).toBe('recovered');
    const propAttempt = wfRes.recoveryAttempts.find((a) => a.testId === 'TC-PROP-01');
    expect(propAttempt?.status).toBe('recovered');
    expect(propAttempt?.assertionsPassed).toBe(true);
    expect(propAttempt?.remainingStepsExecuted).toBe(2);
  }, 35000);

  it('defaults navigation timeout to 25000ms with TESTFORGE_NAV_TIMEOUT_MS override and resets to initial entry URL before setupSteps in recovery', async () => {
    const prevNavTimeout = process.env.TESTFORGE_NAV_TIMEOUT_MS;
    delete process.env.TESTFORGE_NAV_TIMEOUT_MS;
    try {
      expect(DEFAULT_RUN_CONFIG.timeoutMs).toBe(25000);
      expect(getDefaultNavigationTimeoutMs()).toBe(25000);

      process.env.TESTFORGE_NAV_TIMEOUT_MS = '32000';
      expect(getDefaultNavigationTimeoutMs()).toBe(32000);
    } finally {
      if (prevNavTimeout === undefined) {
        delete process.env.TESTFORGE_NAV_TIMEOUT_MS;
      } else {
        process.env.TESTFORGE_NAV_TIMEOUT_MS = prevNavTimeout;
      }
    }

    // 1. Direct helper test: page sitting on /abtest explicitly navigates back to / before setupSteps
    const bm = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 8000,
      targetOrigin: baseUrl,
      allowLocalTargets: true,
      storageDir,
    });
    const { context, page, telemetry } = await bm.createIsolatedContext();
    try {
      await page.goto(`${baseUrl}/abtest`, { waitUntil: 'domcontentloaded' });
      expect(page.url()).toContain('/abtest');

      const elementsAtHome = await ensureRecoveryEntryState(
        page,
        `${baseUrl}/`,
        bm,
        telemetry,
        8000
      );
      expect(page.url()).toBe(`${baseUrl}/`);
      expect(
        elementsAtHome.some(
          (e) => e.elementType === 'link' && e.accessibleName === 'A/B Testing'
        )
      ).toBe(true);
    } finally {
      await context.close();
      await bm.close();
    }

    // 2. End-to-end establish_precondition_and_retry workflow where TC navigates / -> /abtest, fails on /abtest,
    // and setupSteps clicks home-page "A/B Testing" link before replaying from Step 1 cleanly.
    const wfBm = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 8000,
      targetOrigin: baseUrl,
      allowLocalTargets: true,
      storageDir,
    });

    const abLlm: LlmClient = {
      async generateStructured<T>(req: StructuredLlmRequest<T>): Promise<T> {
        const schemaObj = req.schema as unknown;
        if (schemaObj === TestPlanSchema) {
          return req.schema.parse({
            applicationSummary: 'Home with A/B Testing sub-route',
            inferredDomain: 'Web App',
            coverageNotes: 'Verifies entry URL reset before setupSteps in recovery',
            testCases: [
              makeBaseTestCase({
                testId: 'TC-AB-REC',
                name: 'Navigate to A/B Testing page and verify variation heading',
                description: 'Click A/B Testing link from home and verify subpage content',
                testType: 'navigation',
                startUrl: `${baseUrl}/`,
                steps: [
                  {
                    stepNumber: 1,
                    action: 'click',
                    target: {
                      role: 'link',
                      accessibleName: 'A/B Testing',
                      description: 'A/B Testing link',
                    },
                    description: 'Click A/B Testing link',
                    expectedResult: 'Navigates to /abtest',
                  },
                  {
                    stepNumber: 2,
                    action: 'assert',
                    assertion: {
                      type: 'element_visible',
                      target: {
                        text: 'Wrong Heading Initially',
                        description: 'Variation heading',
                      },
                    },
                    description: 'Verify heading initially mismatched',
                    expectedResult: 'Fails on /abtest before recovery',
                  },
                ],
                expectedOutcome: 'Navigates to /abtest cleanly',
              }),
            ],
          }) as T;
        }
        if (schemaObj === FailureAnalysisOutputSchema) {
          return req.schema.parse({
            category: 'missing_test_precondition',
            certainty: 'confirmed_failure',
            explanation: 'Assertion expected different heading on /abtest.',
            expected: 'A/B Test Variation 1',
            actual: 'Wrong Heading Initially not found',
            rootCause: 'Precondition/assertion check needed reset from entry URL',
            evidence: ['Current page was /abtest'],
            recommendation: 'Re-establish state from entry URL and retry',
            confidence: 'High',
          }) as T;
        }
        if (schemaObj === RecoveryPlanOutputSchema) {
          return req.schema.parse({
            shouldAttempt: true,
            strategy: 'establish_precondition_and_retry',
            recoveryScope: 'setup',
            reason: 'Replay setup navigation from entry URL /',
            preconditionSetupSteps: [
              {
                stepNumber: 1,
                phase: 'setup',
                action: 'click',
                target: {
                  role: 'link',
                  accessibleName: 'A/B Testing',
                  description: 'A/B Testing link on home page',
                },
                description: 'Click A/B Testing link from /',
                expectedResult: 'Opens /abtest',
              },
            ],
            alternativeTarget: {
              text: 'A/B Test Variation 1',
              description: 'Actual variation heading on /abtest',
            },
            setupSteps: [],
            requiresReExplore: false,
          }) as T;
        }
        throw new Error('Unexpected schema');
      },
    };

    const res = await runTestForgeWorkflow(
      {
        runId: 'run-abtest-reset',
        config: {
          ...DEFAULT_RUN_CONFIG,
          targetUrl: `${baseUrl}/`,
          explorationDepth: 0,
          maxPages: 1,
          maxTestCases: 1,
          enableRecovery: true,
          timeoutMs: 6000,
        },
        allowLocalTargets: true,
      },
      {
        browserManager: wfBm,
        llmClient: abLlm,
        storageDir,
      }
    );

    const attempt = res.recoveryAttempts.find((a) => a.testId === 'TC-AB-REC');
    expect(attempt?.status).toBe('recovered');
    expect(attempt?.assertionsPassed).toBe(true);
    expect(res.executionResults.find((r) => r.testId === 'TC-AB-REC')?.finalStatus).toBe(
      'recovered'
    );
  }, 35000);

  it('applies realistic browser fingerprint (webdriver undefined, desktop UA) and classifies HTTP 403 WAF blocks cleanly', async () => {
    const bm = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 8000,
      targetOrigin: baseUrl,
      allowLocalTargets: true,
      storageDir,
    });

    const { context, page, telemetry } = await bm.createIsolatedContext();
    try {
      const fpNav = await bm.navigateWithDiagnostics(page, `${baseUrl}/fingerprint`);
      expect(fpNav.statusCode).toBe(200);
      const webdriverType = await page.locator('#webdriver-type').textContent();
      const uaText = await page.locator('#ua').textContent();
      const acceptLang = await page.locator('#accept-lang').textContent();
      const vp = page.viewportSize();

      expect(webdriverType).toBe('undefined');
      expect(uaText).not.toContain('HeadlessChrome');
      expect(uaText).toContain('Chrome/131.0.0.0');
      expect(acceptLang).toBe('en-US,en;q=0.9');
      expect(vp).toEqual({ width: 1366, height: 768 });

      const wafNav = await bm.navigateWithDiagnostics(page, `${baseUrl}/waf-block`);
      expect(wafNav.statusCode).toBe(403);
      expect(wafNav.providerBlockDetected).toBe(true);
      expect(wafNav.isPermanentClientError).toBe(true);
      expect(wafNav.failureMessage).toMatch(/HTTP 403|security\/bot protection/i);
    } finally {
      await context.close();
      await bm.close();
    }

    const wfBm = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 6000,
      targetOrigin: baseUrl,
      allowLocalTargets: true,
      storageDir,
    });
    const unusedLlm: LlmClient = {
      async generateStructured(): Promise<never> {
        throw new Error('Planner should not run after HTTP 403 WAF block');
      },
    };

    const wfRes = await runTestForgeWorkflow(
      {
        runId: 'run-waf-403',
        config: {
          ...DEFAULT_RUN_CONFIG,
          targetUrl: `${baseUrl}/waf-block`,
          timeoutMs: 6000,
        },
        allowLocalTargets: true,
      },
      {
        browserManager: wfBm,
        llmClient: unusedLlm,
        storageDir,
      }
    );

    const exploreFa = wfRes.failureAnalyses.find((f) => f.testId === 'RUN-EXPLORATION');
    expect(exploreFa?.httpStatus).toBe(403);
    expect(exploreFa?.providerBlockDetected).toBe(true);
    expect(exploreFa?.explanation).toContain('HTTP 403 security/bot protection');
    expect(wfRes.agentStatuses.planner?.status).toBe('skipped');
  }, 20000);
});

describe('Authenticated Session & Protected Route Testing', () => {
  let authServer: http.Server;
  let authBaseUrl: string;
  let authStorageDir: string;
  let logoutHits = 0;

  beforeAll(async () => {
    authStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'testforge-auth-'));
    authServer = http.createServer((req, res) => {
      const urlObj = new URL(req.url ?? '/', 'http://127.0.0.1');
      const pathname = urlObj.pathname;
      const cookieHeader = req.headers.cookie || '';
      const isAuthed = cookieHeader.includes('tf_session=valid_alice');

      if (pathname === '/login' && req.method === 'POST') {
        let body = '';
        req.on('data', (chunk) => {
          body += String(chunk);
        });
        req.on('end', () => {
          const params = new URLSearchParams(body);
          const u = params.get('username');
          const p = params.get('password');
          if (u === 'alice' && p === 'super-secret-99') {
            res.writeHead(302, {
              'Set-Cookie': 'tf_session=valid_alice; Path=/; HttpOnly',
              Location: '/dashboard',
            });
            res.end();
          } else {
            res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(`<!doctype html><html><body>
              <h1>Sign In</h1>
              <div role="alert">Invalid credentials</div>
              <form method="POST" action="/login">
                <label for="u">Username</label>
                <input id="u" name="username" type="text" />
                <label for="p">Password</label>
                <input id="p" name="password" type="password" />
                <button type="submit">Login</button>
              </form>
            </body></html>`);
          }
        });
        return;
      }

      if (pathname === '/login') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><html><head><title>Login</title></head><body>
          <h1>Sign In</h1>
          <form method="POST" action="/login">
            <label for="u">Username</label>
            <input id="u" name="username" type="text" />
            <label for="p">Password</label>
            <input id="p" name="password" type="password" />
            <button type="submit">Login</button>
          </form>
        </body></html>`);
        return;
      }

      if (pathname === '/logout') {
        logoutHits++;
        res.writeHead(302, {
          'Set-Cookie': 'tf_session=; Path=/; Max-Age=0',
          Location: '/login',
        });
        res.end();
        return;
      }

      if (pathname === '/dashboard') {
        if (!isAuthed) {
          res.writeHead(302, { Location: '/login' });
          res.end();
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><html><head><title>Dashboard</title></head><body>
          <h1>Protected Member Dashboard</h1>
          <nav>
            <a href="/settings">Account Settings</a>
            <a href="/logout">Sign out</a>
          </nav>
          <button id="create-proj" type="button">Create Project</button>
          <div id="proj-status"></div>
          <script>
            document.getElementById('create-proj').addEventListener('click', () => {
              document.getElementById('proj-status').textContent = 'Project created';
            });
          </script>
        </body></html>`);
        return;
      }

      if (pathname === '/settings') {
        if (!isAuthed) {
          res.writeHead(302, { Location: '/login' });
          res.end();
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><html><head><title>Settings</title></head><body>
          <h1>Account Settings</h1>
          <p>Signed in as Alice</p>
        </body></html>`);
        return;
      }

      res.writeHead(404);
      res.end('Not found');
    });

    await new Promise<void>((resolve) => {
      authServer.listen(0, '127.0.0.1', () => {
        const addr = authServer.address();
        if (addr && typeof addr === 'object') {
          authBaseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => authServer.close(() => resolve()));
    await fs.rm(authStorageDir, { recursive: true, force: true }).catch(() => undefined);
  });

  it('authenticates once via form_login, skips logout links, runs tests on protected /dashboard, and redacts credentials', async () => {
    logoutHits = 0;
    const bm = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 8000,
      targetOrigin: authBaseUrl,
      allowLocalTargets: true,
      storageDir: authStorageDir,
    });

    let plannerPromptCaptured = '';
    const authLlm: LlmClient = {
      async generateStructured<T>(req: StructuredLlmRequest<T>): Promise<T> {
        if ((req.schema as unknown) === TestPlanSchema) {
          plannerPromptCaptured = req.userPrompt;
          return req.schema.parse({
            applicationSummary: 'Protected SaaS dashboard behind form authentication',
            inferredDomain: 'SaaS Dashboard',
            coverageNotes: 'Covers authenticated dashboard and settings',
            testCases: [
              makeBaseTestCase({
                testId: 'TC-AUTH-01',
                name: 'Create project on protected dashboard',
                description: 'Click Create Project on authenticated dashboard and verify status',
                testType: 'general',
                startUrl: `${authBaseUrl}/dashboard`,
                steps: [
                  {
                    stepNumber: 1,
                    action: 'click',
                    target: {
                      role: 'button',
                      accessibleName: 'Create Project',
                      description: 'Create Project button',
                    },
                    description: 'Click Create Project button',
                    expectedResult: 'Creates a project',
                  },
                  {
                    stepNumber: 2,
                    action: 'assert',
                    assertion: {
                      type: 'text_visible',
                      expectedValue: 'Project created',
                    },
                    description: 'Verify Project created confirmation appears',
                    expectedResult: 'Project created is visible',
                  },
                ],
                expectedOutcome: 'Protected action succeeds without redirecting to login',
              }),
            ],
          }) as T;
        }
        throw new Error('Unexpected LLM schema call');
      },
    };

    const rawConfig = {
      ...DEFAULT_RUN_CONFIG,
      targetUrl: `${authBaseUrl}/dashboard`,
      explorationDepth: 1,
      maxPages: 4,
      maxTestCases: 1,
      enableRecovery: false,
      timeoutMs: 8000,
      auth: {
        mode: 'form_login' as const,
        loginUrl: `${authBaseUrl}/login`,
        username: 'alice',
        password: 'super-secret-99',
        successIndicator: '/dashboard',
      },
    };

    const res = await runTestForgeWorkflow(
      {
        runId: 'run-auth-form-login',
        config: rawConfig,
        allowLocalTargets: true,
      },
      {
        browserManager: bm,
        llmClient: authLlm,
        storageDir: authStorageDir,
      }
    );

    expect(res.error).toBeNull();
    expect(logoutHits).toBe(0);
    expect(res.discoveredPages.some((p) => p.url.includes('/dashboard'))).toBe(true);
    expect(res.discoveredPages.some((p) => p.url.includes('/settings'))).toBe(true);
    expect(plannerPromptCaptured).toContain('AUTHENTICATED browser session');
    expect(plannerPromptCaptured).not.toContain('super-secret-99');

    expect(res.executionResults[0]?.status).toBe('passed');
    expect(res.reportData?.summary.authenticated).toBe(true);
    expect(res.reportData?.summary.authMode).toBe('form_login');
    expect(JSON.stringify(res.reportData)).not.toContain('super-secret-99');

    const redacted = sanitizeRunConfigForStorage(rawConfig);
    expect(redacted.auth?.password).toBe('********');
  }, 30000);

  it('injects storageState cookies directly so protected /dashboard loads without logging in', async () => {
    const bm = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 8000,
      targetOrigin: authBaseUrl,
      allowLocalTargets: true,
      storageDir: authStorageDir,
    });

    const storageStateJson = JSON.stringify({
      cookies: [
        {
          name: 'tf_session',
          value: 'valid_alice',
          domain: '127.0.0.1',
          path: '/',
          httpOnly: true,
          secure: false,
          sameSite: 'Lax',
        },
      ],
      origins: [],
    });

    try {
      await bm.authenticateSession(
        {
          mode: 'storage_state',
          storageStateJson,
        },
        `${authBaseUrl}/dashboard`
      );
      expect(bm.hasSessionAuth()).toBe(true);

      const { context, page, telemetry } = await bm.createIsolatedContext();
      try {
        const navRes = await bm.navigateWithDiagnostics(page, `${authBaseUrl}/dashboard`);
        expect(navRes.statusCode).toBe(200);
        expect(page.url()).toBe(`${authBaseUrl}/dashboard`);
        const heading = await page.locator('h1').textContent();
        expect(heading).toContain('Protected Member Dashboard');
      } finally {
        await context.close();
      }
    } finally {
      await bm.close();
    }
  }, 15000);

  it('fails cleanly with descriptive AuthenticationError on invalid credentials', async () => {
    const bm = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 6000,
      targetOrigin: authBaseUrl,
      allowLocalTargets: true,
      storageDir: authStorageDir,
    });

    await expect(
      bm.authenticateSession(
        {
          mode: 'form_login',
          loginUrl: `${authBaseUrl}/login`,
          username: 'alice',
          password: 'wrong-password',
        },
        `${authBaseUrl}/dashboard`
      )
    ).rejects.toThrow(AuthenticationError);

    const failBm = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 6000,
      targetOrigin: authBaseUrl,
      allowLocalTargets: true,
      storageDir: authStorageDir,
    });
    const unusedLlm: LlmClient = {
      async generateStructured(): Promise<never> {
        throw new Error('Planner should not run when authentication fails');
      },
    };

    const wfFail = await runTestForgeWorkflow(
      {
        runId: 'run-auth-invalid-creds',
        config: {
          ...DEFAULT_RUN_CONFIG,
          targetUrl: `${authBaseUrl}/dashboard`,
          auth: {
            mode: 'form_login',
            loginUrl: `${authBaseUrl}/login`,
            username: 'alice',
            password: 'wrong-password',
          },
        },
        allowLocalTargets: true,
      },
      {
        browserManager: failBm,
        llmClient: unusedLlm,
        storageDir: authStorageDir,
      }
    );

    expect(wfFail.error).toMatch(/authentication failed|invalid credentials/i);
    expect(wfFail.agentStatuses.explorer?.status).toBe('failed');
    expect(wfFail.agentStatuses.planner?.status).toBe('skipped');
    expect(wfFail.agentStatuses.executor?.status).toBe('skipped');
    expect(wfFail.discoveredPages).toHaveLength(0);
  }, 20000);
});

describe('Semantic table locator fallback, recovery target sanitization, and grounded UI verification', () => {
  let semServer: http.Server;
  let semBaseUrl = '';
  let semStorageDir = '';

  beforeAll(async () => {
    semStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'testforge-semantic-'));
    semServer = http.createServer((req, res) => {
      const reqUrl = req.url || '/';
      if (reqUrl === '/tables') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html>
<html>
<head><title>Accessibility Audit Report</title></head>
<body>
  <h1>Accessibility Audit Summary</h1>
  <table id="known-issues">
    <thead><tr><th>axe rule</th><th>Element</th><th>Problem</th></tr></thead>
    <tbody>
      <tr><td>color-contrast</td><td>#btn</td><td>Insufficient foreground background contrast across long table body text exceeding sixty chars</td></tr>
    </tbody>
  </table>
</body>
</html>`);
        return;
      }
      if (reqUrl === '/multi-tables') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html>
<html>
<body>
  <table id="summary-metrics"><tbody><tr><td>Total</td><td>5</td></tr></tbody></table>
  <table id="known-issues"><tbody><tr><td>axe rule</td><td>Missing alt</td></tr></tbody></table>
</body>
</html>`);
        return;
      }
      res.writeHead(404);
      res.end('Not found');
    });
    await new Promise<void>((resolve) => semServer.listen(0, '127.0.0.1', resolve));
    const addr = semServer.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to start semantic fixture server');
    }
    semBaseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => semServer.close(() => resolve()));
    await fs.rm(semStorageDir, { recursive: true, force: true }).catch(() => undefined);
  });

  it('resolves "Audit table element" against <table id="known-issues"> without explicit CSS selector and ignores table body dumps in role name', async () => {
    const bm = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 8000,
      targetOrigin: semBaseUrl,
      allowLocalTargets: true,
      storageDir: semStorageDir,
    });
    const { context, page, telemetry } = await bm.createIsolatedContext();
    try {
      await bm.navigateWithDiagnostics(page, `${semBaseUrl}/tables`);

      // Direct semantic fallback without any role/cssFallback
      const resolved = await resolveTargetLocator(
        page,
        { description: 'Audit table element' },
        []
      );
      expect(resolved.strategyUsed).toContain('tag(table)');
      expect(resolved.strategyUsed).toContain('#known-issues');
      await expect(resolved.locator.getAttribute('id')).resolves.toBe('known-issues');

      // Sanitization strips >60-char / multiline role=table[name="..."] dump
      const longDump =
        'axe rule Element Problem\ncolor-contrast #btn Insufficient foreground background contrast';
      expect(sanitizeRoleAccessibleName('table', longDump)).toBeUndefined();

      const resolvedWithBadRoleName = await resolveTargetLocator(
        page,
        {
          role: 'table',
          accessibleName: longDump,
          description: 'Audit table element',
        },
        []
      );
      expect(resolvedWithBadRoleName.strategyUsed).not.toContain('Insufficient foreground');
      await expect(resolvedWithBadRoleName.locator.getAttribute('id')).resolves.toBe(
        'known-issues'
      );

      // domInspector should not capture table cell dumps inside accessibleName
      const inspected = await inspectPage(page, 0, telemetry, 0);
      const tableEl = inspected.elements.find((el) => el.tagName === 'table');
      expect(tableEl).toBeDefined();
      expect(tableEl?.accessibleName).toBeNull();

      // Disambiguates when multiple tables exist using keyword match against #id
      await bm.navigateWithDiagnostics(page, `${semBaseUrl}/multi-tables`);
      const disambiguated = await resolveTargetLocator(
        page,
        { description: 'Known issues table element' },
        []
      );
      await expect(disambiguated.locator.getAttribute('id')).resolves.toBe('known-issues');
    } finally {
      await context.close();
      await bm.close();
    }
  }, 20000);

  it('recoveryPlannerNode rejects long concatenated table innerText inside alternativeTarget and prefers #known-issues fallback', async () => {
    const domSnippet =
      '<main><h1>Audit</h1><table id="known-issues"><thead><tr><th>axe rule</th><th>Element</th><th>Problem</th></tr></thead><tbody><tr><td>row1</td><td>cell</td><td>long details</td></tr></tbody></table></main>';

    const directSanitized = sanitizeRecoveryAlternativeTarget(
      {
        role: 'table',
        accessibleName:
          'axe ruleElementProblem\ncolor-contrast #submit-btn Insufficient contrast across rows',
        description: 'Audit table element',
      },
      domSnippet
    );
    expect(directSanitized?.accessibleName).toBeUndefined();
    expect(directSanitized?.cssFallback).toBe('table#known-issues');

    const badLlmClient: LlmClient = {
      async generateStructured<T>(req: StructuredLlmRequest<T>): Promise<T> {
        return req.schema.parse({
          shouldAttempt: true,
          strategy: 'alternative_locator',
          recoveryScope: 'locator',
          reason: 'Use concrete table selector',
          alternativeTarget: {
            role: 'table',
            accessibleName:
              'axe ruleElementProblem color-contrast #btn Insufficient foreground background contrast text',
            description: 'Audit table element',
          },
          preconditionSetupSteps: [],
          requiresReExplore: false,
        }) as T;
      },
    };

    const recoveryState = await recoveryPlannerNode(
      {
        runId: 'run-rec-table-sanitize',
        config: {
          ...DEFAULT_RUN_CONFIG,
          targetUrl: `${semBaseUrl}/tables`,
          enableRecovery: true,
          maxRecoveryRetries: 2,
        },
        discoveredPages: [
          {
            url: `${semBaseUrl}/tables`,
            title: 'Accessibility Audit Report',
            depth: 0,
            headings: [{ level: 1, text: 'Accessibility Audit Summary' }],
            landmarks: ['main'],
            formCount: 0,
            linkCount: 0,
            buttonCount: 0,
            inputCount: 0,
            tableCount: 1,
            domSignature: 'sig-tables',
            screenshotPath: null,
            elements: [],
          },
        ],
        validatedTestCases: [
          makeBaseTestCase({
            testId: 'TC-008',
            name: 'Verify Audit table element is visible',
            testType: 'content_verification',
            startUrl: `${semBaseUrl}/tables`,
            steps: [
              {
                stepNumber: 1,
                phase: 'assertion',
                action: 'assert',
                description: 'Verify audit table is visible',
                assertion: {
                  type: 'element_visible',
                  target: { description: 'Audit table element' },
                },
                expectedResult: 'Table visible',
              },
            ],
          }),
        ],
        executionResults: [
          {
            testId: 'TC-008',
            name: 'Verify Audit table element is visible',
            category: 'ui',
            testType: 'content_verification',
            priority: 'Medium',
            status: 'failed',
            originalStatus: 'failed',
            finalStatus: 'failed',
            recoveryStatus: 'not_attempted',
            isolationMode: 'isolated',
            requiredState: 'Initial page load',
            preconditions: [],
            setupSucceeded: true,
            completenessStatus: 'complete',
            completenessIssues: [],
            durationMs: 120,
            steps: [
              {
                stepNumber: 1,
                phase: 'assertion',
                action: 'assert',
                targetSummary: 'Audit table element',
                expectedResult: 'Table visible',
                actualResult: 'Could not resolve target',
                status: 'failed',
                durationMs: 50,
              },
            ],
            failedStepNumber: 1,
            domSnapshotSnippet: domSnippet,
            consoleErrors: [],
            failedNetworkRequests: [],
            diagnosticDetails: [],
          },
        ],
        failureAnalyses: [
          {
            testId: 'TC-008',
            category: 'locator_resolution_failure',
            certainty: 'needs_verification',
            explanation: 'Table locator failed',
            failedStepNumber: 1,
            expected: 'Table visible',
            actual: 'Locator missing',
            rootCause: 'No table fallback selector',
            evidence: [],
            recommendation: 'Use table#known-issues selector',
            confidence: 'High',
          },
        ],
        recoveryPlans: [],
        recoveryAttempts: [],
        logs: [],
        agentStatuses: createInitialAgentStatuses(),
        cancelled: false,
      } as never,
      {
        configurable: {
          llmClient: badLlmClient,
          storageDir: semStorageDir,
          allowLocalTargets: true,
        },
      }
    );

    const planned = recoveryState.recoveryPlans?.[0];
    expect(planned?.alternativeTarget?.accessibleName).toBeUndefined();
    expect(planned?.alternativeTarget?.cssFallback).toBe('table#known-issues');
  });

  it('treats "Verify Two-Factor Login elements are displayed" UI inspection test as complete without submission claims', () => {
    const tc = makeBaseTestCase({
      testId: 'TC-UI-2FA',
      name: 'Verify Two-Factor Login elements are displayed',
      description: 'Verify the Two-Factor Login page loads and displays form controls.',
      expectedOutcome: 'Two-Factor Login heading, input field, and button are visible.',
      testType: 'content_verification',
      steps: [
        {
          stepNumber: 1,
          phase: 'assertion',
          action: 'assert',
          description: 'Verify Two-Factor Authentication heading is visible',
          assertion: {
            type: 'text_visible',
            expectedValue: 'Two-Factor Authentication',
          },
          expectedResult: 'Heading visible',
        },
        {
          stepNumber: 2,
          phase: 'assertion',
          action: 'assert',
          description: 'Verify username input is visible',
          assertion: {
            type: 'element_visible',
            target: { role: 'textbox', label: 'Username', description: 'Username input' },
          },
          expectedResult: 'Username input visible',
        },
      ],
    });

    const validation = validateTestCaseCompleteness(tc);
    expect(validation.completenessStatus).toBe('complete');
    expect(validation.issues).toEqual([]);
  });
});
