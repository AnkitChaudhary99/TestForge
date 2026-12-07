import { z } from "zod";

export const FailureDiagnosisSchema = z.object({
  testCaseId: z.string().min(1),

  failureType: z.enum([
    "assertion",
    "navigation",
    "timeout",
    "environment",
    "unknown",
  ]),

  severity: z.enum([
    "low",
    "medium",
    "high",
    "critical",
  ]),

  likelyCause: z.string().min(1),

  evidence: z.string().min(1),

  suggestedAction: z.string().min(1),

  retryRecommended: z.boolean(),
});

export const FailureAnalysisSchema = z.object({
  summary: z.string().min(1),

  overallAssessment: z.enum([
    "likely_application_defect",
    "test_script_or_selector_issue",
    "test_environment_or_infrastructure",
    "insufficient_evidence",
  ]),

  diagnoses: z.array(
    FailureDiagnosisSchema
  ).min(1).max(8),
});

export type FailureDiagnosis = z.infer<
  typeof FailureDiagnosisSchema
>;

export type FailureAnalysis = z.infer<
  typeof FailureAnalysisSchema
>;