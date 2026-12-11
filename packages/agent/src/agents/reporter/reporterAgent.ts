import fs from 'node:fs/promises';
import path from 'node:path';
import type { LangGraphRunnableConfig } from '@langchain/langgraph';
import {
  FAILURE_CATEGORY_LABELS,
  hasConfiguredAuth,
  resolveRunAuthMode,
  type FailureCategory,
  type LogEntry,
  type TestReportData,
} from '@testforge/shared';
import type {
  AgentRuntimeContext,
  TestForgeGraphState,
} from '../../state/graphState.js';
import {
  createLogEntry,
  emitRunEvent,
  recordAgentStatus,
} from '../../utils/runtimeHelpers.js';

const ENVIRONMENT_FAILURE_CATEGORIES = new Set<FailureCategory>([
  'environment_network_failure',
  'environment_or_network_failure',
  'navigation_timeout',
  'network_failure',
  'browser_environment_issue',
]);

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildHtmlReport(report: TestReportData): string {
  const { summary } = report;
  const statusBadge = (status: string) => {
    const colors: Record<string, string> = {
      passed: '#10b981',
      failed: '#f43f5e',
      skipped: '#71717a',
      incomplete: '#f59e0b',
      recovered: '#f59e0b',
    };
    const bg = colors[status] ?? '#6366f1';
    return `<span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600;background:${bg}22;color:${bg};border:1px solid ${bg}55;text-transform:uppercase;">${escapeHtml(
      status
    )}</span>`;
  };

  const renderStepTable = (
    title: string,
    steps: TestReportData['testResults'][number]['steps'] | undefined
  ) => {
    if (!steps || steps.length === 0) return '';
    return `
      <div style="margin-top:12px;">
        <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.08em;color:#818cf8;font-weight:700;margin-bottom:4px;">${escapeHtml(
          title
        )} (${steps.length})</div>
        <table style="width:100%;border-collapse:collapse;font-size:13px;">
          <thead>
            <tr style="border-bottom:1px solid #27272a;color:#a1a1aa;text-align:left;">
              <th style="padding:6px;">#</th>
              <th style="padding:6px;">Action</th>
              <th style="padding:6px;">Target</th>
              <th style="padding:6px;">Actual Result</th>
              <th style="padding:6px;">Status</th>
            </tr>
          </thead>
          <tbody>
            ${steps
              .map(
                (s) => `
              <tr style="border-bottom:1px solid #27272a55;">
                <td style="padding:6px;color:#a1a1aa;">${s.stepNumber}</td>
                <td style="padding:6px;color:#e4e4e7;font-family:monospace;">${escapeHtml(s.action)}</td>
                <td style="padding:6px;color:#d4d4d8;">${escapeHtml(s.targetSummary)}</td>
                <td style="padding:6px;color:#d4d4d8;">${escapeHtml(s.actualResult)}</td>
                <td style="padding:6px;">${statusBadge(s.status)}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>`;
  };

  const failureByTestId = new Map(
    report.failureAnalyses.map((f) => [f.testId, f])
  );

  const testRows = report.testResults
    .map((t) => {
      const fa = failureByTestId.get(t.testId);
      const setupList = t.setupSteps ?? t.steps.filter((s) => s.phase === 'setup');
      const mainList = t.mainSteps ?? t.steps.filter((s) => !s.phase || s.phase === 'main');
      const assertList = t.assertionSteps ?? t.steps.filter((s) => s.phase === 'assertion');
      const cleanupList = t.cleanupSteps ?? t.steps.filter((s) => s.phase === 'cleanup');
      const setupLabel =
        setupList.length === 0
          ? 'No setup required'
          : t.setupSucceeded === false
            ? 'Setup Failed'
            : 'Setup Passed';
      const origStatus = t.originalStatus ?? t.status;
      const attemptStatus =
        t.recoveryAttemptStatus ??
        (t.recoveryStatus === 'recovered'
          ? 'succeeded'
          : t.recoveryStatus === 'unrecoverable'
            ? 'failed'
            : 'not_attempted');
      const execStatus =
        t.recoveryExecutionStatus ??
        (t.recoveryStatus === 'recovered'
          ? 'completed'
          : t.recoveryStatus === 'unrecoverable'
            ? 'failed'
            : 'not_executed');
      const finalStatus =
        t.finalStatus ??
        (t.recoveryStatus === 'recovered' ? 'recovered' : origStatus);

      const cosmeticCount = (t.diagnostics ?? []).filter(
        (d) => d.isCosmeticThirdParty
      ).length;
      const relevantDiagCount = (t.diagnostics ?? []).filter(
        (d) => d.isRelevantToTest
      ).length;

      return `
      <div style="background:#18181b;border:1px solid #27272a;border-radius:10px;padding:16px;margin-bottom:14px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
          <div>
            <strong style="color:#f4f4f5;font-size:15px;">${escapeHtml(t.testId)}: ${escapeHtml(t.name)}</strong>
            <div style="color:#a1a1aa;font-size:13px;margin-top:4px;">${escapeHtml(t.description)}</div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            ${statusBadge(finalStatus)}
            ${t.environmentBlocked ? '<span style="padding:2px 8px;border-radius:999px;font-size:11px;background:#78350f44;color:#fcd34d;border:1px solid #b45309;">ENV BLOCKED</span>' : ''}
            ${fa ? `<span style="padding:2px 8px;border-radius:999px;font-size:11px;background:#88133744;color:#fda4af;border:1px solid #881337;">${escapeHtml(FAILURE_CATEGORY_LABELS[fa.category] ?? fa.category)}</span>` : ''}
            <span style="color:#a1a1aa;font-size:12px;">${escapeHtml(t.priority)} · ${t.durationMs}ms</span>
          </div>
        </div>
        <div style="margin-top:10px;padding:10px;border-radius:8px;background:#09090b;border:1px solid #27272a;font-size:12px;color:#d4d4d8;display:grid;gap:4px;">
          <div>
            <strong>Original Execution:</strong> ${escapeHtml(origStatus)} ·
            <strong>Recovery Attempt:</strong> ${escapeHtml(attemptStatus)} ·
            <strong>Recovery Execution:</strong> ${escapeHtml(execStatus)} ·
            <strong>Final Test Status:</strong> ${escapeHtml(finalStatus)}
          </div>
          <div><strong>Required State:</strong> ${escapeHtml(t.requiredState || 'Initial application state')} · <strong>Setup Status:</strong> ${escapeHtml(setupLabel)} · <strong>Alignment Validation:</strong> ${escapeHtml(t.completenessStatus || 'complete')}</div>
          ${t.completenessIssues?.length ? `<div style="color:#fbbf24;"><strong>Alignment Validation Issues:</strong> ${t.completenessIssues.map((i) => escapeHtml(i)).join('; ')}</div>` : ''}
          ${t.dialogsHandled?.length ? `<div style="color:#93c5fd;"><strong>Dialogs Handled:</strong> ${t.dialogsHandled.map((d) => escapeHtml(d)).join('; ')}</div>` : ''}
          ${t.navigationDiagnostics?.failureMessage ? `<div style="color:#fda4af;"><strong>Navigation Diagnostics:</strong> ${escapeHtml(t.navigationDiagnostics.failureMessage)} (HTTP ${t.navigationDiagnostics.httpStatus ?? t.navigationDiagnostics.statusCode ?? 'N/A'}, providerBlock=${Boolean(t.navigationDiagnostics.providerBlockDetected)}, timeoutPhase=${escapeHtml(t.navigationDiagnostics.timeoutPhase ?? 'none')})</div>` : ''}
          ${t.preconditions?.length ? `<div><strong>Preconditions:</strong> ${t.preconditions.map((p) => escapeHtml(p)).join('; ')}</div>` : ''}
          ${t.executionStateBeforeTest ? `<div><strong>Execution State Before Test:</strong> ${escapeHtml(t.executionStateBeforeTest.isolationMode)} context at <code>${escapeHtml(t.executionStateBeforeTest.url)}</code> (${t.executionStateBeforeTest.visibleElementCount} visible initial elements)</div>` : ''}
          ${(cosmeticCount > 0 || relevantDiagCount > 0) ? `<div><strong>Diagnostics:</strong> ${relevantDiagCount} test-relevant, ${cosmeticCount} cosmetic/third-party (mixed-content/assets, non-fatal)</div>` : ''}
        </div>
        ${renderStepTable('Setup Steps', setupList)}
        ${renderStepTable('Main Test Steps', mainList)}
        ${renderStepTable('Assertions', assertList)}
        ${renderStepTable('Cleanup Steps', cleanupList)}
        ${renderStepTable('Recovery Re-Executed Steps & Final Assertions', t.recoverySteps)}
      </div>`;
    })
    .join('');

  const failureBlocks =
    report.failureAnalyses.length === 0
      ? '<p style="color:#a1a1aa;">No failures occurred during this run.</p>'
      : report.failureAnalyses
          .map(
            (f) => `
        <div style="background:#1f1216;border:1px solid #881337;border-radius:10px;padding:16px;margin-bottom:12px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong style="color:#fda4af;">${escapeHtml(f.testId)} (Step ${f.failedStepNumber}) — ${escapeHtml(
              FAILURE_CATEGORY_LABELS[f.category] ?? f.category
            )}</strong>
            <span style="color:#fbbf24;font-size:12px;">Confidence: ${escapeHtml(f.confidence)} · ${escapeHtml(f.certainty)}</span>
          </div>
          <p style="color:#e4e4e7;margin:8px 0;">${escapeHtml(f.explanation)}</p>
          <div style="font-size:13px;color:#d4d4d8;">
            <div><strong>Expected:</strong> ${escapeHtml(f.expected)}</div>
            <div><strong>Actual:</strong> ${escapeHtml(f.actual)}</div>
            <div><strong>Root Cause:</strong> ${escapeHtml(f.rootCause)}</div>
            <div><strong>Recommendation:</strong> ${escapeHtml(f.recommendation)}</div>
          </div>
        </div>`
          )
          .join('');

  const recoveryBlocks =
    report.recoveryAttempts.length === 0
      ? '<p style="color:#a1a1aa;">No recovery attempts were executed.</p>'
      : report.recoveryAttempts
          .map(
            (ra) => `
        <div style="background:#18181b;border:1px solid #27272a;border-radius:10px;padding:14px;margin-bottom:10px;font-size:13px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong style="color:#f4f4f5;">${escapeHtml(ra.testId)} — Attempt #${ra.attemptNumber} (${escapeHtml(ra.strategy)}${ra.recoveryScope ? ` · scope: ${escapeHtml(ra.recoveryScope)}` : ''})</strong>
            ${statusBadge(ra.status)}
          </div>
          <div style="color:#d4d4d8;margin-top:6px;">${escapeHtml(ra.result)}</div>
          <div style="color:#a1a1aa;margin-top:6px;font-family:monospace;font-size:12px;">
            ${ra.recoveryExecutionStatus ? `<div>Execution Status: ${escapeHtml(ra.recoveryExecutionStatus)} (Locator resolved: ${ra.locatorResolved ? 'yes' : 'no'}, Remaining steps: ${ra.remainingStepsExecuted ?? 0}/${ra.remainingStepsTotal ?? 0}, Assertions passed: ${ra.assertionsPassed ? 'yes' : 'no'})</div>` : ''}
            ${ra.originalLocator ? `<div>Original: ${escapeHtml(ra.originalLocator)}</div>` : ''}
            ${ra.proposedLocator ? `<div>Proposed: ${escapeHtml(ra.proposedLocator)}</div>` : ''}
            ${ra.actualRecoveryLocator ? `<div>Actual: ${escapeHtml(ra.actualRecoveryLocator)}</div>` : ''}
          </div>
        </div>`
          )
          .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>TestForge Report - ${escapeHtml(summary.runId)}</title>
</head>
<body style="margin:0;padding:32px;background:#09090b;color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;line-height:1.5;">
  <div style="max-width:1100px;margin:0 auto;">
    <header style="border-bottom:1px solid #27272a;padding-bottom:20px;margin-bottom:24px;">
      <div style="font-size:12px;letter-spacing:0.12em;color:#818cf8;font-weight:700;">TESTFORGE AUTONOMOUS QA REPORT</div>
      <h1 style="margin:6px 0 4px;font-size:26px;">${escapeHtml(summary.targetUrl)}</h1>
      <div style="color:#a1a1aa;font-size:13px;">Run ID: <code>${escapeHtml(summary.runId)}</code> · Domain: ${escapeHtml(
    report.inferredDomain
  )} · Duration: ${(summary.totalDurationMs / 1000).toFixed(2)}s</div>
    </header>

    <section style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:24px;">
      <div style="background:#18181b;border:1px solid #27272a;border-radius:10px;padding:14px;">
        <div style="color:#a1a1aa;font-size:12px;">Generated</div>
        <div style="font-size:22px;font-weight:700;">${summary.generatedTestCases}</div>
      </div>
      <div style="background:#18181b;border:1px solid #27272a;border-radius:10px;padding:14px;">
        <div style="color:#a1a1aa;font-size:12px;">Completed</div>
        <div style="font-size:22px;font-weight:700;">${summary.completedTestCases}</div>
      </div>
      <div style="background:#18181b;border:1px solid #27272a;border-radius:10px;padding:14px;">
        <div style="color:#a1a1aa;font-size:12px;">Original Passed</div>
        <div style="font-size:22px;font-weight:700;color:#10b981;">${summary.passedTests}</div>
      </div>
      <div style="background:#18181b;border:1px solid #27272a;border-radius:10px;padding:14px;">
        <div style="color:#a1a1aa;font-size:12px;">Original Failed</div>
        <div style="font-size:22px;font-weight:700;color:#f43f5e;">${summary.failedTests}</div>
      </div>
      <div style="background:#18181b;border:1px solid #27272a;border-radius:10px;padding:14px;">
        <div style="color:#a1a1aa;font-size:12px;">Recovered</div>
        <div style="font-size:22px;font-weight:700;color:#f59e0b;">${summary.recoveredTests}</div>
      </div>
      <div style="background:#18181b;border:1px solid #27272a;border-radius:10px;padding:14px;">
        <div style="color:#a1a1aa;font-size:12px;">Final Passes</div>
        <div style="font-size:22px;font-weight:700;color:#34d399;">${summary.finalPassesAfterRecovery}</div>
      </div>
      <div style="background:#18181b;border:1px solid #27272a;border-radius:10px;padding:14px;">
        <div style="color:#a1a1aa;font-size:12px;">Env Blocked</div>
        <div style="font-size:22px;font-weight:700;color:#fbbf24;">${summary.environmentBlockedTests}</div>
      </div>
      <div style="background:#18181b;border:1px solid #27272a;border-radius:10px;padding:14px;">
        <div style="color:#a1a1aa;font-size:12px;">Incomplete</div>
        <div style="font-size:22px;font-weight:700;color:#fb923c;">${summary.incompleteTests}</div>
      </div>
      <div style="background:#18181b;border:1px solid #27272a;border-radius:10px;padding:14px;">
        <div style="color:#a1a1aa;font-size:12px;">App Failures</div>
        <div style="font-size:22px;font-weight:700;color:#fb7185;">${summary.applicationFailures}</div>
      </div>
      <div style="background:#18181b;border:1px solid #27272a;border-radius:10px;padding:14px;">
        <div style="color:#a1a1aa;font-size:12px;">Pass Rate</div>
        <div style="font-size:22px;font-weight:700;">${summary.passRatePercent}%</div>
      </div>
      <div style="background:#18181b;border:1px solid #27272a;border-radius:10px;padding:14px;">
        <div style="color:#a1a1aa;font-size:12px;">Completeness</div>
        <div style="font-size:22px;font-weight:700;color:#818cf8;">${summary.completenessRatePercent}%</div>
      </div>
    </section>

    <div style="background:#1e1b4b55;border:1px solid #4338ca;border-radius:10px;padding:14px;margin-bottom:24px;font-size:13px;color:#c7d2fe;">
      <div><strong>Pass Rate Formula:</strong> <code>${escapeHtml(summary.passRateFormula)}</code></div>
      <div style="margin-top:4px;"><strong>Coverage Scope Notice:</strong> ${escapeHtml(summary.coverageDisclaimer)}</div>
    </div>

    <section style="margin-bottom:28px;">
      <h2 style="font-size:18px;margin-bottom:10px;">Application Summary</h2>
      <p style="color:#d4d4d8;">${escapeHtml(report.applicationSummary)}</p>
    </section>

    <section style="margin-bottom:28px;">
      <h2 style="font-size:18px;margin-bottom:12px;">Test Results (${report.testResults.length})</h2>
      ${testRows || '<p style="color:#a1a1aa;">No tests were executed.</p>'}
    </section>

    <section style="margin-bottom:28px;">
      <h2 style="font-size:18px;margin-bottom:12px;">Failure Analysis (${report.failureAnalyses.length})</h2>
      ${failureBlocks}
    </section>

    <section style="margin-bottom:28px;">
      <h2 style="font-size:18px;margin-bottom:12px;">Recovery Attempts (${report.recoveryAttempts.length})</h2>
      ${recoveryBlocks}
    </section>

    <section>
      <h2 style="font-size:18px;margin-bottom:10px;">Recommendations</h2>
      <ul style="color:#d4d4d8;padding-left:20px;">
        ${summary.recommendations.map((r) => `<li style="margin-bottom:6px;">${escapeHtml(r)}</li>`).join('')}
      </ul>
    </section>
  </div>
</body>
</html>`;
}

