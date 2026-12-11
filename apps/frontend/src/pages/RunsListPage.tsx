import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PlusCircle, Search } from 'lucide-react';
import { StatusBadge } from '../components/StatusBadge';
import { api } from '../services/api';
import type { RunListItem } from '../types/api';
import { formatDuration, formatTimestamp } from '../utils/format';

export function RunsListPage() {
  const [runs, setRuns] = useState<RunListItem[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api
      .listRuns({ status: statusFilter, search })
      .then(setRuns)
      .catch(() => setRuns([]))
      .finally(() => setLoading(false));
  }, [statusFilter, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-100">
            Test Runs
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Persisted history of autonomous exploration and test execution runs.
          </p>
        </div>
        <Link
          to="/runs/new"
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500"
        >
          <PlusCircle className="h-4 w-4" />
          New Test Run
        </Link>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by target URL..."
            className="w-full rounded-lg border border-zinc-800 bg-zinc-900 pl-9 pr-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-200"
        >
          <option value="all">All Statuses</option>
          <option value="running">Running</option>
          <option value="completed">Completed</option>
          <option value="failed">Failed</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>

      <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-zinc-500">
            Loading test runs...
          </div>
        ) : runs.length === 0 ? (
          <div className="p-8 text-center text-sm text-zinc-500">
            No matching test runs found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-800 text-xs text-zinc-400">
                  <th className="px-5 py-3 font-medium">Target URL</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium">Browser</th>
                  <th className="px-5 py-3 font-medium">Pages</th>
                  <th className="px-5 py-3 font-medium">Passed / Failed / Recovered</th>
                  <th className="px-5 py-3 font-medium">Duration</th>
                  <th className="px-5 py-3 font-medium">Started</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {runs.map((r) => (
                  <tr key={r.id} className="hover:bg-zinc-900/80">
                    <td className="px-5 py-3">
                      <Link
                        to={`/runs/${r.id}`}
                        className="font-medium text-zinc-100 hover:text-indigo-400"
                      >
                        {r.targetUrl}
                      </Link>
                      <div className="font-mono text-[11px] text-zinc-500">
                        {r.id}
                      </div>
                    </td>
                    <td className="px-5 py-3">
                      <StatusBadge status={r.status} />
                    </td>
                    <td className="px-5 py-3 capitalize text-xs text-zinc-300">
                      {r.browser}
                    </td>
                    <td className="px-5 py-3 text-zinc-300">{r.exploredPages}</td>
                    <td className="px-5 py-3 text-xs">
                      <span className="text-emerald-400">{r.passedTests}</span>
                      <span className="text-zinc-600"> / </span>
                      <span className="text-rose-400">{r.failedTests}</span>
                      <span className="text-zinc-600"> / </span>
                      <span className="text-amber-400">{r.recoveredTests}</span>
                    </td>
                    <td className="px-5 py-3 font-mono text-xs text-zinc-400">
                      {formatDuration(r.durationMs)}
                    </td>
                    <td className="px-5 py-3 text-xs text-zinc-400">
                      {formatTimestamp(r.startedAt || r.createdAt)}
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
