import type {
  DiscoveredPageDto,
  FailureAnalysisDto,
  RecoveryAttemptDto,
  RunAuthConfigDto,
  RunAuthMode,
  ScreenshotDto,
  TestCaseDto,
  TestStepDto,
} from '../types/api';

export interface RawDiagnosticRecord {
  timestamp?: string;
  category: string;
  message: string;
  url?: string;
  statusCode?: number;
  isRelevantToTest?: boolean;
  isCosmeticThirdParty?: boolean;
}

export interface RawNavigationDiagnostics {
  url?: string;
  finalUrl?: string;
  statusCode?: number;
  httpStatus?: number;
  providerBlockDetected?: boolean;
  timeoutPhase?: 'navigation' | 'action' | 'none';
  networkErrorCode?: string;
  isTimeout?: boolean;
  isCloudflareOrQueue?: boolean;
  isServerError?: boolean;
  isPermanentClientError?: boolean;
  retried?: boolean;
  initialFailureMessage?: string;
  failureMessage?: string;
}

export interface RawExecutionStateSnapshot {
  url: string;
  title: string;
  visibleElementCount: number;
  domHash: string;
  isolationMode: 'isolated' | 'dependent';
  dependsOn?: string[];
}

export interface RawStepExecutionResult {
  stepNumber: number;
  phase?: 'setup' | 'main' | 'assertion' | 'cleanup';
  action: string;
  targetSummary?: string;
  target?: Record<string, unknown> | null;
  input?: string | null;
  expectedResult: string;
  actualResult?: string | null;
  status: 'passed' | 'failed' | 'skipped' | 'pending';
  errorMessage?: string | null;
  durationMs?: number | null;
  resolvedStrategy?: string | null;
  attemptedStrategies?: string[];
  screenshotPath?: string | null;
}

export interface RawTestCaseResult {
  testId: string;
  name: string;
  description: string;
  category?: string;
  priority: 'Critical' | 'High' | 'Medium' | 'Low';
  status: string;
  originalStatus?: string;
  recoveryStatus: string;
  recoveryAttemptStatus?: string;
  recoveryExecutionStatus?: string;
  finalStatus?: string;
  completenessStatus?: string;
  completenessIssues?: string[];
  environmentBlocked?: boolean;
  noTestInteractionExecuted?: boolean;
  navigationDiagnostics?: RawNavigationDiagnostics;
  diagnostics?: RawDiagnosticRecord[];
  dialogsHandled?: string[];
  durationMs?: number | null;
  startUrl?: string;
  requiredState?: string;
  preconditions?: string[];
  executionStateBeforeTest?: RawExecutionStateSnapshot;
  setupSucceeded?: boolean;
  setupSteps?: RawStepExecutionResult[];
  mainSteps?: RawStepExecutionResult[];
  assertionSteps?: RawStepExecutionResult[];
  cleanupSteps?: RawStepExecutionResult[];
  recoverySteps?: RawStepExecutionResult[];
  steps: RawStepExecutionResult[];
  consoleErrors?: string[];
  networkErrors?: string[];
  screenshotPaths?: string[];
  failedStepNumber?: number;
  failedPhase?: string;
  errorMessage?: string;
}

export interface RawFailureAnalysis {
  testId: string;
  failedStepNumber: number;
  category: string;
  certainty: string;
  explanation: string;
  expected: string;
  actual: string;
  rootCause: string;
  evidence?: string[];
  recommendation: string;
  confidence: string;
  httpStatus?: number;
  providerBlockDetected?: boolean;
  timeoutPhase?: string;
  networkErrorCode?: string;
}

export interface RawRecoveryAttempt {
  testId: string;
  attemptNumber: number;
  strategy: string;
  recoveryScope?: string;
  status: string;
  recoveryExecutionStatus?: string;
  locatorResolved?: boolean;
  remainingStepsExecuted?: number;
  remainingStepsTotal?: number;
  assertionsPassed?: boolean;
  result: string;
  durationMs?: number | null;
  originalLocator?: string;
  proposedLocator?: string;
  actualRecoveryLocator?: string;
  resolvedStrategy?: string | null;
  screenshotPath?: string;
}

export interface RawTestReportSummary {
  projectName?: string;
  targetUrl?: string;
  runId?: string;
  startTime?: string;
  endTime?: string;
  totalDurationMs?: number;
  generatedTestCases?: number;
  completedTestCases?: number;
  passedTests?: number;
  failedTests?: number;
  finalPassesAfterRecovery?: number;
  skippedTests?: number;
  recoveredTests?: number;
  environmentBlockedTests?: number;
  incompleteTests?: number;
  weakAssertionTests?: number;
  applicationFailures?: number;
  passRatePercent?: number;
  completenessRatePercent?: number;
  passRateFormula?: string;
  exploredPagesCount?: number;
  discoveredElementsCount?: number;
  authenticated?: boolean;
  authMode?: RunAuthMode;
  coverageDisclaimer?: string;
  recommendations?: string[];
}

export interface RawTestReportData {
  summary?: RawTestReportSummary;
  applicationSummary?: string;
  inferredDomain?: string;
  exploredPages?: Array<{
    url: string;
    title: string;
    depth: number;
    elementsCount: number;
  }>;
  testResults?: RawTestCaseResult[];
  failureAnalyses?: RawFailureAnalysis[];
  recoveryAttempts?: RawRecoveryAttempt[];
  screenshots?: Array<{
    id?: string;
    runId?: string;
    testId?: string;
    stepNumber?: number;
    label: string;
    filePath?: string;
    publicUrl: string;
    capturedAt?: string;
  }>;
}

export interface HumanReportInput {
  runId: string;
  targetUrl: string;
  durationMs?: number | null;
  runStatus?: string;
  authConfig?: RunAuthConfigDto | null;
  reportData?: RawTestReportData | null;
  reportSummary?: Record<string, unknown> | null;
  tests?: TestCaseDto[];
  pages?: DiscoveredPageDto[];
  screenshots?: ScreenshotDto[];
}

export type HumanTestFilterBucket =
  | 'all'
  | 'passed'
  | 'auto_healed'
  | 'failed'
  | 'environment_blocked';

export interface HumanNarrativeItem {
  stepNumber?: number;
  text: string;
  status: 'passed' | 'failed' | 'skipped' | 'info';
  detail?: string;
}

export interface HumanRecoveryCallout {
  title: string;
  whatBroke: string;
  howFixed: string;
  strategyLabel: string;
}

export interface HumanFailureCallout {
  classification:
    | 'Application Issue'
    | 'Network / Environment Timeout'
    | 'Needs Review (Incomplete Check)';
  failureKind: 'application_issue' | 'environment_timeout' | 'incomplete_coverage';
  technicalCategory: string;
  explanation: string;
  recommendation: string;
  expected?: string;
  actual?: string;
  confidence?: string;
}

export interface HumanScreenshotItem {
  url: string;
  label: string;
  stepNumber?: number;
  isFailureOrRecovery: boolean;
}

export interface HumanTechnicalStepDetail {
  stepNumber: number;
  phase: string;
  action: string;
  targetSummary: string;
  status: string;
  durationMs: number | null;
  resolvedStrategy: string | null;
  attemptedStrategies: string[];
  errorMessage: string | null;
}

export interface HumanTechnicalDetails {
  executionStateBeforeTest?: RawExecutionStateSnapshot;
  steps: HumanTechnicalStepDetail[];
  recoveryAttempts: RawRecoveryAttempt[];
  consoleErrors: string[];
  networkErrors: string[];
  relevantDiagnostics: RawDiagnosticRecord[];
  cosmeticDiagnostics: RawDiagnosticRecord[];
  completenessIssues: string[];
}

export interface HumanTestCaseCard {
  id: string;
  testId: string;
  title: string;
  goal: string;
  pagePath: string;
  pageLabel: string;
  priority: 'Critical' | 'High' | 'Medium' | 'Low';
  durationMs: number | null;
  filterBucket: Exclude<HumanTestFilterBucket, 'all'>;
  displayStatus:
    | 'Passed'
    | 'Auto-Healed'
    | 'Failed'
    | 'Environment Blocked'
    | 'Needs Review (Incomplete Check)';
  story: HumanNarrativeItem[];
  given: HumanNarrativeItem[];
  when: HumanNarrativeItem[];
  then: HumanNarrativeItem[];
  recoveryCallout: HumanRecoveryCallout | null;
  failureCallout: HumanFailureCallout | null;
  cosmeticNoiseCount: number;
  cosmeticNoiseLabel: string | null;
  screenshots: HumanScreenshotItem[];
  technicalDetails: HumanTechnicalDetails;
}

export interface HumanExploredPageChip {
  url: string;
  pathLabel: string;
  title: string;
  depth: number;
  elementsCount: number;
}

export interface HumanPageSummary {
  url: string;
  pathLabel: string;
  pageName: string;
  totalChecks: number;
  passedChecks: number;
  autoHealedChecks: number;
  incompleteChecks: number;
  failedChecks: number;
  envBlockedChecks: number;
  summaryText: string;
  testIds: string[];
}

