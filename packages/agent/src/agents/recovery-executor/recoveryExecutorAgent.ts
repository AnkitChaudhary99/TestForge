import type { LangGraphRunnableConfig } from '@langchain/langgraph';
import {
  normalizeUrl,
  type LogEntry,
  type RecoveryAttemptResult,
  type RecoveryPlanItem,
  type ScreenshotRecord,
  type StepExecutionResult,
  type StepPhase,
  type TargetSelector,
  type TestStepDefinition,
} from '@testforge/shared';
import type { Page } from 'playwright';
import type { BrowserManager, PageTelemetry } from '../../browser/browserManager.js';
import { getDefaultNavigationTimeoutMs } from '../../browser/browserManager.js';
import { inspectPage } from '../../browser/domInspector.js';
import { resolveContainerLocator } from '../../browser/locatorResolver.js';
import { sanitizeRecoveryAlternativeTarget } from '../recovery-planner/recoveryPlannerAgent.js';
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
import { executeSingleStep } from '../executor/stepRunner.js';

function summarizeTarget(target: TargetSelector | undefined): string {
  if (!target) return 'none';
  const parts: string[] = [];
  if (target.containerText) parts.push(`container="${target.containerText}"`);
  if (target.role) parts.push(`role=${target.role}`);
  if (target.accessibleName) parts.push(`name="${target.accessibleName}"`);
  if (target.label) parts.push(`label="${target.label}"`);
  if (target.placeholder) parts.push(`placeholder="${target.placeholder}"`);
  if (target.testId) parts.push(`testid="${target.testId}"`);
  if (target.text) parts.push(`text="${target.text}"`);
  if (target.cssFallback) parts.push(`css="${target.cssFallback}"`);
  return parts.length > 0 ? parts.join(', ') : target.description;
}

