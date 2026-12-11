export interface AuthUserDto {
  id: string;
  name: string;
  email: string;
}

export type AgentName =
  | 'explorer'
  | 'planner'
  | 'executor'
  | 'analyzer'
  | 'recovery_planner'
  | 'recovery_executor'
  | 'reporter';

export type AgentStatus =
  | 'waiting'
  | 'running'
  | 'completed'
  | 'failed'
  | 'skipped';

export type RunStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface RunListItem {
  id: string;
  targetUrl: string;
  status: RunStatus;
  browser: string;
  startedAt: string | null;
  completedAt: string | null;
  durationMs: number | null;
  createdAt: string;
  totalTests: number;
  passedTests: number;
  failedTests: number;
  recoveredTests: number;
  exploredPages: number;
}

export interface AgentExecutionDto {
  id: string;
  runId: string;
  agentName: AgentName;
  status: AgentStatus;
  message: string | null;
  startedAt: string | null;
  completedAt: string | null;
  output: Record<string, unknown> | null;
}

export interface ScreenshotDto {
  id: string;
  runId: string;
  testCaseId: string | null;
  testStepId: string | null;
  label: string;
  filePath: string;
  publicUrl: string;
  capturedAt: string;
}

export type RunAuthMode = 'none' | 'form_login' | 'storage_state';

export interface RunAuthConfigDto {
  mode?: RunAuthMode;
  loginUrl?: string;
  username?: string;
  password?: string;
  usernameTarget?: string;
  passwordTarget?: string;
  submitTarget?: string;
  successIndicator?: string;
  storageStateJson?: string;
  extraHeaders?: Record<string, string>;
}

export interface RunDetailsDto {
  id: string;
  targetUrl: string;
  status: RunStatus;
  configuration: {
    targetUrl: string;
    instructions?: string;
    auth?: RunAuthConfigDto;
    explorationDepth: number;
    maxPages: number;
    maxTestCases: number;
    browser: string;
    timeoutMs: number;
    enableRecovery: boolean;
    maxRecoveryRetries: number;
  };
  startedAt: string | null;
  completedAt: string | null;
  duration: number | null;
  createdAt: string;
  agentExecutions: AgentExecutionDto[];
  screenshots: ScreenshotDto[];
  report: {
    id: string;
    runId: string;
    htmlPath: string;
    jsonPath: string;
    summary: Record<string, unknown>;
    generatedAt: string;
  } | null;
  _count: {
    discoveredPages: number;
    testCases: number;
    logs: number;
  };
}

export interface TestStepDto {
  id: string;
  stepNumber: number;
  action: string;
  target: Record<string, unknown> | null;
  input: string | null;
  expectedResult: string;
  actualResult: string | null;
  status: 'pending' | 'passed' | 'failed' | 'skipped';
  errorMessage: string | null;
  resolvedStrategy: string | null;
  durationMs: number | null;
  screenshots: ScreenshotDto[];
}

export interface FailureAnalysisDto {
  id: string;
  failedStepNumber: number;
  category: string;
  certainty: string;
  explanation: string;
  expected: string;
  actual: string;
  rootCause: string;
  evidence: string[];
  recommendation: string;
  confidence: string;
}

export interface RecoveryAttemptDto {
  id: string;
  attemptNumber: number;
  strategy: string;
  status: string;
  result: string;
  resolvedStrategy: string | null;
  durationMs: number | null;
  createdAt: string;
}

export interface TestCaseDto {
  id: string;
  testId: string;
  name: string;
  description: string;
  category: string;
  priority: 'Critical' | 'High' | 'Medium' | 'Low';
  status: 'pending' | 'running' | 'passed' | 'failed' | 'skipped';
  recoveryStatus: string;
  startUrl: string;
  expectedOutcome: string;
  duration: number | null;
  steps: TestStepDto[];
  failureAnalysis: FailureAnalysisDto | null;
  recoveryAttempts: RecoveryAttemptDto[];
  screenshots: ScreenshotDto[];
}

export interface DiscoveredElementDto {
  id: string;
  elementKey: string;
  elementType: string;
  role: string | null;
  accessibleName: string | null;
  label: string | null;
  placeholder: string | null;
  visibleText: string | null;
  testId: string | null;
  locatorMetadata: Array<{
    strategy: string;
    value: string;
    role?: string;
    name?: string;
    confidence: number;
  }>;
  properties: Record<string, unknown>;
}

export interface DiscoveredPageDto {
  id: string;
  url: string;
  title: string;
  depth: number;
  pageMetadata: {
    headings?: Array<{ level: number; text: string }>;
    landmarks?: string[];
    formCount?: number;
    linkCount?: number;
    buttonCount?: number;
    inputCount?: number;
    loadTimeMs?: number;
    screenshotPath?: string;
    consoleErrors?: string[];
    networkErrors?: string[];
  };
  discoveredAt: string;
  elements: DiscoveredElementDto[];
}

export interface ExecutionLogDto {
  id: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'debug';
  agentName: AgentName | null;
  message: string;
  data: Record<string, unknown> | null;
}

export interface RunEventDto {
  id: string;
  runId: string;
  type: string;
  timestamp: string;
  agent?: AgentName;
  message: string;
  payload?: Record<string, unknown>;
}

export interface OverviewAnalyticsDto {
  kpis: {
    totalRuns: number;
    totalTestsExecuted: number;
    passedTests: number;
    failedTests: number;
    recoveredTests: number;
    overallPassRate: number;
  };
  recentRuns: RunListItem[];
  recentTargets: string[];
  trend: Array<{
    name: string;
    runId: string;
    passed: number;
    failed: number;
    recovered: number;
  }>;
  failureBreakdown: Array<{
    category: string;
    count: number;
  }>;
}

export interface ReportHistoryItemDto {
  id: string;
  runId: string;
  htmlPath: string;
  jsonPath: string;
  generatedAt: string;
  summary: {
    targetUrl: string;
    totalDurationMs: number;
    generatedTestCases: number;
    passedTests: number;
    failedTests: number;
    recoveredTests: number;
    passRatePercent: number;
    exploredPagesCount: number;
    discoveredElementsCount: number;
    coverageDisclaimer: string;
    recommendations: string[];
  };
  run: {
    id: string;
    targetUrl: string;
    status: string;
    duration: number | null;
    createdAt: string;
    configuration: Record<string, unknown>;
  };
}

export interface CreateRunPayload {
  targetUrl: string;
  instructions?: string;
  auth?: RunAuthConfigDto;
  explorationDepth: number;
  maxPages: number;
  maxTestCases: number;
  browser: 'chromium' | 'firefox' | 'webkit';
  timeoutMs: number;
  enableRecovery: boolean;
  maxRecoveryRetries: number;
  captureInteractionScreenshots: boolean;
}
