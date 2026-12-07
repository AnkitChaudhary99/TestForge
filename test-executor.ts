import dotenv from "dotenv";

dotenv.config({
  path: "apps/backend/.env",
});

async function testExecutor() {
  const targetUrl = "https://www.saucedemo.com/";

  console.log("\n==================================");
  console.log("       TESTFORGE EXECUTION");
  console.log("==================================\n");

  // Import agents after loading environment variables.
  const { exploreWebsite } = await import(
    "./packages/agent/src/agents/explorer/explorer.agent.ts"
  );

  const { generateTestPlan } = await import(
    "./packages/agent/src/agents/planner/planner.agent.ts"
  );

  const { executeTestPlan } = await import(
    "./packages/agent/src/agents/executor/executor.agent.ts"
  );

  // STAGE 1: Website Exploration
  console.log("\n[STAGE 1] EXPLORER AGENT\n");

  const exploration = await exploreWebsite(targetUrl);

  if (!exploration.success) {
    throw new Error(
      `Exploration failed: ${exploration.error}`
    );
  }

  console.log(`Website discovered: ${exploration.title}`);

  // STAGE 2: Test Planning
  console.log("\n[STAGE 2] PLANNER AGENT\n");

  const testPlan = await generateTestPlan(exploration);

  console.log(
    `Generated ${testPlan.testCases.length} test cases.`
  );

  // STAGE 3: Test Execution
  console.log("\n[STAGE 3] EXECUTOR AGENT\n");

  const execution = await executeTestPlan(
    targetUrl,
    testPlan
  );

  // FINAL REPORT
  console.log("\n==================================");
  console.log("          TEST SUMMARY");
  console.log("==================================\n");

  console.log(`Website: ${execution.websiteUrl}`);
  console.log(`Total Tests: ${execution.totalTests}`);
  console.log(`Passed: ${execution.passed}`);
  console.log(`Failed: ${execution.failed}`);

  console.log("\nIndividual Results:\n");

  for (const result of execution.results) {
    console.log(
      `${result.status.toUpperCase()} | ${result.testCaseId} | ${result.testCaseName}`
    );

    if (result.error) {
      console.log(`Error: ${result.error}`);
    }

    if (result.screenshot) {
      console.log(`Screenshot: ${result.screenshot}`);
    }
  }

  console.log("\n==================================");

  console.log(
    execution.success
      ? "ALL TESTS PASSED"
      : "SOME TESTS FAILED"
  );

  console.log("==================================\n");
}

testExecutor().catch((error) => {
  console.error("\nTestForge execution failed:");
  console.error(error);
});