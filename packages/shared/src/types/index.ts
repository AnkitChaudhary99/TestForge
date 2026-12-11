import type {
  ActionType,
  AgentName,
  AgentStatus,
  AssertionType,
  FailureCategory,
  RecoveryStatus,
  RunStatus,
  StepPhase,
  SupportedBrowser,
  TestCategory,
  TestPriority,
  TestStatus,
} from '../constants/index.js';

export type RunAuthMode = 'none' | 'form_login' | 'storage_state';

export interface RunAuthConfig {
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
  instructions?: string;
}

export type AuthConfiguration = RunAuthConfig;

export interface RunConfiguration {
  targetUrl: string;
  instructions?: string;
  auth?: RunAuthConfig;
  explorationDepth: number;
  maxPages: number;
  maxTestCases: number;
  browser: SupportedBrowser;
  timeoutMs: number;
  enableRecovery: boolean;
  maxRecoveryRetries: number;
  captureInteractionScreenshots?: boolean;
}

export type RunConfig = RunConfiguration;

export type LocatorStrategy =
  | 'role'
  | 'label'
  | 'placeholder'
  | 'testid'
  | 'text'
  | 'css';

export interface LocatorCandidate {
  strategy: LocatorStrategy;
  value: string;
  role?: string;
  name?: string;
  confidence: number;
}

export interface DiscoveredElement {
  elementId: string;
  pageUrl: string;
  elementType: string;
  tagName: string;
  role: string | null;
  accessibleName: string | null;
  label: string | null;
  placeholder: string | null;
  visibleText: string | null;
  testId: string | null;
  isVisible: boolean;
  isEnabled: boolean;
  isRequired: boolean;
  isEditable?: boolean;
  currentValue: string | null;
  checked: boolean | null;
  containerInfo: string | null;
  containerText?: string | null;
  revealOnHover?: boolean;
  discoveryState?: 'initial' | 'dynamic';
  revealedByAction?: string;
  href: string | null;
  inputType: string | null;
  options?: string[];
  locators: LocatorCandidate[];
}

export type DiagnosticCategory =
  | 'mixed_content'
  | 'third_party_resource_failure'
  | 'application_api_failure'
  | 'navigation_failure'
  | 'http_server_error'
  | 'javascript_runtime_error'
  | 'other_network_error';

export interface DiagnosticRecord {
  timestamp: string;
  category: DiagnosticCategory;
  message: string;
  url?: string;
  statusCode?: number;
  isRelevantToTest: boolean;
  isCosmeticThirdParty: boolean;
}

export interface NavigationDiagnostics {
  url: string;
  finalUrl?: string;
  statusCode?: number;
  httpStatus?: number;
  providerBlockDetected?: boolean;
  timeoutPhase?: 'navigation' | 'action' | 'none';
  networkErrorCode?: string;
  isTimeout: boolean;
  isCloudflareOrQueue: boolean;
  isServerError: boolean;
  isPermanentClientError: boolean;
  retried: boolean;
  initialFailureMessage?: string;
  failureMessage?: string;
}

export interface PageMetadata {
  headings: Array<{ level: number; text: string }>;
  landmarks: string[];
  formCount: number;
  linkCount: number;
  buttonCount: number;
  inputCount: number;
  tableCount: number;
  domHash: string;
  loadTimeMs: number;
  initialElementsCount?: number;
  dynamicElementsCount?: number;
  statusCode?: number;
  consoleErrors: string[];
  networkErrors: string[];
  diagnostics?: DiagnosticRecord[];
}

export interface DiscoveredPage {
  url: string;
  title: string;
  depth: number;
  discoveredAt: string;
  screenshotPath?: string;
  metadata: PageMetadata;
  elements: DiscoveredElement[];
}

export interface TargetSelector {
  elementId?: string;
  role?: string;
  accessibleName?: string;
  label?: string;
  placeholder?: string;
  testId?: string;
  text?: string;
  cssFallback?: string;
  containerText?: string;
  containerRole?: string;
  containerSelector?: string;
  description: string;
}

export interface StepAssertion {
  type: AssertionType;
  target?: TargetSelector;
  expectedValue?: string;
  expectedCount?: number;
  matchMode?: 'exact' | 'contains' | 'regex';
}

