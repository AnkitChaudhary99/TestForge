import dotenv from "dotenv";

dotenv.config({
  path: "apps/backend/.env",
});

async function testAnalyzer() {

  console.log("\nStarting Failure Analyzer Test...\n");

  const { analyzeFailures } = await import(
    "./packages/agent/src/agents/analyzer/analyzer.agent.ts"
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

  const analysis = await analyzeFailures(
    mockExecution
  );

  console.log("\nFailure Analysis:\n");

  console.log(
    JSON.stringify(analysis, null, 2)
  );

  console.log("\nFailure Analyzer Test Successful!");
}

testAnalyzer().catch((error) => {
  console.error("\nAnalyzer Test Failed:");
  console.error(error);
});