import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, ExternalLink, FileJson, GitCompare, Search } from 'lucide-react';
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
import type { ReportHistoryItemDto } from '../types/api';
import { formatDuration, formatTimestamp } from '../utils/format';

export function ReportsPage() {
  const [reports, setReports] = useState<ReportHistoryItemDto[]>([]);
  const [search, setSearch] = useState('');
  const [compareA, setCompareA] = useState('');
  const [compareB, setCompareB] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api
      .listReports(search)
      .then((list) => {
        setReports(list);
        if (list.length >= 2) {
          setCompareA((prev) =>
            list.some((r) => r.runId === prev) ? prev : list[0].runId
          );
          setCompareB((prev) =>
            list.some((r) => r.runId === prev) ? prev : list[1].runId
          );
        } else {
          setCompareA('');
          setCompareB('');
        }
      })
      .catch(() => setReports([]))
      .finally(() => setLoading(false));
  }, [search]);

  const itemA = useMemo(
    () => reports.find((r) => r.runId === compareA) || null,
    [reports, compareA]
  );
  const itemB = useMemo(
    () => reports.find((r) => r.runId === compareB) || null,
    [reports, compareB]
  );

  const compareChartData = useMemo(() => {
    if (!itemA || !itemB) return [];
    return [
      {
        metric: 'Passed',
        runA: itemA.summary.passedTests,
        runB: itemB.summary.passedTests,
      },
      {
        metric: 'Failed',
        runA: itemA.summary.failedTests,
        runB: itemB.summary.failedTests,
      },
      {
        metric: 'Recovered',
        runA: itemA.summary.recoveredTests,
        runB: itemB.summary.recoveredTests,
      },
      {
        metric: 'Pages',
        runA: itemA.summary.exploredPagesCount,
        runB: itemB.summary.exploredPagesCount,
      },
    ];
  }, [itemA, itemB]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-zinc-100">
          Reports & Run Comparison
        </h1>
        <p className="mt-1 text-sm text-zinc-400">
          Download HTML/JSON evidence reports and compare execution outcomes across runs.
        </p>
      </div>

      {reports.length >= 2 && (
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <GitCompare className="h-4 w-4 text-indigo-400" />
              Compare Two Runs
            </div>
            <div className="flex flex-wrap gap-2">
              <select
                value={compareA}
                onChange={(e) => setCompareA(e.target.value)}
                className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-200 max-w-xs"
              >
                {reports.map((r) => (
                  <option key={r.runId} value={r.runId}>
                    Run A: {r.run.targetUrl} ({r.summary.passRatePercent}%)
                  </option>
                ))}
              </select>
              <select
                value={compareB}
                onChange={(e) => setCompareB(e.target.value)}
                className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-200 max-w-xs"
              >
                {reports.map((r) => (
                  <option key={r.runId} value={r.runId}>
                    Run B: {r.run.targetUrl} ({r.summary.passRatePercent}%)
                  </option>
                ))}
              </select>
            </div>
          </div>

          {itemA && itemB && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="space-y-2 text-xs">
                <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                  <div className="text-indigo-400 font-semibold">
                    Run A: {itemA.run.targetUrl}
                  </div>
                  <div className="mt-1 text-zinc-400">
                    Pass Rate: {itemA.summary.passRatePercent}% · Duration:{' '}
                    {formatDuration(itemA.summary.totalDurationMs)}
                  </div>
                </div>
                <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                  <div className="text-emerald-400 font-semibold">
                    Run B: {itemB.run.targetUrl}
                  </div>
                  <div className="mt-1 text-zinc-400">
                    Pass Rate: {itemB.summary.passRatePercent}% · Duration:{' '}
                    {formatDuration(itemB.summary.totalDurationMs)}
                  </div>
                </div>
              </div>
              <div className="lg:col-span-2 h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={compareChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                    <XAxis dataKey="metric" stroke="#71717a" fontSize={12} />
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
                    <Bar dataKey="runA" name="Run A" fill="#6366f1" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="runB" name="Run B" fill="#10b981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="relative">
        <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter reports by target URL..."
          className="w-full rounded-lg border border-zinc-800 bg-zinc-900 pl-9 pr-3 py-2 text-sm text-zinc-100 placeholder-zinc-500"
        />
      </div>

      <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-zinc-500">
            Loading reports...
          </div>
        ) : reports.length === 0 ? (
          <div className="p-8 text-center text-sm text-zinc-500">
            No generated reports available yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-800 text-xs text-zinc-400">
                  <th className="px-5 py-3 font-medium">Target URL</th>
                  <th className="px-5 py-3 font-medium">Run Status</th>
                  <th className="px-5 py-3 font-medium">Pass Rate</th>
                  <th className="px-5 py-3 font-medium">Tests (P / F / R)</th>
                  <th className="px-5 py-3 font-medium">Generated</th>
                  <th className="px-5 py-3 font-medium text-right">Downloads</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {reports.map((rep) => (
                  <tr key={rep.id} className="hover:bg-zinc-900/80">
                    <td className="px-5 py-3">
                      <Link
                        to={`/runs/${rep.runId}?tab=report`}
                        className="font-medium text-zinc-100 hover:text-indigo-400"
                      >
                        {rep.run.targetUrl}
                      </Link>
                      <div className="font-mono text-[11px] text-zinc-500">
                        {rep.runId}
                      </div>
                    </td>
                    <td className="px-5 py-3">
                      <StatusBadge status={rep.run.status} />
                    </td>
                    <td className="px-5 py-3 font-semibold text-zinc-100">
                      {rep.summary.passRatePercent}%
                    </td>
                    <td className="px-5 py-3 text-xs">
                      <span className="text-emerald-400">
                        {rep.summary.passedTests}
                      </span>
                      {' / '}
                      <span className="text-rose-400">
                        {rep.summary.failedTests}
                      </span>
                      {' / '}
                      <span className="text-amber-400">
                        {rep.summary.recoveredTests}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-xs text-zinc-400">
                      {formatTimestamp(rep.generatedAt)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex gap-2">
                        <Link
                          to={`/runs/${rep.runId}?tab=report`}
                          className="inline-flex items-center gap-1 rounded border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1 text-xs text-indigo-300 hover:bg-indigo-500/20"
                        >
                          <ExternalLink className="h-3 w-3" /> View
                        </Link>
                        <a
                          href={api.getHtmlReportUrl(rep.runId)}
                          className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-200 hover:border-indigo-500"
                        >
                          <Download className="h-3 w-3" /> HTML
                        </a>
                        <a
                          href={api.getJsonReportUrl(rep.runId)}
                          className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-200 hover:border-indigo-500"
                        >
                          <FileJson className="h-3 w-3" /> JSON
                        </a>
                      </div>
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