export interface HumanEarlyStopSummary {
  kind: 'waf_block' | 'unreachable' | 'auth_failed' | 'planner_unavailable';
  title: string;
  whyHappened: string;
  whatYouCanDo: string[];
  screenshots: HumanScreenshotItem[];
  technicalCode?: string;
  technicalDetail?: string;
}

export interface HumanRunReport {
  runId: string;
  targetUrl: string;
  inferredDomain: string;
  applicationSummary: string;
  durationMs: number;
  authenticated: boolean;
  authMode: RunAuthMode;
  executiveVerdict: string;
  earlyStop: HumanEarlyStopSummary | null;
  metrics: {
    totalTests: number;
    completedTests: number;
    passedCount: number;
    autoHealedCount: number;
    failedCount: number;
    envBlockedCount: number;
    incompleteCount: number;
    passRatePercent: number;
    completenessRatePercent: number;
    exploredPagesCount: number;
    discoveredElementsCount: number;
  };
  passRateFormula: string;
  coverageDisclaimer: string;
  recommendations: string[];
  exploredPages: HumanExploredPageChip[];
  pageSummaries: HumanPageSummary[];
  testCards: HumanTestCaseCard[];
}

const ENVIRONMENT_FAILURE_CATEGORIES = new Set([
  'environment_network_failure',
  'environment_or_network_failure',
  'navigation_timeout',
  'network_failure',
  'timeout',
  'browser_environment_issue',
]);

const KNOWN_COSMETIC_THIRD_PARTY_PATTERNS = [
  /optimizely\.com/i,
  /google-analytics\.com/i,
  /googletagmanager\.com/i,
  /googlesyndication\.com/i,
  /doubleclick\.net/i,
  /googleadservices\.com/i,
  /segment\.io/i,
  /hotjar\.com/i,
  /mixpanel\.com/i,
  /ERR_BLOCKED_BY_CLIENT/i,
  /Mixed Content:/i,
];

function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return count === 1 ? singular : plural;
}

function stripWrappingQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function normalizeSentenceStart(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

type TargetKind =
  | 'field'
  | 'button'
  | 'link'
  | 'dropdown'
  | 'checkbox'
  | 'radio'
  | 'element';

interface CleanTargetInfo {
  label: string;
  kind: TargetKind;
  phrase: string;
}

function extractCleanTargetInfo(
  rawTarget?: string | null,
  targetObj?: Record<string, unknown> | null
): CleanTargetInfo {
  let candidate =
    rawTarget?.trim() ||
    (typeof targetObj?.description === 'string' ? targetObj.description.trim() : '') ||
    (typeof targetObj?.accessibleName === 'string'
      ? targetObj.accessibleName.trim()
      : '') ||
    (typeof targetObj?.label === 'string' ? targetObj.label.trim() : '') ||
    (typeof targetObj?.placeholder === 'string' ? targetObj.placeholder.trim() : '') ||
    (typeof targetObj?.text === 'string' ? targetObj.text.trim() : '');

  if (!candidate) {
    return { label: 'element', kind: 'element', phrase: 'the element' };
  }

  let kind: TargetKind = 'element';

  // Extract Playwright role=X[name="Y"] syntax cleanly
  const roleMatch = candidate.match(
    /^role=([a-zA-Z_-]+)\[name=["']([^"']+)["']\]$/i
  );
  if (roleMatch) {
    const role = roleMatch[1].toLowerCase();
    candidate = roleMatch[2].trim();
    if (role === 'textbox' || role === 'searchbox' || role === 'spinbutton') {
      kind = 'field';
    } else if (role === 'button') {
      kind = 'button';
    } else if (role === 'link') {
      kind = 'link';
    } else if (role === 'combobox' || role === 'listbox') {
      kind = 'dropdown';
    } else if (role === 'checkbox') {
      kind = 'checkbox';
    } else if (role === 'radio') {
      kind = 'radio';
    }
  }

  // Strip wrapper syntax: testid(...), text(...), label(...), placeholder(...), css(...)
  const wrapperMatch = candidate.match(
    /^(?:testid|text|label|placeholder|css)\((.+)\)$/i
  );
  if (wrapperMatch) {
    candidate = stripWrappingQuotes(wrapperMatch[1]);
  }

  // Strip trailing [el_1] / #css-id noise
  candidate = candidate
    .replace(/\s*\[el[_-]?\d+\]\s*$/i, '')
    .replace(/\s+\(#[^)]+\)$/i, '')
    .trim();

  // Handle pure CSS ID/class like #submit_search -> "submit search"
  if (/^[#.][a-zA-Z0-9_-]+$/.test(candidate)) {
    candidate = candidate
      .slice(1)
      .replace(/[_-]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }

  // Infer kind from trailing words if still generic
  const roleHint = typeof targetObj?.role === 'string' ? targetObj.role.toLowerCase() : '';
  if (kind === 'element') {
    if (
      roleHint === 'textbox' ||
      roleHint === 'searchbox' ||
      /\b(?:input|field|textbox|box|textarea)\b/i.test(candidate)
    ) {
      kind = 'field';
    } else if (roleHint === 'button' || /\bbutton\b/i.test(candidate)) {
      kind = 'button';
    } else if (roleHint === 'link' || /\blink\b/i.test(candidate)) {
      kind = 'link';
    } else if (
      roleHint === 'combobox' ||
      /\b(?:dropdown|select|menu)\b/i.test(candidate)
    ) {
      kind = 'dropdown';
    } else if (roleHint === 'checkbox' || /\bcheckbox\b/i.test(candidate)) {
      kind = 'checkbox';
    } else if (roleHint === 'radio' || /\bradio\b/i.test(candidate)) {
      kind = 'radio';
    }
  }

  // Clean trailing redundant kind words so we build "the Username field" instead of "the Username input field"
  let cleanLabel = stripWrappingQuotes(
    candidate
      .replace(/\s+(?:input|field|textbox|text\s*box)$/i, '')
      .replace(/\s+(?:button|btn)$/i, '')
      .replace(/\s+link$/i, '')
      .replace(/\s+(?:dropdown|select)$/i, '')
      .replace(/\s+checkbox$/i, '')
      .trim()
  );

  if (!cleanLabel) {
    cleanLabel = candidate;
  }

  let phrase: string;
  switch (kind) {
    case 'field':
      phrase = `the ${cleanLabel} field`;
      break;
    case 'button':
      phrase = `the '${cleanLabel}' button`;
      break;
    case 'link':
      phrase = `the '${cleanLabel}' link`;
      break;
    case 'dropdown':
      phrase = `the ${cleanLabel} dropdown`;
      break;
    case 'checkbox':
      phrase = `the '${cleanLabel}' checkbox`;
      break;
    case 'radio':
      phrase = `the '${cleanLabel}' option`;
      break;
    default:
      phrase = /\b(?:heading|banner|message|form|page|table|list|item|card|section)\b/i.test(
        cleanLabel
      )
        ? `the ${cleanLabel}`
        : `the '${cleanLabel}' element`;
      break;
  }

  return { label: cleanLabel, kind, phrase };
}

/**
 * Converts raw target descriptions or locator syntax into a clean, readable label.
 */
export function cleanTargetName(
  rawTarget?: string | null,
  targetObj?: Record<string, unknown> | null
): string {
  return extractCleanTargetInfo(rawTarget, targetObj).phrase;
}

export function isPasswordFieldStep(step: {
  action?: string;
  targetSummary?: string | null;
  expectedResult?: string | null;
  target?: Record<string, unknown> | null;
}): boolean {
  const action = (step.action || '').toLowerCase();
  if (action !== 'fill' && action !== 'assert') {
    return false;
  }

  const target = step.target;
  if (
    target &&
    typeof target.inputType === 'string' &&
    target.inputType.toLowerCase() === 'password'
  ) {
    return true;
  }

  const combined = [
    step.targetSummary || '',
    typeof target?.description === 'string' ? target.description : '',
    typeof target?.label === 'string' ? target.label : '',
    typeof target?.placeholder === 'string' ? target.placeholder : '',
    typeof target?.accessibleName === 'string' ? target.accessibleName : '',
  ].join(' ');

  return /\b(password|passcode|passphrase|secret|pin)\b/i.test(combined);
}

function formatInputValue(
  input: string | null | undefined,
  maskPassword: boolean
): string {
  const raw = input ?? '';
  if (maskPassword && raw.length > 0) {
    return '••••••••';
  }
  return raw;
}

function formatPathOnly(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.pathname === '/' ? '/' : `${parsed.pathname}${parsed.search}`;
  } catch {
    return rawUrl;
  }
}

function formatFailureReasonForHuman(reason: string): string {
  const cleaned = reason
    .replace(/Attempted:\s*[^.]+\.?/gi, '')
    .replace(/role=[a-zA-Z_-]+\[name=["'][^"']+["']\]/gi, 'target control')
    .replace(/Timeout\s+\d+ms\s+exceeded/i, 'the element did not respond in time')
    .trim();
  return cleaned || 'expected state did not match';
}

function formatAssertionNarrative(
  step: RawStepExecutionResult,
  maskPassword: boolean
): string {
  const expected = (step.expectedResult || '').trim();
  const actual = (step.actualResult || '').trim();
  const targetInfo = extractCleanTargetInfo(step.targetSummary, step.target);

  const strippedExpected = expected
    .replace(
      /^(?:verify(?:\s+that)?|confirm(?:\s+that)?|assert(?:\s+that)?|check(?:\s+that)?|ensure(?:\s+that)?)\s+/i,
      ''
    )
    .trim();

  if (step.status === 'failed') {
    const reason = formatFailureReasonForHuman(step.errorMessage || actual);
    const what = strippedExpected
      ? strippedExpected.charAt(0).toLowerCase() + strippedExpected.slice(1)
      : `${targetInfo.phrase} matched expected behavior`;
    return `Could not confirm ${what} (${reason})`;
  }

  if (step.status === 'skipped') {
    const what = strippedExpected || `${targetInfo.phrase} behaves as expected`;
    return `Skipped check: ${what}`;
  }

  // Exact pattern matching against Executor actualResult strings
  const textVisibleMatch = actual.match(
    /^Text\s+"([^"]+)"\s+is\s+visible\s+on\s+page$/i
  );
  if (textVisibleMatch) {
    return `Confirmed the message '${textVisibleMatch[1]}' appeared`;
  }

  const textHiddenMatch = actual.match(
    /^Text\s+"([^"]+)"\s+is\s+not\s+visible\s+on\s+page$/i
  );
  if (textHiddenMatch) {
    return `Confirmed '${textHiddenMatch[1]}' is no longer shown on screen`;
  }

  const urlMatched = actual.match(/^URL matched:\s*"([^"]+)"$/i);
  if (urlMatched) {
    return `Confirmed the browser navigated to ${formatPathOnly(urlMatched[1])}`;
  }

  const titleMatched = actual.match(/^Page title matched:\s*"([^"]+)"$/i);
  if (titleMatched) {
    return `Confirmed the page title is '${titleMatched[1]}'`;
  }

  // Visibility checks -> "Confirmed the Username field appeared on screen"
  if (
    /^Element\s+".+"\s+is\s+visible$/i.test(actual) ||
    (/\bis\s+visible\b/i.test(strippedExpected) &&
      !/not\s+visible/i.test(strippedExpected))
  ) {
    return `Confirmed ${targetInfo.phrase} appeared on screen`;
  }

  if (
    /^Element\s+".+"\s+is\s+(?:hidden|not visible)$/i.test(actual) ||
    /\b(?:is\s+hidden|not\s+visible)\b/i.test(strippedExpected)
  ) {
    return `Confirmed ${targetInfo.phrase} is hidden from screen`;
  }

  // Enabled / editable / interactable checks -> "Confirmed the Username field is ready for typing"
  if (
    /^Element\s+".+"\s+is\s+(?:enabled|editable|interactable)$/i.test(actual) ||
    /\b(?:is\s+enabled|is\s+editable|is\s+interactable|enabled\s+and\s+editable)\b/i.test(
      strippedExpected
    )
  ) {
    return targetInfo.kind === 'button' || targetInfo.kind === 'link'
      ? `Confirmed ${targetInfo.phrase} is active and clickable`
      : `Confirmed ${targetInfo.phrase} is ready for typing`;
  }

  if (
    /^Element\s+".+"\s+is\s+disabled$/i.test(actual) ||
    /\bis\s+disabled\b/i.test(strippedExpected)
  ) {
    return `Confirmed ${targetInfo.phrase} is disabled`;
  }

  if (
    /^Element\s+".+"\s+is\s+read-?only$/i.test(actual) ||
    /\bis\s+read-?only\b/i.test(strippedExpected)
  ) {
    return `Confirmed ${targetInfo.phrase} is read-only`;
  }

  if (/\bchecked\b/i.test(actual) || /\bchecked\b/i.test(strippedExpected)) {
    const isUnchecked = /\bunchecked|not checked\b/i.test(`${actual} ${strippedExpected}`);
    return isUnchecked
      ? `Confirmed ${targetInfo.phrase} is unchecked`
      : `Confirmed ${targetInfo.phrase} is checked`;
  }

  // Input value verification
  const inputValueMatch = actual.match(/input value.*?:\s*"([^"]*)"/i);
  if (inputValueMatch) {
    if (maskPassword) {
      return `Confirmed ${targetInfo.phrase} holds the entered password (••••••••)`;
    }
    return `Confirmed ${targetInfo.phrase} holds '${inputValueMatch[1]}'`;
  }

  if (strippedExpected) {
    let readable = strippedExpected;
    if (maskPassword && step.input && step.input.length > 0) {
      readable = readable.split(step.input).join('••••••••');
    }
    if (/^confirmed\b/i.test(readable)) {
      return normalizeSentenceStart(readable);
    }
    const lowerFirst = readable.charAt(0).toLowerCase() + readable.slice(1);
    return `Confirmed ${lowerFirst}`;
  }

  if (actual) {
    return `Confirmed ${actual.charAt(0).toLowerCase() + actual.slice(1)}`;
  }

  return `Confirmed ${targetInfo.phrase} behaved as expected`;
}

