import {
  Annotation,
  END,
  START,
  StateGraph,
} from "@langchain/langgraph";

import {
  exploreWebsite,
  type WebsiteExplorationResult,
} from "../agents/explorer/explorer.agent.js";

import {
  generateTestPlan,
} from "../agents/planner/planner.agent.js";

import {
  executeTestPlan,
  type TestExecutionResult,
} from "../agents/executor/executor.agent.js";

import {
  analyzeFailures,
} from "../agents/analyzer/analyzer.agent.js";

import {
  createRecoveryPlan,
} from "../agents/recovery/recovery.agent.js";

import {
  executeRecovery,
  type RecoveryExecutionResult,
} from "../agents/recovery/recovery-executor.agent.js";

import {
  generateTestReport,
} from "../agents/reporter/reporter.agent.js";

import {
  saveTestReport,
  type SavedReport,
} from "../agents/reporter/report-storage.js";

import type {
  TestPlan,
} from "../schemas/test-plan.schema.js";

import type {
  FailureAnalysis,
} from "../schemas/failure-analysis.schema.js";

import type {
  RecoveryPlan,
} from "../schemas/recovery.schema.js";

import type {
  TestReport,
} from "../schemas/report.schema.js";


// ==========================================
// LANGGRAPH STATE
// ==========================================

const TestForgeState = Annotation.Root({

  targetUrl: Annotation<string>(),

  exploration: Annotation<WebsiteExplorationResult | undefined>({
    reducer: (_, next) => next,
    default: () => undefined,
  }),

  testPlan: Annotation<TestPlan | undefined>({
    reducer: (_, next) => next,
    default: () => undefined,
  }),

  execution: Annotation<TestExecutionResult | undefined>({
    reducer: (_, next) => next,
    default: () => undefined,
  }),

  failureAnalysis: Annotation<FailureAnalysis | undefined>({
    reducer: (_, next) => next,
    default: () => undefined,
  }),

  recoveryPlan: Annotation<RecoveryPlan | undefined>({
    reducer: (_, next) => next,
    default: () => undefined,
  }),

  recoveryExecution: Annotation<RecoveryExecutionResult | undefined>({
    reducer: (_, next) => next,
    default: () => undefined,
  }),

  report: Annotation<TestReport | undefined>({
    reducer: (_, next) => next,
    default: () => undefined,
  }),

  savedReport: Annotation<SavedReport | undefined>({
    reducer: (_, next) => next,
    default: () => undefined,
  }),

  status: Annotation<"running" | "completed" | "failed">({
    reducer: (_, next) => next,
    default: () => "running",
  }),

  error: Annotation<string | undefined>({
    reducer: (_, next) => next,
    default: () => undefined,
  }),

});


// ==========================================
// EXPLORER NODE
// ==========================================

async function explorerNode(
  state: typeof TestForgeState.State
) {

  console.log("\n[LANGGRAPH] Explorer Node Started");

  try {

    const exploration = await exploreWebsite(state.targetUrl);

    if (!exploration.success) {
      throw new Error(
        exploration.error || "Website exploration failed."
      );
    }

    console.log("[LANGGRAPH] Explorer Node Completed");

    return { exploration };

  } catch (error) {

    const message =
      error instanceof Error ? error.message : String(error);

    console.error("[LANGGRAPH] Explorer Node Failed:", message);

    return {
      status: "failed" as const,
      error: message,
    };

  }

}


// ==========================================
// PLANNER NODE
// ==========================================

async function plannerNode(
  state: typeof TestForgeState.State
) {

  console.log("\n[LANGGRAPH] Planner Node Started");

  try {

    if (!state.exploration) {
      throw new Error("Website exploration data is missing.");
    }

    const testPlan =
      state.testPlan ?? await generateTestPlan(state.exploration);

    console.log("[LANGGRAPH] Planner Node Completed");

    return { testPlan };

  } catch (error) {

    const message =
      error instanceof Error ? error.message : String(error);

    console.error("[LANGGRAPH] Planner Node Failed:", message);

    return {
      status: "failed" as const,
      error: message,
    };

  }

}


// ==========================================
// EXECUTOR NODE
// ==========================================

async function executorNode(
  state: typeof TestForgeState.State
) {

  console.log("\n[LANGGRAPH] Executor Node Started");

  try {

    if (!state.testPlan) {
      throw new Error("Test plan is missing.");
    }

    const execution = await executeTestPlan(
      state.targetUrl,
      state.testPlan
    );

    console.log("[LANGGRAPH] Executor Node Completed");

    return { execution };

  } catch (error) {

    const message =
      error instanceof Error ? error.message : String(error);

    console.error("[LANGGRAPH] Executor Node Failed:", message);

    return {
      status: "failed" as const,
      error: message,
    };

  }

}


// ==========================================
// FAILURE ANALYZER NODE
// ==========================================

async function analyzerNode(
  state: typeof TestForgeState.State
) {

  console.log("\n[LANGGRAPH] Failure Analyzer Node Started");

  try {

    if (!state.execution) {
      throw new Error("Execution results are missing.");
    }

    const failureAnalysis = await analyzeFailures(
      state.execution
    );

    console.log("[LANGGRAPH] Failure Analyzer Node Completed");

    return { failureAnalysis };

  } catch (error) {

    const message =
      error instanceof Error ? error.message : String(error);

    console.error(
      "[LANGGRAPH] Failure Analyzer Node Failed:",
      message
    );

    return {
      error: `Failure analysis failed: ${message}`,
    };

  }

}


