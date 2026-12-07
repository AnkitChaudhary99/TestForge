import { z } from "zod";

export const TestStepSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("assert_title"),
    expected: z.string().min(1),
  }),

  z.object({
    type: z.literal("assert_input_exists"),
    name: z.string().min(1),
  }),

  z.object({
    type: z.literal("assert_button_exists"),
    text: z.string().min(1),
  }),
]);

export const TestCaseSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().min(1),
  priority: z.enum(["high", "medium", "low"]),
  steps: z.array(TestStepSchema).min(1).max(8),
});

export const TestPlanSchema = z.object({
  summary: z.string().min(1),
  testCases: z.array(TestCaseSchema).min(1).max(8),
});

export type TestStep = z.infer<typeof TestStepSchema>;
export type TestCase = z.infer<typeof TestCaseSchema>;
export type TestPlan = z.infer<typeof TestPlanSchema>;