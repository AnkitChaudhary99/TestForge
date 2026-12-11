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
  createInitialAgentStatuses,
  planValidationNode,
  runTestForgeWorkflow,
  type LlmClient,
  type StructuredLlmRequest,
} from '../index.js';

describe('Recovery End-to-End Semantics & Positive/Negative Filtering Assertions', () => {
  let server: http.Server;
  let baseUrl: string;
  let storageDir: string;

  beforeAll(async () => {
    storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'testforge-rec-'));

    server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
      <html>
        <head>
          <title>Filter & Recovery App</title>
          <style>
            .hidden { display: none; }
            .destroy { display: none; }
            li:hover .destroy { display: inline-block; }
          </style>
        </head>
        <body>
          <h1>Tasks</h1>
          <input id="new-item" placeholder="Add task..." aria-label="Add task" />
          <ul id="list"></ul>
          <nav aria-label="Filters">
            <a href="#/" id="filter-all">All</a>
            <a href="#/active" id="filter-active">Active</a>
            <a href="#/completed" id="filter-completed">Completed</a>
          </nav>
          <script>
            const items = [];
            function render() {
              const ul = document.getElementById('list');
              ul.innerHTML = '';
              const hash = location.hash || '#/';
              for (const item of items) {
                const li = document.createElement('li');
                if (hash === '#/active' && item.done) li.className = 'hidden';
                if (hash === '#/completed' && !item.done) li.className = 'hidden';

                const cb = document.createElement('input');
                cb.type = 'checkbox';
                cb.checked = item.done;
                cb.setAttribute('aria-label', 'Toggle ' + item.text);
                cb.addEventListener('change', () => {
                  item.done = cb.checked;
                  render();
                });

                const lbl = document.createElement('label');
                lbl.setAttribute('data-testid', 'item-title');
                lbl.textContent = item.text;

                const del = document.createElement('button');
                del.type = 'button';
                del.className = 'destroy';
                del.setAttribute('aria-label', 'Delete');
                del.addEventListener('click', () => {
                  const idx = items.indexOf(item);
                  if (idx >= 0) items.splice(idx, 1);
                  render();
                });

                li.appendChild(cb);
                li.appendChild(lbl);
                li.appendChild(del);
                ul.appendChild(li);
              }
            }
            window.addEventListener('hashchange', render);
            document.getElementById('new-item').addEventListener('keydown', (e) => {
              if (e.key !== 'Enter') return;
              const inp = e.target;
              const val = inp.value.trim();
              if (!val) return;
              items.push({ text: val, done: false });
              inp.value = '';
              render();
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

  it('distinguishes partial locator recovery, full test recovery, failed assertions, and positive/negative filter assertions', async () => {
    const llmClient: LlmClient = {
      async generateStructured<T>(req: StructuredLlmRequest<T>): Promise<T> {
        const schemaObj = req.schema as unknown;

        if (schemaObj === TestPlanSchema) {
          return req.schema.parse({
            applicationSummary: 'Task filter demo',
            inferredDomain: 'Task Management',
            coverageNotes: 'Tests positive/negative filtering and recovery gating.',
            testCases: [
              // 1. Positive & negative filter assertions (Active vs Completed)
              {
                testId: 'TC-FILTER',
                name: 'Active and Completed filters show matching and hide excluded items',
                description: 'Verifies both positive and negative assertions across filters.',
                category: 'functional',
                priority: 'Critical',
                startUrl: `${baseUrl}/`,
                isolationMode: 'isolated',
                requiredState: 'One Active Task and one Completed Task exist',
                setupSteps: [
                  {
                    stepNumber: 1,
                    phase: 'setup',
                    action: 'fill',
                    description: 'Type Active Task',
                    target: { placeholder: 'Add task...', description: 'Task input' },
                    input: 'Active Task',
                    expectedResult: 'Typed Active Task',
                  },
                  {
                    stepNumber: 2,
                    phase: 'setup',
                    action: 'press',
                    description: 'Submit Active Task',
                    target: { placeholder: 'Add task...', description: 'Task input' },
                    key: 'Enter',
                    expectedResult: 'Active Task created',
                  },
                  {
                    stepNumber: 3,
                    phase: 'setup',
                    action: 'fill',
                    description: 'Type Completed Task',
                    target: { placeholder: 'Add task...', description: 'Task input' },
                    input: 'Completed Task',
                    expectedResult: 'Typed Completed Task',
                  },
                  {
                    stepNumber: 4,
                    phase: 'setup',
                    action: 'press',
                    description: 'Submit Completed Task',
                    target: { placeholder: 'Add task...', description: 'Task input' },
                    key: 'Enter',
                    expectedResult: 'Completed Task created',
                  },
                  {
                    stepNumber: 5,
                    phase: 'setup',
                    action: 'check',
                    description: 'Mark Completed Task done',
                    target: {
                      role: 'checkbox',
                      containerText: 'Completed Task',
                      description: 'Completed Task checkbox',
                    },
                    expectedResult: 'Completed Task checked',
                  },
                ],
                steps: [
                  {
                    stepNumber: 1,
                    phase: 'main',
                    action: 'click',
                    description: 'Switch to Active filter',
                    target: { role: 'link', accessibleName: 'Active', description: 'Active link' },
                    expectedResult: 'Active filter open',
                  },
                  {
                    stepNumber: 2,
                    phase: 'assertion',
                    action: 'assert',
                    description: 'Active Task is visible in Active filter',
                    assertion: { type: 'text_visible', expectedValue: 'Active Task' },
                    expectedResult: 'Active Task visible',
                  },
                  {
                    stepNumber: 3,
                    phase: 'assertion',
                    action: 'assert',
                    description: 'Completed Task is hidden in Active filter',
                    assertion: { type: 'text_not_visible', expectedValue: 'Completed Task' },
                    expectedResult: 'Completed Task not visible',
                  },
                  {
                    stepNumber: 4,
                    phase: 'main',
                    action: 'click',
                    description: 'Switch to Completed filter',
                    target: { role: 'link', accessibleName: 'Completed', description: 'Completed link' },
                    expectedResult: 'Completed filter open',
                  },
                  {
                    stepNumber: 5,
                    phase: 'assertion',
                    action: 'assert',
                    description: 'Completed Task is visible in Completed filter',
                    assertion: { type: 'text_visible', expectedValue: 'Completed Task' },
                    expectedResult: 'Completed Task visible',
                  },
                  {
                    stepNumber: 6,
                    phase: 'assertion',
                    action: 'assert',
                    description: 'Active Task is hidden in Completed filter',
                    assertion: { type: 'text_not_visible', expectedValue: 'Active Task' },
                    expectedResult: 'Active Task not visible',
                  },
                ],
                expectedOutcome: 'Filters accurately include and exclude tasks',
              },

              // 2. Recovery resolves locator on hover, then FAILS on subsequent step (click wrong button) -> MUST NOT be marked recovered!
              {
                testId: 'TC-REC-PARTIAL-STEP',
                name: 'Locator resolves during recovery but subsequent step fails',
                description: 'Must remain unrecoverable/failed when a later step fails.',
                category: 'interaction',
                priority: 'High',
                startUrl: `${baseUrl}/`,
                isolationMode: 'isolated',
                setupSteps: [
                  {
                    stepNumber: 1,
                    phase: 'setup',
                    action: 'fill',
                    description: 'Add Delete me task',
                    target: { placeholder: 'Add task...', description: 'Task input' },
                    input: 'Delete me',
                    expectedResult: 'Typed Delete me',
                  },
                  {
                    stepNumber: 2,
                    phase: 'setup',
                    action: 'press',
                    description: 'Submit Delete me',
                    target: { placeholder: 'Add task...', description: 'Task input' },
                    key: 'Enter',
                    expectedResult: 'Delete me added',
                  },
                ],
                steps: [
                  {
                    stepNumber: 1,
                    phase: 'main',
                    action: 'hover',
                    description: 'Hover item title (initially wrong textbox role)',
                    target: {
                      role: 'textbox',
                      accessibleName: 'Delete me',
                      containerText: 'Delete me',
                      description: 'Item title',
                    },
                    expectedResult: 'Item hovered',
                  },
                  {
                    stepNumber: 2,
                    phase: 'main',
                    action: 'click',
                    description: 'Click nonexistent follow-up action',
                    target: {
                      role: 'button',
                      accessibleName: 'Archive Forever',
                      containerText: 'Delete me',
                      description: 'Nonexistent button',
                    },
                    expectedResult: 'Fails after recovery hover',
                  },
                  {
                    stepNumber: 3,
                    phase: 'assertion',
                    action: 'assert',
                    description: 'Verify item removed',
                    assertion: { type: 'text_not_visible', expectedValue: 'Delete me' },
                    expectedResult: 'Delete me removed',
                  },
                ],
                expectedOutcome: 'Should NOT report recovered if subsequent step fails',
              },

              // 3. Recovery resolves locator on hover, clicks Delete, BUT subsequent assertion fails -> MUST NOT be marked recovered!
              {
                testId: 'TC-REC-ASSERT-FAIL',
                name: 'Locator resolves during recovery but final assertion fails',
                description: 'Must remain unrecoverable/failed when final assertion fails.',
                category: 'interaction',
                priority: 'High',
                startUrl: `${baseUrl}/`,
                isolationMode: 'isolated',
                setupSteps: [
                  {
                    stepNumber: 1,
                    phase: 'setup',
                    action: 'fill',
                    description: 'Add Temp item',
                    target: { placeholder: 'Add task...', description: 'Task input' },
                    input: 'Temp item',
                    expectedResult: 'Typed Temp item',
                  },
                  {
                    stepNumber: 2,
                    phase: 'setup',
                    action: 'press',
                    description: 'Submit Temp item',
                    target: { placeholder: 'Add task...', description: 'Task input' },
                    key: 'Enter',
                    expectedResult: 'Temp item added',
                  },
                ],
                steps: [
                  {
                    stepNumber: 1,
                    phase: 'main',
                    action: 'hover',
                    description: 'Hover item title (initially wrong textbox role)',
                    target: {
                      role: 'textbox',
                      accessibleName: 'Temp item',
                      containerText: 'Temp item',
                      description: 'Item title',
                    },
                    expectedResult: 'Item hovered',
                  },
                  {
                    stepNumber: 2,
                    phase: 'main',
                    action: 'click',
                    description: 'Click Delete button',
                    target: {
                      role: 'button',
                      accessibleName: 'Delete',
                      containerText: 'Temp item',
                      description: 'Delete button',
                    },
                    expectedResult: 'Temp item deleted',
                  },
                  {
                    stepNumber: 3,
                    phase: 'assertion',
                    action: 'assert',
                    description: 'Wrong assertion expecting deleted item still visible',
                    assertion: { type: 'text_visible', expectedValue: 'Temp item' },
                    expectedResult: 'Fails because item was deleted',
                  },
                ],
                expectedOutcome: 'Should NOT report recovered if assertion fails',
              },

              // 4. Full recovery: locator resolves on hover -> clicks Delete -> final negative assertion passes -> MUST be marked recovered!
              {
                testId: 'TC-REC-FULL-PASS',
                name: 'Recovery resolves locator and completes all remaining steps and assertions',
                description: 'Marks test recovered only after complete end-to-end execution passes.',
                category: 'interaction',
                priority: 'High',
                startUrl: `${baseUrl}/`,
                isolationMode: 'isolated',
                setupSteps: [
                  {
                    stepNumber: 1,
                    phase: 'setup',
                    action: 'fill',
                    description: 'Add Delete target',
                    target: { placeholder: 'Add task...', description: 'Task input' },
                    input: 'Delete target',
                    expectedResult: 'Typed Delete target',
                  },
                  {
                    stepNumber: 2,
                    phase: 'setup',
                    action: 'press',
                    description: 'Submit Delete target',
                    target: { placeholder: 'Add task...', description: 'Task input' },
                    key: 'Enter',
                    expectedResult: 'Delete target added',
                  },
                ],
                steps: [
                  {
                    stepNumber: 1,
                    phase: 'main',
                    action: 'hover',
                    description: 'Hover item title (initially wrong textbox role)',
                    target: {
                      role: 'textbox',
                      accessibleName: 'Delete target',
                      containerText: 'Delete target',
                      description: 'Item title',
                    },
                    expectedResult: 'Item hovered',
                  },
                  {
                    stepNumber: 2,
                    phase: 'main',
                    action: 'click',
                    description: 'Click Delete button',
                    target: {
                      role: 'button',
                      accessibleName: 'Delete',
                      containerText: 'Delete target',
                      description: 'Delete button',
                    },
                    expectedResult: 'Delete target removed',
                  },
                  {
                    stepNumber: 3,
                    phase: 'assertion',
                    action: 'assert',
                    description: 'Verify Delete target is no longer visible',
                    assertion: { type: 'text_not_visible', expectedValue: 'Delete target' },
                    expectedResult: 'Delete target not visible',
                  },
                ],
                expectedOutcome: 'Full recovery succeeds through final assertion',
              },
            ],
          });
        }

        if (schemaObj === FailureAnalysisOutputSchema) {
          return req.schema.parse({
            category: 'locator_resolution_failure',
            certainty: 'inconclusive',
            explanation: 'Target was a static label with data-testid="item-title", not a textbox.',
            expected: 'Hover item title label',
            actual: 'role=textbox matched 0 elements',
            rootCause: 'Static label misclassified as textbox',
            evidence: ['DOM contains <label data-testid="item-title">'],
            recommendation: 'Use testId="item-title" scoped to item container.',
            confidence: 'High',
          });
        }

        if (schemaObj === RecoveryPlanOutputSchema) {
          const containerText = req.userPrompt.includes('Delete me')
            ? 'Delete me'
            : req.userPrompt.includes('Temp item')
              ? 'Temp item'
              : 'Delete target';
          return req.schema.parse({
            shouldAttempt: true,
            strategy: 'alternative_locator',
            recoveryScope: 'locator',
            reason: 'Use observed data-testid="item-title" instead of textbox role.',
            alternativeTarget: {
              testId: 'item-title',
              containerText,
              description: 'Static item title label',
            },
            requiresReExplore: true,
          });
        }

        throw new Error('Unexpected schema');
      },
    };

    const runId = 'rec-semantics-001';
    const browserManager = new BrowserManager({
      browserType: 'chromium',
      headless: true,
      timeoutMs: 3500,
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
          maxPages: 2,
          maxTestCases: 6,
          timeoutMs: 3500,
          enableRecovery: true,
          maxRecoveryRetries: 1,
        },
      },
      {
        browserManager,
        llmClient,
        storageDir,
      }
    );

    expect(finalState.error).toBeNull();

    const filterRes = finalState.executionResults.find((r) => r.testId === 'TC-FILTER');
    const partialStepRes = finalState.executionResults.find(
      (r) => r.testId === 'TC-REC-PARTIAL-STEP'
    );
    const assertFailRes = finalState.executionResults.find(
      (r) => r.testId === 'TC-REC-ASSERT-FAIL'
    );
    const fullPassRes = finalState.executionResults.find(
      (r) => r.testId === 'TC-REC-FULL-PASS'
    );

    // 1. Positive & negative filter assertions passed
    expect(filterRes?.status, filterRes?.errorMessage).toBe('passed');

    // 2. Locator resolved at step 3, but subsequent step failed -> MUST NOT be marked recovered
    expect(partialStepRes?.status).toBe('failed');
    expect(partialStepRes?.originalStatus).toBe('failed');
    expect(partialStepRes?.recoveryStatus).toBe('unrecoverable');
    expect(partialStepRes?.recoveryAttemptStatus).toBe('locator_resolved_only');
    expect(partialStepRes?.recoveryExecutionStatus).toBe('failed');
    expect(partialStepRes?.finalStatus).toBe('failed');

    const partialAttempt = finalState.recoveryAttempts.find(
      (a) => a.testId === 'TC-REC-PARTIAL-STEP'
    );
    expect(partialAttempt?.status).toBe('failed');
    expect(partialAttempt?.locatorResolved).toBe(true);
    expect(partialAttempt?.recoveryExecutionStatus).toBe('partial_locator_only');

    // 3. Locator resolved + Delete clicked, but final assertion failed -> MUST NOT be marked recovered
    expect(assertFailRes?.status).toBe('failed');
    expect(assertFailRes?.recoveryStatus).toBe('unrecoverable');
    expect(assertFailRes?.recoveryAttemptStatus).toBe('locator_resolved_only');
    expect(assertFailRes?.finalStatus).toBe('failed');

    const assertFailAttempt = finalState.recoveryAttempts.find(
      (a) => a.testId === 'TC-REC-ASSERT-FAIL'
    );
    expect(assertFailAttempt?.status).toBe('failed');
    expect(assertFailAttempt?.locatorResolved).toBe(true);
    expect(assertFailAttempt?.assertionsPassed).toBe(false);
    expect(assertFailAttempt?.recoveryExecutionStatus).toBe('partial_locator_only');

    // 4. Full recovery completed ALL remaining steps AND final assertion -> recovered!
    expect(fullPassRes?.status).toBe('failed'); // Original failure preserved
    expect(fullPassRes?.originalStatus).toBe('failed');
    expect(fullPassRes?.recoveryStatus).toBe('recovered');
    expect(fullPassRes?.recoveryAttemptStatus).toBe('succeeded');
    expect(fullPassRes?.recoveryExecutionStatus).toBe('completed');
    expect(fullPassRes?.finalStatus).toBe('recovered');
    expect(fullPassRes?.recoverySteps?.length).toBe(5); // 2 setup + 2 main + 1 assertion
    expect(fullPassRes?.recoveryAssertionResults?.every((a) => a.status === 'passed')).toBe(
      true
    );

    // 5. Pass rate is NOT inflated by recovered tests (1 of 4 originally passed = 25%)
    expect(finalState.reportData?.summary.passedTests).toBe(1);
    expect(finalState.reportData?.summary.failedTests).toBe(3);
    expect(finalState.reportData?.summary.recoveredTests).toBe(1);
    expect(finalState.reportData?.summary.passRatePercent).toBe(25);

    const html = await fs.readFile(finalState.reportFiles!.htmlPath, 'utf-8');
    expect(html).toContain('Original Execution:');
    expect(html).toContain('Recovery Attempt:');
    expect(html).toContain('Recovery Execution:');
    expect(html).toContain('Final Test Status:');
    expect(html).toContain('locator_resolved_only');
    expect(html).toContain('Recovery Re-Executed Steps &amp; Final Assertions');
  });

  it('strips erroneous textbox role on static labels during planValidationNode', async () => {
    const res = await planValidationNode({
      runId: 'val-static-001',
      startedAt: new Date().toISOString(),
      config: { ...DEFAULT_RUN_CONFIG, targetUrl: `${baseUrl}/` },
      targetOrigin: new URL(baseUrl).origin,
      allowLocalTargets: true,
      discoveredPages: [
        {
          url: `${baseUrl}/`,
          title: 'Tasks',
          depth: 0,
          discoveredAt: new Date().toISOString(),
          metadata: {
            headings: [],
            landmarks: [],
            formCount: 0,
            linkCount: 0,
            buttonCount: 0,
            inputCount: 1,
            tableCount: 0,
            domHash: 'abc',
            loadTimeMs: 10,
            consoleErrors: [],
            networkErrors: [],
          },
          elements: [
            {
              elementId: 'el_static_label_item_1',
              pageUrl: `${baseUrl}/`,
              elementType: 'static_label',
              tagName: 'label',
              role: null,
              accessibleName: 'Sample',
              label: null,
              placeholder: null,
              visibleText: 'Sample',
              testId: 'item-title',
              isVisible: true,
              isEnabled: true,
              isRequired: false,
              isEditable: false,
              currentValue: null,
              checked: null,
              containerInfo: null,
              href: null,
              inputType: null,
              locators: [{ strategy: 'testid', value: 'item-title', confidence: 0.95 }],
            },
          ],
        },
      ],
      visitedUrls: [],
      testPlan: {
        applicationSummary: 'Demo task management application',
        inferredDomain: 'Tasks',
        coverageNotes: 'Covers static label validation',
        testCases: [
          {
            testId: 'TC-STATIC',
            name: 'Hover static label',
            description: 'Verifies static label keeps testid instead of textbox role.',
            category: 'ui',
            priority: 'Medium',
            startUrl: `${baseUrl}/`,
            steps: [
              {
                stepNumber: 1,
                action: 'hover',
                description: 'Hover label',
                target: {
                  elementId: 'el_static_label_item_1',
                  role: 'textbox',
                  description: 'Item title',
                },
                expectedResult: 'Label hovered',
              },
            ],
            expectedOutcome: 'Label hovered without textbox role',
          },
        ],
      },
      planValidationErrors: [],
      validatedTestCases: [],
      executionResults: [],
      failureAnalyses: [],
      recoveryPlans: [],
      recoveryAttempts: [],
      screenshots: [],
      agentStatuses: createInitialAgentStatuses(),
      logs: [],
      reportData: null,
      reportFiles: null,
      error: null,
      cancelled: false,
    });

    expect(res.validatedTestCases).toHaveLength(1);
    const stepTarget = res.validatedTestCases![0].steps[0].target;
    expect(stepTarget?.role).toBeUndefined();
    expect(stepTarget?.testId).toBe('item-title');
  });
});