export interface TestStepDefinition {
  stepNumber: number;
  phase?: StepPhase;
  action: ActionType;
  description: string;
  target?: TargetSelector;
  input?: string;
  url?: string;
  key?: string;
  assertion?: StepAssertion;
  expectedResult: string;
  reExploreAfter?: boolean;
  destructive?: boolean;
}

export type TestCompletenessStatus =
  | 'complete'
  | 'incomplete_test_specification'
  | 'weak_assertion'
  | 'not_evaluated';

export interface TestCaseDefinition {
  testId: string;
  name: string;
  description: string;
  category: TestCategory;
  testType?: import('../constants/index.js').TestObjectiveType;
  priority: TestPriority;
  startUrl: string;
  isolationMode?: 'isolated' | 'dependent';
  dependsOn?: string[];
  requiredState?: string;
  preconditions?: string[];
  allowActionOnly?: boolean;
  completenessStatus?: TestCompletenessStatus;
  completenessIssues?: string[];
  setupSteps?: TestStepDefinition[];
  steps: TestStepDefinition[];
  cleanupSteps?: TestStepDefinition[];
  expectedOutcome: string;
}

export interface TestPlan {
  applicationSummary: string;
  inferredDomain: string;
  coverageNotes: string;
  testCases: TestCaseDefinition[];
}

export interface StepExecutionResult {
  stepNumber: number;
  phase?: StepPhase;
  action: ActionType;
  targetSummary: string;
  input?: string;
  expectedResult: string;
  actualResult: string;
  status: 'passed' | 'failed' | 'skipped';
  errorMessage?: string;
  durationMs: number;
  resolvedStrategy?: string;
  attemptedStrategies?: string[];
  screenshotPath?: string;
}

export interface ExecutionStateSnapshot {
  url: string;
  title: string;
  visibleElementCount: number;
  domHash: string;
  isolationMode: 'isolated' | 'dependent';
  dependsOn?: string[];
}

export interface TestCaseExecutionResult {
  testId: string;
  name: string;
  description: string;
  category: TestCategory;
  priority: TestPriority;
  status: TestStatus;
  originalStatus?: TestStatus;
  recoveryStatus: RecoveryStatus;
  recoveryAttemptStatus?:
    | 'not_attempted'
    | 'locator_resolved_only'
    | 'succeeded'
    | 'failed';
  recoveryExecutionStatus?: 'not_executed' | 'completed' | 'failed';
  finalStatus?: 'passed' | 'failed' | 'recovered' | 'skipped' | 'incomplete';
  completenessStatus?: TestCompletenessStatus;
  completenessIssues?: string[];
  environmentBlocked?: boolean;
  noTestInteractionExecuted?: boolean;
  navigationDiagnostics?: NavigationDiagnostics;
  diagnostics?: DiagnosticRecord[];
  dialogsHandled?: string[];
  durationMs: number;
  requiredState?: string;
  preconditions?: string[];
  executionStateBeforeTest?: ExecutionStateSnapshot;
  setupSucceeded?: boolean;
  setupSteps?: StepExecutionResult[];
  mainSteps?: StepExecutionResult[];
  assertionSteps?: StepExecutionResult[];
  cleanupSteps?: StepExecutionResult[];
  recoverySteps?: StepExecutionResult[];
  recoveryAssertionResults?: StepExecutionResult[];
  steps: StepExecutionResult[];
  consoleErrors: string[];
  networkErrors: string[];
  screenshotPaths: string[];
  failedStepNumber?: number;
  failedPhase?: StepPhase;
  errorMessage?: string;
  domSnapshotSnippet?: string;
}

export type DefectCertainty =
  | 'confirmed_failure'
  | 'suspected_defect'
  | 'inconclusive';

export interface FailureAnalysisResult {
  testId: string;
  failedStepNumber: number;
  category: FailureCategory;
  certainty: DefectCertainty;
  explanation: string;
  expected: string;
  actual: string;
  rootCause: string;
  evidence: string[];
  recommendation: string;
  confidence: 'High' | 'Medium' | 'Low';
  httpStatus?: number;
  providerBlockDetected?: boolean;
  timeoutPhase?: 'navigation' | 'action' | 'none';
  networkErrorCode?: string;
}

