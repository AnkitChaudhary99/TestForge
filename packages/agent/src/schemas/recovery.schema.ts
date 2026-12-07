import { z } from "zod";

export const RecoveryDecisionSchema = z.object({
  testCaseId: z.string().min(1),

  shouldRetry: z.boolean(),

  reason: z.string().min(1),

  maxAttempts: z.number().int().min(1).max(2),
});

export const RecoveryPlanSchema = z.object({
  summary: z.string().min(1),

  decisions: z.array(
    RecoveryDecisionSchema
  ).min(1).max(8),
});

export type RecoveryDecision = z.infer<
  typeof RecoveryDecisionSchema
>;

export type RecoveryPlan = z.infer<
  typeof RecoveryPlanSchema
>;