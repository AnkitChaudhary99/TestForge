import crypto from 'node:crypto';
import type {
  AgentName,
  AgentStatus,
  AgentStatusRecord,
  LogEntry,
  RunEvent,
  RunEventType,
} from '@testforge/shared';
import type {
  AgentRuntimeContext,
  TestForgeGraphState,
} from '../state/graphState.js';

export function isCancelled(
  state: TestForgeGraphState,
  runtime?: AgentRuntimeContext
): boolean {
  return state.cancelled || Boolean(runtime?.abortSignal?.aborted);
}

export async function recordAgentStatus(
  runId: string,
  runtime: AgentRuntimeContext | undefined,
  agentName: AgentName,
  status: AgentStatus,
  message: string,
  outputSummary?: Record<string, unknown>
): Promise<AgentStatusRecord> {
  const now = new Date().toISOString();
  const record: AgentStatusRecord = {
    agentName,
    status,
    message,
    startedAt: status === 'running' ? now : undefined,
    completedAt:
      status === 'completed' || status === 'failed' || status === 'skipped'
        ? now
        : undefined,
    outputSummary,
  };

  if (runtime?.onPersistAgentStatus) {
    await runtime.onPersistAgentStatus(runId, record).catch(() => undefined);
  }

  await emitRunEvent(runId, runtime, 'agent:status', message, agentName, {
    status,
    outputSummary,
  });

  return record;
}

export async function emitRunEvent(
  runId: string,
  runtime: AgentRuntimeContext | undefined,
  type: RunEventType,
  message: string,
  agent?: AgentName,
  payload?: Record<string, unknown>
): Promise<RunEvent> {
  const event: RunEvent = {
    id: crypto.randomUUID(),
    runId,
    type,
    timestamp: new Date().toISOString(),
    agent,
    message,
    payload,
  };

  if (runtime?.onEvent) {
    await runtime.onEvent(event);
  }

  return event;
}

export async function createLogEntry(
  runId: string,
  runtime: AgentRuntimeContext | undefined,
  level: LogEntry['level'],
  message: string,
  agent?: AgentName,
  data?: Record<string, unknown>
): Promise<LogEntry> {
  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level,
    agent,
    message,
    data,
  };

  if (runtime?.onPersistLog) {
    await runtime.onPersistLog(runId, entry).catch(() => undefined);
  }

  await emitRunEvent(runId, runtime, 'log:entry', message, agent, {
    level,
    data,
  });

  return entry;
}
