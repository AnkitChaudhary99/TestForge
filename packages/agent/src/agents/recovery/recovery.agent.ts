import { generateText } from "../../llm/gemini.js";

import {
  RecoveryPlanSchema,
  type RecoveryPlan,
} from "../../schemas/recovery.schema.js";

import type {
  TestExecutionResult,
} from "../executor/executor.agent.js";

import type {
  FailureAnalysis,
} from "../../schemas/failure-analysis.schema.js";

export async function createRecoveryPlan(
  execution: TestExecutionResult,
  analysis: FailureAnalysis
): Promise<RecoveryPlan> {

  const failedTests = execution.results.filter(
    (result) => result.status === "failed"
  );

  if (failedTests.length === 0) {
    throw new Error("No failed tests available for recovery.");
  }

  const prompt = `
You are the TestForge Recovery Agent.

Decide whether failed test cases should be retried.

FAILED TESTS:
${JSON.stringify(failedTests, null, 2)}

FAILURE ANALYSIS:
${JSON.stringify(analysis, null, 2)}

RULES:

1. Retry only failures that may be transient.
2. Network timeouts and temporary infrastructure errors may be retried.
3. Incorrect assertions and missing application elements should not be retried.
4. Never retry destructive or state-changing operations.
5. Maximum attempts must be 2, including the initial attempt.
6. If retry is not recommended, maxAttempts must be 1.
7. Return exactly one decision for every failed test case.
8. Do not invent test case IDs.

Return ONLY valid JSON.

REQUIRED FORMAT:

{
  "summary": "Recovery plan explanation",
  "decisions": [
    {
      "testCaseId": "TC001",
      "shouldRetry": false,
      "reason": "The expected title is incorrect.",
      "maxAttempts": 1
    }
  ]
}
`;

  console.log("Recovery Agent is evaluating failed tests...");

  const response = await generateText(prompt);

  let parsed: unknown;

  try {
    parsed = JSON.parse(response);
  } catch {
    throw new Error("Recovery Agent returned invalid JSON.");
  }

  const validation = RecoveryPlanSchema.safeParse(parsed);

  if (!validation.success) {
    throw new Error(
      `Invalid recovery plan: ${validation.error.message}`
    );
  }

  const plan = validation.data;

  const failedIds = new Set(
    failedTests.map((test) => test.testCaseId)
  );

  if (plan.decisions.length !== failedTests.length) {
    throw new Error("Incorrect number of recovery decisions.");
  }

  for (const decision of plan.decisions) {
    if (!failedIds.has(decision.testCaseId)) {
      throw new Error(
        `Unknown test case ID: ${decision.testCaseId}`
      );
    }

    if (!decision.shouldRetry && decision.maxAttempts !== 1) {
      throw new Error(
        "A test that should not be retried must have maxAttempts = 1."
      );
    }

    if (decision.shouldRetry && decision.maxAttempts !== 2) {
      throw new Error(
        "A retry decision must have maxAttempts = 2."
      );
    }
  }

  console.log(
    `Recovery Agent generated ${plan.decisions.length} decisions.`
  );

  return plan;
}