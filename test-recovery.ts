import dotenv from "dotenv";

dotenv.config({
  path: "apps/backend/.env",
});

async function testRecovery() {

  console.log("\nStarting Recovery Agent Test...\n");

  const { createRecoveryPlan } = await import(
    "./packages/agent/src/agents/recovery/recovery.agent.ts"
  );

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
              expected: "Incorrect Expected Title",
            },
            passed: false,
            message:
              'Expected title to contain "Incorrect Expected Title", but received "Swag Labs".',
          },
        ],
      },
    ],
  };

  const mockAnalysis = {
    summary: "One assertion failure.",
    overallAssessment: "test_script_or_selector_issue" as const,

    diagnoses: [
      {
        testCaseId: "TC001",
        failureType: "assertion" as const,
        severity: "medium" as const,
        likelyCause: "Incorrect expected title.",
        evidence: "Actual title was Swag Labs.",
        suggestedAction: "Correct the expected title.",
        retryRecommended: false,
      },
    ],
  };

  const recoveryPlan = await createRecoveryPlan(
    mockExecution,
    mockAnalysis
  );

  console.log("\nRecovery Plan:\n");

  console.log(
    JSON.stringify(recoveryPlan, null, 2)
  );

  console.log("\nRecovery Agent Test Successful!");
}

testRecovery().catch((error) => {
  console.error("\nRecovery Test Failed:");
  console.error(error);
});