/**
 * Translates a single raw step into conversational plain English.
 */
export function translateStepToEnglish(step: RawStepExecutionResult): string {
  const action = (step.action || '').toLowerCase();
  const targetInfo = extractCleanTargetInfo(step.targetSummary, step.target);
  const maskPassword = isPasswordFieldStep(step);
  const displayInput = formatInputValue(step.input, maskPassword);

  switch (action) {
    case 'fill': {
      if (!step.input) {
        return `Cleared ${targetInfo.phrase}`;
      }
      if (maskPassword) {
        return `Typed password (••••••••) into ${targetInfo.phrase}`;
      }
      return `Typed '${displayInput}' into ${targetInfo.phrase}`;
    }
    case 'clear':
      return `Cleared ${targetInfo.phrase}`;
    case 'click':
      if (targetInfo.kind === 'link') {
        return `Opened ${targetInfo.phrase}`;
      }
      return `Clicked ${targetInfo.phrase}`;
    case 'select_option':
      return displayInput
        ? `Selected '${displayInput}' from ${targetInfo.phrase}`
        : `Selected an option from ${targetInfo.phrase}`;
    case 'check':
      return `Checked ${targetInfo.phrase}`;
    case 'uncheck':
      return `Unchecked ${targetInfo.phrase}`;
    case 'select_radio':
      return `Selected ${targetInfo.phrase}`;
    case 'press': {
      const key =
        (typeof step.target?.key === 'string' && step.target.key) ||
        step.input ||
        'Enter';
      return `Pressed ${key} on ${targetInfo.phrase}`;
    }
    case 'hover':
      return `Hovered over ${targetInfo.phrase}`;
    case 'focus':
      return `Focused on ${targetInfo.phrase}`;
    case 'scroll_to':
      return `Scrolled to ${targetInfo.phrase}`;
    case 'wait_for_element':
      return `Waited for ${targetInfo.phrase} to appear`;
    case 'wait_for_navigation':
      return 'Waited for the next page to load';
    case 'submit':
      return `Submitted ${targetInfo.phrase}`;
    case 'navigate': {
      const url =
        (typeof step.target?.url === 'string' && step.target.url) ||
        step.input ||
        targetInfo.label;
      return `Opened ${formatPathOnly(url)}`;
    }
    case 'assert':
      return formatAssertionNarrative(step, maskPassword);
    default:
      return (
        step.expectedResult ||
        `${normalizeSentenceStart(action.replace(/_/g, ' '))} ${targetInfo.phrase}`
      );
  }
}

function getStepPhase(
  step: RawStepExecutionResult
): 'setup' | 'main' | 'assertion' | 'cleanup' {
  if (step.phase) return step.phase;
  const targetPhase =
    step.target && typeof step.target._phase === 'string'
      ? (step.target._phase as string)
      : null;
  if (
    targetPhase === 'setup' ||
    targetPhase === 'main' ||
    targetPhase === 'assertion' ||
    targetPhase === 'cleanup'
  ) {
    return targetPhase;
  }
  return step.action === 'assert' ? 'assertion' : 'main';
}

function buildStepFromDto(s: TestStepDto): RawStepExecutionResult {
  const target = s.target ?? null;
  const rawDesc =
    typeof target?.description === 'string'
      ? target.description
      : typeof target?.accessibleName === 'string'
        ? target.accessibleName
        : typeof target?.label === 'string'
          ? target.label
          : typeof target?.text === 'string'
            ? target.text
            : typeof target?.url === 'string'
              ? target.url
              : '';
  return {
    stepNumber: s.stepNumber,
    phase:
      typeof target?._phase === 'string'
        ? (target._phase as 'setup' | 'main' | 'assertion' | 'cleanup')
        : s.action === 'assert'
          ? 'assertion'
          : 'main',
    action: s.action,
    targetSummary: rawDesc,
    target,
    input: s.input,
    expectedResult: s.expectedResult,
    actualResult: s.actualResult,
    status: s.status,
    errorMessage: s.errorMessage,
    durationMs: s.durationMs,
    resolvedStrategy: s.resolvedStrategy,
    attemptedStrategies: [],
    screenshotPath: s.screenshots?.[0]?.publicUrl ?? null,
  };
}