export async function reportGeneratorNode(
  state: TestForgeGraphState,
  langConfig?: LangGraphRunnableConfig
): Promise<Partial<TestForgeGraphState>> {
  const runtime = langConfig?.configurable as AgentRuntimeContext | undefined;
  const {
    runId,
    config,
    startedAt,
    discoveredPages,
    testPlan,
    executionResults,
    failureAnalyses,
    recoveryAttempts,
    screenshots,
    error,
  } = state;
  const logs: LogEntry[] = [];

  const running = await recordAgentStatus(
    runId,
    runtime,
    'reporter',
    'running',
    'Compiling HTML and JSON test reports'
  );

  const endTime = new Date().toISOString();
  const totalDurationMs = Math.max(
    0,
    new Date(endTime).getTime() - new Date(startedAt).getTime()
  );

  const analysisByTestId = new Map(failureAnalyses.map((f) => [f.testId, f]));

  const generatedTestCases =
    executionResults.length || state.validatedTestCases.length;
  const weakAssertionTests = executionResults.filter(
    (r) => r.completenessStatus === 'weak_assertion'
  ).length;
  const incompleteTests = executionResults.filter(
    (r) =>
      r.finalStatus === 'incomplete' ||
      ((r.originalStatus ?? r.status) !== 'failed' &&
        Boolean(
          r.completenessStatus &&
            r.completenessStatus !== 'complete' &&
            r.completenessStatus !== 'not_evaluated'
        ))
  ).length;
  const passedTests = executionResults.filter(
    (r) =>
      (r.originalStatus ?? r.status) === 'passed' &&
      r.finalStatus !== 'incomplete'
  ).length;
  const failedTests = executionResults.filter(
    (r) => (r.originalStatus ?? r.status) === 'failed'
  ).length;
  const recoveredTests = executionResults.filter(
    (r) => r.recoveryStatus === 'recovered'
  ).length;
  const finalPassesAfterRecovery = passedTests + recoveredTests;
  const skippedTests = executionResults.filter(
    (r) => r.status === 'skipped' && r.finalStatus !== 'incomplete'
  ).length;
  const environmentBlockedTests = executionResults.filter((r) => {
    if (r.environmentBlocked) return true;
    const fa = analysisByTestId.get(r.testId);
    return Boolean(fa && ENVIRONMENT_FAILURE_CATEGORIES.has(fa.category));
  }).length;
  const applicationFailures = executionResults.filter((r) => {
    if ((r.originalStatus ?? r.status) !== 'failed') return false;
    if (r.environmentBlocked) return false;
    const fa = analysisByTestId.get(r.testId);
    if (fa && ENVIRONMENT_FAILURE_CATEGORIES.has(fa.category)) return false;
    return true;
  }).length;
  const completedTestCases = executionResults.filter(
    (r) =>
      r.finalStatus !== 'incomplete' &&
      r.status !== 'skipped' &&
      !r.noTestInteractionExecuted
  ).length;

  const denominator = passedTests + failedTests + incompleteTests;
  const passRatePercent =
    denominator > 0 ? Math.round((passedTests / denominator) * 100) : 0;
  const completenessRatePercent =
    generatedTestCases > 0
      ? Math.round(((generatedTestCases - incompleteTests) / generatedTestCases) * 100)
      : 0;
  const passRateFormula =
    'originalPassedTests / (originalPassedTests + originalFailedTests + incompleteTests)';

  const discoveredElementsCount = discoveredPages.reduce(
    (acc, p) => acc + p.elements.length,
    0
  );

  const recommendations: string[] = [];
  for (const fa of failureAnalyses) {
    recommendations.push(`[${fa.testId}] ${fa.recommendation}`);
  }
  if (incompleteTests > 0) {
    recommendations.push(
      `${incompleteTests} generated test(s) were flagged incomplete due to missing assertions or unverified objectives and were excluded from passing counts.`
    );
  }
  if (error) {
    recommendations.push(`Run terminated with workflow error: ${error}`);
  }
  if (recommendations.length === 0) {
    recommendations.push(
      'All executed scenarios passed without failure. Consider expanding exploration depth or testing authenticated user journeys for deeper coverage.'
    );
  }

  const coverageDisclaimer = `Original pass rate (${passRatePercent}% = ${passedTests}/${denominator}) measures only generated test cases across ${discoveredPages.length} explored page(s) (${discoveredElementsCount} discovered elements), excluding incomplete tests from passes and separating ${environmentBlockedTests} environment-blocked test(s) from ${applicationFailures} application-level failure(s). It does NOT guarantee full application coverage or absence of untested flows.`;

  const reportData: TestReportData = {
    summary: {
      projectName: 'TestForge',
      targetUrl: config.targetUrl,
      runId,
      startTime: startedAt,
      endTime,
      totalDurationMs,
      generatedTestCases,
      completedTestCases,
      passedTests,
      failedTests,
      finalPassesAfterRecovery,
      skippedTests,
      recoveredTests,
      environmentBlockedTests,
      incompleteTests,
      weakAssertionTests,
      applicationFailures,
      passRatePercent,
      completenessRatePercent,
      passRateFormula,
      exploredPagesCount: discoveredPages.length,
      discoveredElementsCount,
      authenticated: hasConfiguredAuth(config.auth),
      authMode: resolveRunAuthMode(config.auth),
      coverageDisclaimer,
      recommendations,
    },
    applicationSummary:
      testPlan?.applicationSummary ??
      (error
        ? `Exploration/planning halted: ${error}`
        : 'Summary unavailable.'),
    inferredDomain: testPlan?.inferredDomain ?? 'Unknown',
    exploredPages: discoveredPages.map((p) => ({
      url: p.url,
      title: p.title,
      depth: p.depth,
      elementsCount: p.elements.length,
    })),
    testResults: executionResults,
    failureAnalyses,
    recoveryAttempts,
    screenshots,
  };

  const storageDir = runtime?.storageDir || path.resolve(process.cwd(), 'storage');
  const reportDir = path.resolve(storageDir, 'reports', runId);
  await fs.mkdir(reportDir, { recursive: true });

  const jsonPath = path.join(reportDir, 'report.json');
  const htmlPath = path.join(reportDir, 'report.html');

  await fs.writeFile(jsonPath, JSON.stringify(reportData, null, 2), 'utf-8');
  await fs.writeFile(htmlPath, buildHtmlReport(reportData), 'utf-8');

  if (runtime?.onPersistReport) {
    await runtime.onPersistReport(runId, reportData, { htmlPath, jsonPath });
  }

  await emitRunEvent(
    runId,
    runtime,
    'reporter:report_generated',
    `Generated HTML & JSON reports (${passedTests} passed, ${failedTests} failed, ${recoveredTests} recovered, ${incompleteTests} incomplete, ${environmentBlockedTests} env-blocked)`,
    'reporter',
    { summary: reportData.summary }
  );

  logs.push(
    await createLogEntry(
      runId,
      runtime,
      'info',
      `Reports written to ${reportDir}`,
      'reporter'
    )
  );

  const completed = await recordAgentStatus(
    runId,
    runtime,
    'reporter',
    'completed',
    `Report generated (${passRatePercent}% original pass rate, ${completenessRatePercent}% completeness).`,
    {
      passRatePercent,
      completenessRatePercent,
      incompleteTests,
      environmentBlockedTests,
      htmlPath,
      jsonPath,
    }
  );

  return {
    reportData,
    reportFiles: { htmlPath, jsonPath },
    logs,
    agentStatuses: {
      ...state.agentStatuses,
      reporter: { ...running, ...completed, startedAt: running.startedAt },
    },
  };
}