function normalizeControlName(raw: string | undefined): string {
  if (!raw) return '';
  return raw
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(
      /\b(the|a|an|for|input|field|textbox|searchbox|textarea|checkbox|select|dropdown|combobox|button|btn|control|validation|element|link)\b/g,
      ' '
    )
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function targetsReferToSameControl(
  a: TargetSelector | undefined,
  b: TargetSelector | undefined
): boolean {
  if (!a || !b) return false;
  if (a.elementId && b.elementId && a.elementId === b.elementId) return true;
  if (a.testId && b.testId && a.testId === b.testId) return true;
  if (a.cssFallback && b.cssFallback && a.cssFallback === b.cssFallback) return true;

  const aNames = [a.accessibleName, a.label, a.placeholder, a.text, a.description]
    .map(normalizeControlName)
    .filter((n) => n.length >= 2);
  const bNames = [b.accessibleName, b.label, b.placeholder, b.text, b.description]
    .map(normalizeControlName)
    .filter((n) => n.length >= 2);

  return aNames.some((an) => bNames.some((bn) => an === bn));
}

function buildRecoveryTarget(
  step: TestStepDefinition,
  plan: RecoveryPlanItem,
  domSnapshotSnippet?: string
): TargetSelector | undefined {
  const orig = step.action === 'assert' ? step.assertion?.target : step.target;

  if (plan.alternativeTarget) {
    const sanitized = sanitizeRecoveryAlternativeTarget(
      plan.alternativeTarget,
      domSnapshotSnippet,
      orig
    );
    if (sanitized) {
      return {
        ...sanitized,
        containerText: sanitized.containerText ?? orig?.containerText,
        containerRole: sanitized.containerRole ?? orig?.containerRole,
        containerSelector:
          sanitized.containerSelector ?? orig?.containerSelector,
      };
    }
  }

  if (!orig) return undefined;

  if (plan.strategy === 're_explore_and_resolve') {
    return {
      role: orig.role,
      accessibleName: orig.accessibleName,
      label: orig.label,
      placeholder: orig.placeholder,
      testId: orig.testId,
      text: orig.text,
      containerText: orig.containerText,
      containerRole: orig.containerRole,
      containerSelector: orig.containerSelector,
      description: orig.description,
    };
  }

  return orig;
}

export async function ensureRecoveryEntryState(
  page: Page,
  entryUrl: string,
  browserManager: BrowserManager,
  telemetry: PageTelemetry,
  timeoutMs: number
): Promise<Awaited<ReturnType<typeof inspectPage>>['elements']> {
  if (normalizeUrl(page.url()) !== normalizeUrl(entryUrl)) {
    await page.goto(entryUrl, {
      waitUntil: 'domcontentloaded',
      timeout: timeoutMs,
    });
    await browserManager.waitForPageStable(page);
  }
  const livePage = await inspectPage(page, 0, telemetry, 0);
  return livePage.elements;
}

export async function recoveryExecutorNode(
  state: TestForgeGraphState,
  langConfig?: LangGraphRunnableConfig
): Promise<Partial<TestForgeGraphState>> {
  const runtime = langConfig?.configurable as AgentRuntimeContext | undefined;
  const {
    runId,
    config,
    recoveryPlans,
    validatedTestCases,
    executionResults,
    discoveredPages,
    targetOrigin,
    allowLocalTargets,
  } = state;
  const logs: LogEntry[] = [];
  const newScreenshots: ScreenshotRecord[] = [];

  const actionablePlans = recoveryPlans.filter((p) => p.shouldAttempt);
  if (isCancelled(state, runtime) || actionablePlans.length === 0) {
    const skipped = await recordAgentStatus(
      runId,
      runtime,
      'recovery_executor',
      'skipped',
      actionablePlans.length === 0
        ? 'No recoverable failures scheduled.'
        : 'Skipped due to cancellation.'
    );
    return {
      recoveryAttempts: [],
      agentStatuses: { ...state.agentStatuses, recovery_executor: skipped },
    };
  }

  const running = await recordAgentStatus(
    runId,
    runtime,
    'recovery_executor',
    'running',
    `Executing bounded recovery for ${actionablePlans.length} test(s)`
  );

  const recoveryAttempts: RecoveryAttemptResult[] = [];
  const updatedResults = executionResults.map((r) => ({ ...r }));

  for (const plan of actionablePlans) {
    const tcDef = validatedTestCases.find((t) => t.testId === plan.testId);
    const resultIdx = updatedResults.findIndex((r) => r.testId === plan.testId);
    if (!tcDef || resultIdx === -1) continue;

    const tcResult = updatedResults[resultIdx];
    const failedStepNum = tcResult.failedStepNumber ?? 1;
    const allTcSteps = [
      ...(tcDef.setupSteps ?? []).map((s) => ({ ...s, phase: 'setup' as StepPhase })),
      ...tcDef.steps.map((s) => ({
        ...s,
        phase: (s.phase ??
          (s.action === 'assert' ? 'assertion' : 'main')) as StepPhase,
      })),
      ...(tcDef.cleanupSteps ?? []).map((s) => ({ ...s, phase: 'cleanup' as StepPhase })),
    ].map((s, idx) => ({ ...s, stepNumber: idx + 1 }));

    const origStepDef = allTcSteps.find((s) => s.stepNumber === failedStepNum);
    const origStepRes = tcResult.steps.find((s) => s.stepNumber === failedStepNum);
    const originalTarget =
      origStepDef?.action === 'assert'
        ? origStepDef.assertion?.target
        : origStepDef?.target;
    const originalLocator =
      origStepRes?.resolvedStrategy ||
      origStepRes?.attemptedStrategies?.[0] ||
      summarizeTarget(originalTarget);
    const proposedLocator =
      plan.strategy === 'establish_precondition_and_retry'
        ? `setupSteps(${plan.preconditionSetupSteps?.length ?? 0})`
        : summarizeTarget(
            sanitizeRecoveryAlternativeTarget(
              plan.alternativeTarget,
              tcResult.domSnapshotSnippet,
              originalTarget
            )
          );

    let fullTestRecovered = false;
    let anyLocatorResolvedOnly = false;
    let lastAttemptSteps: StepExecutionResult[] = [];
    let lastAttemptAssertions: StepExecutionResult[] = [];

    for (let attempt = 1; attempt <= plan.maxAttempts; attempt++) {
      if (isCancelled(state, runtime)) break;

      const attemptStart = Date.now();
      const { context, page, telemetry } =
        await runtime!.browserManager.createIsolatedContext();

      try {
        const navTimeout =
          config.timeoutMs && config.timeoutMs !== 25000
            ? config.timeoutMs
            : getDefaultNavigationTimeoutMs();
        const entryUrl =
          tcDef.startUrl ||
          (tcDef as { url?: string }).url ||
          state.config.targetUrl;

        await page.goto(entryUrl, {
          waitUntil: 'domcontentloaded',
          timeout: navTimeout,
        });
        await runtime!.browserManager.waitForPageStable(page);

        if (plan.strategy === 'reload_and_replay') {
          await page.reload({ waitUntil: 'domcontentloaded', timeout: navTimeout });
          await runtime!.browserManager.waitForPageStable(page);
        }

        const initialElements =
          discoveredPages.find((p) => p.url === entryUrl)?.elements ?? [];
        const livePage = await inspectPage(page, 0, telemetry, 0);
        let currentElements =
          livePage.elements.length > 0 ? livePage.elements : initialElements;

        const reExecutedSteps: StepExecutionResult[] = [];
        let allStepsPassed = true;
        let lastError = '';
        let resolvedStrategy: string | undefined;
        let locatorResolvedAtFailedStep = false;
        let preconditionFailed = false;

        if (
          plan.strategy === 'establish_precondition_and_retry' &&
          plan.preconditionSetupSteps &&
          plan.preconditionSetupSteps.length > 0
        ) {
          // Ensure page is explicitly back at initial entry URL before running setupSteps
          const refreshedEntryElements = await ensureRecoveryEntryState(
            page,
            entryUrl,
            runtime!.browserManager,
            telemetry,
            navTimeout
          );
          if (refreshedEntryElements.length > 0) {
            currentElements = refreshedEntryElements;
          }

          for (const prepStep of plan.preconditionSetupSteps) {
            const prepExec = await executeSingleStep(prepStep, {
              page,
              browserManager: runtime!.browserManager,
              telemetry,
              elements: currentElements,
              targetOrigin,
              allowLocalTargets,
              timeoutMs: config.timeoutMs,
            });
            prepExec.result.phase = 'setup';
            currentElements = prepExec.updatedElements;
            if (prepExec.result.status === 'failed') {
              preconditionFailed = true;
              allStepsPassed = false;
              lastError = `Recovery precondition setup step failed: ${prepExec.result.errorMessage}`;
              break;
            }
          }
          if (allStepsPassed) {
            // If precondition setup navigated to a different sub-route than Step 1's entry URL
            // (and Step 1 replays from the start URL), navigate back before replaying from Step 1.
            if (normalizeUrl(page.url()) !== normalizeUrl(entryUrl)) {
              const resetElements = await ensureRecoveryEntryState(
                page,
                entryUrl,
                runtime!.browserManager,
                telemetry,
                navTimeout
              );
              if (resetElements.length > 0) {
                currentElements = resetElements;
              }
            } else {
              const refreshed = await inspectPage(page, 0, telemetry, 0);
              currentElements = refreshed.elements;
            }
          }
        }

        if (allStepsPassed) {
          let recoveredControlOverride:
            | { origTarget: TargetSelector; resolvedTarget: TargetSelector }
            | undefined;

          for (let idx = 0; idx < allTcSteps.length; idx++) {
            const step = allTcSteps[idx];
            const stepTarget =
              step.action === 'assert' ? step.assertion?.target : step.target;
            let overrideTarget: TargetSelector | undefined;

            if (step.stepNumber === failedStepNum) {
              if (plan.waitMs && plan.waitMs > 0) {
                await page.waitForTimeout(Math.min(plan.waitMs, 5000));
              }

              const refreshed = await inspectPage(page, 0, telemetry, 0);
              currentElements = refreshed.elements;

              overrideTarget = buildRecoveryTarget(
                step,
                plan,
                tcResult.domSnapshotSnippet
              );

              if (
                overrideTarget?.containerText ||
                overrideTarget?.containerRole ||
                overrideTarget?.containerSelector
              ) {
                const parentCheck = await resolveContainerLocator(page, {
                  containerText: overrideTarget.containerText,
                  containerRole: overrideTarget.containerRole,
                  containerSelector: overrideTarget.containerSelector,
                });
                if (!parentCheck) {
                  preconditionFailed = true;
                  allStepsPassed = false;
                  lastError = `Precondition not satisfied: required parent element (${
                    overrideTarget.containerText ||
                    overrideTarget.containerRole ||
                    overrideTarget.containerSelector
                  }) does not exist on the page.`;
                  reExecutedSteps.push({
                    stepNumber: step.stepNumber,
                    phase: step.phase,
                    action: step.action,
                    targetSummary:
                      overrideTarget.description || step.description,
                    input: step.input,
                    expectedResult: step.expectedResult,
                    actualResult: lastError,
                    status: 'failed',
                    errorMessage: lastError,
                    durationMs: 0,
                  });
                  for (let rem = idx + 1; rem < allTcSteps.length; rem++) {
                    const remStep = allTcSteps[rem];
                    reExecutedSteps.push({
                      stepNumber: remStep.stepNumber,
                      phase: remStep.phase,
                      action: remStep.action,
                      targetSummary:
                        remStep.target?.description || remStep.description,
                      input: remStep.input,
                      expectedResult: remStep.expectedResult,
                      actualResult: 'Skipped due to unmet recovery precondition',
                      status: 'skipped',
                      durationMs: 0,
                    });
                  }
                  break;
                }
              }
            } else if (
              step.stepNumber > failedStepNum &&
              recoveredControlOverride &&
              stepTarget &&
              targetsReferToSameControl(
                recoveredControlOverride.origTarget,
                stepTarget
              )
            ) {
              overrideTarget = {
                ...recoveredControlOverride.resolvedTarget,
                containerText:
                  stepTarget.containerText ??
                  recoveredControlOverride.resolvedTarget.containerText,
                containerRole:
                  stepTarget.containerRole ??
                  recoveredControlOverride.resolvedTarget.containerRole,
                containerSelector:
                  stepTarget.containerSelector ??
                  recoveredControlOverride.resolvedTarget.containerSelector,
                description:
                  stepTarget.description ||
                  recoveredControlOverride.resolvedTarget.description,
              };
            }

            const stepExec = await executeSingleStep(step, {
              page,
              browserManager: runtime!.browserManager,
              telemetry,
              elements: currentElements,
              targetOrigin,
              allowLocalTargets,
              timeoutMs: config.timeoutMs,
              overrideTarget,
            });
            stepExec.result.phase = step.phase;
            reExecutedSteps.push(stepExec.result);
            currentElements = stepExec.updatedElements;

            if (stepExec.result.status === 'failed') {
              allStepsPassed = false;
              lastError =
                stepExec.result.errorMessage ?? 'Step failed during recovery';
              for (let rem = idx + 1; rem < allTcSteps.length; rem++) {
                const remStep = allTcSteps[rem];
                reExecutedSteps.push({
                  stepNumber: remStep.stepNumber,
                  phase: remStep.phase,
                  action: remStep.action,
                  targetSummary:
                    remStep.target?.description || remStep.description,
                  input: remStep.input,
                  expectedResult: remStep.expectedResult,
                  actualResult: 'Skipped due to step failure during recovery',
                  status: 'skipped',
                  durationMs: 0,
                });
              }
              break;
            }

            if (step.stepNumber === failedStepNum) {
              resolvedStrategy = stepExec.result.resolvedStrategy;
              locatorResolvedAtFailedStep = true;
              if (stepTarget && overrideTarget) {
                recoveredControlOverride = {
                  origTarget: stepTarget,
                  resolvedTarget: overrideTarget,
                };
              }
            }
          }
        }

        const expectedRemainingTotal = allTcSteps.filter(
          (s) => s.stepNumber >= failedStepNum
        ).length;
        const remainingStepsExecuted = reExecutedSteps.filter(
          (s) => s.stepNumber >= failedStepNum && s.status !== 'skipped'
        ).length;
        const remainingStepsPassed = reExecutedSteps.filter(
          (s) => s.stepNumber >= failedStepNum && s.status === 'passed'
        ).length;

        const finalAssertionResults = reExecutedSteps.filter(
          (s) => s.phase === 'assertion' || s.action === 'assert'
        );
        const allAssertionsPassed = finalAssertionResults.every(
          (a) => a.status === 'passed'
        );
        const completeExecutionPassed =
          allStepsPassed &&
          reExecutedSteps.length === allTcSteps.length &&
          remainingStepsPassed === expectedRemainingTotal &&
          allAssertionsPassed;

        if (locatorResolvedAtFailedStep && !completeExecutionPassed) {
          anyLocatorResolvedOnly = true;
        }

        const shot = await runtime!.browserManager
          .captureScreenshot(
            page,
            runId,
            `${tcDef.testId}-recovery-${attempt}`,
            tcDef.testId,
            failedStepNum
          )
          .catch(() => null);
        if (shot) {
          newScreenshots.push(shot);
          await runtime?.onPersistScreenshot?.(runId, shot).catch(() => undefined);
        }

        const scopeLabel = plan.recoveryScope ?? 'locator';
        const recoveryExecutionStatus: RecoveryAttemptResult['recoveryExecutionStatus'] =
          completeExecutionPassed
            ? 'completed'
            : locatorResolvedAtFailedStep
              ? 'partial_locator_only'
              : 'failed';

        const summaryDetails = [
          `Scope: ${scopeLabel}`,
          `Original: [${originalLocator}]`,
          proposedLocator !== 'none' ? `Proposed: [${proposedLocator}]` : null,
          resolvedStrategy ? `Actual: [${resolvedStrategy}]` : null,
          `Remaining steps passed: ${remainingStepsPassed}/${expectedRemainingTotal}`,
          `Assertions passed: ${
            finalAssertionResults.filter((a) => a.status === 'passed').length
          }/${finalAssertionResults.length}`,
        ]
          .filter(Boolean)
          .join(' | ');

        const attemptResult: RecoveryAttemptResult = {
          testId: tcDef.testId,
          attemptNumber: attempt,
          strategy: plan.strategy,
          recoveryScope: scopeLabel,
          status: completeExecutionPassed ? 'recovered' : 'failed',
          recoveryExecutionStatus,
          locatorResolved: locatorResolvedAtFailedStep,
          remainingStepsExecuted,
          remainingStepsTotal: expectedRemainingTotal,
          assertionsPassed: allAssertionsPassed,
          result: completeExecutionPassed
            ? `Full test recovered on attempt ${attempt} using ${plan.strategy} (${summaryDetails})`
            : locatorResolvedAtFailedStep
              ? `Locator resolved at step ${failedStepNum}, but complete test failed: ${lastError} (${summaryDetails})`
              : `Attempt ${attempt} failed: ${lastError} (${summaryDetails})`,
          durationMs: Date.now() - attemptStart,
          originalLocator,
          proposedLocator: proposedLocator !== 'none' ? proposedLocator : undefined,
          actualRecoveryLocator: resolvedStrategy,
          resolvedStrategy,
          reExecutedSteps,
          finalAssertionResults,
          screenshotPath: shot?.publicUrl,
        };
        recoveryAttempts.push(attemptResult);
        lastAttemptSteps = reExecutedSteps;
        lastAttemptAssertions = finalAssertionResults;

        await emitRunEvent(
          runId,
          runtime,
          'recovery:attempt_completed',
          `${tcDef.testId} recovery attempt ${attempt} [${scopeLabel}]: ${
            completeExecutionPassed
              ? 'RECOVERED'
              : locatorResolvedAtFailedStep
                ? 'LOCATOR_RESOLVED_BUT_TEST_FAILED'
                : 'FAILED'
          }`,
          'recovery_executor',
          { attempt: attemptResult }
        );

        logs.push(
          await createLogEntry(
            runId,
            runtime,
            completeExecutionPassed ? 'info' : 'warn',
            `${tcDef.testId} recovery attempt #${attempt}: ${attemptResult.result}`,
            'recovery_executor'
          )
        );

        if (completeExecutionPassed) {
          fullTestRecovered = true;
          break;
        }
        if (preconditionFailed) {
          break;
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        recoveryAttempts.push({
          testId: tcDef.testId,
          attemptNumber: attempt,
          strategy: plan.strategy,
          recoveryScope: plan.recoveryScope ?? 'none',
          status: 'failed',
          recoveryExecutionStatus: 'failed',
          locatorResolved: false,
          result: `Recovery execution error: ${errMsg}`,
          durationMs: Date.now() - attemptStart,
          originalLocator,
          proposedLocator: proposedLocator !== 'none' ? proposedLocator : undefined,
        });
      } finally {
        await context.close().catch(() => undefined);
      }
    }

    // Preserve original failure status (`status: 'failed'`), and only mark
    // recoveryStatus='recovered' when ALL remaining steps and assertions succeeded.
    updatedResults[resultIdx] = {
      ...tcResult,
      originalStatus: tcResult.originalStatus ?? tcResult.status,
      recoveryStatus: fullTestRecovered ? 'recovered' : 'unrecoverable',
      recoveryAttemptStatus: fullTestRecovered
        ? 'succeeded'
        : anyLocatorResolvedOnly
          ? 'locator_resolved_only'
          : 'failed',
      recoveryExecutionStatus: fullTestRecovered ? 'completed' : 'failed',
      finalStatus: fullTestRecovered ? 'recovered' : 'failed',
      recoverySteps: lastAttemptSteps,
      recoveryAssertionResults: lastAttemptAssertions,
    };
  }

  for (let i = 0; i < updatedResults.length; i++) {
    if (
      updatedResults[i].status === 'failed' &&
      updatedResults[i].recoveryStatus === 'skipped'
    ) {
      updatedResults[i].originalStatus =
        updatedResults[i].originalStatus ?? updatedResults[i].status;
      updatedResults[i].recoveryStatus = 'unrecoverable';
      updatedResults[i].recoveryAttemptStatus = 'not_attempted';
      updatedResults[i].recoveryExecutionStatus = 'not_executed';
      updatedResults[i].finalStatus = 'failed';
    }
  }

  if (runtime?.onPersistRecoveryAttempts) {
    await runtime.onPersistRecoveryAttempts(runId, recoveryAttempts, updatedResults);
  }

  const recoveredCount = updatedResults.filter(
    (r) => r.recoveryStatus === 'recovered'
  ).length;
  const completed = await recordAgentStatus(
    runId,
    runtime,
    'recovery_executor',
    'completed',
    `Recovery finished: ${recoveredCount} full test(s) recovered, ${
      actionablePlans.length - recoveredCount
    } unrecoverable.`,
    { recoveredCount, attemptsCount: recoveryAttempts.length }
  );

  return {
    executionResults: updatedResults,
    recoveryAttempts,
    screenshots: newScreenshots,
    logs,
    agentStatuses: {
      ...state.agentStatuses,
      recovery_executor: { ...running, ...completed, startedAt: running.startedAt },
    },
  };
}