function isCosmeticErrorString(message: string): boolean {
  return KNOWN_COSMETIC_THIRD_PARTY_PATTERNS.some((pattern) =>
    pattern.test(message)
  );
}

function buildCosmeticAndRelevantDiagnostics(tc: RawTestCaseResult): {
  cosmetic: RawDiagnosticRecord[];
  relevant: RawDiagnosticRecord[];
} {
  if (tc.diagnostics && tc.diagnostics.length > 0) {
    const cosmetic = tc.diagnostics.filter((d) => Boolean(d.isCosmeticThirdParty));
    const relevant = tc.diagnostics.filter((d) => !d.isCosmeticThirdParty);
    return { cosmetic, relevant };
  }

  const cosmetic: RawDiagnosticRecord[] = [];
  const relevant: RawDiagnosticRecord[] = [];

  for (const msg of tc.networkErrors ?? []) {
    if (isCosmeticErrorString(msg)) {
      cosmetic.push({
        category: 'third_party_resource_failure',
        message: msg,
        isCosmeticThirdParty: true,
        isRelevantToTest: false,
      });
    } else {
      relevant.push({
        category: 'other_network_error',
        message: msg,
        isCosmeticThirdParty: false,
        isRelevantToTest: true,
      });
    }
  }

  for (const msg of tc.consoleErrors ?? []) {
    if (isCosmeticErrorString(msg)) {
      cosmetic.push({
        category: /Mixed Content:/i.test(msg)
          ? 'mixed_content'
          : 'third_party_resource_failure',
        message: msg,
        isCosmeticThirdParty: true,
        isRelevantToTest: false,
      });
    } else {
      relevant.push({
        category: 'javascript_runtime_error',
        message: msg,
        isCosmeticThirdParty: false,
        isRelevantToTest: true,
      });
    }
  }

  return { cosmetic, relevant };
}

function formatCosmeticNoiseLabel(count: number): string | null {
  if (count <= 0) return null;
  return `${count} third-party analytics ${pluralize(count, 'request')} ignored`;
}

function humanizePageName(pathLabel: string, rawTitle?: string): string {
  const cleanTitle = (rawTitle || '')
    .replace(/\s+(?:\||[-–—])\s+[^|]+$/, '')
    .replace(/\s*\|\s*[^|]+$/, '')
    .trim();

  if (pathLabel === '/' || pathLabel === '') {
    return 'Home Page';
  }

  const lastSeg = pathLabel
    .split('?')[0]
    .split('/')
    .filter(Boolean)
    .pop();

  const fromSlug = lastSeg
    ? lastSeg.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
    : '';

  if (
    fromSlug &&
    (!cleanTitle ||
      cleanTitle.toLowerCase() === 'the internet' ||
      cleanTitle.toLowerCase() === 'form' ||
      cleanTitle.length > 36)
  ) {
    return /\b(?:form|page|dashboard|settings|cart|checkout)\b/i.test(fromSlug)
      ? fromSlug
      : `${fromSlug} Page`;
  }

  const baseName = cleanTitle || fromSlug || pathLabel;
  if (/\b(?:form|page|dashboard|settings|cart|checkout)\b/i.test(baseName)) {
    return baseName;
  }
  return `${baseName} Page`;
}

function buildIncompleteExplanation(
  tc: RawTestCaseResult,
  pageName: string
): string {
  const normalizedPageName = pageName.replace(/\s+Page$/, ' page');
  const issuesText = (tc.completenessIssues ?? []).join(' ');
  const buttonHintMatch =
    issuesText.match(/(?:clicking|click|button)\s+["']([^"']+)["']/i) ||
    tc.description.match(/(?:click|submit|press)\s+["']([^"']+)["']/i);
  const nextBtn = buttonHintMatch ? buttonHintMatch[1] : null;

  if (
    tc.completenessStatus === 'weak_assertion' ||
    /search|generic assertion/i.test(issuesText)
  ) {
    return `TestForge ran the interaction on the ${normalizedPageName}, but didn't confirm specific matching results—so this test wasn't counted as a full pass.`;
  }

  if (
    /submit|without clicking|did not submit|stopped before/i.test(issuesText) ||
    /submit|login|form/i.test(tc.name)
  ) {
    const actionPhrase = nextBtn
      ? `clicking '${nextBtn}'`
      : 'submitting the form';
    return `TestForge opened the ${normalizedPageName} and checked the fields, but stopped before ${actionPhrase}—so this test wasn't counted as a full pass.`;
  }

  return `TestForge opened the ${normalizedPageName} and checked the initial controls, but stopped before confirming the final outcome—so this test wasn't counted as a full pass.`;
}

function buildFailureCallout(
  tc: RawTestCaseResult,
  pageName: string,
  analysis?: RawFailureAnalysis
): HumanFailureCallout | null {
  const finalStatus =
    tc.finalStatus ?? (tc.recoveryStatus === 'recovered' ? 'recovered' : tc.status);

  if (
    finalStatus === 'passed' ||
    finalStatus === 'recovered' ||
    finalStatus === 'skipped'
  ) {
    return null;
  }

  const completeness = tc.completenessStatus;
  if (
    finalStatus === 'incomplete' ||
    completeness === 'incomplete_test_specification' ||
    completeness === 'weak_assertion'
  ) {
    return {
      classification: 'Needs Review (Incomplete Check)',
      failureKind: 'incomplete_coverage',
      technicalCategory: completeness || 'incomplete_test_specification',
      explanation: buildIncompleteExplanation(tc, pageName),
      recommendation:
        analysis?.recommendation ||
        'Re-run or add an explicit submit + post-action verification step to confirm the complete user journey.',
    };
  }

  const category = analysis?.category || '';
  const isEnvTimeout =
    Boolean(tc.environmentBlocked) ||
    ENVIRONMENT_FAILURE_CATEGORIES.has(category) ||
    Boolean(tc.navigationDiagnostics?.isTimeout) ||
    Boolean(tc.navigationDiagnostics?.isServerError) ||
    Boolean(tc.navigationDiagnostics?.isCloudflareOrQueue);

  if (isEnvTimeout) {
    return {
      classification: 'Network / Environment Timeout',
      failureKind: 'environment_timeout',
      technicalCategory: category || 'environment_network_failure',
      explanation:
        analysis?.explanation ||
        tc.navigationDiagnostics?.failureMessage ||
        tc.errorMessage ||
        'The page did not respond in time or returned a temporary server error.',
      recommendation:
        analysis?.recommendation ||
        'Check whether the target site is slow or temporarily unavailable, then re-run this check.',
      expected: analysis?.expected,
      actual: analysis?.actual,
      confidence: analysis?.confidence,
    };
  }

  return {
    classification: 'Application Issue',
    failureKind: 'application_issue',
    technicalCategory: category || 'application_failure',
    explanation:
      analysis?.explanation ||
      formatFailureReasonForHuman(
        tc.errorMessage ||
          'The page did not respond or display the expected outcome.'
      ),
    recommendation:
      analysis?.recommendation ||
      'Review the captured screenshot and step story to confirm whether a button, field, or message is broken.',
    expected: analysis?.expected,
    actual: analysis?.actual,
    confidence: analysis?.confidence,
  };
}

function buildRecoveryCallout(
  tc: RawTestCaseResult,
  attempts: RawRecoveryAttempt[],
  analysis?: RawFailureAnalysis
): HumanRecoveryCallout | null {
  const isRecovered =
    tc.recoveryStatus === 'recovered' || tc.finalStatus === 'recovered';
  if (!isRecovered) return null;

  const winningAttempt =
    attempts.find((a) => a.status === 'recovered') ||
    attempts[attempts.length - 1];

  const whatBroke =
    analysis?.explanation ||
    (tc.errorMessage ? formatFailureReasonForHuman(tc.errorMessage) : '') ||
    'An element moved or took longer than expected on the first attempt.';

  let howFixed: string;
  const strategy = winningAttempt?.strategy || '';
  const newLocator =
    winningAttempt?.actualRecoveryLocator || winningAttempt?.proposedLocator;

  if (strategy === 'alternative_locator') {
    howFixed = newLocator
      ? `TestForge re-inspected the page, found the matching control cleanly (${newLocator}), and finished verifying the remaining steps.`
      : 'TestForge found the intended control using updated page evidence and finished all remaining steps cleanly.';
  } else if (strategy === 'establish_precondition_and_retry') {
    howFixed =
      'TestForge returned to the starting page, set up the needed data first, and re-ran the full scenario successfully.';
  } else if (strategy === 'wait_and_retry') {
    howFixed =
      'TestForge waited briefly for the page to finish updating and confirmed all remaining steps passed.';
  } else if (strategy === 're_explore_and_resolve') {
    howFixed =
      'TestForge re-checked the updated screen, matched the right control, and verified the rest of the check.';
  } else if (winningAttempt?.result) {
    howFixed = winningAttempt.result;
  } else {
    howFixed =
      'TestForge automatically recovered from the initial stumble and verified every remaining expectation.';
  }

  return {
    title: 'Auto-Healed by TestForge',
    whatBroke,
    howFixed,
    strategyLabel: strategy ? strategy.replace(/_/g, ' ') : 'autonomous recovery',
  };
}

