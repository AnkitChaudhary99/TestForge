import type { LangGraphRunnableConfig } from '@langchain/langgraph';
import {
  ACTION_TYPES,
  isAllowedNavigationUrl,
  RecoveryPlanOutputSchema,
  sanitizeUntrustedText,
  type FailureCategory,
  type LogEntry,
  type RecoveryPlanItem,
  type RecoveryScope,
  type TargetSelector,
} from '@testforge/shared';
import type {
  AgentRuntimeContext,
  TestForgeGraphState,
} from '../../state/graphState.js';
import { invokeStructuredWithRetry } from '../../llm/geminiClient.js';
import { sanitizeRoleAccessibleName } from '../../browser/locatorResolver.js';
import {
  createLogEntry,
  emitRunEvent,
  isCancelled,
  recordAgentStatus,
} from '../../utils/runtimeHelpers.js';

const MAX_RECOVERY_LABEL_LENGTH = 60;

function stripLongOrMultilineLabel(
  value: string | undefined | null
): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > MAX_RECOVERY_LABEL_LENGTH || /[\r\n]/.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}

function inferDomSnippetFallbackSelector(
  role: string | undefined,
  description: string,
  domSnippet?: string
): string | undefined {
  if (!domSnippet) return undefined;
  const normalized = role?.toLowerCase();
  const desc = description.toLowerCase();

  const tagRule: Array<{ match: boolean; tag: string }> = [
    {
      match: normalized === 'table' || (/\btable\b/.test(desc) && !/\b(?:cell|row|column)\b/.test(desc)),
      tag: 'table',
    },
    {
      match:
        normalized === 'form' ||
        (/\bform\b/.test(desc) && !/\b(?:input|field|button)\b/.test(desc)),
      tag: 'form',
    },
    {
      match: normalized === 'navigation' || /\b(?:navigation|navbar)\b/.test(desc),
      tag: 'nav',
    },
  ];

  for (const rule of tagRule) {
    if (!rule.match) continue;
    const tagRegex = new RegExp(`<${rule.tag}\\b([^>]*)>`, 'i');
    const tagMatch = domSnippet.match(tagRegex);
    if (!tagMatch) continue;
    const attrs = tagMatch[1] || '';
    const idMatch = attrs.match(/\bid=["']([a-zA-Z][\w-]*)["']/i);
    if (idMatch?.[1]) {
      return `${rule.tag}#${idMatch[1]}`;
    }
    return rule.tag;
  }

  return undefined;
}

/**
 * Sanitize LLM-proposed alternative targets by stripping >60-char or multi-line
 * accessible names (such as table body dumps) and deriving concrete DOM CSS/tag fallbacks.
 */
export function sanitizeRecoveryAlternativeTarget(
  alt: TargetSelector | undefined,
  domSnapshotSnippet?: string,
  origTarget?: TargetSelector
): TargetSelector | undefined {
  if (!alt) return undefined;

  const role = alt.role || origTarget?.role;
  const accessibleName = stripLongOrMultilineLabel(
    sanitizeRoleAccessibleName(role, alt.accessibleName)
  );
  const label = stripLongOrMultilineLabel(alt.label);
  const text = stripLongOrMultilineLabel(alt.text);
  const description =
    stripLongOrMultilineLabel(alt.description) ||
    origTarget?.description ||
    alt.description.slice(0, MAX_RECOVERY_LABEL_LENGTH).trim();

  let cssFallback = alt.cssFallback?.trim() || undefined;
  if (cssFallback) {
    const wrappedLocatorMatch = cssFallback.match(/^locator\(['"]([^'"]+)['"]\)/i);
    if (wrappedLocatorMatch?.[1]) {
      cssFallback = wrappedLocatorMatch[1];
    }
  }

  const droppedUnsafeName = Boolean(
    (alt.accessibleName && !accessibleName) ||
      (alt.label && !label) ||
      (alt.text && !text)
  );

  if (
    !cssFallback &&
    !alt.testId &&
    (droppedUnsafeName || (!accessibleName && !label && !text && !alt.placeholder))
  ) {
    cssFallback = inferDomSnippetFallbackSelector(
      role,
      description,
      domSnapshotSnippet
    );
  }

  return {
    ...alt,
    role,
    accessibleName,
    label,
    text,
    cssFallback,
    description,
  };
}

const NON_RECOVERABLE_BY_POLICY = new Set<FailureCategory>([
  'network_failure',
  'browser_environment_issue',
  'environment_network_failure',
  'environment_or_network_failure',
  'navigation_timeout',
]);

const RECOVERY_PLANNER_SYSTEM = `You are TestForge Recovery Planner.
Determine whether a failed automated browser test can be safely recovered without masking real application defects or repeating destructive actions.

RULES:
1. When failure category is "missing_test_precondition" or "invalid_test_assumption":
   - Do NOT propose "alternative_locator" for a conditional element that does not exist yet!
   - Instead, if Explorer's "revealedByAction" or observed page elements show a safe, non-destructive setup sequence (e.g., entering sample text and submitting to create an item), choose:
     "strategy": "establish_precondition_and_retry", "recoveryScope": "setup", and provide executable "preconditionSetupSteps".
   - If the precondition cannot be established safely, choose "not_recoverable".
2. When failure category is "locator_resolution_failure" or "element_not_found" AND the target element exists in the DOM snippet:
   - Choose "alternative_locator" with "recoveryScope": "locator" and derive "alternativeTarget" strictly from the DOM snippet.
3. When timing/DOM settlement caused the miss:
   - Choose "wait_and_retry" or "re_explore_and_resolve" with "recoveryScope": "state".
4. Do NOT retry confirmed "application_defect" / "application_bug" failures unless timing/stale DOM clearly caused a false negative.
5. When proposing "alternativeTarget":
   - NEVER use multi-line strings, concatenated table cell text, or any "accessibleName", "label", or "text" value longer than 60 characters.
   - For semantic containers like <table>, <form>, or <nav>, prefer concrete DOM attributes visible in the DOM snippet ("id" via "cssFallback" such as "#known-issues" or "table#known-issues", "testId", or plain tag "table") instead of copying inner text into "accessibleName".`;

function inferDefaultScope(strategy: RecoveryPlanItem['strategy']): RecoveryScope {
  switch (strategy) {
    case 'alternative_locator':
      return 'locator';
    case 'establish_precondition_and_retry':
      return 'setup';
    case 'wait_and_retry':
    case 're_explore_and_resolve':
    case 'reload_and_replay':
      return 'state';
    default:
      return 'none';
  }
}

export async function recoveryPlannerNode(
  state: TestForgeGraphState,
  langConfig?: LangGraphRunnableConfig
): Promise<Partial<TestForgeGraphState>> {
  const runtime = langConfig?.configurable as AgentRuntimeContext | undefined;
  const {
    runId,
    config,
    failureAnalyses,
    executionResults,
    validatedTestCases,
    discoveredPages,
    targetOrigin,
    allowLocalTargets,
  } = state;
  const logs: LogEntry[] = [];

  if (
    isCancelled(state, runtime) ||
    !config.enableRecovery ||
    config.maxRecoveryRetries <= 0 ||
    failureAnalyses.length === 0
  ) {
    const reason = !config.enableRecovery
      ? 'Recovery disabled in run configuration.'
      : 'No failure analyses to plan recovery for.';
    const skipped = await recordAgentStatus(
      runId,
      runtime,
      'recovery_planner',
      'skipped',
      reason
    );
    return {
      recoveryPlans: [],
      agentStatuses: { ...state.agentStatuses, recovery_planner: skipped },
    };
  }

  const running = await recordAgentStatus(
    runId,
    runtime,
    'recovery_planner',
    'running',
    `Evaluating recovery options for ${failureAnalyses.length} failure(s)`
  );

  const recoveryPlans: RecoveryPlanItem[] = [];

  for (const analysis of failureAnalyses) {
    const tcDef = validatedTestCases.find((t) => t.testId === analysis.testId);
    const tcResult = executionResults.find((r) => r.testId === analysis.testId);
    const allTcSteps = [
      ...(tcDef?.setupSteps ?? []),
      ...(tcDef?.steps ?? []),
      ...(tcDef?.cleanupSteps ?? []),
    ];
    const failedStep = allTcSteps[analysis.failedStepNumber - 1] ??
      tcDef?.steps.find((s) => s.stepNumber === analysis.failedStepNumber);

    if (failedStep?.destructive) {
      recoveryPlans.push({
        testId: analysis.testId,
        shouldAttempt: false,
        strategy: 'not_recoverable',
        recoveryScope: 'none',
        reason: 'Step marked destructive; automated retry blocked by safety policy.',
        maxAttempts: 0,
        requiresReExplore: false,
        safetyChecked: true,
      });
      continue;
    }

    if (
      NON_RECOVERABLE_BY_POLICY.has(analysis.category) ||
      tcResult?.environmentBlocked ||
      tcResult?.navigationDiagnostics?.providerBlockDetected ||
      tcResult?.navigationDiagnostics?.isPermanentClientError
    ) {
      recoveryPlans.push({
        testId: analysis.testId,
        shouldAttempt: false,
        strategy: 'not_recoverable',
        recoveryScope: 'none',
        reason: tcResult?.navigationDiagnostics?.isPermanentClientError
          ? `Permanent client HTTP ${tcResult.navigationDiagnostics.statusCode} error is not recoverable via retry.`
          : `Category "${analysis.category}" is outside safe automated test recovery.`,
        maxAttempts: 0,
        requiresReExplore: false,
        safetyChecked: true,
      });
      continue;
    }

    try {
      const pageElements =
        discoveredPages.find((p) => p.url === tcDef?.startUrl)?.elements ?? [];
      const failedStepResult = tcResult?.steps.find(
        (s) => s.stepNumber === analysis.failedStepNumber
      );

      const executionHistorySummary = executionResults.map((r) => ({
        testId: r.testId,
        status: r.status,
        setupSucceeded: r.setupSucceeded,
      }));

      const userPrompt = `Evaluate automated recovery for this failed test step and output JSON.

Test: ${analysis.testId} (${tcDef?.name ?? ''})
Required State: ${tcDef?.requiredState ?? 'Not specified'}
Preconditions: ${JSON.stringify(tcDef?.preconditions ?? [])}
Setup Succeeded: ${tcResult?.setupSucceeded ?? true}
Execution State Before Test: ${JSON.stringify(tcResult?.executionStateBeforeTest ?? {})}
Run Execution History: ${JSON.stringify(executionHistorySummary)}

Failure Category: ${analysis.category} (${analysis.certainty})
Explanation: ${analysis.explanation}
Root Cause: ${analysis.rootCause}
Failed Step #${analysis.failedStepNumber}: ${JSON.stringify(failedStep ?? {})}
Failed Locator Attempts: ${JSON.stringify(failedStepResult?.attemptedStrategies ?? [])}
Error: ${tcResult?.errorMessage ?? 'N/A'}

Allowed action values for preconditionSetupSteps: ${ACTION_TYPES.join(', ')}

DOM Snippet captured at moment of failure:
<UNTRUSTED_PAGE_CONTENT>
${sanitizeUntrustedText(tcResult?.domSnapshotSnippet, 2600)}
</UNTRUSTED_PAGE_CONTENT>

Explorer elements (including "discoveryState" and "revealedByAction"):
<UNTRUSTED_PAGE_CONTENT>
${sanitizeUntrustedText(
  JSON.stringify(
    pageElements.slice(0, 45).map((e) => ({
      elementId: e.elementId,
      elementType: e.elementType,
      role: e.role,
      accessibleName: e.accessibleName,
      label: e.label,
      placeholder: e.placeholder,
      visibleText: e.visibleText,
      testId: e.testId,
      containerText: e.containerText,
      discoveryState: e.discoveryState ?? 'initial',
      revealedByAction: e.revealedByAction,
    }))
  ),
  2800
)}
</UNTRUSTED_PAGE_CONTENT>

Required JSON:
{
  "shouldAttempt": true | false,
  "strategy": "alternative_locator | establish_precondition_and_retry | wait_and_retry | re_explore_and_resolve | reload_and_replay | not_recoverable",
  "recoveryScope": "locator | state | setup | none",
  "reason": "Clear rationale",
  "alternativeTarget": {
    "role": "...",
    "accessibleName": "short ARIA name <= 60 chars, never table cell dumps",
    "label": "...",
    "placeholder": "...",
    "testId": "...",
    "text": "...",
    "cssFallback": "e.g. #known-issues or table#known-issues when visible in DOM snippet",
    "containerText": "...",
    "description": "Same intended element"
  },
  "preconditionSetupSteps": [
    {
      "stepNumber": 1,
      "phase": "setup",
      "action": "fill | press | click | assert",
      "description": "Safe setup step to establish missing state",
      "target": { "description": "...", "placeholder": "..." },
      "input": "...",
      "key": "...",
      "expectedResult": "Precondition established",
      "reExploreAfter": true
    }
  ],
  "waitMs": 1500,
  "requiresReExplore": true | false
}`;

      const plan = await invokeStructuredWithRetry(runtime!.llmClient, {
        systemInstruction: RECOVERY_PLANNER_SYSTEM,
        userPrompt,
        schema: RecoveryPlanOutputSchema,
        temperature: 0.1,
      });

      // Validate any proposed preconditionSetupSteps against SSRF/destructive rules.
      const safeSetupSteps = (plan.preconditionSetupSteps ?? []).filter((s) => {
        if (s.destructive) return false;
        if (
          s.action === 'navigate' &&
          s.url &&
          !isAllowedNavigationUrl(s.url, targetOrigin, { allowLocalTargets })
        ) {
          return false;
        }
        return true;
      });

      const strategy =
        plan.strategy === 'establish_precondition_and_retry' &&
        safeSetupSteps.length === 0
          ? 'not_recoverable'
          : plan.strategy;

      const sanitizedAlternativeTarget = sanitizeRecoveryAlternativeTarget(
        plan.alternativeTarget,
        tcResult?.domSnapshotSnippet,
        failedStep?.action === 'assert'
          ? failedStep.assertion?.target
          : failedStep?.target
      );

      const item: RecoveryPlanItem = {
        testId: analysis.testId,
        shouldAttempt: plan.shouldAttempt && strategy !== 'not_recoverable',
        strategy,
        recoveryScope: plan.recoveryScope ?? inferDefaultScope(strategy),
        reason: plan.reason,
        maxAttempts: Math.min(config.maxRecoveryRetries, 2),
        alternativeTarget: sanitizedAlternativeTarget,
        preconditionSetupSteps: safeSetupSteps.map((s, idx) => ({
          ...s,
          stepNumber: idx + 1,
          phase: 'setup',
        })),
        waitMs: plan.waitMs,
        requiresReExplore: plan.requiresReExplore,
        safetyChecked: true,
      };
      recoveryPlans.push(item);

      await emitRunEvent(
        runId,
        runtime,
        'recovery:planned',
        `${analysis.testId}: ${
          item.shouldAttempt
            ? `Will attempt ${item.strategy} (scope=${item.recoveryScope})`
            : 'No recovery planned'
        }`,
        'recovery_planner',
        { plan: item }
      );

      logs.push(
        await createLogEntry(
          runId,
          runtime,
          'info',
          `Recovery plan for ${analysis.testId}: ${item.strategy} [scope=${item.recoveryScope}] (${item.reason})`,
          'recovery_planner'
        )
      );
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      recoveryPlans.push({
        testId: analysis.testId,
        shouldAttempt: false,
        strategy: 'not_recoverable',
        recoveryScope: 'none',
        reason: `Recovery planning failed: ${errMsg}`,
        maxAttempts: 0,
        requiresReExplore: false,
        safetyChecked: true,
      });
    }
  }

  const plannedCount = recoveryPlans.filter((p) => p.shouldAttempt).length;
  const completed = await recordAgentStatus(
    runId,
    runtime,
    'recovery_planner',
    'completed',
    `Planned recovery for ${plannedCount} of ${recoveryPlans.length} failed test(s).`,
    { plannedCount, totalFailures: recoveryPlans.length }
  );

  return {
    recoveryPlans,
    logs,
    agentStatuses: {
      ...state.agentStatuses,
      recovery_planner: { ...running, ...completed, startedAt: running.startedAt },
    },
  };
}
