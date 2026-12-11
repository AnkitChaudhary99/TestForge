export const AGENT_NAMES = [
  'explorer',
  'planner',
  'executor',
  'analyzer',
  'recovery_planner',
  'recovery_executor',
  'reporter',
] as const;

export type AgentName = (typeof AGENT_NAMES)[number];

export const AGENT_DISPLAY_NAMES: Record<AgentName, string> = {
  explorer: 'Website Explorer',
  planner: 'Test Planner',
  executor: 'Test Executor',
  analyzer: 'Failure Analyzer',
  recovery_planner: 'Recovery Planner',
  recovery_executor: 'Recovery Executor',
  reporter: 'Report Generator',
};

export const AGENT_STATUSES = [
  'waiting',
  'running',
  'completed',
  'failed',
  'skipped',
] as const;

export type AgentStatus = (typeof AGENT_STATUSES)[number];

export const RUN_STATUSES = [
  'queued',
  'running',
  'completed',
  'failed',
  'cancelled',
] as const;

export type RunStatus = (typeof RUN_STATUSES)[number];

export const TEST_STATUSES = [
  'pending',
  'running',
  'passed',
  'failed',
  'skipped',
] as const;

export type TestStatus = (typeof TEST_STATUSES)[number];

export const RECOVERY_STATUSES = [
  'not_needed',
  'attempted',
  'recovered',
  'unrecoverable',
  'skipped',
] as const;

export type RecoveryStatus = (typeof RECOVERY_STATUSES)[number];

export const STEP_PHASES = ['setup', 'main', 'assertion', 'cleanup'] as const;
export type StepPhase = (typeof STEP_PHASES)[number];

export const FAILURE_CATEGORIES = [
  'application_failure',
  'application_defect',
  'test_precondition_failure',
  'missing_test_precondition',
  'invalid_test_assumption',
  'locator_failure',
  'locator_resolution_failure',
  'interaction_failure',
  'assertion_failure',
  'navigation_timeout',
  'environment_network_failure',
  'environment_or_network_failure',
  'application_bug',
  'element_not_found',
  'timeout',
  'unexpected_navigation',
  'invalid_test_data',
  'network_failure',
  'browser_environment_issue',
  'test_execution_issue',
  'inconclusive',
] as const;

export type FailureCategory = (typeof FAILURE_CATEGORIES)[number];

export const FAILURE_CATEGORY_LABELS: Record<FailureCategory, string> = {
  application_failure: 'Application Failure',
  application_defect: 'Application Defect',
  test_precondition_failure: 'Test Precondition Failure',
  missing_test_precondition: 'Missing Test Precondition',
  invalid_test_assumption: 'Invalid Test Assumption',
  locator_failure: 'Locator Failure',
  locator_resolution_failure: 'Locator Resolution Failure',
  interaction_failure: 'Interaction Failure',
  assertion_failure: 'Assertion Failure',
  navigation_timeout: 'Navigation Timeout',
  environment_network_failure: 'Environment / Network Failure',
  environment_or_network_failure: 'Environment / Network Failure',
  application_bug: 'Application Bug',
  element_not_found: 'Element Not Found',
  timeout: 'Timeout',
  unexpected_navigation: 'Unexpected Navigation',
  invalid_test_data: 'Invalid Test Data',
  network_failure: 'Network Failure',
  browser_environment_issue: 'Browser / Environment Issue',
  test_execution_issue: 'Test Execution Issue',
  inconclusive: 'Inconclusive Failure',
};

export const TEST_PRIORITIES = ['Critical', 'High', 'Medium', 'Low'] as const;
export type TestPriority = (typeof TEST_PRIORITIES)[number];

export const TEST_CATEGORIES = [
  'functional',
  'validation',
  'ui',
  'interaction',
] as const;
export type TestCategory = (typeof TEST_CATEGORIES)[number];

export const TEST_OBJECTIVE_TYPES = [
  'general',
  'smoke',
  'content_verification',
  'form_submission',
  'form_field_verification',
  'search',
  'navigation',
  'state_verification',
] as const;
export type TestObjectiveType = (typeof TEST_OBJECTIVE_TYPES)[number];

export const SUPPORTED_BROWSERS = ['chromium', 'firefox', 'webkit'] as const;
export type SupportedBrowser = (typeof SUPPORTED_BROWSERS)[number];

export const ACTION_TYPES = [
  'navigate',
  'click',
  'fill',
  'clear',
  'press',
  'select_option',
  'check',
  'uncheck',
  'select_radio',
  'hover',
  'focus',
  'scroll_to',
  'wait_for_element',
  'wait_for_navigation',
  'submit',
  'assert',
] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

export const ASSERTION_TYPES = [
  'page_title',
  'element_exists',
  'element_visible',
  'element_hidden',
  'element_not_visible',
  'element_count',
  'text_visible',
  'text_not_visible',
  'text_content',
  'input_value',
  'element_enabled',
  'element_disabled',
  'element_editable',
  'element_readonly',
  'element_interactable',
  'checkbox_checked',
  'checkbox_unchecked',
  'url_matches',
  'validation_feedback',
] as const;
export type AssertionType = (typeof ASSERTION_TYPES)[number];

export const DEFAULT_RUN_CONFIG = {
  explorationDepth: 2,
  maxPages: 6,
  maxTestCases: 12,
  browser: 'chromium' as SupportedBrowser,
  timeoutMs: 25000,
  enableRecovery: true,
  maxRecoveryRetries: 2,
  captureInteractionScreenshots: false,
} as const;
