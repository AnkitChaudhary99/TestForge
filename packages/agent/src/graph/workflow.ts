import { END, START, StateGraph } from '@langchain/langgraph';
import {
  validateTargetUrl,
  type RunConfiguration,
} from '@testforge/shared';
import { failureAnalyzerNode } from '../agents/analyzer/analyzerAgent.js';
import { testExecutorNode } from '../agents/executor/executorAgent.js';
import { websiteExplorerNode } from '../agents/explorer/explorerAgent.js';
import {
  planValidationNode,
  testPlannerNode,
} from '../agents/planner/plannerAgent.js';
import { recoveryExecutorNode } from '../agents/recovery-executor/recoveryExecutorAgent.js';
import { recoveryPlannerNode } from '../agents/recovery-planner/recoveryPlannerAgent.js';
import { reportGeneratorNode } from '../agents/reporter/reporterAgent.js';
import {
  createInitialAgentStatuses,
  TestForgeStateAnnotation,
  type AgentRuntimeContext,
  type TestForgeGraphState,
} from '../state/graphState.js';
import { recordAgentStatus } from '../utils/runtimeHelpers.js';

export function routeAfterExplorer(state: TestForgeGraphState): string {
  if (state.error || state.cancelled || state.discoveredPages.length === 0) {
    return 'reportGenerator';
  }
  return 'testPlanner';
}

export function routeAfterPlanValidation(state: TestForgeGraphState): string {
  if (state.error || state.cancelled || state.validatedTestCases.length === 0) {
    return 'reportGenerator';
  }
  return 'testExecutor';
}

export function routeFailureDetection(state: TestForgeGraphState): string {
  if (state.cancelled) {
    return 'reportGenerator';
  }
  const hasFailures = state.executionResults.some((r) => r.status === 'failed');
  return hasFailures ? 'failureAnalyzer' : 'reportGenerator';
}

export function routeRecoveryEvaluation(state: TestForgeGraphState): string {
  // Both recovered and unrecoverable outcomes proceed to Report Generator,
  // preserving full failure analysis and recovery attempt evidence.
  if (state.recoveryAttempts.some((a) => a.status === 'recovered')) {
    return 'reportGenerator';
  }
  return 'reportGenerator';
}

export function buildTestForgeGraph() {
  const graph = new StateGraph(TestForgeStateAnnotation)
    .addNode('websiteExplorer', websiteExplorerNode)
    .addNode('testPlanner', testPlannerNode)
    .addNode('planValidation', planValidationNode)
    .addNode('testExecutor', testExecutorNode)
    .addNode('failureAnalyzer', failureAnalyzerNode)
    .addNode('recoveryPlanner', recoveryPlannerNode)
    .addNode('recoveryExecutor', recoveryExecutorNode)
    .addNode('reportGenerator', reportGeneratorNode)
    .addEdge(START, 'websiteExplorer')
    .addConditionalEdges('websiteExplorer', routeAfterExplorer, {
      testPlanner: 'testPlanner',
      reportGenerator: 'reportGenerator',
    })
    .addEdge('testPlanner', 'planValidation')
    .addConditionalEdges('planValidation', routeAfterPlanValidation, {
      testExecutor: 'testExecutor',
      reportGenerator: 'reportGenerator',
    })
    .addConditionalEdges('testExecutor', routeFailureDetection, {
      failureAnalyzer: 'failureAnalyzer',
      reportGenerator: 'reportGenerator',
    })
    .addEdge('failureAnalyzer', 'recoveryPlanner')
    .addEdge('recoveryPlanner', 'recoveryExecutor')
    .addConditionalEdges('recoveryExecutor', routeRecoveryEvaluation, {
      reportGenerator: 'reportGenerator',
    })
    .addEdge('reportGenerator', END);

  return graph.compile();
}

export interface StartWorkflowInput {
  runId: string;
  config: RunConfiguration;
  allowLocalTargets: boolean;
}

export async function runTestForgeWorkflow(
  input: StartWorkflowInput,
  runtime: AgentRuntimeContext
): Promise<TestForgeGraphState> {
  const urlCheck = validateTargetUrl(input.config.targetUrl, {
    allowLocalTargets: input.allowLocalTargets,
  });

  if (!urlCheck.valid || !urlCheck.origin || !urlCheck.normalizedUrl) {
    throw new Error(urlCheck.reason || 'Invalid target URL');
  }

  const compiled = buildTestForgeGraph();
  const initialState: Partial<TestForgeGraphState> = {
    runId: input.runId,
    startedAt: new Date().toISOString(),
    config: {
      ...input.config,
      targetUrl: urlCheck.normalizedUrl,
    },
    targetOrigin: urlCheck.origin,
    allowLocalTargets: input.allowLocalTargets,
    agentStatuses: createInitialAgentStatuses(),
  };

  try {
    const finalState = await compiled.invoke(initialState, {
      configurable: runtime as unknown as Record<string, unknown>,
    });

    // Ensure downstream agents that were bypassed on happy path or early fail-fast show "skipped".
    for (const key of [
      'planner',
      'executor',
      'analyzer',
      'recovery_planner',
      'recovery_executor',
    ] as const) {
      if (finalState.agentStatuses[key]?.status === 'waiting') {
        finalState.agentStatuses[key] = await recordAgentStatus(
          input.runId,
          runtime,
          key,
          'skipped',
          'Skipped (no failures requiring this stage).'
        );
      }
    }

    return finalState;
  } finally {
    await runtime.browserManager.close().catch(() => undefined);
  }
}
