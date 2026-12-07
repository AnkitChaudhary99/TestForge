import { generateText } from "../../llm/gemini.js";

import {
  FailureAnalysisSchema,
  type FailureAnalysis,
} from "../../schemas/failure-analysis.schema.js";

import type {
  TestExecutionResult,
} from "../executor/executor.agent.js";

export async function analyzeFailures(
  execution: TestExecutionResult
): Promise<FailureAnalysis> {

  const failedTests = execution.results.filter(
    (result) => result.status === "failed"
  );

  if (failedTests.length === 0) {
    throw new Error(
      "Failure Analyzer received no failed test cases."
    );
  }

  const failureEvidence = failedTests.map((test) => ({
    testCaseId: test.testCaseId,
    testCaseName: test.testCaseName,
    error: test.error || null,

    failedSteps: test.steps
      .filter((step) => !step.passed)
      .map((step) => ({
        step: step.step,
        message: step.message,
      })),

    screenshotAvailable: Boolean(test.screenshot),
  }));

  const prompt = `
You are the TestForge Failure Analyzer Agent.

Analyze the following failed automated test cases.

WEBSITE:
${execution.websiteUrl}

FAILURE INFORMATION:
${JSON.stringify(failureEvidence, null, 2)}

YOUR RESPONSIBILITIES:

1. Identify the likely reason for each failure.
2. Classify the failure type.
3. Estimate its severity.
4. Explain the evidence supporting your diagnosis.
5. Suggest a practical debugging action.
6. Decide whether retrying the test may be useful.

FAILURE TYPES:

- assertion: An expected condition was not satisfied.
- navigation: The website could not be navigated successfully.
- timeout: An operation exceeded its allowed time.
- environment: A browser, network, or infrastructure issue.
- unknown: Insufficient information to classify the failure.

SEVERITY:

- low
- medium
- high
- critical

OVERALL ASSESSMENT:

- likely_application_defect
- test_script_or_selector_issue
- test_environment_or_infrastructure
- insufficient_evidence

IMPORTANT RULES:

- Treat your diagnosis as a hypothesis, not a confirmed root cause.
- Do not invent evidence that is not present in the failure information.
- Do not claim that an application bug is confirmed without sufficient evidence.
- Do not change the original test result.
- Do not generate executable code or browser actions.
- Include exactly one diagnosis for each failed test case.
- Use only the supplied test case IDs.

Return ONLY valid JSON.

REQUIRED STRUCTURE:

{
  "summary": "Overall explanation of the failures",
  "overallAssessment": "insufficient_evidence",
  "diagnoses": [
    {
      "testCaseId": "TC001",
      "failureType": "assertion",
      "severity": "medium",
      "likelyCause": "Explanation of the likely cause",
      "evidence": "Evidence from the failed test",
      "suggestedAction": "Recommended debugging action",
      "retryRecommended": false
    }
  ]
}
`;

  console.log("Failure Analyzer is investigating failed tests...");

  const response = await generateText(prompt);

  let parsedResponse: unknown;

  try {
    parsedResponse = JSON.parse(response);
  } catch {
    throw new Error(
      "Failure Analyzer returned invalid JSON."
    );
  }

  const validation = FailureAnalysisSchema.safeParse(
    parsedResponse
  );

  if (!validation.success) {
    throw new Error(
      `Invalid failure analysis: ${validation.error.message}`
    );
  }

  const analysis: FailureAnalysis = validation.data;

  // Ensure the model has not invented test case IDs.
  const failedTestIds = new Set(
    failedTests.map((test) => test.testCaseId)
  );

  if (analysis.diagnoses.length !== failedTests.length) {
    throw new Error(
      "Failure Analyzer returned an incorrect number of diagnoses."
    );
  }

  for (const diagnosis of analysis.diagnoses) {
    if (!failedTestIds.has(diagnosis.testCaseId)) {
      throw new Error(
        `Unknown test case ID in failure analysis: ${diagnosis.testCaseId}`
      );
    }
  }

  console.log(
    `Failure Analyzer completed ${analysis.diagnoses.length} diagnoses.`
  );

  return analysis;
}