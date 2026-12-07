import dotenv from "dotenv";

dotenv.config({
  path: "apps/backend/.env",
});

async function testRecoveryExecution() {
  console.log("\n==================================");
  console.log("  TESTFORGE RETRY EXECUTION TEST");
  console.log("==================================\n");

  const { executeRecovery } = await import(
    "./packages/agent/src/agents/recovery/recovery-executor.agent.ts"
  );

  // A valid test that should pass when executed.
  const testPlan = {
    summary: "Test retry execution.",

    testCases: [
      {
        id: "TC001",
        name: "Verify Page Title",
        description: "Verify the SauceDemo page title.",
        priority: "high" as const,

        steps: [
          {
            type: "assert_title" as const,
            expected: "Swag Labs",
          },
        ],
      },
    ],
  };

  // Simulate an initial transient timeout failure.
  const mockExecution = {
    success: false,
    websiteUrl: "https://www.saucedemo.com/",
    totalTests: 1,
    passed: 0,
    failed: 1,

    results: [
      {
        testCaseId: "TC001",
        testCaseName: "Verify Page Title",
        status: "failed" as const,

        steps: [
          {
            step: {
              type: "assert_title" as const,
              expected: "Swag Labs",
            },

            passed: false,

            message: "Navigation timeout: simulated temporary failure.",
          },
        ],
      },
    ],
  };

  // Simulated Failure Analyzer diagnosis.
  const mockAnalysis = {
    summary: "A temporary navigation timeout occurred.",

    overallAssessment:
      "test_environment_or_infrastructure" as const,

    diagnoses: [
      {
        testCaseId: "TC001",
        failureType: "timeout" as const,
        severity: "medium" as const,
        likelyCause: "Temporary navigation timeout.",
        evidence: "Simulated navigation timeout.",
        suggestedAction: "Retry the test.",
        retryRecommended: true,
      },
    ],
  };

  // Simulated Recovery Agent decision.
  const mockRecoveryPlan = {
    summary: "Retry the transient failure once.",

    decisions: [
      {
        testCaseId: "TC001",
        shouldRetry: true,
        reason: "A temporary timeout may be transient.",
        maxAttempts: 2,
      },
    ],
  };

  console.log("Initial execution: FAILED");
  console.log("Failure type: timeout");

  console.log("\nPassing recovery decision to controller...");

  const result = await executeRecovery(
    "https://www.saucedemo.com/",
    testPlan,
    mockExecution,
    mockAnalysis,
    mockRecoveryPlan
  );

  console.log("\nFinal Recovery Results:\n");

  console.log(JSON.stringify(result, null, 2));

  if (
    result.retried === 1 &&
    result.passed === 0 &&
    result.flaky === 1 &&
    result.failed === 0
  ) {
    console.log("\nSUCCESS: Retry execution verified!");
  } else {
    console.log("\nTEST FAILED: Unexpected recovery result.");
  }
}

testRecoveryExecution().catch((error) => {
  console.error("\nRecovery execution test failed:");
  console.error(error);
});