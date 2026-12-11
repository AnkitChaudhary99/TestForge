import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Prisma } from '@prisma/client';
import {
  AuthenticationError,
  BrowserManager,
  GeminiClient,
  runTestForgeWorkflow,
  type AgentRuntimeContext,
} from '@testforge/agent';
import {
  AGENT_NAMES,
  hasConfiguredAuth,
  resolveRunAuthMode,
  sanitizeRunConfigForStorage,
  validateTargetUrl,
  type AgentStatusRecord,
  type DiscoveredPage,
  type FailureAnalysisResult,
  type LogEntry,
  type RecoveryAttemptResult,
  type RunConfiguration,
  type RunEvent,
  type ScreenshotRecord,
  type TestCaseDefinition,
  type TestCaseExecutionResult,
  type TestReportData,
} from '@testforge/shared';
import { env } from '../config/env.js';
import { prisma } from '../db/prisma.js';
import { runEventBus } from '../events/runEventBus.js';
import { HttpError } from '../middleware/errorHandler.js';

function toJson(val: unknown): Prisma.InputJsonValue {
  return val as Prisma.InputJsonValue;
}

class RunOrchestratorService {
  private readonly activeControllers = new Map<string, AbortController>();

  async createAndStartRun(configInput: RunConfiguration, userId?: string) {
    const urlCheck = validateTargetUrl(configInput.targetUrl, {
      allowLocalTargets: env.allowLocalTargets,
    });
    if (!urlCheck.valid || !urlCheck.normalizedUrl || !urlCheck.origin) {
      throw new HttpError(400, urlCheck.reason || 'Invalid target URL');
    }

    if (!env.geminiApiKey || env.geminiApiKey === 'your-gemini-api-key-here') {
      throw new HttpError(
        503,
        'GEMINI_API_KEY is not configured on the backend server. Please set it in .env.'
      );
    }

    if (configInput.auth?.loginUrl?.trim()) {
      const loginUrlCheck = validateTargetUrl(configInput.auth.loginUrl.trim(), {
        allowLocalTargets: env.allowLocalTargets,
      });
      if (!loginUrlCheck.valid) {
        throw new HttpError(
          400,
          loginUrlCheck.reason || 'Invalid or blocked authentication loginUrl'
        );
      }
    }

    const normalizedConfig: RunConfiguration = {
      ...configInput,
      targetUrl: urlCheck.normalizedUrl,
    };
    const sanitizedForStorage = sanitizeRunConfigForStorage(normalizedConfig);

    const run = await prisma.testRun.create({
      data: {
        userId: userId ?? null,
        targetUrl: normalizedConfig.targetUrl,
        status: 'queued',
        configuration: toJson(sanitizedForStorage),
        agentExecutions: {
          create: AGENT_NAMES.map((agentName) => ({
            agentName,
            status: 'waiting',
          })),
        },
      },
      include: {
        agentExecutions: true,
      },
    });

    const controller = new AbortController();
    this.activeControllers.set(run.id, controller);

    // Execute workflow asynchronously without blocking the HTTP response.
    void this.executeRun(run.id, normalizedConfig, urlCheck.origin, controller);

    return run;
  }

