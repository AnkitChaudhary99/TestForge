import { EventEmitter } from 'node:events';
import type { RunEvent } from '@testforge/shared';

class RunEventBus {
  private readonly emitter = new EventEmitter();
  private readonly history = new Map<string, RunEvent[]>();
  private readonly maxEventsPerRun = 400;

  constructor() {
    this.emitter.setMaxListeners(100);
  }

  publish(event: RunEvent): void {
    const list = this.history.get(event.runId) ?? [];
    list.push(event);
    if (list.length > this.maxEventsPerRun) {
      list.shift();
    }
    this.history.set(event.runId, list);
    this.emitter.emit(`run:${event.runId}`, event);
  }

  getHistory(runId: string): RunEvent[] {
    return [...(this.history.get(runId) ?? [])];
  }

  subscribe(runId: string, listener: (event: RunEvent) => void): () => void {
    const channel = `run:${runId}`;
    this.emitter.on(channel, listener);
    return () => {
      this.emitter.off(channel, listener);
    };
  }

  clearHistory(runId: string): void {
    this.history.delete(runId);
  }
}

export const runEventBus = new RunEventBus();