// ==========================================
// RECOVERY PLANNING NODE
// ==========================================

async function recoveryNode(
  state: typeof TestForgeState.State
) {

  console.log("\n[LANGGRAPH] Recovery Node Started");

  try {

    if (!state.execution || !state.failureAnalysis) {
      throw new Error(
        "Execution results or failure analysis are missing."
      );
    }

    const recoveryPlan = await createRecoveryPlan(
      state.execution,
      state.failureAnalysis
    );

    console.log("[LANGGRAPH] Recovery Node Completed");

    return { recoveryPlan };

  } catch (error) {

    const message =
      error instanceof Error ? error.message : String(error);

    console.error("[LANGGRAPH] Recovery Node Failed:", message);

    return {
      error: `Recovery planning failed: ${message}`,
    };

  }

}


// ==========================================
// RECOVERY EXECUTION NODE
// ==========================================

async function recoveryExecutorNode(
  state: typeof TestForgeState.State
) {

  console.log("\n[LANGGRAPH] Recovery Executor Node Started");

  try {

    if (
      !state.testPlan ||
      !state.execution ||
      !state.failureAnalysis ||
      !state.recoveryPlan
    ) {
      throw new Error(
        "Required recovery execution data is missing."
      );
    }

    const recoveryExecution = await executeRecovery(
      state.targetUrl,
      state.testPlan,
      state.execution,
      state.failureAnalysis,
      state.recoveryPlan
    );

    console.log(
      "[LANGGRAPH] Recovery Executor Node Completed"
    );

    return { recoveryExecution };

  } catch (error) {

    const message =
      error instanceof Error ? error.message : String(error);

    console.error(
      "[LANGGRAPH] Recovery Executor Node Failed:",
      message
    );

    return {
      error: `Recovery execution failed: ${message}`,
    };

  }

}


// ==========================================
// REPORTER NODE
// ==========================================

async function reporterNode(
  state: typeof TestForgeState.State
) {

  console.log("\n[LANGGRAPH] Reporter Node Started");

  try {

    if (!state.exploration) {
      throw new Error("Website exploration data is missing.");
    }

    if (!state.testPlan) {
      throw new Error("Test plan is missing.");
    }

    if (!state.execution) {
      throw new Error("Execution results are missing.");
    }


    // Generate the final test report.

    const report = generateTestReport({

      targetUrl: state.targetUrl,

      websiteTitle: state.exploration.title,

      testPlan: state.testPlan,

      execution: state.execution,

      ...(state.failureAnalysis
        ? { failureAnalysis: state.failureAnalysis }
        : {}),

      ...(state.recoveryPlan
        ? { recoveryPlan: state.recoveryPlan }
        : {}),

      ...(state.recoveryExecution
        ? { recoveryExecution: state.recoveryExecution }
        : {}),

    });


    // Save JSON and HTML reports.

    const savedReport = await saveTestReport(report);


    console.log("\n[LANGGRAPH] Reporter Node Completed");

    console.log("[LANGGRAPH] Report ID:", savedReport.reportId);

    return {
      report,
      savedReport,
      status: "completed" as const,
    };

  } catch (error) {

    const message =
      error instanceof Error ? error.message : String(error);

    console.error("[LANGGRAPH] Reporter Node Failed:", message);

    return {
      status: "failed" as const,
      error: `Report generation failed: ${message}`,
    };

  }

}


// ==========================================
// CONDITIONAL ROUTING
// ==========================================

function routeAfterExplorer(
  state: typeof TestForgeState.State
) {

  return state.status === "failed"
    ? END
    : "planner";

}


function routeAfterPlanner(
  state: typeof TestForgeState.State
) {

  return state.status === "failed"
    ? END
    : "executor";

}


function routeAfterExecutor(
  state: typeof TestForgeState.State
) {

  if (state.status === "failed") {
    return END;
  }

  if (state.execution && state.execution.failed > 0) {
    return "analyzer";
  }

  return "reporter";

}


function routeAfterAnalyzer(
  state: typeof TestForgeState.State
) {

  return state.failureAnalysis
    ? "recovery"
    : "reporter";

}


function routeAfterRecovery(
  state: typeof TestForgeState.State
) {

  return state.recoveryPlan
    ? "recovery_executor"
    : "reporter";

}


// ==========================================
// BUILD LANGGRAPH
// ==========================================

export const testForgeGraph = new StateGraph(TestForgeState)

  .addNode("explorer", explorerNode)
  .addNode("planner", plannerNode)
  .addNode("executor", executorNode)
  .addNode("analyzer", analyzerNode)
  .addNode("recovery", recoveryNode)
  .addNode("recovery_executor", recoveryExecutorNode)
  .addNode("reporter", reporterNode)

  .addEdge(START, "explorer")

  .addConditionalEdges("explorer", routeAfterExplorer)
  .addConditionalEdges("planner", routeAfterPlanner)
  .addConditionalEdges("executor", routeAfterExecutor)
  .addConditionalEdges("analyzer", routeAfterAnalyzer)
  .addConditionalEdges("recovery", routeAfterRecovery)

  .addEdge("recovery_executor", "reporter")

  .addEdge("reporter", END)

  .compile();