function summarizeSingleFailureCause(card: HumanTestCaseCard): string {
  const fc = card.failureCallout;
  if (!fc) return 'an unexpected issue';
  const exp = fc.explanation.toLowerCase();
  if (/heading|header/.test(exp)) return 'a missing heading';
  if (/title/.test(exp)) return 'an unexpected page title';
  if (/timeout|timed out|slow/.test(exp)) return 'a slow server response';
  if (/503|502|504|cloudflare|unavailable/.test(exp))
    return 'a server availability error';
  if (/button|link|input|field|element|locator/.test(exp))
    return 'a missing or changed control';
  if (/assert|expected|text/.test(exp))
    return 'an unexpected page message or state';
  return 'an application issue';
}

export function buildExecutiveVerdict(params: {
  totalTests: number;
  passedCount: number;
  autoHealedCount: number;
  failedCount: number;
  envBlockedCount: number;
  incompleteCount: number;
  pagesCount: number;
  cards: HumanTestCaseCard[];
  runStatus?: string;
}): string {
  const {
    totalTests,
    autoHealedCount,
    failedCount,
    envBlockedCount,
    incompleteCount,
    pagesCount,
    cards,
    runStatus,
  } = params;

  if (totalTests === 0) {
    if (runStatus === 'failed') {
      return 'Testing stopped before any checks ran because the target site could not be reached.';
    }
    return 'No checks have been executed for this run yet.';
  }

  const effectivePassed = params.passedCount + autoHealedCount;
  const pageNoun = pluralize(pagesCount, 'page');
  const checkNoun = pluralize(totalTests, 'check');

  if (failedCount === 0 && envBlockedCount === 0 && incompleteCount === 0) {
    if (autoHealedCount === 0) {
      return `All ${totalTests} ${checkNoun} passed across ${pagesCount} ${pageNoun} with zero application issues.`;
    }
    return `All ${totalTests} ${checkNoun} passed across ${pagesCount} ${pageNoun} (${autoHealedCount} auto-healed by TestForge).`;
  }

  const lead =
    effectivePassed > 0
      ? `${effectivePassed} of ${totalTests} ${checkNoun} passed`
      : `0 of ${totalTests} ${checkNoun} passed`;

  const tailParts: string[] = [];
  if (autoHealedCount > 0) {
    tailParts.push(`${autoHealedCount} auto-healed`);
  }
  if (incompleteCount > 0) {
    tailParts.push(
      `${incompleteCount} ${pluralize(incompleteCount, 'check')} stopped early`
    );
  }
  if (failedCount === 1) {
    const failedCard = cards.find(
      (c) =>
        c.filterBucket === 'failed' &&
        c.failureCallout?.failureKind !== 'incomplete_coverage'
    );
    const cause = failedCard
      ? summarizeSingleFailureCause(failedCard)
      : 'an application issue';
    tailParts.push(`1 failed due to ${cause}`);
  } else if (failedCount > 1) {
    tailParts.push(`${failedCount} failed`);
  }
  if (envBlockedCount === 1) {
    tailParts.push('1 blocked by a slow server response');
  } else if (envBlockedCount > 1) {
    tailParts.push(`${envBlockedCount} blocked by server issues`);
  }

  if (tailParts.length === 0) {
    return `${lead}.`;
  }

  return `${lead} — ${tailParts.join(', ')}`;
}

function normalizeExploredPath(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.pathname === '/' ? '/' : parsed.pathname;
  } catch {
    return url;
  }
}

export function extractSiteDisplayName(rawUrl: string): string {
  try {
    const host = new URL(rawUrl).hostname.replace(/^www\./i, '');
    const parts = host.split('.').filter(Boolean);
    if (parts.length === 2 && parts[0].length > 1) {
      return parts[0].charAt(0).toUpperCase() + parts[0].slice(1);
    }
    return host || rawUrl;
  } catch {
    return rawUrl;
  }
}

function buildEarlyStopSummary(params: {
  targetUrl: string;
  runStatus?: string;
  failureAnalyses: RawFailureAnalysis[];
  runScreenshots: HumanScreenshotItem[];
}): { verdict: string; earlyStop: HumanEarlyStopSummary } | null {
  const { targetUrl, runStatus, failureAnalyses, runScreenshots } = params;
  const exploreFa = failureAnalyses.find((f) => f.testId === 'RUN-EXPLORATION');
  const authFa = failureAnalyses.find((f) => f.testId === 'RUN-AUTH');
  const plannerFa = failureAnalyses.find((f) => f.testId === 'RUN-PLANNER');

  const fa = exploreFa || authFa || plannerFa;
  if (!fa && runStatus !== 'failed') {
    return null;
  }

  const siteName = extractSiteDisplayName(targetUrl);
  const technicalCode = fa
    ? `${fa.testId} (Step ${fa.failedStepNumber}) — ${fa.category}`
    : undefined;
  const technicalDetail = fa?.actual || fa?.rootCause;

  if (authFa && !exploreFa) {
    return {
      verdict: `Could not sign in to ${siteName} — authentication failed before testing started.`,
      earlyStop: {
        kind: 'auth_failed',
        title: 'Sign-In Before Testing Failed',
        whyHappened: authFa.explanation,
        whatYouCanDo: [
          'Double-check the login URL, username, and password under Target site login.',
          'If the form uses custom labels, add field hints under Advanced Field Hints.',
          'Or export an active Playwright session cookie file and use Session Storage JSON.',
        ],
        screenshots: runScreenshots,
        technicalCode,
        technicalDetail,
      },
    };
  }

  if (plannerFa && !exploreFa) {
    return {
      verdict: `Could not generate checks for ${siteName} — the AI test planner was temporarily unavailable.`,
      earlyStop: {
        kind: 'planner_unavailable',
        title: 'AI Test Planner Temporarily Unavailable',
        whyHappened: plannerFa.explanation,
        whatYouCanDo: [
          'Wait a minute and start a new test run.',
          'Check your Gemini API quota or fallback model configuration if the issue persists.',
        ],
        screenshots: runScreenshots,
        technicalCode,
        technicalDetail,
      },
    };
  }

  const combinedText = `${fa?.explanation ?? ''} ${fa?.actual ?? ''} ${fa?.rootCause ?? ''}`;
  const httpStatusMatch = combinedText.match(/\bHTTP\s+(403|429)\b/i);
  const detectedStatus =
    fa?.httpStatus ??
    (httpStatusMatch ? Number(httpStatusMatch[1]) : undefined);

  const isWafBlock = Boolean(
    fa?.providerBlockDetected ||
      detectedStatus === 403 ||
      detectedStatus === 429 ||
      /security\/bot protection|cloudflare|queue is full|waiting room|waf|bot protection|blocked automated|access denied|attention required/i.test(
        combinedText
      )
  );

  if (isWafBlock) {
    const code = detectedStatus || 403;
    return {
      verdict: `Could not test ${siteName} — the website's security firewall blocked automated browser access (HTTP ${code}).`,
      earlyStop: {
        kind: 'waf_block',
        title: `Security Firewall Blocked Access (HTTP ${code})`,
        whyHappened: `The target website (${targetUrl}) actively blocked automated browser traffic (HTTP ${code} security/bot protection).`,
        whatYouCanDo: [
          'Try testing a staging or pre-production URL where automated bot protection is relaxed.',
          'If you have an active browser session, paste cookies under Target site login → Session Storage JSON.',
          'Ask the website administrator to allowlist TestForge before running automated checks.',
        ],
        screenshots: runScreenshots,
        technicalCode,
        technicalDetail,
      },
    };
  }

  return {
    verdict:
      'Could not reach the website — the server did not respond in time or the URL could not be loaded.',
    earlyStop: {
      kind: 'unreachable',
      title: 'Website Could Not Be Reached',
      whyHappened:
        fa?.explanation && !/^Environment\/network failure/i.test(fa.explanation)
          ? fa.explanation
          : `TestForge could not load ${targetUrl} because the server timed out, refused the connection, or could not be found.`,
      whatYouCanDo: [
        'Confirm the Target URL is spelled correctly and loads normally in your browser.',
        'If the host starts slowly, increase the Timeout setting under Settings.',
        'Ensure the URL is publicly reachable (localhost and private IPs are blocked unless local testing is enabled).',
      ],
      screenshots: runScreenshots,
      technicalCode,
      technicalDetail,
    },
  };
}

export function isAuthenticatedRunConfig(
  auth?: RunAuthConfigDto | null,
  summary?: Record<string, unknown> | null
): boolean {
  if (summary && summary.authenticated === true) return true;
  if (!auth) return false;
  if (auth.mode === 'none') return false;
  if (auth.mode === 'form_login' || auth.mode === 'storage_state') return true;
  return Boolean(auth.username || auth.storageStateJson);
}

export function resolveReportAuthMode(
  auth?: RunAuthConfigDto | null,
  summary?: Record<string, unknown> | null
): RunAuthMode {
  if (
    summary &&
    (summary.authMode === 'form_login' ||
      summary.authMode === 'storage_state' ||
      summary.authMode === 'none')
  ) {
    return summary.authMode;
  }
  if (!auth || auth.mode === 'none') return 'none';
  if (auth.mode === 'storage_state' || auth.storageStateJson)
    return 'storage_state';
  if (auth.mode === 'form_login' || auth.username) return 'form_login';
  return 'none';
}