export type RecoveryStrategyType =
  | 'alternative_locator'
  | 'establish_precondition_and_retry'
  | 'wait_and_retry'
  | 're_explore_and_resolve'
  | 'reload_and_replay'
  | 'not_recoverable';

export type RecoveryScope = 'locator' | 'state' | 'setup' | 'none';

export interface RecoveryPlanItem {
  testId: string;
  shouldAttempt: boolean;
  strategy: RecoveryStrategyType;
  recoveryScope?: RecoveryScope;
  reason: string;
  maxAttempts: number;
  alternativeTarget?: TargetSelector;
  preconditionSetupSteps?: TestStepDefinition[];
  waitMs?: number;
  requiresReExplore: boolean;
  safetyChecked: boolean;
}

export interface RecoveryAttemptResult {
  testId: string;
  attemptNumber: number;
  strategy: RecoveryStrategyType;
  recoveryScope?: RecoveryScope;
  status: 'recovered' | 'failed' | 'skipped';
  recoveryExecutionStatus?: 'completed' | 'partial_locator_only' | 'failed';
  locatorResolved?: boolean;
  remainingStepsExecuted?: number;
  remainingStepsTotal?: number;
  assertionsPassed?: boolean;
  result: string;
  durationMs: number;
  originalLocator?: string;
  proposedLocator?: string;
  actualRecoveryLocator?: string;
  resolvedStrategy?: string;
  reExecutedSteps?: StepExecutionResult[];
  finalAssertionResults?: StepExecutionResult[];
  screenshotPath?: string;
}

export interface AgentStatusRecord {
  agentName: AgentName;
  status: AgentStatus;
  message?: string;
  startedAt?: string;
  completedAt?: string;
  outputSummary?: Record<string, unknown>;
}

export interface LogEntry {
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'debug';
  agent?: AgentName;
  message: string;
  data?: Record<string, unknown>;
}

export interface ScreenshotRecord {
  id: string;
  runId: string;
  testId?: string;
  stepNumber?: number;
  label: string;
  filePath: string;
  publicUrl: string;
  capturedAt: string;
}

export interface TestReportSummary {
  projectName: string;
  targetUrl: string;
  runId: string;
  startTime: string;
  endTime: string;
  totalDurationMs: number;
  generatedTestCases: number;
  completedTestCases: number;
  passedTests: number;
  failedTests: number;
  finalPassesAfterRecovery: number;
  skippedTests: number;
  recoveredTests: number;
  environmentBlockedTests: number;
  incompleteTests: number;
  weakAssertionTests?: number;
  applicationFailures: number;
  passRatePercent: number;
  completenessRatePercent: number;
  passRateFormula: string;
  exploredPagesCount: number;
  discoveredElementsCount: number;
  authenticated?: boolean;
  authMode?: RunAuthMode;
  coverageDisclaimer: string;
  recommendations: string[];
}

export interface TestReportData {
  summary: TestReportSummary;
  applicationSummary: string;
  inferredDomain: string;
  exploredPages: Array<{
    url: string;
    title: string;
    depth: number;
    elementsCount: number;
  }>;
  testResults: TestCaseExecutionResult[];
  failureAnalyses: FailureAnalysisResult[];
  recoveryAttempts: RecoveryAttemptResult[];
  screenshots: ScreenshotRecord[];
}

export type RunEventType =
  | 'run:started'
  | 'run:completed'
  | 'run:failed'
  | 'run:cancelled'
  | 'agent:status'
  | 'explorer:page_discovered'
  | 'planner:plan_generated'
  | 'executor:test_started'
  | 'executor:step_completed'
  | 'executor:test_completed'
  | 'analyzer:failure_analyzed'
  | 'recovery:planned'
  | 'recovery:attempt_completed'
  | 'reporter:report_generated'
  | 'log:entry';

export interface RunEvent {
  id: string;
  runId: string;
  type: RunEventType;
  timestamp: string;
  agent?: AgentName;
  message: string;
  payload?: Record<string, unknown>;
}

export interface RunListItem {
  id: string;
  targetUrl: string;
  status: RunStatus;
  browser: SupportedBrowser;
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
