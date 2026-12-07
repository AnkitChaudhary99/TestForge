import dotenv from "dotenv";
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";

dotenv.config({
  path: "apps/backend/.env",
});

async function testLangGraph() {
  console.log("\n==================================");
  console.log("     TESTFORGE LANGGRAPH TEST");
  console.log("==================================");

  const { testForgeGraph } = await import(
    "./packages/agent/src/graph/testforge.graph.ts"
  );

  const targetUrl = "https://www.saucedemo.com/";

  console.log("\nStarting LangGraph workflow...\n");

  const result = await testForgeGraph.invoke({
    targetUrl,
  });

  console.log("\n==================================");
  console.log("          FINAL RESULTS");
  console.log("==================================\n");

  console.log("Status:", result.status);

  if (result.error) {
    console.log("Error:", result.error);
  }

  console.log("Website:", result.exploration?.title);
  console.log("Generated Test Cases:", result.testPlan?.testCases.length);

  if (result.execution) {
    console.log("\nExecution:");
    console.log("Total:", result.execution.totalTests);
    console.log("Passed:", result.execution.passed);
    console.log("Failed:", result.execution.failed);
  }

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

  assert.equal(
    savedJson.summary.totalTests,
    result.execution?.totalTests,
    "Report test count does not match execution."
  );

  console.log("Report generated:", true);
  console.log("JSON saved:", result.savedReport.jsonPath);
  console.log("HTML saved:", result.savedReport.htmlPath);
  console.log("Report ID:", result.report.reportId);
  console.log("Report test count:", result.report.summary.totalTests);

  console.log("\n==================================");

  assert.equal(
    result.status,
    "completed",
    "LangGraph workflow did not complete."
  );

  console.log("LANGGRAPH WORKFLOW COMPLETED");
  console.log("ALL CHECKS PASSED");

  console.log("==================================\n");
}

testLangGraph().catch((error) => {
  console.error("\nLangGraph test failed:");
  console.error(error);
  process.exitCode = 1;
});