  private async executeRun(
    runId: string,
    config: RunConfiguration,
    targetOrigin: string,
    controller: AbortController
  ): Promise<void> {
    const startedAt = new Date();
    const logDir = path.resolve(env.storageDir, 'logs');
    const logFile = path.join(logDir, `${runId}.jsonl`);
    await fs.mkdir(logDir, { recursive: true }).catch(() => undefined);

    try {
      await prisma.testRun.update({
        where: { id: runId },
        data: { status: 'running', startedAt },
      });

      const sanitizedConfig = sanitizeRunConfigForStorage(config);
      const startEvent: RunEvent = {
        id: crypto.randomUUID(),
        runId,
        type: 'run:started',
        timestamp: startedAt.toISOString(),
        message: `Test run started for ${config.targetUrl}`,
        payload: { config: sanitizedConfig },
      };
      runEventBus.publish(startEvent);

      const extraAllowedOrigins: string[] = [];
      if (config.auth?.loginUrl) {
        const authCheck = validateTargetUrl(config.auth.loginUrl, {
          allowLocalTargets: env.allowLocalTargets,
        });
        if (authCheck.valid && authCheck.origin) {
          extraAllowedOrigins.push(authCheck.origin);
        }
      }

      const browserManager = new BrowserManager({
        browserType: config.browser,
        timeoutMs: config.timeoutMs,
        navigationTimeoutMs: Math.max(config.timeoutMs, env.navigationTimeoutMs),
        targetOrigin,
        extraAllowedOrigins,
        allowLocalTargets: env.allowLocalTargets,
        storageDir: env.storageDir,
      });

      const llmClient = new GeminiClient(env.geminiApiKey, env.geminiModel);

      const runtime: AgentRuntimeContext = {
        browserManager,
        llmClient,
        storageDir: env.storageDir,
        abortSignal: controller.signal,
        onEvent: (event) => {
          runEventBus.publish(event);
        },
        onPersistAgentStatus: async (rId, record: AgentStatusRecord) => {
          await prisma.agentExecution.upsert({
            where: {
              runId_agentName: { runId: rId, agentName: record.agentName },
            },
            create: {
              runId: rId,
              agentName: record.agentName,
              status: record.status,
              message: record.message,
              startedAt: record.startedAt ? new Date(record.startedAt) : null,
              completedAt: record.completedAt
                ? new Date(record.completedAt)
                : null,
              output: record.outputSummary ? toJson(record.outputSummary) : undefined,
            },
            update: {
              status: record.status,
              message: record.message,
              ...(record.startedAt
                ? { startedAt: new Date(record.startedAt) }
                : {}),
              ...(record.completedAt
                ? { completedAt: new Date(record.completedAt) }
                : {}),
              ...(record.outputSummary
                ? { output: toJson(record.outputSummary) }
                : {}),
            },
          });
        },
        onPersistLog: async (rId, entry: LogEntry) => {
          await fs
            .appendFile(logFile, `${JSON.stringify(entry)}\n`, 'utf-8')
            .catch(() => undefined);
          await prisma.executionLog.create({
            data: {
              runId: rId,
              timestamp: new Date(entry.timestamp),
              level: entry.level,
              agentName: entry.agent,
              message: entry.message,
              data: entry.data ? toJson(entry.data) : undefined,
            },
          });
        },
        onPersistExploration: async (rId, pages: DiscoveredPage[]) => {
          for (const page of pages) {
            await prisma.discoveredPage.create({
              data: {
                runId: rId,
                url: page.url,
                title: page.title,
                depth: page.depth,
                pageMetadata: toJson({
                  ...page.metadata,
                  screenshotPath: page.screenshotPath,
                }),
                discoveredAt: new Date(page.discoveredAt),
                elements: {
                  create: page.elements.map((el) => ({
                    elementKey: el.elementId,
                    elementType: el.elementType,
                    role: el.role,
                    accessibleName: el.accessibleName,
                    label: el.label,
                    placeholder: el.placeholder,
                    visibleText: el.visibleText,
                    testId: el.testId,
                    locatorMetadata: toJson(el.locators),
                    properties: toJson({
                      tagName: el.tagName,
                      isVisible: el.isVisible,
                      isEnabled: el.isEnabled,
                      isRequired: el.isRequired,
                      currentValue: el.currentValue,
                      checked: el.checked,
                      containerInfo: el.containerInfo,
                      containerText: el.containerText,
                      revealOnHover: el.revealOnHover,
                      discoveryState: el.discoveryState ?? 'initial',
                      revealedByAction: el.revealedByAction,
                      href: el.href,
                      inputType: el.inputType,
                      options: el.options,
                    }),
                  })),
                },
              },
            });
          }
        },
        onPersistTestPlan: async (rId, testCases: TestCaseDefinition[]) => {
          for (const tc of testCases) {
            const combinedSteps = [
              ...(tc.setupSteps ?? []).map((s) => ({
                ...s,
                phase: 'setup' as const,
              })),
              ...tc.steps.map((s) => ({
                ...s,
                phase: s.phase ?? (s.action === 'assert' ? ('assertion' as const) : ('main' as const)),
              })),
              ...(tc.cleanupSteps ?? []).map((s) => ({
                ...s,
                phase: 'cleanup' as const,
              })),
            ].map((s, idx) => ({ ...s, stepNumber: idx + 1 }));

            await prisma.testCase.create({
              data: {
                runId: rId,
                testId: tc.testId,
                name: tc.name,
                description: tc.description,
                category: tc.category,
                priority: tc.priority,
                status: 'pending',
                recoveryStatus: 'not_needed',
                startUrl: tc.startUrl,
                expectedOutcome: tc.expectedOutcome,
                steps: {
                  create: combinedSteps.map((s) => ({
                    stepNumber: s.stepNumber,
                    action: s.action,
                    target: toJson({
                      ...(s.target ?? {}),
                      _phase: s.phase,
                      _requiredState: tc.requiredState,
                      _preconditions: tc.preconditions,
                    }),
                    input: s.input,
                    expectedResult: s.expectedResult,
                    status: 'pending',
                  })),
                },
              },
            });
          }
        },
        onPersistTestResult: async (rId, result: TestCaseExecutionResult) => {
          const tcRow = await prisma.testCase.findUnique({
            where: { runId_testId: { runId: rId, testId: result.testId } },
          });
          if (!tcRow) return;

          await prisma.testCase.update({
            where: { id: tcRow.id },
            data: {
              status: result.status,
              recoveryStatus: result.recoveryStatus,
              duration: result.durationMs,
            },
          });

          for (const step of result.steps) {
            await prisma.testStep.updateMany({
              where: { testCaseId: tcRow.id, stepNumber: step.stepNumber },
              data: {
                actualResult: step.actualResult,
                status: step.status,
                errorMessage: step.errorMessage,
                resolvedStrategy: step.resolvedStrategy,
                durationMs: step.durationMs,
              },
            });
          }
        },
        onPersistFailureAnalyses: async (
          rId,
          analyses: FailureAnalysisResult[]
        ) => {
          for (const analysis of analyses) {
            const tcRow = await prisma.testCase.findUnique({
              where: { runId_testId: { runId: rId, testId: analysis.testId } },
            });
            if (!tcRow) continue;

            await prisma.failureAnalysis.upsert({
              where: { testCaseId: tcRow.id },
              create: {
                testCaseId: tcRow.id,
                failedStepNumber: analysis.failedStepNumber,
                category: analysis.category,
                certainty: analysis.certainty,
                explanation: analysis.explanation,
                expected: analysis.expected,
                actual: analysis.actual,
                rootCause: analysis.rootCause,
                evidence: toJson(analysis.evidence),
                recommendation: analysis.recommendation,
                confidence: analysis.confidence,
              },
              update: {
                category: analysis.category,
                certainty: analysis.certainty,
                explanation: analysis.explanation,
                expected: analysis.expected,
                actual: analysis.actual,
                rootCause: analysis.rootCause,
                evidence: toJson(analysis.evidence),
                recommendation: analysis.recommendation,
                confidence: analysis.confidence,
              },
            });
          }
        },
        onPersistRecoveryAttempts: async (
          rId,
          attempts: RecoveryAttemptResult[],
          updatedResults: TestCaseExecutionResult[]
        ) => {
          for (const attempt of attempts) {
            const tcRow = await prisma.testCase.findUnique({
              where: { runId_testId: { runId: rId, testId: attempt.testId } },
            });
            if (!tcRow) continue;

            await prisma.recoveryAttempt.create({
              data: {
                testCaseId: tcRow.id,
                attemptNumber: attempt.attemptNumber,
                strategy: attempt.strategy,
                status: attempt.status,
                result: attempt.result,
                resolvedStrategy: attempt.resolvedStrategy,
                durationMs: attempt.durationMs,
              },
            });
          }

          for (const res of updatedResults) {
            await prisma.testCase.updateMany({
              where: { runId: rId, testId: res.testId },
              data: { recoveryStatus: res.recoveryStatus },
            });
          }
        },
        onPersistScreenshot: async (rId, shot: ScreenshotRecord) => {
          let testCaseId: string | undefined;
          let testStepId: string | undefined;
          if (shot.testId) {
            const tcRow = await prisma.testCase.findUnique({
              where: { runId_testId: { runId: rId, testId: shot.testId } },
            });
            if (tcRow) {
              testCaseId = tcRow.id;
              if (shot.stepNumber) {
                const stepRow = await prisma.testStep.findUnique({
                  where: {
                    testCaseId_stepNumber: {
                      testCaseId: tcRow.id,
                      stepNumber: shot.stepNumber,
                    },
                  },
                });
                testStepId = stepRow?.id;
              }
            }
          }

          await prisma.screenshot.create({
            data: {
              runId: rId,
              testCaseId,
              testStepId,
              label: shot.label,
              filePath: shot.filePath,
              publicUrl: shot.publicUrl,
              capturedAt: new Date(shot.capturedAt),
            },
          });
        },
        onPersistReport: async (rId, reportData: TestReportData, files) => {
          await prisma.testReport.upsert({
            where: { runId: rId },
            create: {
              runId: rId,
              htmlPath: files.htmlPath,
              jsonPath: files.jsonPath,
              summary: toJson(reportData.summary),
            },
            update: {
              htmlPath: files.htmlPath,
              jsonPath: files.jsonPath,
              summary: toJson(reportData.summary),
              generatedAt: new Date(),
            },
          });
        },
      };

      if (hasConfiguredAuth(config.auth)) {
        const authMode = resolveRunAuthMode(config.auth);
        await runtime.onPersistLog?.(runId, {
          timestamp: new Date().toISOString(),
          level: 'info',
          agent: 'explorer',
          message: `Authenticating browser session before exploration (mode: ${authMode})`,
        });
        try {
          await browserManager.authenticateSession(config.auth!, config.targetUrl);
          await runtime.onPersistLog?.(runId, {
            timestamp: new Date().toISOString(),
            level: 'info',
            agent: 'explorer',
            message: `Session authenticated cleanly (mode: ${authMode})`,
          });
        } catch (authErr) {
          const authMsg =
            authErr instanceof AuthenticationError || authErr instanceof Error
              ? authErr.message
              : String(authErr);
          await browserManager.close().catch(() => undefined);
          await runtime.onPersistAgentStatus?.(runId, {
            agentName: 'explorer',
            status: 'failed',
            message: authMsg,
            startedAt: startedAt.toISOString(),
            completedAt: new Date().toISOString(),
          });
          for (const skippedName of AGENT_NAMES.filter((n) => n !== 'explorer')) {
            await runtime.onPersistAgentStatus?.(runId, {
              agentName: skippedName,
              status: 'skipped',
              message: `Skipped due to authentication failure.`,
            });
          }
          throw authErr;
        }
      }

      const finalState = await runTestForgeWorkflow(
        {
          runId,
          config,
          allowLocalTargets: env.allowLocalTargets,
        },
        runtime
      );

      // Persist skipped agent statuses so DB reflects full pipeline state.
      for (const record of Object.values(finalState.agentStatuses)) {
        await runtime.onPersistAgentStatus?.(runId, record);
      }

      const completedAt = new Date();
      const duration = completedAt.getTime() - startedAt.getTime();
      const finalStatus = controller.signal.aborted
        ? 'cancelled'
        : finalState.error
          ? 'failed'
          : 'completed';

      await prisma.testRun.update({
        where: { id: runId },
        data: {
          status: finalStatus,
          completedAt,
          duration,
        },
      });

      runEventBus.publish({
        id: crypto.randomUUID(),
        runId,
        type:
          finalStatus === 'cancelled'
            ? 'run:cancelled'
            : finalStatus === 'failed'
              ? 'run:failed'
              : 'run:completed',
        timestamp: completedAt.toISOString(),
        message:
          finalStatus === 'completed'
            ? `Test run completed in ${(duration / 1000).toFixed(2)}s`
            : `Test run ${finalStatus}${finalState.error ? `: ${finalState.error}` : ''}`,
        payload: { status: finalStatus, duration },
      });
    } catch (err) {
      const completedAt = new Date();
      const duration = completedAt.getTime() - startedAt.getTime();
      const errMsg = err instanceof Error ? err.message : String(err);

      await prisma.testRun
        .update({
          where: { id: runId },
          data: { status: 'failed', completedAt, duration },
        })
        .catch(() => undefined);

      await prisma.executionLog
        .create({
          data: {
            runId,
            level: 'error',
            message: `Workflow fatal error: ${errMsg}`,
          },
        })
        .catch(() => undefined);

      runEventBus.publish({
        id: crypto.randomUUID(),
        runId,
        type: 'run:failed',
        timestamp: completedAt.toISOString(),
        message: `Run failed: ${errMsg}`,
        payload: { error: errMsg },
      });
    } finally {
      this.activeControllers.delete(runId);
    }
  }

  async cancelRun(runId: string) {
    const run = await prisma.testRun.findUnique({ where: { id: runId } });
    if (!run) {
      throw new HttpError(404, `Test run "${runId}" not found`);
    }

    const controller = this.activeControllers.get(runId);
    if (controller) {
      controller.abort();
    }

    if (run.status === 'queued' || run.status === 'running') {
      const updated = await prisma.testRun.update({
        where: { id: runId },
        data: {
          status: 'cancelled',
          completedAt: new Date(),
          duration: run.startedAt
            ? Date.now() - run.startedAt.getTime()
            : 0,
        },
      });
      runEventBus.publish({
        id: crypto.randomUUID(),
        runId,
        type: 'run:cancelled',
        timestamp: new Date().toISOString(),
        message: 'Test run cancelled by user.',
      });
      return updated;
    }

    return run;
  }
}

export const runOrchestrator = new RunOrchestratorService();
