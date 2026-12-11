import { z } from 'zod';
import {
  ACTION_TYPES,
  ASSERTION_TYPES,
  DEFAULT_RUN_CONFIG,
  FAILURE_CATEGORIES,
  STEP_PHASES,
  SUPPORTED_BROWSERS,
  TEST_CATEGORIES,
  TEST_OBJECTIVE_TYPES,
  TEST_PRIORITIES,
} from '../constants/index.js';

export const AuthConfigurationSchema = z
  .object({
    mode: z.enum(['none', 'form_login', 'storage_state']).optional(),
    loginUrl: z.string().url().optional().or(z.literal('')),
    username: z.string().max(256).optional(),
    password: z.string().max(256).optional(),
    usernameTarget: z.string().max(200).optional(),
    passwordTarget: z.string().max(200).optional(),
    submitTarget: z.string().max(200).optional(),
    successIndicator: z.string().max(300).optional(),
    storageStateJson: z.string().max(500000).optional(),
    extraHeaders: z.record(z.string().min(1).max(200), z.string().max(4000)).optional(),
    instructions: z.string().max(1000).optional(),
  })
  .superRefine((auth, ctx) => {
    const effectiveMode =
      auth.mode ??
      (auth.storageStateJson
        ? 'storage_state'
        : auth.username || auth.password
          ? 'form_login'
          : 'none');

    if (effectiveMode === 'form_login') {
      if (!auth.username || !auth.username.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Username is required when authentication mode is "form_login"',
          path: ['username'],
        });
      }
      if (!auth.password) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Password is required when authentication mode is "form_login"',
          path: ['password'],
        });
      }
    }

    if (effectiveMode === 'storage_state') {
      if (!auth.storageStateJson || !auth.storageStateJson.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            'storageStateJson is required when authentication mode is "storage_state"',
          path: ['storageStateJson'],
        });
      } else {
        try {
          const parsed = JSON.parse(auth.storageStateJson) as {
            cookies?: unknown;
            origins?: unknown;
          };
          const hasCookies = Array.isArray(parsed?.cookies);
          const hasOrigins = Array.isArray(parsed?.origins);
          if (!parsed || typeof parsed !== 'object' || (!hasCookies && !hasOrigins)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message:
                'storageStateJson must be a valid Playwright storage state JSON with a "cookies" or "origins" array',
              path: ['storageStateJson'],
            });
          }
        } catch {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'storageStateJson must be valid JSON',
            path: ['storageStateJson'],
          });
        }
      }
    }
  });

export const RunAuthConfigSchema = AuthConfigurationSchema;

export const CreateRunRequestSchema = z.object({
  targetUrl: z
    .string()
    .trim()
    .min(1, 'Target URL is required')
    .url('Please enter a valid HTTP or HTTPS URL'),
  instructions: z.string().max(4000).optional(),
  auth: AuthConfigurationSchema.optional(),
  explorationDepth: z
    .number()
    .int()
    .min(0)
    .max(5)
    .default(DEFAULT_RUN_CONFIG.explorationDepth),
  maxPages: z
    .number()
    .int()
    .min(1)
    .max(20)
    .default(DEFAULT_RUN_CONFIG.maxPages),
  maxTestCases: z
    .number()
    .int()
    .min(1)
    .max(30)
    .default(DEFAULT_RUN_CONFIG.maxTestCases),
  browser: z.enum(SUPPORTED_BROWSERS).default(DEFAULT_RUN_CONFIG.browser),
  timeoutMs: z
    .number()
    .int()
    .min(3000)
    .max(60000)
    .default(DEFAULT_RUN_CONFIG.timeoutMs),
  enableRecovery: z.boolean().default(DEFAULT_RUN_CONFIG.enableRecovery),
  maxRecoveryRetries: z
    .number()
    .int()
    .min(0)
    .max(5)
    .default(DEFAULT_RUN_CONFIG.maxRecoveryRetries),
  captureInteractionScreenshots: z
    .boolean()
    .default(DEFAULT_RUN_CONFIG.captureInteractionScreenshots),
});

export const TargetSelectorSchema = z.object({
  elementId: z.string().min(1).optional(),
  role: z.string().min(1).optional(),
  accessibleName: z.string().optional(),
  label: z.string().optional(),
  placeholder: z.string().optional(),
  testId: z.string().optional(),
  text: z.string().optional(),
  cssFallback: z.string().optional(),
  containerText: z.string().optional(),
  containerRole: z.string().optional(),
  containerSelector: z.string().optional(),
  description: z.string().min(1),
});

