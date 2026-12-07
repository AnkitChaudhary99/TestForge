import { z } from "zod";


export const ReportTestStatusSchema = z.enum([
  "passed",
  "failed",
  "flaky",
]);


export const ReportAttemptSchema = z.object({
  attemptNumber: z.number().int().min(1),

  status: z.enum(["passed", "failed"]),

  steps: z.array(
    z.object({
      description: z.string(),
      passed: z.boolean(),
      message: z.string(),
    })
  ),

  screenshot: z.string().optional(),

  error: z.string().optional(),
});


export const ReportTestCaseSchema = z.object({
  testCaseId: z.string(),

  testCaseName: z.string(),

  description: z.string(),

  priority: z.string(),

  status: ReportTestStatusSchema,

  attempts: z.array(ReportAttemptSchema).min(1),

  failureMessage: z.string().optional(),

  recoveryReason: z.string().optional(),
});


export const ReportDiagnosisSchema = z.object({
  testCaseId: z.string(),

  failureType: z.string(),

  severity: z.string(),

  likelyCause: z.string(),

  evidence: z.string(),

  suggestedAction: z.string(),

  retryRecommended: z.boolean(),
});


export const TestReportSchema = z.object({

  reportId: z.string(),

  generatedAt: z.string(),

  website: z.object({
    url: z.string(),
    title: z.string(),
  }),

  summary: z.object({

    totalTests: z.number().int().min(0),

    passed: z.number().int().min(0),

    failed: z.number().int().min(0),

    flaky: z.number().int().min(0),

    retried: z.number().int().min(0),

    skippedRetries: z.number().int().min(0),

    // Retained as a compatibility field:
    // passed on the first attempt / total tests.
    successRate: z.number().min(0).max(100),

    firstAttemptPassRate: z.number().min(0).max(100),

    eventualPassRate: z.number().min(0).max(100),

  }),

  testCases: z.array(ReportTestCaseSchema),

  failureAnalysis: z.object({

    overallAssessment: z.string(),

    diagnoses: z.array(ReportDiagnosisSchema),

  }).optional(),

  recovery: z.object({

    summary: z.string(),

    decisions: z.array(
      z.object({

        testCaseId: z.string(),

        shouldRetry: z.boolean(),

        reason: z.string(),

        maxAttempts: z.number().int(),

      })
    ),

  }).optional(),

});


export type ReportAttempt = z.infer<
  typeof ReportAttemptSchema
>;


export type ReportTestCase = z.infer<
  typeof ReportTestCaseSchema
>;


export type TestReport = z.infer<
  typeof TestReportSchema
>;