import type { LangGraphRunnableConfig } from '@langchain/langgraph';
import type {
  DiscoveredElement,
  ExecutionStateSnapshot,
  LogEntry,
  NavigationDiagnostics,
  ScreenshotRecord,
  StepExecutionResult,
  StepPhase,
  TestCaseExecutionResult,
  TestStepDefinition,
} from '@testforge/shared';
import { inspectPage } from '../../browser/domInspector.js';
import type {
  AgentRuntimeContext,
  TestForgeGraphState,
} from '../../state/graphState.js';
import {
  createLogEntry,
  emitRunEvent,
  isCancelled,
  recordAgentStatus,
} from '../../utils/runtimeHelpers.js';
import { executeSingleStep } from './stepRunner.js';

function getStepPhase(step: TestStepDefinition, fallback: StepPhase): StepPhase {
  if (step.phase) return step.phase;
  if (fallback === 'main' && step.action === 'assert') return 'assertion';
  return fallback;
}

export async function testExecutorNode(
  state: TestForgeGraphState,
  langConfig?: LangGraphRunnableConfig
): Promise<Partial<TestForgeGraphState>> {
  const runtime = langConfig?.configurable as AgentRuntimeContext | undefined;
  const {
    runId,
    config,
    validatedTestCases,
    discoveredPages,
    targetOrigin,
    allowLocalTargets,
  } = state;
  const logs: LogEntry[] = [];
  const newScreenshots: ScreenshotRecord[] = [];
  const executionResults: TestCaseExecutionResult[] = [];

  if (
    isCancelled(state, runtime) ||
    state.error ||
    validatedTestCases.length === 0
  ) {
    const skipped = await recordAgentStatus(
      runId,
      runtime,
      'executor',
      'skipped',
      state.error
        ? `Skipped executor due to prior error: ${state.error}`
        : 'Skipped executor (cancelled or no validated tests).'
    );
    return {
      executionResults,
      agentStatuses: { ...state.agentStatuses, executor: skipped },
    };
  }

  const running = await recordAgentStatus(
    runId,
    runtime,
    'executor',
    'running',
    `Executing ${validatedTestCases.length} isolated test case(s) on ${config.browser}`
  );

  for (let i = 0; i < validatedTestCases.length; i++) {
    const tc = validatedTestCases[i];

    if (isCancelled(state, runtime)) {
      executionResults.push({
        testId: tc.testId,
        name: tc.name,
        description: tc.description,
        category: tc.category,
        priority: tc.priority,
        status: 'skipped',
        originalStatus: 'skipped',
        recoveryStatus: 'skipped',
        recoveryAttemptStatus: 'not_attempted',
        recoveryExecutionStatus: 'not_executed',
        finalStatus: 'skipped',
        durationMs: 0,
        requiredState: tc.requiredState,
        preconditions: tc.preconditions,
        steps: [],
        consoleErrors: [],
        networkErrors: [],
        diagnostics: [],
        screenshotPaths: [],
        errorMessage: 'Cancelled by user',
      });
      continue;
    }

    // NOTE: Do not skip execution upfront when completenessStatus !== 'complete' if steps might
    // genuinely fail (failures must still flow to Failure Analyzer and Recovery Planner).
    // Instead, enforce the completeness gate post-execution so an incomplete/weak test can
    // never be marked as "passed" merely because actions ran without browser errors.

    // Enforce explicit dependency checks if declared.
    if (tc.dependsOn && tc.dependsOn.length > 0) {
      const unmetDep = tc.dependsOn.find((depId) => {
        const depRes = executionResults.find((r) => r.testId === depId);
        return !depRes || depRes.status !== 'passed';
      });
      if (unmetDep) {
        const skippedRes: TestCaseExecutionResult = {
          testId: tc.testId,
          name: tc.name,
          description: tc.description,
          category: tc.category,
          priority: tc.priority,
          status: 'skipped',
          originalStatus: 'skipped',
          recoveryStatus: 'skipped',
          recoveryAttemptStatus: 'not_attempted',
          recoveryExecutionStatus: 'not_executed',
          finalStatus: 'skipped',
          durationMs: 0,
          requiredState: tc.requiredState,
          preconditions: tc.preconditions,
          steps: [],
          consoleErrors: [],
          networkErrors: [],
          diagnostics: [],
          screenshotPaths: [],
          errorMessage: `Skipped because explicit dependency "${unmetDep}" did not pass`,
        };
        executionResults.push(skippedRes);
        await runtime?.onPersistTestResult?.(runId, skippedRes).catch(() => undefined);
        logs.push(
          await createLogEntry(
            runId,
            runtime,
            'warn',
            `${tc.testId} skipped due to unmet dependency ${unmetDep}`,
            'executor'
          )
        );
        continue;
      }
    }

    await emitRunEvent(
      runId,
      runtime,
      'executor:test_started',
      `[${i + 1}/${validatedTestCases.length}] Running ${tc.testId}: ${tc.name} (${
        tc.isolationMode ?? 'isolated'
      })`,
      'executor',
      {
        testId: tc.testId,
        name: tc.name,
        index: i + 1,
        total: validatedTestCases.length,
        isolationMode: tc.isolationMode ?? 'isolated',
      }
    );

    const tcStart = Date.now();
    const { context, page, telemetry } =
      await runtime!.browserManager.createIsolatedContext();

    const setupDefs = (tc.setupSteps ?? []).map((s) => ({
      ...s,
      phase: 'setup' as StepPhase,
    }));
    const mainAndAssertDefs = tc.steps.map((s) => ({
      ...s,
      phase: getStepPhase(s, 'main'),
    }));
    const cleanupDefs = (tc.cleanupSteps ?? []).map((s) => ({
      ...s,
      phase: 'cleanup' as StepPhase,
    }));

    const combinedDefs = [...setupDefs, ...mainAndAssertDefs, ...cleanupDefs].map(
      (s, idx) => ({ ...s, stepNumber: idx + 1 })
    );

    const stepResults: StepExecutionResult[] = [];
    const setupResults: StepExecutionResult[] = [];
    const mainResults: StepExecutionResult[] = [];
    const assertionResults: StepExecutionResult[] = [];
    const cleanupResults: StepExecutionResult[] = [];
    const tcScreenshots: string[] = [];

    let failedStepNumber: number | undefined;
    let failedPhase: StepPhase | undefined;
    let errorMessage: string | undefined;
    let domSnapshotSnippet: string | undefined;
    let setupSucceeded = true;
    let executionStateBeforeTest: ExecutionStateSnapshot | undefined;
    let navigationDiagnostics: NavigationDiagnostics | undefined;

    try {
      const navRes = await runtime!.browserManager.navigateWithDiagnostics(
        page,
        tc.startUrl,
        {
          timeoutMs: config.timeoutMs,
          maxTransientRetries: 1,
        }
      );
      navigationDiagnostics = navRes;

      if (navRes.initialFailureMessage && !navRes.failureMessage) {
        logs.push(
          await createLogEntry(
            runId,
            runtime,
            'warn',
            `${tc.testId} initial navigation encountered transient issue (${navRes.initialFailureMessage}); succeeded on bounded retry`,
            'executor'
          )
        );
      }

      if (navRes.failureMessage) {
        if (!page.isClosed()) {
          const navShot = await runtime!.browserManager
            .captureScreenshot(
              page,
              runId,
              `${tc.testId}-nav-fail`,
              tc.testId,
              1
            )
            .catch(() => null);
          if (navShot) {
            tcScreenshots.push(navShot.publicUrl);
            newScreenshots.push(navShot);
            await runtime?.onPersistScreenshot
              ?.(runId, navShot)
              .catch(() => undefined);
          }
          domSnapshotSnippet = await page
            .evaluate(() => document.body?.innerHTML.slice(0, 3500) || '')
            .catch(() => '');
        }

        const environmentBlocked =
          navRes.isCloudflareOrQueue ||
          navRes.isServerError ||
          navRes.isTimeout ||
          Boolean(navRes.networkErrorCode);

        const navFailSteps: StepExecutionResult[] = combinedDefs.map((s) => ({
          stepNumber: s.stepNumber,
          phase: s.phase,
          action: s.action,
          targetSummary: s.target?.description || s.description,
          input: s.input,
          expectedResult: s.expectedResult,
          actualResult:
            'Skipped: initial navigation failed before test interactions executed',
          status: 'skipped',
          durationMs: 0,
        }));

        const navResult: TestCaseExecutionResult = {
          testId: tc.testId,
          name: tc.name,
          description: tc.description,
          category: tc.category,
          priority: tc.priority,
          status: 'failed',
          originalStatus: 'failed',
          recoveryStatus: 'skipped',
          recoveryAttemptStatus: 'not_attempted',
          recoveryExecutionStatus: 'not_executed',
          finalStatus: 'failed',
          completenessStatus:
            environmentBlocked || navRes.failureMessage
              ? 'not_evaluated'
              : tc.completenessStatus ?? 'complete',
          environmentBlocked,
          noTestInteractionExecuted: true,
          navigationDiagnostics: navRes,
          durationMs: Date.now() - tcStart,
          requiredState: tc.requiredState,
          preconditions: tc.preconditions,
          setupSucceeded: false,
          steps: navFailSteps,
          consoleErrors: [...telemetry.consoleErrors],
          networkErrors: [...telemetry.networkErrors],
          diagnostics: [...telemetry.diagnostics],
          dialogsHandled: [...telemetry.dialogs],
          screenshotPaths: tcScreenshots,
          failedStepNumber: 1,
          failedPhase: 'setup',
          errorMessage: navRes.failureMessage,
          domSnapshotSnippet,
        };

        executionResults.push(navResult);
        await runtime?.onPersistTestResult
          ?.(runId, navResult)
          .catch(() => undefined);
        logs.push(
          await createLogEntry(
            runId,
            runtime,
            'warn',
            `${tc.testId} initial navigation failed (${
              navRes.isTimeout
                ? 'navigation_timeout'
                : navRes.isCloudflareOrQueue || navRes.isServerError
                  ? 'environment_or_network_failure'
                  : 'navigation_error'
            }): ${navRes.failureMessage}`,
            'executor'
          )
        );
        await emitRunEvent(
          runId,
          runtime,
          'executor:test_completed',
          `${tc.testId} FAILED at navigation (${navRes.failureMessage})`,
          'executor',
          { testId: tc.testId, status: 'failed', environmentBlocked }
        );
        continue;
      }

      await runtime!.browserManager.waitForPageStable(page);

      const initialPageData = discoveredPages.find((p) => p.url === tc.startUrl);
      const liveInspect = await inspectPage(page, 0, telemetry, 0);
      executionStateBeforeTest = {
        url: liveInspect.url,
        title: liveInspect.title,
        visibleElementCount: liveInspect.elements.filter((e) => e.isVisible).length,
        domHash: liveInspect.metadata.domHash,
        isolationMode: tc.isolationMode ?? 'isolated',
        dependsOn: tc.dependsOn,
      };

      let currentElements: DiscoveredElement[] =
        liveInspect.elements.length > 0
          ? liveInspect.elements
          : initialPageData?.elements ?? [];

      const nonCleanupCount = setupDefs.length + mainAndAssertDefs.length;
      const fillHistory: Array<{
        target: NonNullable<typeof combinedDefs[number]['target']>;
        targetSummary: string;
      }> = [];
      let abortedEarly = false;

      for (let sIdx = 0; sIdx < combinedDefs.length; sIdx++) {
        const step = combinedDefs[sIdx];
        const phase = step.phase ?? 'main';

        if (phase === 'cleanup') continue;
        if (abortedEarly) continue;

        if (
          (step.action === 'fill' || step.action === 'clear' || step.action === 'select_option') &&
          step.target
        ) {
          fillHistory.push({
            target: step.target,
            targetSummary: step.target.description || step.description,
          });
        }

        const { result, updatedElements } = await executeSingleStep(step, {
          page,
          browserManager: runtime!.browserManager,
          telemetry,
          elements: currentElements,
          targetOrigin,
          allowLocalTargets,
          timeoutMs: config.timeoutMs,
          lastFillTargets: fillHistory,
        });
        result.phase = phase;
        currentElements = updatedElements;

        if (
          result.status === 'passed' &&
          config.captureInteractionScreenshots &&
          ['click', 'submit', 'navigate'].includes(step.action)
        ) {
          const shot = await runtime!.browserManager
            .captureScreenshot(
              page,
              runId,
              `${tc.testId}-${phase}-step-${step.stepNumber}`,
              tc.testId,
              step.stepNumber
            )
            .catch(() => null);
          if (shot) {
            result.screenshotPath = shot.publicUrl;
            tcScreenshots.push(shot.publicUrl);
            newScreenshots.push(shot);
            await runtime?.onPersistScreenshot?.(runId, shot).catch(() => undefined);
          }
        }

        if (result.status === 'failed') {
          if (phase === 'setup') {
            setupSucceeded = false;
          }

          if (!page.isClosed()) {
            const failShot = await runtime!.browserManager
              .captureScreenshot(
                page,
                runId,
                `${tc.testId}-fail-${phase}-step-${step.stepNumber}`,
                tc.testId,
                step.stepNumber
              )
              .catch(() => null);
            if (failShot) {
              result.screenshotPath = failShot.publicUrl;
              tcScreenshots.push(failShot.publicUrl);
              newScreenshots.push(failShot);
              await runtime?.onPersistScreenshot
                ?.(runId, failShot)
                .catch(() => undefined);
            }
          }

          failedStepNumber = step.stepNumber;
          failedPhase = phase;
          errorMessage = result.errorMessage;
          domSnapshotSnippet = await page
            .evaluate(() => document.body?.innerHTML.slice(0, 3500) || '')
            .catch(() => '');

          stepResults.push(result);
          if (phase === 'setup') setupResults.push(result);
          else if (phase === 'assertion') assertionResults.push(result);
          else mainResults.push(result);

          logs.push(
            await createLogEntry(
              runId,
              runtime,
              'warn',
              `${tc.testId} [${phase.toUpperCase()}] step ${step.stepNumber} failed (${result.action}): ${result.errorMessage}${
                result.attemptedStrategies?.length
                  ? ` | Attempted: ${result.attemptedStrategies.join('; ')}`
                  : ''
              }`,
              'executor'
            )
          );
          await emitRunEvent(
            runId,
            runtime,
            'executor:step_completed',
            `${tc.testId} [${phase.toUpperCase()}] step ${step.stepNumber} failed: ${result.errorMessage}`,
            'executor',
            { testId: tc.testId, step: result }
          );

          for (let rem = sIdx + 1; rem < nonCleanupCount; rem++) {
            const remStep = combinedDefs[rem];
            const remPhase = remStep.phase ?? 'main';
            const skippedStep: StepExecutionResult = {
              stepNumber: remStep.stepNumber,
              phase: remPhase,
              action: remStep.action,
              targetSummary: remStep.target?.description || remStep.description,
              input: remStep.input,
              expectedResult: remStep.expectedResult,
              actualResult:
                phase === 'setup'
                  ? 'Skipped because setup preconditions failed'
                  : 'Skipped due to earlier step failure',
              status: 'skipped',
              durationMs: 0,
            };
            stepResults.push(skippedStep);
            if (remPhase === 'setup') setupResults.push(skippedStep);
            else if (remPhase === 'assertion') assertionResults.push(skippedStep);
            else mainResults.push(skippedStep);
          }
          abortedEarly = true;
          break;
        }

        stepResults.push(result);
        if (phase === 'setup') setupResults.push(result);
        else if (phase === 'assertion') assertionResults.push(result);
        else mainResults.push(result);

        logs.push(
          await createLogEntry(
            runId,
            runtime,
            'debug',
            `${tc.testId} [${phase.toUpperCase()}] step ${step.stepNumber} passed${
              result.resolvedStrategy ? ` via ${result.resolvedStrategy}` : ''
            }`,
            'executor'
          )
        );
        await emitRunEvent(
          runId,
          runtime,
          'executor:step_completed',
          `${tc.testId} [${phase.toUpperCase()}] step ${step.stepNumber} passed`,
          'executor',
          { testId: tc.testId, step: result }
        );
      }

      for (let cIdx = nonCleanupCount; cIdx < combinedDefs.length; cIdx++) {
        const cStep = combinedDefs[cIdx];
        const { result, updatedElements } = await executeSingleStep(cStep, {
          page,
          browserManager: runtime!.browserManager,
          telemetry,
          elements: currentElements,
          targetOrigin,
          allowLocalTargets,
          timeoutMs: config.timeoutMs,
          lastFillTargets: fillHistory,
        });
        result.phase = 'cleanup';
        currentElements = updatedElements;
        stepResults.push(result);
        cleanupResults.push(result);
      }

      const allStepsSucceeded = failedStepNumber === undefined;
      const isIncompletePassBlock =
        allStepsSucceeded &&
        Boolean(tc.completenessStatus && tc.completenessStatus !== 'complete');
      const completenessNotice = isIncompletePassBlock
        ? `Test steps ran without browser errors, but objective was classified [${tc.completenessStatus}] and blocked from passing: ${
            tc.completenessIssues?.join('; ') || 'missing post-action verification assertions.'
          }`
        : undefined;
      const passed = allStepsSucceeded && !isIncompletePassBlock;
      if (completenessNotice) {
        errorMessage = completenessNotice;
      }

      const tcResult: TestCaseExecutionResult = {
        testId: tc.testId,
        name: tc.name,
        description: tc.description,
        category: tc.category,
        priority: tc.priority,
        status: isIncompletePassBlock ? 'skipped' : passed ? 'passed' : 'failed',
        originalStatus: isIncompletePassBlock ? 'skipped' : passed ? 'passed' : 'failed',
        recoveryStatus: passed || isIncompletePassBlock ? 'not_needed' : 'skipped',
        recoveryAttemptStatus: 'not_attempted',
        recoveryExecutionStatus: 'not_executed',
        finalStatus: isIncompletePassBlock
          ? 'incomplete'
          : passed
            ? 'passed'
            : 'failed',
        completenessStatus: tc.completenessStatus ?? 'complete',
        completenessIssues: tc.completenessIssues,
        navigationDiagnostics,
        durationMs: Date.now() - tcStart,
        requiredState: tc.requiredState,
        preconditions: tc.preconditions,
        executionStateBeforeTest,
        setupSucceeded,
        setupSteps: setupResults,
        mainSteps: mainResults,
        assertionSteps: assertionResults,
        cleanupSteps: cleanupResults,
        steps: stepResults,
        consoleErrors: [...telemetry.consoleErrors],
        networkErrors: [...telemetry.networkErrors],
        diagnostics: [...telemetry.diagnostics],
        dialogsHandled: [...telemetry.dialogs],
        screenshotPaths: tcScreenshots,
        failedStepNumber,
        failedPhase,
        errorMessage,
        domSnapshotSnippet,
      };

      executionResults.push(tcResult);
      if (runtime?.onPersistTestResult) {
        await runtime.onPersistTestResult(runId, tcResult);
      }

      await emitRunEvent(
        runId,
        runtime,
        'executor:test_completed',
        `${tc.testId} ${tcResult.status.toUpperCase()} (${tcResult.durationMs}ms)`,
        'executor',
        {
          testId: tc.testId,
          status: tcResult.status,
          setupSucceeded,
          durationMs: tcResult.durationMs,
        }
      );

      logs.push(
        await createLogEntry(
          runId,
          runtime,
          passed ? 'info' : 'warn',
          `${tc.testId} "${tc.name}" ${tcResult.status} in ${tcResult.durationMs}ms (setup=${setupSucceeded ? 'ok' : 'failed'})${
            errorMessage ? ` — ${errorMessage}` : ''
          }`,
          'executor'
        )
      );
    } catch (tcErr) {
      const errMsg = tcErr instanceof Error ? tcErr.message : String(tcErr);
      if (!page.isClosed()) {
        const errShot = await runtime!.browserManager
          .captureScreenshot(
            page,
            runId,
            `${tc.testId}-crash`,
            tc.testId,
            failedStepNumber ?? 1
          )
          .catch(() => null);
        if (errShot) {
          tcScreenshots.push(errShot.publicUrl);
          newScreenshots.push(errShot);
          await runtime?.onPersistScreenshot
            ?.(runId, errShot)
            .catch(() => undefined);
        }
        domSnapshotSnippet =
          domSnapshotSnippet ??
          (await page
            .evaluate(() => document.body?.innerHTML.slice(0, 3500) || '')
            .catch(() => ''));
      }

      const tcResult: TestCaseExecutionResult = {
        testId: tc.testId,
        name: tc.name,
        description: tc.description,
        category: tc.category,
        priority: tc.priority,
        status: 'failed',
        originalStatus: 'failed',
        recoveryStatus: 'skipped',
        recoveryAttemptStatus: 'not_attempted',
        recoveryExecutionStatus: 'not_executed',
        finalStatus: 'failed',
        completenessStatus: tc.completenessStatus ?? 'complete',
        navigationDiagnostics,
        durationMs: Date.now() - tcStart,
        requiredState: tc.requiredState,
        preconditions: tc.preconditions,
        executionStateBeforeTest,
        setupSucceeded,
        setupSteps: setupResults,
        mainSteps: mainResults,
        assertionSteps: assertionResults,
        cleanupSteps: cleanupResults,
        steps: stepResults,
        consoleErrors: [...telemetry.consoleErrors],
        networkErrors: [...telemetry.networkErrors],
        diagnostics: [...telemetry.diagnostics],
        dialogsHandled: [...telemetry.dialogs],
        screenshotPaths: tcScreenshots,
        failedStepNumber: failedStepNumber ?? 1,
        failedPhase: failedPhase ?? 'main',
        errorMessage: errMsg,
        domSnapshotSnippet,
      };
      executionResults.push(tcResult);
      await runtime?.onPersistTestResult?.(runId, tcResult).catch(() => undefined);
      logs.push(
        await createLogEntry(runId, runtime, 'error', `${tc.testId} crashed: ${errMsg}`, 'executor')
      );
    } finally {
      await context.close().catch(() => undefined);
    }
  }

  const passedCount = executionResults.filter((r) => r.status === 'passed').length;
  const failedCount = executionResults.filter((r) => r.status === 'failed').length;
  const incompleteCount = executionResults.filter(
    (r) => r.finalStatus === 'incomplete'
  ).length;

  const completed = await recordAgentStatus(
    runId,
    runtime,
    'executor',
    'completed',
    `Executed ${executionResults.length} test(s): ${passedCount} passed, ${failedCount} failed${
      incompleteCount ? `, ${incompleteCount} incomplete` : ''
    }.`,
    {
      total: executionResults.length,
      passed: passedCount,
      failed: failedCount,
      incomplete: incompleteCount,
    }
  );

  return {
    executionResults,
    screenshots: newScreenshots,
    logs,
    agentStatuses: {
      ...state.agentStatuses,
      executor: { ...running, ...completed, startedAt: running.startedAt },
    },
  };
}
