import dotenv from "dotenv";
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";

dotenv.config({
  path: "apps/backend/.env",
});

async function testFailureWorkflow() {
  console.log("\n==================================");
  console.log("  TESTFORGE FAILURE WORKFLOW TEST");
  console.log("==================================\n");

  const { testForgeGraph } = await import(
    "./packages/agent/src/graph/testforge.graph.ts"
  );

  const result = await testForgeGraph.invoke({
    targetUrl: "https://www.saucedemo.com/",

    // Deliberately incorrect test plan
    testPlan: {
      summary: "Testing the failure detection and recovery workflow.",

      testCases: [
        {
          id: "TC001",
          name: "Verify Incorrect Page Title",
          description: "Deliberately test an incorrect page title.",
          priority: "high",

          steps: [
            {
              type: "assert_title",
              expected: "Incorrect Expected Title",
            },
          ],
        },
      ],
    },
  });

  console.log("\n==================================");
  console.log("          FINAL RESULTS");
  console.log("==================================");

  console.log("Status:", result.status);
  console.log("Website:", result.exploration?.title);

  console.log("\nExecution:");
  console.log("Total:", result.execution?.totalTests);
  console.log("Passed:", result.execution?.passed);
  console.log("Failed:", result.execution?.failed);

  console.log("\nFailure Analysis:");
  console.log(JSON.stringify(result.failureAnalysis, null, 2));

  console.log("\nRecovery Plan:");
  console.log(JSON.stringify(result.recoveryPlan, null, 2));

  console.log("\nRecovery Execution:");
  console.log(JSON.stringify(result.recoveryExecution, null, 2));

  // Verify failure detection
  assert.ok(result.execution, "Execution result is missing.");
  assert.equal(result.execution.totalTests, 1);
  assert.equal(result.execution.failed, 1);

  // Verify Reporter Node
  console.log("\n==================================");
  console.log("       REPORT VERIFICATION");
  console.log("==================================\n");

  assert.ok(result.report, "Report was not generated.");
  assert.ok(result.savedReport, "Report was not saved.");

  await access(result.savedReport.jsonPath);
  await access(result.savedReport.htmlPath);

  const savedJson = JSON.parse(
    await readFile(result.savedReport.jsonPath, "utf-8")
  );

  assert.equal(
    savedJson.reportId,
    result.report.reportId,
    "Saved JSON report ID does not match."
  );

  assert.equal(savedJson.summary.totalTests, 1);
  assert.equal(savedJson.summary.failed, 1);

  const failedTest = savedJson.testCases.find(
    (testCase: { testCaseId: string }) =>
      testCase.testCaseId === "TC001"
  );

  assert.ok(failedTest, "Deliberately incorrect test is missing from report.");
  assert.equal(failedTest.status, "failed");

  console.log("Report generated:", true);
  console.log("JSON saved:", result.savedReport.jsonPath);
  console.log("HTML saved:", result.savedReport.htmlPath);
  console.log("Failed test correctly recorded:", true);
  console.log("Report ID:", result.report.reportId);

  console.log("\n==================================");
  console.log("     FAILURE WORKFLOW FINISHED");
  console.log("       ALL CHECKS PASSED");
  console.log("==================================\n");
}

testFailureWorkflow().catch((error) => {
  console.error("\nFailure workflow test failed:");
  console.error(error);
  process.exitCode = 1;
});