import {
  executeTestPlan,
  type TestExecutionResult,
} from "../executor/executor.agent.js";

import type {
  TestPlan,
} from "../../schemas/test-plan.schema.js";

import type {
  FailureAnalysis,
} from "../../schemas/failure-analysis.schema.js";

import type {
  RecoveryPlan,
} from "../../schemas/recovery.schema.js";


export type RecoveryTestStatus =
  | "passed"
  | "failed"
  | "flaky";


export interface RecoveredTestResult {
  testCaseId: string;
  testCaseName: string;

  status: RecoveryTestStatus;

  attempts: number;

  initialResult: TestExecutionResult["results"][number];

  retryResult?: TestExecutionResult["results"][number];

  recoveryReason: string;
}


export interface RecoveryExecutionResult {
  totalTests: number;

  passed: number;
  failed: number;
  flaky: number;

  retried: number;
  skippedRetries: number;

  results: RecoveredTestResult[];
}


const RETRYABLE_FAILURE_TYPES = new Set([
  "timeout",
  "navigation",
  "environment",
]);


export async function executeRecovery(
  targetUrl: string,
  testPlan: TestPlan,
  execution: TestExecutionResult,
  analysis: FailureAnalysis,
  recoveryPlan: RecoveryPlan,
  executor = executeTestPlan
): Promise<RecoveryExecutionResult> {

  console.log("\nStarting TestForge Recovery Execution...\n");


  const recoveredResults: RecoveredTestResult[] = [];

  const failedTests = execution.results.filter(
    (result) => result.status === "failed"
  );


  // --------------------------------------------------
  // 1. Validate recovery decisions
  // --------------------------------------------------

  const failedTestIds = new Set(
    failedTests.map((test) => test.testCaseId)
  );

  const decisions = new Map(
    recoveryPlan.decisions.map((decision) => [
      decision.testCaseId,
      decision,
    ])
  );


  if (decisions.size !== recoveryPlan.decisions.length) {
    throw new Error(
      "Invalid recovery plan: duplicate test case decisions found."
    );
  }


  for (const decision of recoveryPlan.decisions) {
    if (!failedTestIds.has(decision.testCaseId)) {
      throw new Error(
        `Invalid recovery decision: unknown or non-failed test ${decision.testCaseId}.`
      );
    }
  }


  // --------------------------------------------------
  // 2. Validate failure diagnoses
  // --------------------------------------------------

  const diagnoses = new Map(
    analysis.diagnoses.map((diagnosis) => [
      diagnosis.testCaseId,
      diagnosis,
    ])
  );


  if (diagnoses.size !== analysis.diagnoses.length) {
    throw new Error(
      "Invalid failure analysis: duplicate diagnoses found."
    );
  }


  for (const diagnosis of analysis.diagnoses) {
    if (!failedTestIds.has(diagnosis.testCaseId)) {
      throw new Error(
        `Invalid failure diagnosis: unknown or non-failed test ${diagnosis.testCaseId}.`
      );
    }
  }


  // --------------------------------------------------
  // 3. Determine retry eligibility
  // --------------------------------------------------

  const eligibleTests: TestPlan["testCases"] = [];

  for (const failedTest of failedTests) {

    const decision = decisions.get(failedTest.testCaseId);

    const diagnosis = diagnoses.get(failedTest.testCaseId);

    const originalTestCase = testPlan.testCases.find(
      (testCase) => testCase.id === failedTest.testCaseId
    );


    if (!originalTestCase) {
      throw new Error(
        `Original test case not found: ${failedTest.testCaseId}`
      );
    }


    let reason = "Retry not recommended.";


    if (!decision) {
      reason = "No recovery decision was provided.";
    }

    else if (!diagnosis) {
      reason = "No failure diagnosis was provided.";
    }

    else if (!decision.shouldRetry) {
      reason = decision.reason;
    }

    else if (decision.maxAttempts !== 2) {
      reason = "Invalid retry limit. Maximum attempts must be 2.";
    }

    else if (
      !RETRYABLE_FAILURE_TYPES.has(diagnosis.failureType)
    ) {
      reason = `Failure type '${diagnosis.failureType}' is not eligible for retry.`;
    }

    else if (!diagnosis.retryRecommended) {
      reason = "Failure Analyzer did not recommend a retry.";
    }

    else {
      reason = "Eligible transient failure. One retry permitted.";

      eligibleTests.push(originalTestCase);
    }


    if (!eligibleTests.some(
      (testCase) => testCase.id === failedTest.testCaseId
    )) {
      recoveredResults.push({
        testCaseId: failedTest.testCaseId,
        testCaseName: failedTest.testCaseName,
        status: "failed",
        attempts: 1,
        initialResult: failedTest,
        recoveryReason: reason,
      });
    }
  }


  // --------------------------------------------------
  // 4. Execute eligible retries
  // --------------------------------------------------

  let retryExecution: TestExecutionResult | undefined;


  if (eligibleTests.length > 0) {

    console.log(
      `\nRetrying ${eligibleTests.length} eligible test(s)...`
    );


    const retryPlan: TestPlan = {
      summary: "Recovery execution: retrying eligible failed tests.",
      testCases: eligibleTests,
    };


    try {

      retryExecution = await executor(
        targetUrl,
        retryPlan
      );


      // Validate retry results before using them.
      const retryResultIds = retryExecution.results.map(
        (result) => result.testCaseId
      );

      const uniqueRetryIds = new Set(retryResultIds);


      if (uniqueRetryIds.size !== retryResultIds.length) {
        throw new Error(
          "Retry executor returned duplicate test results."
        );
      }


      const eligibleIds = new Set(
        eligibleTests.map((testCase) => testCase.id)
      );


      for (const retryResult of retryExecution.results) {
        if (!eligibleIds.has(retryResult.testCaseId)) {
          throw new Error(
            `Retry executor returned an unexpected test result: ${retryResult.testCaseId}`
          );
        }
      }


      // Match each retry result with its original failure.
      for (const eligibleTest of eligibleTests) {

        const originalResult = failedTests.find(
          (result) => result.testCaseId === eligibleTest.id
        );


        if (!originalResult) {
          throw new Error(
            `Original execution result not found: ${eligibleTest.id}`
          );
        }


        const retryResult = retryExecution.results.find(
          (result) => result.testCaseId === eligibleTest.id
        );


        // Missing retry result: treat as failed.
        if (!retryResult) {

          recoveredResults.push({
            testCaseId: eligibleTest.id,
            testCaseName: eligibleTest.name,
            status: "failed",
            attempts: 2,
            initialResult: originalResult,
            recoveryReason:
              "Retry executor did not return a result for this test.",
          });

          continue;
        }


        const recoveredStatus: RecoveryTestStatus =
          retryResult.status === "passed"
            ? "flaky"
            : "failed";


        const decision = decisions.get(eligibleTest.id);


        recoveredResults.push({
          testCaseId: eligibleTest.id,
          testCaseName: eligibleTest.name,
          status: recoveredStatus,
          attempts: 2,
          initialResult: originalResult,
          retryResult,
          recoveryReason:
            decision?.reason ?? "Retry executed.",
        });


        console.log(
          `${eligibleTest.id}: ${recoveredStatus.toUpperCase()} after retry.`
        );
      }

    } catch (error) {

      const errorMessage =
        error instanceof Error
          ? error.message
          : String(error);


      console.error(
        "Recovery execution encountered an error:",
        errorMessage
      );


      // If the retry process itself fails, preserve the
      // original failures instead of losing their results.
      for (const eligibleTest of eligibleTests) {

        const alreadyRecorded = recoveredResults.some(
          (result) => result.testCaseId === eligibleTest.id
        );

        if (alreadyRecorded) {
          continue;
        }


        const originalResult = failedTests.find(
          (result) => result.testCaseId === eligibleTest.id
        );


        if (!originalResult) {
          continue;
        }


        recoveredResults.push({
          testCaseId: eligibleTest.id,
          testCaseName: eligibleTest.name,
          status: "failed",
          attempts: 2,
          initialResult: originalResult,
          recoveryReason:
            `Retry execution error: ${errorMessage}`,
        });
      }
    }
  }


  // --------------------------------------------------
  // 5. Calculate final recovery statistics
  // --------------------------------------------------

  const passedInitially = execution.results.filter(
    (result) => result.status === "passed"
  );


  const passed = passedInitially.length;

  const flaky = recoveredResults.filter(
    (result) => result.status === "flaky"
  ).length;

  const failed = recoveredResults.filter(
    (result) => result.status === "failed"
  ).length;


  const result: RecoveryExecutionResult = {
    totalTests: execution.totalTests,

    passed,
    failed,
    flaky,

    retried: eligibleTests.length,

    skippedRetries: recoveredResults.filter(
      (test) => test.attempts === 1
    ).length,

    results: recoveredResults,
  };


  console.log("\n========== RECOVERY SUMMARY ==========");

  console.log("Total Tests:", result.totalTests);
  console.log("Passed:", result.passed);
  console.log("Failed:", result.failed);
  console.log("Flaky:", result.flaky);
  console.log("Retried:", result.retried);
  console.log("Skipped Retries:", result.skippedRetries);

  console.log("======================================\n");


  return result;
}