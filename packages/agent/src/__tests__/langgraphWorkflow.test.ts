import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_RUN_CONFIG,
  FailureAnalysisOutputSchema,
  RecoveryPlanOutputSchema,
  TestPlanSchema,
} from '@testforge/shared';
import {
  BrowserManager,
  runTestForgeWorkflow,
  type LlmClient,
  type StructuredLlmRequest,
} from '../index.js';

describe('LangGraph Multi-Agent Workflow E2E (Playwright + All 7 Agents)', () => {
  let server: http.Server;
  let baseUrl: string;
  let storageDir: string;

  beforeAll(async () => {
    storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'testforge-wf-'));

    server = http.createServer((req, res) => {
      const reqUrl = req.url || '/';
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });

      if (reqUrl.startsWith('/shop')) {
        res.end(`<!doctype html>
        <html>
          <head><title>Mini Shop Demo</title></head>
          <body>
            <nav><a href="/">Todo Demo</a> <a href="/login">Login Demo</a></nav>
            <h1>Product Catalog</h1>
            <input type="search" aria-label="Search products" placeholder="Search products..." />
            <select aria-label="Category filter">
              <option value="all">All</option>
              <option value="hardware">Hardware</option>
            </select>
            <div class="product">
              <span>Mechanical Keyboard</span>
              <button type="button" onclick="document.getElementById('cart-count').textContent='1'">Add to Cart</button>
            </div>
            <div>Cart items: <span id="cart-count">0</span></div>
          </body>
        </html>`);
        return;
      }

      if (reqUrl.startsWith('/login')) {
        res.end(`<!doctype html>
        <html>
          <head><title>Auth Demo</title></head>
          <body>
            <nav><a href="/">Home</a> <a href="/shop">Shop</a></nav>
            <h1>Sign In</h1>
            <form id="auth-form">
              <label for="email">Email</label>
              <input id="email" type="email" required />
              <label for="pwd">Password</label>
              <input id="pwd" type="password" required />
              <button type="submit">Sign In</button>
            </form>
            <div id="auth-msg" role="alert"></div>
            <script>
              document.getElementById('auth-form').addEventListener('submit', (e) => {
                e.preventDefault();
                document.getElementById('auth-msg').textContent = 'Invalid credentials';
              });
            </script>
          </body>
        </html>`);
        return;
      }

      // Default: Todo demo supporting Enter-to-add, toggle checkbox, completed class, and hover-revealed Delete button
      res.end(`<!doctype html>
      <html>
        <head>
          <title>Todo Demo</title>
          <style>
            .destroy { display: none; }
            li:hover .destroy { display: inline-block; }
            .completed label { text-decoration: line-through; }
          </style>
        </head>
        <body>
          <nav><a href="/login">Login</a> <a href="/shop">Shop</a></nav>
          <h1>todos</h1>
          <input id="new-todo" class="new-todo" placeholder="What needs to be done?" aria-label="New Todo" />
          <ul id="todos" class="todo-list"></ul>
          <footer id="todo-footer" style="display:none;">
            <a href="#/">All</a>
            <a href="#/active">Active</a>
            <a href="#/completed">Completed</a>
          </footer>
          <script>
            function updateFooter() {
              const hasItems = document.querySelectorAll('#todos li').length > 0;
              document.getElementById('todo-footer').style.display = hasItems ? 'block' : 'none';
            }
            document.getElementById('new-todo').addEventListener('keydown', (e) => {
              if (e.key !== 'Enter') return;
              const inp = e.target;
              const val = inp.value.trim();
              if (!val) return;
              const li = document.createElement('li');
              const cb = document.createElement('input');
              cb.type = 'checkbox';
              cb.className = 'toggle';
              cb.addEventListener('change', () => {
                li.classList.toggle('completed', cb.checked);
              });
              const lbl = document.createElement('label');
              lbl.textContent = val;
              const del = document.createElement('button');
              del.type = 'button';
              del.className = 'destroy';
              del.setAttribute('aria-label', 'Delete');
              del.addEventListener('click', () => {
                li.remove();
                updateFooter();
              });
              li.appendChild(cb);
              li.appendChild(lbl);
              li.appendChild(del);
              document.getElementById('todos').appendChild(li);
              inp.value = '';
              updateFooter();
            });
          </script>
        </body>
      </html>`);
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
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(storageDir, { recursive: true, force: true }).catch(() => undefined);
  });

  it('executes exploration, planning, execution, failure analysis, recovery, and reporting end-to-end', async () => {
    const events: string[] = [];

    // Schema-aware test LLM adapter driving real Playwright browser actions against discovered URLs
    const testLlmClient: LlmClient = {
      async generateStructured<T>(req: StructuredLlmRequest<T>): Promise<T> {
        const schemaObj = req.schema as unknown;
        if (schemaObj === TestPlanSchema) {
          return req.schema.parse({
            applicationSummary: 'Multi-page web demo with Todo, Auth, and Shop routes.',
            inferredDomain: 'Multi-module Web App',
            coverageNotes: 'Covers Todo creation, Login error feedback, and Cart state.',
            testCases: [
              {
                testId: 'TC-001',
                name: 'Add todo item and verify rendered text',
                description: 'Creates a task and verifies it appears in the list.',
                category: 'functional',
                priority: 'Critical',
                startUrl: `${baseUrl}/`,
                steps: [
                  {
                    stepNumber: 1,
                    action: 'fill',
                    description: 'Enter todo text',
                    target: {
                      placeholder: 'What needs to be done?',
                      description: 'New Todo input',
                    },
                    input: 'Verify Playwright Pipeline',
                    expectedResult: 'Input accepts text',
                  },
                  {
                    stepNumber: 2,
                    action: 'press',
                    description: 'Press Enter to submit todo',
                    target: {
                      placeholder: 'What needs to be done?',
                      description: 'New Todo input',
                    },
                    key: 'Enter',
                    expectedResult: 'Todo added to list',
                    reExploreAfter: true,
                  },
                  {
                    stepNumber: 3,
                    action: 'assert',
                    description: 'Verify item is visible',
                    assertion: {
                      type: 'text_visible',
                      expectedValue: 'Verify Playwright Pipeline',
                      matchMode: 'contains',
                    },
                    expectedResult: 'Task text visible',
                  },
                  {
                    stepNumber: 4,
                    action: 'check',
                    description: 'Toggle checkbox for Verify Playwright Pipeline task',
                    target: {
                      description: 'Toggle checkbox for Verify Playwright Pipeline task',
                    },
                    expectedResult: 'Task checkbox is checked',
                  },
                  {
                    stepNumber: 5,
                    action: 'assert',
                    description: 'Verify task checkbox is checked',
                    assertion: {
                      type: 'checkbox_checked',
                      target: {
                        containerText: 'Verify Playwright Pipeline',
                        role: 'checkbox',
                        description: 'Checkbox for Verify Playwright Pipeline',
                      },
                      expectedValue: 'true',
                    },
                    expectedResult: 'Checkbox checked state is true',
                  },
                  {
                    stepNumber: 6,
                    action: 'click',
                    description: 'Delete Verify Playwright Pipeline task',
                    target: {
                      role: 'button',
                      accessibleName: 'Delete',
                      containerText: 'Verify Playwright Pipeline',
                      description: 'Delete button for Verify Playwright Pipeline',
                    },
                    expectedResult: 'Task is removed',
                  },
                  {
                    stepNumber: 7,
                    action: 'assert',
                    description: 'Verify task was removed from DOM',
                    assertion: {
                      type: 'element_count',
                      target: {
                        text: 'Verify Playwright Pipeline',
                        description: 'Removed task text',
                      },
                      expectedCount: 0,
                    },
                    expectedResult: '0 matches remain',
                  },
                ],
                expectedOutcome: 'Task created, completed, and deleted cleanly',
              },
              {
                testId: 'TC-002',
                name: 'Recover guessed Close button to actual aria-label=Delete on Buy groceries',
                description: 'Tests alternative locator recovery on hover-revealed Delete button.',
                category: 'interaction',
                priority: 'High',
                startUrl: `${baseUrl}/`,
                steps: [
                  {
                    stepNumber: 1,
                    action: 'fill',
                    description: 'Enter Buy groceries todo',
                    target: {
                      placeholder: 'What needs to be done?',
                      description: 'New Todo input',
                    },
                    input: 'Buy groceries',
                    expectedResult: 'Input accepts Buy groceries',
                  },
                  {
                    stepNumber: 2,
                    action: 'press',
                    description: 'Submit Buy groceries',
                    target: {
                      placeholder: 'What needs to be done?',
                      description: 'New Todo input',
                    },
                    key: 'Enter',
                    expectedResult: 'Buy groceries appears',
                  },
                  {
                    stepNumber: 3,
                    action: 'click',
                    description: 'Click guessed Close button on Buy groceries',
                    target: {
                      role: 'button',
                      accessibleName: 'Close',
                      containerText: 'Buy groceries',
                      description: 'Close item control',
                    },
                    expectedResult: 'Buy groceries is deleted',
                  },
                  {
                    stepNumber: 4,
                    action: 'assert',
                    description: 'Verify Buy groceries is removed',
                    assertion: {
                      type: 'element_count',
                      target: {
                        text: 'Buy groceries',
                        description: 'Buy groceries item',
                      },
                      expectedCount: 0,
                    },
                    expectedResult: 'Buy groceries removed',
                  },
                ],
                expectedOutcome: 'Recovery clicks actual Delete button and removes item',
              },
              {
                testId: 'TC-003',
                name: 'Unmet precondition skips blind retry',
                description: 'Missing parent item causes recovery precondition check to abort cleanly.',
                category: 'functional',
                priority: 'Low',
                startUrl: `${baseUrl}/`,
                steps: [
                  {
                    stepNumber: 1,
                    action: 'click',
                    description: 'Click missing item button',
                    target: {
                      role: 'button',
                      accessibleName: 'Delete',
                      containerText: 'Nonexistent Phantom Task',
                      description: 'Delete button for Nonexistent Phantom Task',
                    },
                    expectedResult: 'Fails because parent task does not exist',
                  },
                ],
                expectedOutcome: 'Precondition check detects missing parent element',
              },
              {
                testId: 'TC-004',
                name: 'Navigate to Active filter with isolated setupSteps',
                description: 'Independently creates a todo in setupSteps before filtering Active.',
                category: 'functional',
                priority: 'High',
                startUrl: `${baseUrl}/`,
                isolationMode: 'isolated',
                requiredState: 'At least one todo item must exist so filter links render',
                preconditions: ['A todo item exists in the list'],
                setupSteps: [
                  {
                    stepNumber: 1,
                    phase: 'setup',
                    action: 'fill',
                    description: 'Enter setup task',
                    target: {
                      placeholder: 'What needs to be done?',
                      description: 'New Todo input',
                    },
                    input: 'Filter setup task',
                    expectedResult: 'Setup text entered',
                  },
                  {
                    stepNumber: 2,
                    phase: 'setup',
                    action: 'press',
                    description: 'Submit setup task',
                    target: {
                      placeholder: 'What needs to be done?',
                      description: 'New Todo input',
                    },
                    key: 'Enter',
                    expectedResult: 'Setup task added',
                    reExploreAfter: true,
                  },
                  {
                    stepNumber: 3,
                    phase: 'setup',
                    action: 'assert',
                    description: 'Verify setup task exists',
                    assertion: {
                      type: 'text_visible',
                      expectedValue: 'Filter setup task',
                    },
                    expectedResult: 'Setup precondition verified',
                  },
                ],
                steps: [
                  {
                    stepNumber: 1,
                    phase: 'main',
                    action: 'click',
                    description: 'Click Active filter link',
                    target: {
                      role: 'link',
                      accessibleName: 'Active',
                      description: 'Active filter link',
                    },
                    expectedResult: 'Active filter selected',
                  },
                  {
                    stepNumber: 2,
                    phase: 'assertion',
                    action: 'assert',
                    description: 'Verify Active URL hash',
                    assertion: {
                      type: 'url_matches',
                      expectedValue: '#/active',
                    },
                    expectedResult: 'URL contains #/active',
                  },
                ],
                expectedOutcome: 'Active filter works independently with setupSteps',
              },
              {
                testId: 'TC-005',
                name: 'Missing setup precondition for Completed filter recovers via setup',
                description: 'Tests Analyzer missing_test_precondition classification and setup recovery.',
                category: 'functional',
                priority: 'Medium',
                startUrl: `${baseUrl}/`,
                isolationMode: 'isolated',
                requiredState: 'At least one todo item must exist',
                preconditions: ['Todo list has at least one item'],
                steps: [
                  {
                    stepNumber: 1,
                    phase: 'main',
                    action: 'click',
                    description: 'Click Completed filter link without setup',
                    target: {
                      role: 'link',
                      accessibleName: 'Completed',
                      description: 'Completed filter link',
                    },
                    expectedResult: 'Completed filter selected',
                  },
                ],
                expectedOutcome: 'Completed filter clicked after precondition is established',
              },
            ],
          });
        }

        if (schemaObj === FailureAnalysisOutputSchema) {
          const isFilterPrecondition = req.userPrompt.includes('Test Case: TC-005');
          if (isFilterPrecondition) {
            return req.schema.parse({
              category: 'missing_test_precondition',
              certainty: 'confirmed_failure',
              explanation: 'Completed filter link is dynamic and requires at least one todo item, but the test had 0 setupSteps.',
              expected: 'Setup establishes a todo item before clicking Completed',
              actual: 'Page started empty with filter footer hidden',
              rootCause: 'Test omitted setup steps for conditional dynamic element',
              evidence: ['Setup Steps Count: 0', 'Explorer tagged Completed as dynamic'],
              recommendation: 'Add executable setupSteps to create a todo item first.',
              confidence: 'High',
            });
          }
          return req.schema.parse({
            category: 'locator_resolution_failure',
            certainty: 'inconclusive',
            explanation: 'Button accessible name did not match actual DOM aria-label="Delete".',
            expected: 'Locate Delete button',
            actual: 'Locator resolved 0 matches',
            rootCause: 'Incorrect accessibleName or missing parent item',
            evidence: ['Attempted role=button[name="Close"]: 0 matches'],
            recommendation: 'Resolve using observed accessibleName "Delete".',
            confidence: 'High',
          });
        }

        if (schemaObj === RecoveryPlanOutputSchema) {
          if (req.userPrompt.includes('Test: TC-005')) {
            return req.schema.parse({
              shouldAttempt: true,
              strategy: 'establish_precondition_and_retry',
              recoveryScope: 'setup',
              reason: 'Missing todo item precondition can be established safely before clicking Completed.',
              preconditionSetupSteps: [
                {
                  stepNumber: 1,
                  phase: 'setup',
                  action: 'fill',
                  description: 'Enter recovery setup todo',
                  target: {
                    placeholder: 'What needs to be done?',
                    description: 'New Todo input',
                  },
                  input: 'Recovery setup todo',
                  expectedResult: 'Input filled',
                },
                {
                  stepNumber: 2,
                  phase: 'setup',
                  action: 'press',
                  description: 'Press Enter to add setup todo',
                  target: {
                    placeholder: 'What needs to be done?',
                    description: 'New Todo input',
                  },
                  key: 'Enter',
                  expectedResult: 'Todo created and filters revealed',
                  reExploreAfter: true,
                },
              ],
              requiresReExplore: true,
            });
          }
          const isPhantom = req.userPrompt.includes('Nonexistent Phantom Task');
          return req.schema.parse({
            shouldAttempt: true,
            strategy: 'alternative_locator',
            recoveryScope: 'locator',
            reason: isPhantom
              ? 'Check if parent container exists before retrying.'
              : 'DOM snippet shows button uses aria-label="Delete" instead of "Close".',
            alternativeTarget: {
              role: 'button',
              accessibleName: 'Delete',
              containerText: isPhantom ? 'Nonexistent Phantom Task' : 'Buy groceries',
              description: 'Actual Delete button',
            },
            requiresReExplore: true,
          });
        }

        throw new Error('Unexpected schema in test LLM client');
      },
    };

    const runId = 'e2e-run-001';
    const browserManager = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 10000,
      targetOrigin: new URL(baseUrl).origin,
      allowLocalTargets: true,
      storageDir,
    });

    const finalState = await runTestForgeWorkflow(
      {
        runId,
        allowLocalTargets: true,
        config: {
          ...DEFAULT_RUN_CONFIG,
          targetUrl: `${baseUrl}/`,
          explorationDepth: 1,
          maxPages: 4,
          maxTestCases: 5,
          enableRecovery: true,
          maxRecoveryRetries: 1,
        },
      },
      {
        browserManager,
        llmClient: testLlmClient,
        storageDir,
        onEvent: (evt) => {
          events.push(`${evt.type}:${evt.agent ?? ''}`);
        },
      }
    );

    expect(finalState.error).toBeNull();
    expect(finalState.discoveredPages.length).toBeGreaterThanOrEqual(2);
    // Explorer dynamic state probe should discover checkbox and hover-revealed Delete button on '/'
    const homePage = finalState.discoveredPages.find((p) => p.url === `${baseUrl}/`);
    expect(homePage).toBeDefined();
    expect(homePage!.elements.some((e) => e.elementType === 'checkbox')).toBe(true);
    expect(
      homePage!.elements.some(
        (e) => e.role === 'button' && e.accessibleName === 'Delete' && e.discoveryState === 'dynamic'
      )
    ).toBe(true);
    expect(
      homePage!.elements.some(
        (e) => e.accessibleName === 'Active' && e.discoveryState === 'dynamic' && Boolean(e.revealedByAction)
      )
    ).toBe(true);

    expect(finalState.executionResults).toHaveLength(5);

    const tc1 = finalState.executionResults.find((r) => r.testId === 'TC-001');
    const tc2 = finalState.executionResults.find((r) => r.testId === 'TC-002');
    const tc3 = finalState.executionResults.find((r) => r.testId === 'TC-003');
    const tc4 = finalState.executionResults.find((r) => r.testId === 'TC-004');
    const tc5 = finalState.executionResults.find((r) => r.testId === 'TC-005');

    expect(tc1?.status, tc1?.errorMessage).toBe('passed');
    // Original failure is preserved even after recovery succeeds!
    expect(tc2?.status).toBe('failed');
    expect(
      tc2?.recoveryStatus,
      JSON.stringify(finalState.recoveryAttempts.find((a) => a.testId === 'TC-002'))
    ).toBe('recovered');
    // TC-003 has missing parent item -> precondition fails cleanly without retrying
    expect(tc3?.status).toBe('failed');
    expect(tc3?.recoveryStatus).toBe('unrecoverable');
    // TC-004 runs isolated with executable setupSteps and passes independently
    expect(tc4?.status, tc4?.errorMessage).toBe('passed');
    expect(tc4?.setupSucceeded).toBe(true);
    expect(tc4?.setupSteps?.length).toBe(3);
    expect(tc4?.mainSteps?.length).toBe(1);
    expect(tc4?.assertionSteps?.length).toBe(1);
    // TC-005 missing setup precondition is classified accurately and recovered via setup recovery
    expect(tc5?.status).toBe('failed');
    expect(tc5?.recoveryStatus).toBe('recovered');

    expect(finalState.failureAnalyses).toHaveLength(3);
    const tc5Analysis = finalState.failureAnalyses.find((f) => f.testId === 'TC-005');
    expect(tc5Analysis?.category).toBe('missing_test_precondition');

    const tc2Recovery = finalState.recoveryAttempts.find(
      (a) => a.testId === 'TC-002'
    );
    const tc3Recovery = finalState.recoveryAttempts.find(
      (a) => a.testId === 'TC-003'
    );
    const tc5Recovery = finalState.recoveryAttempts.find(
      (a) => a.testId === 'TC-005'
    );
    expect(tc2Recovery?.status).toBe('recovered');
    expect(tc2Recovery?.recoveryScope).toBe('locator');
    expect(tc2Recovery?.proposedLocator).toContain('Delete');
    expect(tc2Recovery?.actualRecoveryLocator).toContain('Delete');
    expect(tc3Recovery?.status).toBe('failed');
    expect(tc3Recovery?.result).toContain('Precondition not satisfied');
    expect(tc5Recovery?.status).toBe('recovered');
    expect(tc5Recovery?.recoveryScope).toBe('setup');

    // Verify HTML & JSON reports were written to disk with matching runId and phased sections
    expect(finalState.reportData?.summary.passedTests).toBe(2);
    expect(finalState.reportData?.summary.failedTests).toBe(3);
    expect(finalState.reportData?.summary.recoveredTests).toBe(2);
    expect(finalState.reportData?.summary.coverageDisclaimer).toContain(
      'does NOT guarantee full application coverage'
    );

    const htmlContent = await fs.readFile(finalState.reportFiles!.htmlPath, 'utf-8');
    const jsonContent = await fs.readFile(finalState.reportFiles!.jsonPath, 'utf-8');
    expect(htmlContent).toContain('TESTFORGE AUTONOMOUS QA REPORT');
    expect(htmlContent).toContain('Setup Steps');
    expect(htmlContent).toContain('Main Test Steps');
    expect(htmlContent).toContain('Missing Test Precondition');
    expect(htmlContent).toContain('Recovery Attempts');
    expect(JSON.parse(jsonContent).summary.runId).toBe(runId);

    // Verify all 7 agent nodes ran
    expect(finalState.agentStatuses.explorer.status).toBe('completed');
    expect(finalState.agentStatuses.planner.status).toBe('completed');
    expect(finalState.agentStatuses.executor.status).toBe('completed');
    expect(finalState.agentStatuses.analyzer.status).toBe('completed');
    expect(finalState.agentStatuses.recovery_planner.status).toBe('completed');
    expect(finalState.agentStatuses.recovery_executor.status).toBe('completed');
    expect(finalState.agentStatuses.reporter.status).toBe('completed');
    expect(events.length).toBeGreaterThan(5);
  });
});
