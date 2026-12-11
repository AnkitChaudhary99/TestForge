import {
  Bot,
  BrainCircuit,
  Compass,
  FileText,
  Play,
  RotateCcw,
  SearchCode,
  Wrench,
} from 'lucide-react';
import type { AgentExecutionDto, AgentName } from '../types/api';
import { StatusBadge } from './StatusBadge';

const AGENT_META: Record<
  AgentName,
  { title: string; subtitle: string; icon: typeof Bot }
> = {
  explorer: {
    title: '1. Explorer',
    subtitle: 'DOM & accessibility discovery',
    icon: Compass,
  },
  planner: {
    title: '2. Planner',
    subtitle: 'Zod-validated test synthesis',
    icon: BrainCircuit,
  },
  executor: {
    title: '3. Executor',
    subtitle: 'Playwright browser execution',
    icon: Play,
  },
  analyzer: {
    title: '4. Analyzer',
    subtitle: 'Multimodal root-cause diagnosis',
    icon: SearchCode,
  },
  recovery_planner: {
    title: '5. Recovery Plan',
    subtitle: 'Safe recovery strategy',
    icon: Wrench,
  },
  recovery_executor: {
    title: '6. Recovery Exec',
    subtitle: 'Bounded retry & re-explore',
    icon: RotateCcw,
  },
  reporter: {
    title: '7. Reporter',
    subtitle: 'HTML & JSON evidence report',
    icon: FileText,
  },
};

const ORDER: AgentName[] = [
  'explorer',
  'planner',
  'executor',
  'analyzer',
  'recovery_planner',
  'recovery_executor',
  'reporter',
];

export function AgentPipelineGrid({
  agents,
}: {
  agents: AgentExecutionDto[];
}) {
  const byName = new Map(agents.map((a) => [a.agentName, a]));

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
      {ORDER.map((name) => {
        const meta = AGENT_META[name];
        const Icon = meta.icon;
        const exec = byName.get(name);
        const status = exec?.status ?? 'waiting';
        const isRunning = status === 'running';

        return (
          <div
            key={name}
            className={`relative flex flex-col justify-between rounded-xl border p-3.5 transition-colors ${
              isRunning
                ? 'border-indigo-500/60 bg-indigo-950/20 shadow-sm shadow-indigo-500/10'
                : status === 'completed'
                  ? 'border-emerald-500/25 bg-zinc-900/70'
                  : status === 'failed'
                    ? 'border-rose-500/35 bg-rose-950/15'
                    : 'border-zinc-800 bg-zinc-900/50'
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div
                    className={`rounded-lg p-1.5 ${
                      isRunning
                        ? 'bg-indigo-500/20 text-indigo-300'
                        : 'bg-zinc-800 text-zinc-300'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <span className="text-xs font-semibold text-zinc-100">
                    {meta.title}
                  </span>
                </div>
              </div>
              <p className="mt-1.5 text-[11px] text-zinc-500">
                {meta.subtitle}
              </p>
              <p className="mt-2 line-clamp-2 min-h-[2rem] text-xs text-zinc-300">
                {exec?.message || 'Awaiting upstream stage'}
              </p>
            </div>
            <div className="mt-3 pt-2 border-t border-zinc-800/80 flex items-center justify-between">
              <StatusBadge status={status} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