export const StepAssertionSchema = z
  .object({
    type: z.enum(ASSERTION_TYPES),
    target: TargetSelectorSchema.optional(),
    expectedValue: z.string().optional(),
    expectedCount: z.number().int().min(0).optional(),
    matchMode: z.enum(['exact', 'contains', 'regex']).optional(),
  })
  .superRefine((assertion, ctx) => {
    if (assertion.type === 'input_value' && !assertion.target) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Assertion type "input_value" requires a target selector',
        path: ['target'],
      });
    }
  });

export const TestStepSchema = z
  .object({
    stepNumber: z.number().int().min(1),
    phase: z.enum(STEP_PHASES).optional(),
    action: z.enum(ACTION_TYPES),
    description: z.string().min(1).max(400),
    target: TargetSelectorSchema.optional(),
    input: z.string().max(2000).optional(),
    url: z.string().optional(),
    key: z.string().max(64).optional(),
    assertion: StepAssertionSchema.optional(),
    expectedResult: z.string().min(1).max(400),
    reExploreAfter: z.boolean().optional(),
    destructive: z.boolean().optional(),
  })
  .superRefine((step, ctx) => {
    const actionsNeedingTarget = new Set([
      'click',
      'fill',
      'clear',
      'select_option',
      'check',
      'uncheck',
      'select_radio',
      'hover',
      'focus',
      'scroll_to',
      'wait_for_element',
      'submit',
    ]);
    if (actionsNeedingTarget.has(step.action) && !step.target) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Action "${step.action}" requires a target selector`,
        path: ['target'],
      });
    }
    if (step.action === 'navigate' && !step.url) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Action "navigate" requires a url',
        path: ['url'],
      });
    }
    if (step.action === 'assert' && !step.assertion) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Action "assert" requires an assertion definition',
        path: ['assertion'],
      });
    }
    if (
      (step.action === 'fill' || step.action === 'select_option') &&
      step.input === undefined
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Action "${step.action}" requires an input value`,
        path: ['input'],
      });
    }
    if (step.action === 'press' && !step.key) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Action "press" requires a key',
        path: ['key'],
      });
    }
  });

export const TestCaseSchema = z.object({
  testId: z.string().min(1).max(40),
  name: z.string().min(3).max(160),
  description: z.string().min(5).max(600),
  category: z.enum(TEST_CATEGORIES),
  testType: z.enum(TEST_OBJECTIVE_TYPES).optional(),
  priority: z.enum(TEST_PRIORITIES),
  startUrl: z.string().url(),
  isolationMode: z.enum(['isolated', 'dependent']).optional(),
  dependsOn: z.array(z.string().min(1)).optional(),
  requiredState: z.string().max(400).optional(),
  preconditions: z.array(z.string()).optional(),
  allowActionOnly: z.boolean().optional(),
  setupSteps: z.array(TestStepSchema).max(12).optional(),
  steps: z.array(TestStepSchema).min(1).max(20),
  cleanupSteps: z.array(TestStepSchema).max(10).optional(),
  expectedOutcome: z.string().min(3).max(500),
});

export const TestPlanSchema = z.object({
  applicationSummary: z.string().min(5).max(1500),
  inferredDomain: z.string().min(2).max(150),
  coverageNotes: z.string().min(5).max(1500),
  testCases: z.array(TestCaseSchema).min(1).max(30),
});

export const FailureAnalysisOutputSchema = z.object({
  category: z.enum(FAILURE_CATEGORIES),
  certainty: z.enum(['confirmed_failure', 'suspected_defect', 'inconclusive']),
  explanation: z.string().min(5).max(1000),
  expected: z.string().min(2).max(500),
  actual: z.string().min(2).max(500),
  rootCause: z.string().min(5).max(1000),
  evidence: z.array(z.string().min(1)).min(1).max(10),
  recommendation: z.string().min(5).max(1000),
  confidence: z.enum(['High', 'Medium', 'Low']),
});

export const RecoveryPlanOutputSchema = z.object({
  shouldAttempt: z.boolean(),
  strategy: z.enum([
    'alternative_locator',
    'establish_precondition_and_retry',
    'wait_and_retry',
    're_explore_and_resolve',
    'reload_and_replay',
    'not_recoverable',
  ]),
  recoveryScope: z.enum(['locator', 'state', 'setup', 'none']).optional(),
  reason: z.string().min(5).max(800),
  alternativeTarget: TargetSelectorSchema.optional(),
  preconditionSetupSteps: z.array(TestStepSchema).max(8).optional(),
  waitMs: z.number().int().min(250).max(10000).optional(),
  requiresReExplore: z.boolean(),
});

export type CreateRunRequestInput = z.infer<typeof CreateRunRequestSchema>;
