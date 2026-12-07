import dotenv from "dotenv";

dotenv.config({
  path: "apps/backend/.env",
});

async function main() {
  const {
    executeRecovery,
  } = await import(
    "./packages/agent/src/agents/recovery/recovery-executor.agent.js"
  );

  type RecoveryModule =
    typeof import(
      "./packages/agent/src/agents/recovery/recovery-executor.agent.js"
    );

  type RecoveryArgs = Parameters<
    RecoveryModule["executeRecovery"]
  >;

  const testCase = {
    id: "TC001",
    name: "Verify Page Title",
    description: "Check the website title.",
    priority: "high",
    steps: [
      {
        type: "assert_title",
        expected: "Swag Labs",
      },
    ],
  } as RecoveryArgs[1]["testCases"][number];


  const testPlan = {
    summary: "Test plan",
    testCases: [testCase],
  } as RecoveryArgs[1];


  const initialExecution = {
    success: false,
    websiteUrl: "https://www.saucedemo.com/",
    totalTests: 1,
    passed: 0,
    failed: 1,
    results: [
      {
        testCaseId: "TC001",
        testCaseName: "Verify Page Title",
        status: "failed",
        steps: [
          {
            step: {
              type: "assert_title",
              expected: "Swag Labs",
            },
            passed: false,
            message: "Navigation timeout: simulated failure.",
          },
        ],
      },
    ],
  } as RecoveryArgs[2];


  const validAnalysis = {
    diagnoses: [
      {
        testCaseId: "TC001",
        failureType: "timeout",
        severity: "medium",
        likelyCause: "Temporary navigation timeout.",
        evidence: "Navigation timed out.",
        suggestedAction: "Retry the test.",
        retryRecommended: true,
      },
    ],
    overallAssessment: "test_environment_or_infrastructure",
  } as RecoveryArgs[3];


  const validRecoveryPlan = {
    summary: "Retry the temporary failure.",
    decisions: [
      {
        testCaseId: "TC001",
        shouldRetry: true,
        reason: "A temporary timeout may be transient.",
        maxAttempts: 2,
      },
    ],
  } as RecoveryArgs[4];


  const targetUrl = "https://www.saucedemo.com/";


  // Mock executor: should never be called in validation tests.
  const unusedExecutor = async () => {
    throw new Error("Executor should not have been called.");
  };


  // ------------------------------------------------
  // TEST 1: Duplicate recovery decisions
  // ------------------------------------------------

  console.log("\nTEST 1: Duplicate recovery decisions");

  const duplicateDecisions = {
    ...validRecoveryPlan,
    decisions: [
      ...validRecoveryPlan.decisions,
      ...validRecoveryPlan.decisions,
    ],
  } as RecoveryArgs[4];


  try {
    await executeRecovery(
      targetUrl,
      testPlan,
      initialExecution,
      validAnalysis,
      duplicateDecisions,
      unusedExecutor
    );

    throw new Error("Expected duplicate decisions to be rejected.");

  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes("duplicate test case decisions")
    ) {
      console.log("PASS: Duplicate decisions rejected.");
    } else {
      throw error;
    }
  }


  // ------------------------------------------------
  // TEST 2: Unknown recovery decision
  // ------------------------------------------------

  console.log("\nTEST 2: Unknown recovery decision");

  const unknownDecision = {
    ...validRecoveryPlan,
    decisions: [
      {
        ...validRecoveryPlan.decisions[0],
        testCaseId: "UNKNOWN_TEST",
      },
    ],
  } as RecoveryArgs[4];


  try {
    await executeRecovery(
      targetUrl,
      testPlan,
      initialExecution,
      validAnalysis,
      unknownDecision,
      unusedExecutor
    );

    throw new Error("Expected unknown decision to be rejected.");

  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes("unknown or non-failed test")
    ) {
      console.log("PASS: Unknown test ID rejected.");
    } else {
      throw error;
    }
  }


  // ------------------------------------------------
  // TEST 3: Duplicate failure diagnoses
  // ------------------------------------------------

  console.log("\nTEST 3: Duplicate failure diagnoses");

  const duplicateDiagnoses = {
    ...validAnalysis,
    diagnoses: [
      ...validAnalysis.diagnoses,
      ...validAnalysis.diagnoses,
    ],
  } as RecoveryArgs[3];


  try {
    await executeRecovery(
      targetUrl,
      testPlan,
      initialExecution,
      duplicateDiagnoses,
      validRecoveryPlan,
      unusedExecutor
    );

    throw new Error("Expected duplicate diagnoses to be rejected.");

  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes("duplicate diagnoses")
    ) {
      console.log("PASS: Duplicate diagnoses rejected.");
    } else {
      throw error;
    }
  }


  // ------------------------------------------------
  // TEST 4: Retry executor throws an error
  // ------------------------------------------------

  console.log("\nTEST 4: Retry executor throws an error");


  const failingExecutor = async () => {
    throw new Error("Simulated browser launch failure.");
  };


  const result = await executeRecovery(
    targetUrl,
    testPlan,
    initialExecution,
    validAnalysis,
    validRecoveryPlan,
    failingExecutor
  );


  if (
    result.totalTests === 1 &&
    result.passed === 0 &&
    result.failed === 1 &&
    result.flaky === 0 &&
    result.retried === 1 &&
    result.results[0]?.attempts === 2 &&
    result.results[0]?.status === "failed" &&
    result.results[0]?.recoveryReason.includes(
      "Simulated browser launch failure."
    )
  ) {
    console.log("PASS: Retry error handled without losing original failure.");
  } else {
    throw new Error(
      "Retry executor error handling produced an unexpected result."
    );
  }


  console.log("\n======================================");
  console.log("ALL RECOVERY VALIDATION TESTS PASSED");
  console.log("======================================\n");
}


main().catch((error) => {
  console.error("\nVALIDATION TEST FAILED:");
  console.error(error);
  process.exitCode = 1;
});