export function buildHumanRunReport(input: HumanReportInput): HumanRunReport {
  const rd = input.reportData ?? null;
  const summaryFromReport =
    rd?.summary ?? (input.reportSummary as RawTestReportSummary | undefined) ?? {};
  const failureByTestId = new Map<string, RawFailureAnalysis>();
  for (const fa of rd?.failureAnalyses ?? []) {
    failureByTestId.set(fa.testId, fa);
  }

  const recoveryByTestId = new Map<string, RawRecoveryAttempt[]>();
  for (const ra of rd?.recoveryAttempts ?? []) {
    const existing = recoveryByTestId.get(ra.testId) ?? [];
    existing.push(ra);
    recoveryByTestId.set(ra.testId, existing);
  }

  const dbTestsByTestId = new Map<string, TestCaseDto>();
  for (const t of input.tests ?? []) {
    dbTestsByTestId.set(t.testId, t);
  }

  const rawTests: RawTestCaseResult[] =
    rd?.testResults && rd.testResults.length > 0
      ? rd.testResults
      : (input.tests ?? []).map((t) => {
          const fa: FailureAnalysisDto | null = t.failureAnalysis;
          if (fa && !failureByTestId.has(t.testId)) {
            failureByTestId.set(t.testId, {
              testId: t.testId,
              failedStepNumber: fa.failedStepNumber,
              category: fa.category,
              certainty: fa.certainty,
              explanation: fa.explanation,
              expected: fa.expected,
              actual: fa.actual,
              rootCause: fa.rootCause,
              evidence: fa.evidence,
              recommendation: fa.recommendation,
              confidence: fa.confidence,
            });
          }
          if (t.recoveryAttempts.length > 0 && !recoveryByTestId.has(t.testId)) {
            recoveryByTestId.set(
              t.testId,
              t.recoveryAttempts.map((ra: RecoveryAttemptDto) => ({
                testId: t.testId,
                attemptNumber: ra.attemptNumber,
                strategy: ra.strategy,
                status: ra.status,
                result: ra.result,
                resolvedStrategy: ra.resolvedStrategy,
                durationMs: ra.durationMs,
              }))
            );
          }

          const firstTarget = t.steps[0]?.target as
            | { _requiredState?: string; _preconditions?: string[] }
            | null
            | undefined;

          return {
            testId: t.testId,
            name: t.name,
            description: t.description,
            category: t.category,
            priority: t.priority,
            status: t.status,
            recoveryStatus: t.recoveryStatus,
            durationMs: t.duration,
            startUrl: t.startUrl,
            requiredState: firstTarget?._requiredState,
            preconditions: firstTarget?._preconditions,
            steps: t.steps.map(buildStepFromDto),
            screenshotPaths: t.screenshots.map((s) => s.publicUrl),
          };
        });

  const exploredPages: HumanExploredPageChip[] =
    rd?.exploredPages && rd.exploredPages.length > 0
      ? rd.exploredPages.map((p) => ({
          url: p.url,
          pathLabel: normalizeExploredPath(p.url),
          title: p.title || normalizeExploredPath(p.url),
          depth: p.depth,
          elementsCount: p.elementsCount,
        }))
      : (input.pages ?? []).map((p) => ({
          url: p.url,
          pathLabel: normalizeExploredPath(p.url),
          title: p.title || normalizeExploredPath(p.url),
          depth: p.depth,
          elementsCount: p.elements.length,
        }));

  const pageMetaByPath = new Map<string, HumanExploredPageChip>();
  for (const p of exploredPages) {
    if (!pageMetaByPath.has(p.pathLabel)) {
      pageMetaByPath.set(p.pathLabel, p);
    }
  }

  const testCards: HumanTestCaseCard[] = rawTests.map((tc) => {
    const dbTest = dbTestsByTestId.get(tc.testId);
    const analysis = failureByTestId.get(tc.testId);
    const attempts = recoveryByTestId.get(tc.testId) ?? [];

    const allSteps = tc.steps ?? [];
    const setupSteps =
      tc.setupSteps ?? allSteps.filter((s) => getStepPhase(s) === 'setup');
    const mainSteps =
      tc.mainSteps ?? allSteps.filter((s) => getStepPhase(s) === 'main');
    const assertionSteps =
      tc.assertionSteps ??
      allSteps.filter((s) => getStepPhase(s) === 'assertion');

    // Determine primary page tested by this card
    const rawPageUrl =
      tc.executionStateBeforeTest?.url ||
      tc.startUrl ||
      dbTest?.startUrl ||
      input.targetUrl;
    const pagePath = normalizeExploredPath(rawPageUrl);
    const matchedExplored = pageMetaByPath.get(pagePath);
    const pageLabel = humanizePageName(
      pagePath,
      matchedExplored?.title || tc.executionStateBeforeTest?.title
    );

    // Given timeline items
    const given: HumanNarrativeItem[] = [];
    if (tc.requiredState) {
      given.push({ text: tc.requiredState, status: 'info' });
    }
    for (const pre of tc.preconditions ?? []) {
      if (pre && pre !== tc.requiredState) {
        given.push({ text: pre, status: 'info' });
      }
    }
    for (const s of setupSteps) {
      given.push({
        stepNumber: s.stepNumber,
        text: translateStepToEnglish(s),
        status: s.status === 'pending' ? 'info' : s.status,
      });
    }
    if (given.length === 0) {
      given.push({
        text: `Started on the ${pageLabel} (${pagePath})`,
        status: 'info',
      });
    }

    // When timeline items
    const when: HumanNarrativeItem[] = mainSteps.map((s) => ({
      stepNumber: s.stepNumber,
      text: translateStepToEnglish(s),
      status: s.status === 'pending' ? 'info' : s.status,
      detail:
        s.status === 'failed' && s.errorMessage
          ? formatFailureReasonForHuman(s.errorMessage)
          : undefined,
    }));

    // Then timeline items
    const then: HumanNarrativeItem[] = assertionSteps.map((s) => ({
      stepNumber: s.stepNumber,
      text: translateStepToEnglish(s),
      status: s.status === 'pending' ? 'info' : s.status,
      detail:
        s.status === 'failed' && s.errorMessage
          ? formatFailureReasonForHuman(s.errorMessage)
          : undefined,
    }));

    if (then.length === 0 && dbTest?.expectedOutcome) {
      then.push({
        text: normalizeSentenceStart(dbTest.expectedOutcome),
        status: tc.status === 'passed' ? 'passed' : 'info',
      });
    }

    // Combined chronological step-by-step plain-English story
    const story: HumanNarrativeItem[] = [
      ...setupSteps,
      ...mainSteps,
      ...assertionSteps,
    ]
      .sort((a, b) => a.stepNumber - b.stepNumber)
      .map((s) => ({
        stepNumber: s.stepNumber,
        text: translateStepToEnglish(s),
        status: s.status === 'pending' ? 'info' : s.status,
        detail:
          s.status === 'failed' && s.errorMessage
            ? formatFailureReasonForHuman(s.errorMessage)
            : undefined,
      }));

    if (story.length === 0) {
      story.push({
        text: `Opened the ${pageLabel} (${pagePath})`,
        status: tc.status === 'failed' ? 'failed' : 'info',
      });
    }

    const recoveryCallout = buildRecoveryCallout(tc, attempts, analysis);
    const failureCallout = buildFailureCallout(tc, pageLabel, analysis);

    const finalStatus =
      tc.finalStatus ??
      (tc.recoveryStatus === 'recovered' ? 'recovered' : tc.status);

    let filterBucket: HumanTestCaseCard['filterBucket'];
    let displayStatus: HumanTestCaseCard['displayStatus'];

    if (recoveryCallout) {
      filterBucket = 'auto_healed';
      displayStatus = 'Auto-Healed';
    } else if (failureCallout?.failureKind === 'environment_timeout') {
      filterBucket = 'environment_blocked';
      displayStatus = 'Environment Blocked';
    } else if (failureCallout?.failureKind === 'incomplete_coverage') {
      filterBucket = 'failed';
      displayStatus = 'Needs Review (Incomplete Check)';
    } else if (finalStatus === 'passed') {
      filterBucket = 'passed';
      displayStatus = 'Passed';
    } else {
      filterBucket = 'failed';
      displayStatus = 'Failed';
    }

    const { cosmetic, relevant } = buildCosmeticAndRelevantDiagnostics(tc);

    const seenUrls = new Set<string>();
    const screenshots: HumanScreenshotItem[] = [];
    const addShot = (
      url: string | undefined | null,
      label: string,
      stepNumber?: number
    ) => {
      if (!url || seenUrls.has(url)) return;
      seenUrls.add(url);
      const isFailureOrRecovery = /fail|recovery|error|timeout|nav-fail/i.test(
        `${label} ${url}`
      );
      screenshots.push({ url, label, stepNumber, isFailureOrRecovery });
    };

    for (const s of rd?.screenshots ?? []) {
      if (s.testId === tc.testId) {
        addShot(s.publicUrl, s.label, s.stepNumber);
      }
    }
    for (const s of dbTest?.screenshots ?? []) {
      addShot(s.publicUrl, s.label);
    }
    for (const s of input.screenshots ?? []) {
      if (dbTest && s.testCaseId === dbTest.id) {
        addShot(s.publicUrl, s.label);
      }
    }
    for (const path of tc.screenshotPaths ?? []) {
      addShot(path, `${tc.testId} Screenshot`);
    }

    const technicalSteps: HumanTechnicalStepDetail[] = allSteps.map((s) => ({
      stepNumber: s.stepNumber,
      phase: getStepPhase(s),
      action: s.action,
      targetSummary: s.targetSummary || cleanTargetName(undefined, s.target),
      status: s.status,
      durationMs: s.durationMs ?? null,
      resolvedStrategy: s.resolvedStrategy ?? null,
      attemptedStrategies: s.attemptedStrategies ?? [],
      errorMessage: s.errorMessage ?? null,
    }));

    return {
      id: dbTest?.id || tc.testId,
      testId: tc.testId,
      title: tc.name,
      goal: tc.description,
      pagePath,
      pageLabel,
      priority: tc.priority,
      durationMs: tc.durationMs ?? dbTest?.duration ?? null,
      filterBucket,
      displayStatus,
      story,
      given,
      when,
      then,
      recoveryCallout,
      failureCallout,
      cosmeticNoiseCount: cosmetic.length,
      cosmeticNoiseLabel: formatCosmeticNoiseLabel(cosmetic.length),
      screenshots,
      technicalDetails: {
        executionStateBeforeTest: tc.executionStateBeforeTest,
        steps: technicalSteps,
        recoveryAttempts: attempts,
        consoleErrors: tc.consoleErrors ?? [],
        networkErrors: tc.networkErrors ?? [],
        relevantDiagnostics: relevant,
        cosmeticDiagnostics: cosmetic,
        completenessIssues: tc.completenessIssues ?? [],
      },
    };
  });

  // Build "What Was Tested" Page-by-Page Summary grouping test cards by visited page
  const pageGroupMap = new Map<
    string,
    {
      url: string;
      pathLabel: string;
      pageName: string;
      cards: HumanTestCaseCard[];
    }
  >();

  for (const p of exploredPages) {
    if (!pageGroupMap.has(p.pathLabel)) {
      pageGroupMap.set(p.pathLabel, {
        url: p.url,
        pathLabel: p.pathLabel,
        pageName: humanizePageName(p.pathLabel, p.title),
        cards: [],
      });
    }
  }

  for (const card of testCards) {
    const existing = pageGroupMap.get(card.pagePath);
    if (existing) {
      existing.cards.push(card);
    } else {
      pageGroupMap.set(card.pagePath, {
        url: input.targetUrl,
        pathLabel: card.pagePath,
        pageName: card.pageLabel,
        cards: [card],
      });
    }
  }

  const pageSummaries: HumanPageSummary[] = Array.from(pageGroupMap.values())
    .filter((group) => group.cards.length > 0 || exploredPages.length > 0)
    .map((group) => {
      const totalChecks = group.cards.length;
      const passedChecks = group.cards.filter(
        (c) => c.filterBucket === 'passed'
      ).length;
      const autoHealedChecks = group.cards.filter(
        (c) => c.filterBucket === 'auto_healed'
      ).length;
      const incompleteChecks = group.cards.filter(
        (c) => c.failureCallout?.failureKind === 'incomplete_coverage'
      ).length;
      const envBlockedChecks = group.cards.filter(
        (c) => c.filterBucket === 'environment_blocked'
      ).length;
      const failedChecks = group.cards.filter(
        (c) =>
          c.filterBucket === 'failed' &&
          c.failureCallout?.failureKind !== 'incomplete_coverage'
      ).length;

      let summaryText: string;
      if (totalChecks === 0) {
        summaryText = 'Explored page structure & links';
      } else if (totalChecks === 1) {
        const only = group.cards[0];
        if (only.displayStatus === 'Needs Review (Incomplete Check)') {
          summaryText = `${only.title} (stopped early — needs review)`;
        } else if (only.filterBucket === 'failed') {
          summaryText = `${only.title} (failed)`;
        } else if (only.filterBucket === 'environment_blocked') {
          summaryText = `${only.title} (server timeout)`;
        } else {
          summaryText = only.title;
        }
      } else {
        const cleanPasses = passedChecks + autoHealedChecks;
        const attentionCount =
          incompleteChecks + failedChecks + envBlockedChecks;
        if (attentionCount === 0) {
          summaryText = `${cleanPasses} ${pluralize(cleanPasses, 'check')} passed`;
        } else if (cleanPasses === 0) {
          summaryText = `${attentionCount} ${pluralize(attentionCount, 'check')} need attention`;
        } else {
          summaryText = `${cleanPasses} passed, ${attentionCount} ${pluralize(attentionCount, 'check')} need review`;
        }
      }

      return {
        url: group.url,
        pathLabel: group.pathLabel,
        pageName: group.pageName,
        totalChecks,
        passedChecks,
        autoHealedChecks,
        incompleteChecks,
        failedChecks,
        envBlockedChecks,
        summaryText,
        testIds: group.cards.map((c) => c.testId),
      };
    });

  const totalTests = summaryFromReport.generatedTestCases ?? testCards.length;
  const passedCount = testCards.filter(
    (c) => c.filterBucket === 'passed'
  ).length;
  const autoHealedCount = testCards.filter(
    (c) => c.filterBucket === 'auto_healed'
  ).length;
  const envBlockedCount = testCards.filter(
    (c) => c.filterBucket === 'environment_blocked'
  ).length;
  const incompleteCount = testCards.filter(
    (c) => c.failureCallout?.failureKind === 'incomplete_coverage'
  ).length;
  const failedCount = testCards.filter(
    (c) =>
      c.filterBucket === 'failed' &&
      c.failureCallout?.failureKind !== 'incomplete_coverage'
  ).length;

  const exploredPagesCount =
    summaryFromReport.exploredPagesCount ?? exploredPages.length;
  const discoveredElementsCount =
    summaryFromReport.discoveredElementsCount ??
    (input.pages ?? []).reduce((sum, p) => sum + p.elements.length, 0);

  const passRatePercent =
    typeof summaryFromReport.passRatePercent === 'number'
      ? summaryFromReport.passRatePercent
      : totalTests > 0
        ? Math.round(((passedCount + autoHealedCount) / totalTests) * 100)
        : 0;

  const completenessRatePercent =
    typeof summaryFromReport.completenessRatePercent === 'number'
      ? summaryFromReport.completenessRatePercent
      : totalTests > 0
        ? Math.round(((totalTests - incompleteCount) / totalTests) * 100)
        : 100;

  const executiveVerdict = buildExecutiveVerdict({
    totalTests,
    passedCount,
    autoHealedCount,
    failedCount,
    envBlockedCount,
    incompleteCount,
    pagesCount: exploredPagesCount,
    cards: testCards,
    runStatus: input.runStatus,
  });

  const authMode = resolveReportAuthMode(
    input.authConfig,
    summaryFromReport as Record<string, unknown>
  );
  const authenticated = isAuthenticatedRunConfig(
    input.authConfig,
    summaryFromReport as Record<string, unknown>
  );

  // Collect run-level screenshots for early-stopped runs (e.g., WAF block / navigation failure).
  const runLevelScreenshots: HumanScreenshotItem[] = [];
  const seenRunShots = new Set<string>();
  const addRunShot = (url: string | undefined, label: string, stepNumber?: number) => {
    if (!url || seenRunShots.has(url)) return;
    seenRunShots.add(url);
    runLevelScreenshots.push({
      url,
      label,
      stepNumber,
      isFailureOrRecovery: true,
    });
  };
  for (const s of rd?.screenshots ?? []) {
    if (!s.testId || s.testId === 'RUN-EXPLORATION') {
      addRunShot(s.publicUrl, s.label, s.stepNumber);
    }
  }
  for (const s of input.screenshots ?? []) {
    if (!s.testCaseId) {
      addRunShot(s.publicUrl, s.label);
    }
  }

  const earlyStopOutcome =
    testCards.length === 0
      ? buildEarlyStopSummary({
          targetUrl: summaryFromReport.targetUrl || input.targetUrl,
          runStatus: input.runStatus,
          failureAnalyses: rd?.failureAnalyses ?? [],
          runScreenshots: runLevelScreenshots,
        })
      : null;

  return {
    runId: input.runId,
    targetUrl: summaryFromReport.targetUrl || input.targetUrl,
    inferredDomain: rd?.inferredDomain || 'Web Application',
    applicationSummary: rd?.applicationSummary || '',
    durationMs: summaryFromReport.totalDurationMs ?? input.durationMs ?? 0,
    authenticated,
    authMode,
    executiveVerdict: earlyStopOutcome?.verdict ?? executiveVerdict,
    earlyStop: earlyStopOutcome?.earlyStop ?? null,
    metrics: {
      totalTests,
      completedTests: summaryFromReport.completedTestCases ?? testCards.length,
      passedCount,
      autoHealedCount,
      failedCount,
      envBlockedCount,
      incompleteCount,
      passRatePercent,
      completenessRatePercent,
      exploredPagesCount,
      discoveredElementsCount,
    },
    passRateFormula:
      summaryFromReport.passRateFormula ||
      '(Passed + Auto-Healed) / Generated Checks',
    coverageDisclaimer:
      summaryFromReport.coverageDisclaimer ||
      'This summary reflects the automated user checks executed during this run and does not certify every possible workflow on the site.',
    recommendations: Array.isArray(summaryFromReport.recommendations)
      ? summaryFromReport.recommendations
      : [],
    exploredPages,
    pageSummaries,
    testCards,
  };
}

