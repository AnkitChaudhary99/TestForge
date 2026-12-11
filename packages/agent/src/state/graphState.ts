import { Annotation } from '@langchain/langgraph';
import {
  AGENT_NAMES,
  type AgentName,
  type AgentStatusRecord,
  type DiscoveredPage,
  type FailureAnalysisResult,
  type LogEntry,
  type RecoveryAttemptResult,
  type RecoveryPlanItem,
  type RunConfiguration,
  type RunEvent,
  type ScreenshotRecord,
  type TestCaseDefinition,
  type TestCaseExecutionResult,
  type TestPlan,
  type TestReportData,
} from '@testforge/shared';
import type { BrowserManager } from '../browser/browserManager.js';
import type { LlmClient } from '../llm/geminiClient.js';

export function createInitialAgentStatuses(): Record<AgentName, AgentStatusRecord> {
  const statuses = {} as Record<AgentName, AgentStatusRecord>;
  for (const name of AGENT_NAMES) {
    statuses[name] = {
      agentName: name,
      status: 'waiting',
    };
  }
  return statuses;
}

export const TestForgeStateAnnotation = Annotation.Root({
  runId: Annotation<string>(),
  startedAt: Annotation<string>(),
  config: Annotation<RunConfiguration>(),
  targetOrigin: Annotation<string>(),
  allowLocalTargets: Annotation<boolean>(),

  discoveredPages: Annotation<DiscoveredPage[]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),
  visitedUrls: Annotation<string[]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),

  testPlan: Annotation<TestPlan | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  planValidationErrors: Annotation<string[]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),
  validatedTestCases: Annotation<TestCaseDefinition[]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),

  executionResults: Annotation<TestCaseExecutionResult[]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),
  failureAnalyses: Annotation<FailureAnalysisResult[]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),
  recoveryPlans: Annotation<RecoveryPlanItem[]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),
  recoveryAttempts: Annotation<RecoveryAttemptResult[]>({
    reducer: (_prev, next) => next,
    default: () => [],
  }),

  screenshots: Annotation<ScreenshotRecord[]>({
    reducer: (prev, next) => [...prev, ...next],
    default: () => [],
  }),

  agentStatuses: Annotation<Record<AgentName, AgentStatusRecord>>({
    reducer: (prev, next) => ({ ...prev, ...next }),
    default: createInitialAgentStatuses,
  }),

  logs: Annotation<LogEntry[]>({
    reducer: (prev, next) => [...prev, ...next],
    default: () => [],
  }),

  reportData: Annotation<TestReportData | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  reportFiles: Annotation<{ htmlPath: string; jsonPath: string } | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),

  error: Annotation<string | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  cancelled: Annotation<boolean>({
    reducer: (_prev, next) => next,
    default: () => false,
  }),
});

export type TestForgeGraphState = typeof TestForgeStateAnnotation.State;

export interface AgentRuntimeContext {
  browserManager: BrowserManager;
  llmClient: LlmClient;
  storageDir: string;
  abortSignal?: AbortSignal;
  onEvent?: (event: RunEvent) => void | Promise<void>;
  onPersistExploration?: (
    runId: string,
    pages: DiscoveredPage[]
  ) => Promise<void>;
  onPersistTestPlan?: (
    runId: string,
    testCases: TestCaseDefinition[]
  ) => Promise<void>;
  onPersistTestResult?: (
    runId: string,
    result: TestCaseExecutionResult
  ) => Promise<void>;
  onPersistFailureAnalyses?: (
    runId: string,
    analyses: FailureAnalysisResult[]
  ) => Promise<void>;
  onPersistRecoveryAttempts?: (
    runId: string,
    attempts: RecoveryAttemptResult[],
    updatedResults: TestCaseExecutionResult[]
  ) => Promise<void>;
  onPersistAgentStatus?: (
    runId: string,
    record: AgentStatusRecord
  ) => Promise<void>;
  onPersistScreenshot?: (
    runId: string,
    screenshot: ScreenshotRecord
  ) => Promise<void>;
  onPersistLog?: (runId: string, entry: LogEntry) => Promise<void>;
  onPersistReport?: (
    runId: string,
    reportData: TestReportData,
    files: { htmlPath: string; jsonPath: string }
  ) => Promise<void>;
}
