import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowUpRight,
  CheckCircle2,
  FlaskConical,
  PlusCircle,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { StatusBadge } from '../components/StatusBadge';
import { api } from '../services/api';
import type { OverviewAnalyticsDto } from '../types/api';
import {
  formatCategoryLabel,
  formatDuration,
  formatTimestamp,
} from '../utils/format';

export function OverviewPage() {
  const [data, setData] = useState<OverviewAnalyticsDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getOverview()
      .then(setData)
      .catch((err) =>
        setError(err instanceof Error ? err.message : 'Failed to load overview')
      )
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-8 w-56 rounded bg-zinc-900" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl bg-zinc-900" />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-zinc-900" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-6 text-sm text-rose-300">
        <div className="font-semibold">Failed to load dashboard overview</div>
        <p className="mt-1 text-rose-400">{error || 'Unknown error'}</p>
      </div>
    );
  }

  const { kpis, trend, failureBreakdown, recentRuns, recentTargets } = data;

  const kpiCards = [
    {
      label: 'Total Runs',
      value: kpis.totalRuns,
      icon: Activity,
      color: 'text-zinc-100',
    },
    {
      label: 'Tests Executed',
      value: kpis.totalTestsExecuted,
      icon: FlaskConical,
      color: 'text-indigo-400',
    },
    {
      label: 'Passed',
      value: kpis.passedTests,
      icon: CheckCircle2,
      color: 'text-emerald-400',
    },
    {
      label: 'Failed',
      value: kpis.failedTests,
      icon: XCircle,
      color: 'text-rose-400',
    },
    {
      label: 'Recovered',
      value: kpis.recoveredTests,
      icon: RefreshCw,
      color: 'text-amber-400',
    },
    {
      label: 'Pass Rate',
      value: `${kpis.overallPassRate}%`,
      icon: CheckCircle2,
      color: 'text-emerald-300',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-100">
            Dashboard Overview
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Autonomous multi-agent exploration, test synthesis, execution, and recovery metrics.
          </p>
        </div>
        <Link
          to="/runs/new"
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 transition-colors"
        >
          <PlusCircle className="h-4 w-4" />
          Start New Test Run
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-xl border border-zinc-800/90 bg-zinc-900/60 p-4"
            >
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>{card.label}</span>
                <Icon className="h-4 w-4 text-zinc-500" />
              </div>
              <div className={`mt-2 text-2xl font-bold ${card.color}`}>
                {card.value}
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">
                Recent Test Execution Trend
              </h2>
              <p className="text-xs text-zinc-500">
                Passed, original failures, and recovered outcomes across recent runs
              </p>
            </div>
          </div>
          {trend.length === 0 ? (
            <div className="flex h-60 items-center justify-center text-sm text-zinc-500">
              No completed runs yet. Launch a test run to populate execution trends.
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                  <XAxis dataKey="name" stroke="#71717a" fontSize={12} />
                  <YAxis stroke="#71717a" fontSize={12} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#18181b',
                      borderColor: '#3f3f46',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="passed" name="Passed" fill="#10b981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="failed" name="Failed" fill="#f43f5e" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="recovered" name="Recovered" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-5 flex flex-col justify-between">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              Failure Classification Breakdown
            </h2>
            <p className="text-xs text-zinc-500">
              Root-cause distribution from Failure Analyzer
            </p>
            {failureBreakdown.length === 0 ? (
              <div className="mt-10 text-center text-xs text-zinc-500">
                No failure analyses recorded yet.
              </div>
            ) : (
              <div className="mt-4 space-y-2.5">
                {failureBreakdown.map((item) => (
                  <div key={item.category} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-zinc-300">
                        {formatCategoryLabel(item.category)}
                      </span>
                      <span className="font-mono text-zinc-400">{item.count}</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-zinc-800">
                      <div
                        className="h-1.5 rounded-full bg-rose-500"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round(
                              (item.count /
                                Math.max(1, kpis.failedTests)) *
                                100
                            )
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="mt-6 border-t border-zinc-800 pt-4">
            <div className="text-xs font-medium text-zinc-400 mb-2">
              Recent Target URLs
            </div>
            {recentTargets.length === 0 ? (
              <div className="text-xs text-zinc-500">None yet</div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {recentTargets.map((url) => (
                  <Link
                    key={url}
                    to={`/runs/new?url=${encodeURIComponent(url)}`}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-300 hover:border-indigo-500/50 hover:text-indigo-300 truncate max-w-full"
                  >
                    <span className="truncate max-w-[200px]">{url}</span>
                    <ArrowUpRight className="h-3 w-3 flex-shrink-0" />
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 overflow-hidden">
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-zinc-100">
            Recent Test Runs
          </h2>
          <Link
            to="/runs"
            className="text-xs font-medium text-indigo-400 hover:text-indigo-300"
          >
            View all runs →
          </Link>
        </div>

        {recentRuns.length === 0 ? (
          <div className="p-8 text-center text-sm text-zinc-500">
            No test runs recorded yet. Click "Start New Test Run" to explore and test a web application.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-800 text-xs text-zinc-400">
                  <th className="px-5 py-3 font-medium">Target URL</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium">Pages</th>
                  <th className="px-5 py-3 font-medium">Results</th>
                  <th className="px-5 py-3 font-medium">Duration</th>
                  <th className="px-5 py-3 font-medium">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {recentRuns.map((run) => (
                  <tr
                    key={run.id}
                    className="hover:bg-zinc-900/80 transition-colors"
                  >
                    <td className="px-5 py-3">
                      <Link
                        to={`/runs/${run.id}`}
                        className="font-medium text-zinc-100 hover:text-indigo-400"
                      >
                        {run.targetUrl}
                      </Link>
                      <div className="font-mono text-[11px] text-zinc-500">
                        {run.id}
                      </div>
                    </td>
                    <td className="px-5 py-3">
                      <StatusBadge status={run.status} />
                    </td>
                    <td className="px-5 py-3 text-zinc-300">
                      {run.exploredPages}
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="text-emerald-400">
                          {run.passedTests} passed
                        </span>
                        <span className="text-zinc-600">·</span>
                        <span className="text-rose-400">
                          {run.failedTests} failed
                        </span>
                        {run.recoveredTests > 0 && (
                          <>
                            <span className="text-zinc-600">·</span>
                            <span className="text-amber-400">
                              {run.recoveredTests} recovered
                            </span>
                          </>
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-3 font-mono text-xs text-zinc-400">
                      {formatDuration(run.durationMs)}
                    </td>
                    <td className="px-5 py-3 text-xs text-zinc-400">
                      {formatTimestamp(run.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
