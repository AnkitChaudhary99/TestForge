import { saveTestReport } from "./packages/agent/src/agents/reporter/report-storage.js";
import { generateTestReport } from "./packages/agent/src/agents/reporter/reporter.agent.js";


async function main() {

  console.log("\n==================================");
  console.log("  TESTFORGE REPORTER AGENT TEST");
  console.log("==================================\n");


  const input = {

    targetUrl: "https://www.saucedemo.com/",

    websiteTitle: "Swag Labs",


    testPlan: {

      summary: "Reporter testing",

      testCases: [

        {
          id: "TC001",
          name: "Verify Page Title",
          description: "Verify website title.",
          priority: "high",
          steps: [
            {
              type: "assert_title",
              expected: "Swag Labs",
            },
          ],
        },

        {
          id: "TC002",
          name: "Verify Username Input",
          description: "Verify username input exists.",
          priority: "high",
          steps: [
            {
              type: "assert_input_exists",
              name: "user-name",
            },
          ],
        },

        {
          id: "TC003",
          name: "Verify Login Button",
          description: "Verify login button exists.",
          priority: "medium",
          steps: [
            {
              type: "assert_button_exists",
              text: "Wrong Button",
            },
          ],
        },

      ],

    },


    execution: {

      success: false,

      websiteUrl: "https://www.saucedemo.com/",

      totalTests: 3,

      passed: 1,

      failed: 2,

      results: [

        {
          testCaseId: "TC001",
          testCaseName: "Verify Page Title",
          status: "passed",
          steps: [
            {
              step: {
                type: "assert_title",
                expected: "Swag Labs",
              },
              passed: true,
              message: 'Page title contains "Swag Labs".',
            },
          ],
        },

        {
          testCaseId: "TC002",
          testCaseName: "Verify Username Input",
          status: "failed",
          steps: [
            {
              step: {
                type: "assert_input_exists",
                name: "user-name",
              },
              passed: false,
              message: "Simulated temporary timeout.",
            },
          ],
        },

        {
          testCaseId: "TC003",
          testCaseName: "Verify Login Button",
          status: "failed",
          steps: [
            {
              step: {
                type: "assert_button_exists",
                text: "Wrong Button",
              },
              passed: false,
              message: "Button not found.",
            },
          ],
        },

      ],

    },


    failureAnalysis: {

      overallAssessment: "test_script_or_selector_issue",

      diagnoses: [

        {
          testCaseId: "TC002",
          failureType: "timeout",
          severity: "medium",
          likelyCause: "Temporary timeout.",
          evidence: "Navigation timeout.",
          suggestedAction: "Retry the test.",
          retryRecommended: true,
        },

        {
          testCaseId: "TC003",
          failureType: "assertion",
          severity: "low",
          likelyCause: "Incorrect button selector.",
          evidence: "Button not found.",
          suggestedAction: "Check the selector.",
          retryRecommended: false,
        },

      ],

    },


    recoveryPlan: {

      summary: "Recovery decisions",

      decisions: [

        {
          testCaseId: "TC002",
          shouldRetry: true,
          reason: "Temporary timeout may be transient.",
          maxAttempts: 2,
        },

        {
          testCaseId: "TC003",
          shouldRetry: false,
          reason: "Assertion failure should not be retried.",
          maxAttempts: 1,
        },

      ],

    },


    recoveryExecution: {

      totalTests: 3,

      passed: 1,

      failed: 1,

      flaky: 1,

      retried: 1,

      skippedRetries: 1,

      results: [

        {
          testCaseId: "TC002",
          testCaseName: "Verify Username Input",
          status: "flaky",
          attempts: 2,
          recoveryReason: "Temporary timeout recovered.",

          initialResult: {
            testCaseId: "TC002",
            testCaseName: "Verify Username Input",
            status: "failed",
            steps: [
                {
                step: {
                    type: "assert_input_exists",
                    name: "user-name",
                },
                passed: false,
                message: "Simulated temporary timeout.",
                },
            ],
            },

          retryResult: {
          testCaseId: "TC002",
          testCaseName: "Verify Username Input",
          status: "passed",
          steps: [
               {
              step: {
                  type: "assert_input_exists",
                  name: "user-name",
              },
              passed: true,
              message: 'Input "user-name" exists.',
              },
          ],
          },

        },

        {
          testCaseId: "TC003",
          testCaseName: "Verify Login Button",
          status: "failed",
          attempts: 1,
          recoveryReason: "Assertion failure should not be retried.",

          initialResult: {
          testCaseId: "TC003",
          testCaseName: "Verify Login Button",
          status: "failed",
          steps: [
              {
              step: {
                  type: "assert_button_exists",
                  text: "Wrong Button",
              },
              passed: false,
              message: "Button not found.",
              },
          ],
          },

        },

      ],

    },

  };


  const report = generateTestReport(
    input as Parameters<typeof generateTestReport>[0]
  );


  console.log("\n========== GENERATED REPORT ==========\n");

  console.log(
    JSON.stringify(report, null, 2)
  );


  // ---------------------------------------
  // Verify report statistics
  // ---------------------------------------

  const summary = report.summary;


  if (
    summary.totalTests === 3 &&
    summary.passed === 1 &&
    summary.failed === 1 &&
    summary.flaky === 1 &&
    summary.retried === 1 &&
    summary.skippedRetries === 1 &&
    summary.successRate === 33.33
  ) {

    console.log("\nSUCCESS: Reporter statistics verified!");

  } else {

    throw new Error(
      "Reporter generated incorrect statistics."
    );

  }


  // ---------------------------------------
  // Verify individual test statuses
  // ---------------------------------------

  const passedTest = report.testCases.find(
    (test) => test.testCaseId === "TC001"
  );

  const flakyTest = report.testCases.find(
    (test) => test.testCaseId === "TC002"
  );

  const failedTest = report.testCases.find(
    (test) => test.testCaseId === "TC003"
  );


  if (
    passedTest?.status === "passed" &&
    passedTest.attempts.length === 1 &&
    passedTest.attempts[0].status === "passed" &&

    flakyTest?.status === "flaky" &&
    flakyTest.attempts.length === 2 &&
    flakyTest.attempts[0].attemptNumber === 1 &&
    flakyTest.attempts[0].status === "failed" &&
    flakyTest.attempts[1].attemptNumber === 2 &&
    flakyTest.attempts[1].status === "passed" &&

    failedTest?.status === "failed" &&
    failedTest.attempts.length === 1 &&
    failedTest.attempts[0].status === "failed"
  ) {

    console.log("SUCCESS: Individual test statuses verified!");
    console.log("SUCCESS: Attempt history verified!");

  } else {

    throw new Error(
      "Individual test statuses or attempt history are incorrect."
    );

  }


  // ---------------------------------------
  // Verify pass rates
  // ---------------------------------------

  if (
    report.summary.firstAttemptPassRate === 33.33 &&
    report.summary.eventualPassRate === 66.67
  ) {

    console.log("SUCCESS: Pass rates verified!");

  } else {

    throw new Error(
      "First-attempt or eventual pass rate is incorrect."
    );

  }

  const savedReport = await saveTestReport(report);

  console.log("\nSaved Report Files:");

  console.log("JSON:", savedReport.jsonPath);

  console.log("HTML:", savedReport.htmlPath);

  console.log("\n======================================");
  console.log("ALL REPORTER TESTS PASSED");
  console.log("======================================\n");

}


main().catch((error) => {

  console.error("\nREPORTER TEST FAILED:");

  console.error(error);

  process.exitCode = 1;

});