/**
 * Exports a clean, self-contained Markdown summary suitable for stakeholders and issue trackers.
 */
export function exportReadableMarkdownReport(report: HumanRunReport): string {
  const lines: string[] = [];
  lines.push(`# TestForge Summary Report`);
  lines.push('');
  lines.push(`- **Target URL:** ${report.targetUrl}`);
  lines.push(`- **Application Type:** ${report.inferredDomain}`);
  lines.push(`- **Duration:** ${(report.durationMs / 1000).toFixed(1)}s`);
  if (report.authenticated) {
    lines.push(`- **Session:** Authenticated Run (${report.authMode.replace(/_/g, ' ')})`);
  }
  lines.push('');
  lines.push(`## Executive Verdict`);
  lines.push('');
  lines.push(`> ${report.executiveVerdict}`);
  lines.push('');

  if (report.earlyStop) {
    lines.push(`### ${report.earlyStop.title}`);
    lines.push('');
    lines.push(`**Why this happened:** ${report.earlyStop.whyHappened}`);
    lines.push('');
    lines.push(`**What you can do:**`);
    for (const tip of report.earlyStop.whatYouCanDo) {
      lines.push(`- ${tip}`);
    }
    lines.push('');
  }

  if (report.pageSummaries.length > 0) {
    lines.push(`## What Was Tested`);
    lines.push('');
    for (const p of report.pageSummaries) {
      lines.push(`- **${p.pageName} (\`${p.pathLabel}\`)** — ${p.summaryText}`);
    }
    lines.push('');
  }

  lines.push(`## Check Details (${report.testCards.length})`);
  lines.push('');

  for (const card of report.testCards) {
    lines.push(`### ${card.title} [${card.displayStatus}]`);
    lines.push('');
    lines.push(`- **What we checked:** ${card.goal}`);
    lines.push('');
    lines.push(`**Step-by-step story:**`);
    card.story.forEach((step, idx) => {
      lines.push(`${idx + 1}. ${step.text}`);
    });
    lines.push('');

    if (card.recoveryCallout) {
      lines.push(
        `> **${card.recoveryCallout.title}:** ${card.recoveryCallout.whatBroke} ${card.recoveryCallout.howFixed}`
      );
      lines.push('');
    }
    if (card.failureCallout) {
      lines.push(
        `> **${card.failureCallout.classification}:** ${card.failureCallout.explanation}`
      );
      lines.push(
        `> **Suggested next step:** ${card.failureCallout.recommendation}`
      );
      lines.push('');
    }
  }

  lines.push(`---`);
  lines.push(`*${report.coverageDisclaimer}*`);
  return lines.join('\n');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Exports a clean, self-contained HTML summary report tailored for non-developer readers.
 */
export function exportReadableHtmlReport(report: HumanRunReport): string {
  const statusStyles: Record<
    HumanTestCaseCard['displayStatus'],
    { bg: string; fg: string }
  > = {
    Passed: { bg: '#064e3b', fg: '#6ee7b7' },
    'Auto-Healed': { bg: '#78350f', fg: '#fcd34d' },
    Failed: { bg: '#881337', fg: '#fda4af' },
    'Environment Blocked': { bg: '#7c2d12', fg: '#fdba74' },
    'Needs Review (Incomplete Check)': { bg: '#78350f', fg: '#fde68a' },
  };

  const pagesHtml =
    report.pageSummaries.length > 0
      ? `<section style="margin-bottom:24px;">
          <h2 style="font-size:15px;color:#e4e4e7;margin:0 0 10px;">What Was Tested</h2>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;">
            ${report.pageSummaries
              .map(
                (p) => `
              <div style="background:#18181b;border:1px solid #27272a;border-radius:10px;padding:12px;">
                <div style="font-size:13px;font-weight:600;color:#f4f4f5;">${escapeHtml(p.pageName)} <code style="color:#818cf8;font-size:11px;">${escapeHtml(p.pathLabel)}</code></div>
                <div style="font-size:12px;color:#a1a1aa;margin-top:4px;">${escapeHtml(p.summaryText)}</div>
              </div>`
              )
              .join('')}
          </div>
        </section>`
      : '';

  const cardsHtml = report.testCards
    .map((card) => {
      const st = statusStyles[card.displayStatus];
      return `
      <article style="background:#18181b;border:1px solid #27272a;border-radius:12px;padding:20px;margin-bottom:16px;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
          <div>
            <h3 style="margin:0 0 6px;font-size:17px;color:#f4f4f5;">${escapeHtml(card.title)}</h3>
            <p style="margin:0;font-size:13px;color:#a1a1aa;">${escapeHtml(card.goal)}</p>
          </div>
          <span style="padding:4px 10px;border-radius:999px;font-size:12px;font-weight:600;background:${st.bg};color:${st.fg};">${escapeHtml(card.displayStatus)}</span>
        </div>
        <div style="margin-top:14px;background:#09090b;border:1px solid #27272a;border-radius:8px;padding:14px;">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#a1a1aa;margin-bottom:8px;">Step-by-step story</div>
          <ol style="margin:0;padding-left:20px;font-size:13px;color:#e4e4e7;">
            ${card.story
              .map(
                (item) =>
                  `<li style="margin-bottom:4px;color:${
                    item.status === 'failed' ? '#fda4af' : '#e4e4e7'
                  };">${escapeHtml(item.text)}</li>`
              )
              .join('')}
          </ol>
        </div>
        ${
          card.recoveryCallout
            ? `<div style="margin-top:12px;padding:12px;border-radius:8px;background:#451a0355;border:1px solid #b45309;font-size:13px;color:#fde68a;">
                <strong>${escapeHtml(card.recoveryCallout.title)}:</strong> ${escapeHtml(card.recoveryCallout.whatBroke)} ${escapeHtml(card.recoveryCallout.howFixed)}
              </div>`
            : ''
        }
        ${
          card.failureCallout
            ? `<div style="margin-top:12px;padding:12px;border-radius:8px;background:#4c051955;border:1px solid #9f1239;font-size:13px;color:#fecdd3;">
                <div><strong>${escapeHtml(card.failureCallout.classification)}:</strong> ${escapeHtml(card.failureCallout.explanation)}</div>
                <div style="margin-top:4px;color:#a7f3d0;"><strong>Suggested next step:</strong> ${escapeHtml(card.failureCallout.recommendation)}</div>
              </div>`
            : ''
        }
      </article>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>TestForge Summary Report — ${escapeHtml(report.targetUrl)}</title>
</head>
<body style="margin:0;padding:32px;background:#09090b;color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;line-height:1.55;">
  <div style="max-width:960px;margin:0 auto;">
    <header style="border-bottom:1px solid #27272a;padding-bottom:20px;margin-bottom:24px;">
      <div style="font-size:12px;letter-spacing:0.12em;color:#818cf8;font-weight:700;">TESTFORGE SUMMARY REPORT</div>
      <h1 style="margin:6px 0 8px;font-size:26px;">${escapeHtml(report.targetUrl)}</h1>
      <p style="margin:0;font-size:16px;color:#e4e4e7;">${escapeHtml(report.executiveVerdict)}</p>
      <div style="margin-top:10px;font-size:12px;color:#a1a1aa;">Checks Passed: ${report.metrics.passRatePercent}% · Pages Tested: ${report.metrics.exploredPagesCount} · Duration: ${(report.durationMs / 1000).toFixed(1)}s</div>
    </header>
    ${
      report.earlyStop
        ? `<section style="background:#1c1917;border:1px solid #b45309;border-radius:12px;padding:20px;margin-bottom:20px;">
            <h2 style="margin:0 0 8px;font-size:17px;color:#fcd34d;">${escapeHtml(report.earlyStop.title)}</h2>
            <p style="margin:0 0 12px;font-size:14px;color:#f4f4f5;"><strong>Why this happened:</strong> ${escapeHtml(report.earlyStop.whyHappened)}</p>
            <div style="font-size:13px;font-weight:600;color:#6ee7b7;margin-bottom:6px;">What you can do:</div>
            <ul style="margin:0;padding-left:20px;font-size:13px;color:#e4e4e7;">
              ${report.earlyStop.whatYouCanDo.map((tip) => `<li style="margin-bottom:4px;">${escapeHtml(tip)}</li>`).join('')}
            </ul>
          </section>`
        : ''
    }
    ${pagesHtml}
    <main>${cardsHtml}</main>
    <footer style="margin-top:24px;padding-top:16px;border-top:1px solid #27272a;font-size:12px;color:#a1a1aa;">
      ${escapeHtml(report.coverageDisclaimer)}
    </footer>
  </div>
</body>
</html>`;
}
