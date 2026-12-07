import { randomUUID } from "node:crypto";

import {
  TestReportSchema,
  type TestReport,
  type ReportAttempt,
} from "../../schemas/report.schema.js";

import type {
  TestPlan,
} from "../../schemas/test-plan.schema.js";

import type {
  FailureAnalysis,
} from "../../schemas/failure-analysis.schema.js";

import type {
  RecoveryPlan,
} from "../../schemas/recovery.schema.js";

import type {
  TestExecutionResult,
  TestCaseExecutionResult,
} from "../executor/executor.agent.js";

import type {
  RecoveryExecutionResult,
  RecoveredTestResult,
} from "../recovery/recovery-executor.agent.js";


export interface GenerateReportInput {

  targetUrl: string;

  websiteTitle: string;

  testPlan: TestPlan;

  execution: TestExecutionResult;

  failureAnalysis?: FailureAnalysis;

  recoveryPlan?: RecoveryPlan;

  recoveryExecution?: RecoveryExecutionResult;

}


function convertExecutionToAttempt(
  result: TestCaseExecutionResult,
  attemptNumber: number
): ReportAttempt {

  return {

    attemptNumber,

    status: result.status,

    steps: result.steps.map((stepResult) => ({

      description: JSON.stringify(stepResult.step),

      passed: stepResult.passed,

      message: stepResult.message,

    })),

    ...(result.screenshot
      ? { screenshot: result.screenshot }
      : {}),

    ...(result.error
      ? { error: result.error }
      : {}),

  };
}


function convertRecoveryToAttempts(
  recoveredResult: RecoveredTestResult
): ReportAttempt[] {

  const attempts: ReportAttempt[] = [

    convertExecutionToAttempt(
      recoveredResult.initialResult,
      1
    ),

  ];


  if (recoveredResult.retryResult) {

    attempts.push(
      convertExecutionToAttempt(
        recoveredResult.retryResult,
        2
      )
    );

  }


  return attempts;
}


export function generateTestReport(
  input: GenerateReportInput
): TestReport {

  console.log("\nStarting TestForge Reporter Agent...\n");


  const {
    targetUrl,
    websiteTitle,
    testPlan,
    execution,
    failureAnalysis,
    recoveryPlan,
    recoveryExecution,
  } = input;


  // --------------------------------------------------
  // 1. Map execution results
  // --------------------------------------------------

  const initialResults = new Map(
    execution.results.map((result) => [
      result.testCaseId,
      result,
    ])
  );


  const recoveryResults = new Map(
    recoveryExecution?.results.map((result) => [
      result.testCaseId,
      result,
    ]) ?? []
  );


  // --------------------------------------------------
  // 2. Generate individual test reports
  // --------------------------------------------------

  const testCases = testPlan.testCases.map((testCase) => {

    const initialResult = initialResults.get(testCase.id);

    const recoveredResult = recoveryResults.get(testCase.id);


    if (!initialResult) {

      throw new Error(
        `Execution result missing for test: ${testCase.id}`
      );

    }


    let attempts: ReportAttempt[];

    let status: "passed" | "failed" | "flaky";

    let recoveryReason: string | undefined;


    if (recoveredResult) {

      attempts = convertRecoveryToAttempts(
        recoveredResult
      );

      status = recoveredResult.status;

      recoveryReason = recoveredResult.recoveryReason;

    } else {

      attempts = [
        convertExecutionToAttempt(
          initialResult,
          1
        ),
      ];

      status =
        initialResult.status === "passed"
          ? "passed"
          : "failed";

    }


    const lastAttempt = attempts[attempts.length - 1];


    const failureMessage =
      status === "failed"
        ? lastAttempt.steps.find(
            (step) => !step.passed
          )?.message ?? lastAttempt.error
        : undefined;


    return {

      testCaseId: testCase.id,

      testCaseName: testCase.name,

      description: testCase.description,

      priority: testCase.priority,

      status,

      attempts,

      ...(failureMessage
        ? { failureMessage }
        : {}),

      ...(recoveryReason
        ? { recoveryReason }
        : {}),

    };

  });


  // --------------------------------------------------
  // 3. Calculate execution statistics
  // --------------------------------------------------

  const totalTests = testCases.length;


  const passed = testCases.filter(
    (test) => test.status === "passed"
  ).length;


  const failed = testCases.filter(
    (test) => test.status === "failed"
  ).length;


  const flaky = testCases.filter(
    (test) => test.status === "flaky"
  ).length;


  const firstAttemptPassed = testCases.filter(
    (test) => test.attempts[0].status === "passed"
  ).length;


  const eventualPassed = passed + flaky;


  const firstAttemptPassRate =
    totalTests === 0
      ? 0
      : Number(
          ((firstAttemptPassed / totalTests) * 100).toFixed(2)
        );


  const eventualPassRate =
    totalTests === 0
      ? 0
      : Number(
          ((eventualPassed / totalTests) * 100).toFixed(2)
        );


  const retried = recoveryExecution?.retried ?? 0;

  const skippedRetries =
    recoveryExecution?.skippedRetries ?? 0;


  // --------------------------------------------------
  // 4. Build final report
  // --------------------------------------------------

  const report = {

    reportId: randomUUID(),

    generatedAt: new Date().toISOString(),


    website: {

      url: targetUrl,

      title: websiteTitle,

    },


    summary: {

      totalTests,

      passed,

      failed,

      flaky,

      retried,

      skippedRetries,

      // Legacy field retained.
      successRate: firstAttemptPassRate,

      firstAttemptPassRate,

      eventualPassRate,

    },


    testCases,


    ...(failureAnalysis
      ? {

          failureAnalysis: {

            overallAssessment:
              failureAnalysis.overallAssessment,

            diagnoses:
              failureAnalysis.diagnoses.map(
                (diagnosis) => ({

                  testCaseId: diagnosis.testCaseId,

                  failureType: diagnosis.failureType,

                  severity: diagnosis.severity,

                  likelyCause: diagnosis.likelyCause,

                  evidence: diagnosis.evidence,

                  suggestedAction:
                    diagnosis.suggestedAction,

                  retryRecommended:
                    diagnosis.retryRecommended,

                })
              ),

          },

        }
      : {}),


    ...(recoveryPlan
      ? {

          recovery: {

            summary: recoveryPlan.summary,

            decisions: recoveryPlan.decisions.map(
              (decision) => ({

                testCaseId: decision.testCaseId,

                shouldRetry: decision.shouldRetry,

                reason: decision.reason,

                maxAttempts: decision.maxAttempts,

              })
            ),

          },

        }
      : {}),

  };


  // --------------------------------------------------
  // 5. Validate report
  // --------------------------------------------------

  const validatedReport = TestReportSchema.parse(report);


  console.log("\nTestForge report generated successfully.");

  console.log("Report ID:", validatedReport.reportId);

  console.log("Total Tests:", validatedReport.summary.totalTests);

  console.log("Passed:", validatedReport.summary.passed);

  console.log("Failed:", validatedReport.summary.failed);

  console.log("Flaky:", validatedReport.summary.flaky);

  console.log(
    "First Attempt Pass Rate:",
    `${validatedReport.summary.firstAttemptPassRate}%`
  );

  console.log(
    "Eventual Pass Rate:",
    `${validatedReport.summary.eventualPassRate}%`
  );


  return validatedReport;
}