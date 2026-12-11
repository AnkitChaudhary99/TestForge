import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  AlertOctagon,
  ChevronDown,
  ChevronRight,
  Download,
  FileBarChart2,
  FileJson,
  Globe,
  Image as ImageIcon,
  ListChecks,
  Radio,
  Search,
  ShieldCheck,
  Square,
  Terminal,
} from 'lucide-react';
import { AgentPipelineGrid } from '../components/AgentPipelineCard';
import { RunReportView } from '../components/RunReportView';
import { StatusBadge } from '../components/StatusBadge';
import { api, subscribeRunEvents } from '../services/api';
import {
  isAuthenticatedRunConfig,
  type RawTestReportData,
} from '../utils/humanReport';
import type {
  AgentExecutionDto,
  DiscoveredPageDto,
  ExecutionLogDto,
  RunDetailsDto,
  RunEventDto,
  TestCaseDto,
} from '../types/api';
import {
  formatCategoryLabel,
  formatDuration,
  formatTimestamp,
} from '../utils/format';

type TabKey = 'monitor' | 'exploration' | 'tests' | 'failures' | 'report';

const VALID_TABS = new Set<TabKey>([
  'monitor',
  'exploration',
  'tests',
  'failures',
  'report',
]);

export function RunDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const runId = id || '';
  const tabParam = searchParams.get('tab') as TabKey | null;
  const initialTab: TabKey =
    tabParam && VALID_TABS.has(tabParam) ? tabParam : 'monitor';

  const [run, setRun] = useState<RunDetailsDto | null>(null);
  const [tests, setTests] = useState<TestCaseDto[]>([]);
  const [pages, setPages] = useState<DiscoveredPageDto[]>([]);
  const [logs, setLogs] = useState<ExecutionLogDto[]>([]);
  const [liveEvents, setLiveEvents] = useState<RunEventDto[]>([]);
  const [reportData, setReportData] = useState<Record<string, unknown> | null>(
    null
  );
  const [activeTab, setActiveTabState] = useState<TabKey>(initialTab);
  const userChoseTabRef = useRef(Boolean(tabParam));
  const setActiveTab = useCallback(
    (tab: TabKey) => {
      userChoseTabRef.current = true;
      setActiveTabState(tab);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('tab', tab);
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  useEffect(() => {
    if (tabParam && VALID_TABS.has(tabParam) && tabParam !== activeTab) {
      userChoseTabRef.current = true;
      setActiveTabState(tabParam);
    }
  }, [tabParam, activeTab]);
  const [expandedTests, setExpandedTests] = useState<Record<string, boolean>>({});
  const [elementQuery, setElementQuery] = useState('');
  const [logLevelFilter, setLogLevelFilter] = useState('all');
  const [currentActivity, setCurrentActivity] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const activeRunIdRef = useRef<string>(runId);

  // Immediately clear run-scoped state when switching between runs so stale
  // reportData, tests, logs, or events from an earlier run are never shown.
  useEffect(() => {
    activeRunIdRef.current = runId;
    userChoseTabRef.current = Boolean(tabParam);
    setRun(null);
    setTests([]);
    setPages([]);
    setLogs([]);
    setLiveEvents([]);
    setReportData(null);
    setExpandedTests({});
    setCurrentActivity('');
    setError(null);
    setLoading(true);
  }, [runId]);

  const loadAll = useCallback(async () => {
    if (!runId) return;
    const requestedRunId = runId;
    try {
      const [runRes, testsRes, expRes, logsRes] = await Promise.all([
        api.getRun(requestedRunId),
        api.getRunTests(requestedRunId),
        api.getRunExploration(requestedRunId),
        api.getRunLogs(requestedRunId),
      ]);
      if (activeRunIdRef.current !== requestedRunId) return;

      setRun(runRes);
      setTests(testsRes);
      setPages(expRes);
      setLogs(logsRes);
      if (runRes.report && runRes.report.runId === requestedRunId) {
        const rep = await api.getRunReport(requestedRunId).catch(() => null);
        if (activeRunIdRef.current !== requestedRunId) return;
        const summaryRunId = (
          rep?.reportData as { summary?: { runId?: string } } | null
        )?.summary?.runId;
        if (rep?.reportData && (!summaryRunId || summaryRunId === requestedRunId)) {
          setReportData(rep.reportData);
        } else {
          setReportData(null);
        }
      } else {
        setReportData(null);
      }
      if (
        !userChoseTabRef.current &&
        runRes.status !== 'running' &&
        runRes.status !== 'queued' &&
        (runRes.report || testsRes.length > 0 || runRes.status === 'failed')
      ) {
        setActiveTabState('report');
      }
      setError(null);
    } catch (err) {
      if (activeRunIdRef.current !== requestedRunId) return;
      setError(err instanceof Error ? err.message : 'Failed to load test run');
    } finally {
      if (activeRunIdRef.current === requestedRunId) {
        setLoading(false);
      }
    }
  }, [runId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!runId) return;
    const subscribedRunId = runId;
    const unsubscribe = subscribeRunEvents(subscribedRunId, (evt) => {
      if (activeRunIdRef.current !== subscribedRunId) return;
      if (evt.runId && evt.runId !== subscribedRunId) return;

      setLiveEvents((prev) => {
        if (prev.some((p) => p.id === evt.id)) return prev;
        return [...prev.slice(-149), evt];
      });
      setCurrentActivity(evt.message);

      if (evt.type === 'agent:status' && evt.agent) {
        const nextStatus = String(evt.payload?.status || 'running');
        setRun((prev) => {
          if (!prev || prev.id !== subscribedRunId) return prev;
          const updatedAgents: AgentExecutionDto[] = prev.agentExecutions.map(
            (a) =>
              a.agentName === evt.agent
                ? {
                    ...a,
                    status: nextStatus as AgentExecutionDto['status'],
                    message: evt.message,
                  }
                : a
          );
          return { ...prev, agentExecutions: updatedAgents };
        });

        if (evt.agent === 'explorer' && nextStatus === 'completed') {
          api
            .getRunExploration(subscribedRunId)
            .then((res) => {
              if (activeRunIdRef.current === subscribedRunId) setPages(res);
            })
            .catch(() => undefined);
        }
        if (evt.agent === 'planner' && nextStatus === 'completed') {
          api
            .getRunTests(subscribedRunId)
            .then((res) => {
              if (activeRunIdRef.current === subscribedRunId) setTests(res);
            })
            .catch(() => undefined);
        }
      }

      if (
        evt.type === 'executor:test_completed' ||
        evt.type === 'analyzer:failure_analyzed' ||
        evt.type === 'recovery:attempt_completed'
      ) {
        api
          .getRunTests(subscribedRunId)
          .then((res) => {
            if (activeRunIdRef.current === subscribedRunId) setTests(res);
          })
          .catch(() => undefined);
      }

      if (evt.type === 'log:entry') {
        setLogs((prev) => [
          ...prev,
          {
            id: evt.id,
            timestamp: evt.timestamp,
            level: (evt.payload?.level as ExecutionLogDto['level']) || 'info',
            agentName: evt.agent ?? null,
            message: evt.message,
            data: (evt.payload?.data as Record<string, unknown>) ?? null,
          },
        ]);
      }

      if (
        evt.type === 'reporter:report_generated' ||
        evt.type === 'run:completed' ||
        evt.type === 'run:failed' ||
        evt.type === 'run:cancelled'
      ) {
        void loadAll();
      }
    });

    return () => unsubscribe();
  }, [runId, loadAll]);

  const handleCancel = async () => {
    setCancelling(true);
    try {
      await api.cancelRun(runId);
      await loadAll();
    } finally {
      setCancelling(false);
    }
  };

  const failedTests = useMemo(
    () => tests.filter((t) => t.status === 'failed'),
    [tests]
  );

  const filteredLogs = useMemo(() => {
    if (logLevelFilter === 'all') return logs;
    return logs.filter((l) => l.level === logLevelFilter);
  }, [logs, logLevelFilter]);

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-10 w-80 rounded bg-zinc-900" />
        <div className="h-32 rounded-xl bg-zinc-900" />
        <div className="h-96 rounded-xl bg-zinc-900" />
      </div>
    );
  }

  if (error || !run) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-6 text-sm text-rose-300">
        {error || 'Run not found'}
      </div>
    );
  }

  const isActive = run.status === 'running' || run.status === 'queued';
  const passedCount = tests.filter((t) => t.status === 'passed').length;
  const recoveredCount = tests.filter(
    (t) => t.recoveryStatus === 'recovered'
  ).length;
  const totalElements = pages.reduce((sum, p) => sum + p.elements.length, 0);

  const isAuthenticated = isAuthenticatedRunConfig(
    run.configuration.auth ?? null,
    run.report?.summary ?? null
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-xl font-bold tracking-tight text-zinc-100 break-all">
              {run.targetUrl}
            </h1>
            <StatusBadge status={run.status} size="md" />
            {isAuthenticated && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-300 border border-emerald-500/35">
                <ShieldCheck className="h-3.5 w-3.5" /> Authenticated Run
              </span>
            )}
            {isActive && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-xs text-indigo-300 border border-indigo-500/30">
                <Radio className="h-3 w-3 animate-pulse" /> Live SSE Stream
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400 font-mono">
            <span>ID: {run.id}</span>
            <span>·</span>
            <span>Browser: {run.configuration.browser}</span>
            <span>·</span>
            <span>Duration: {formatDuration(run.duration)}</span>
            <span>·</span>
            <span>Started: {formatTimestamp(run.startedAt || run.createdAt)}</span>
          </div>
          {currentActivity && isActive && (
            <div className="text-xs text-indigo-300 pt-1">
              Current activity: {currentActivity}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isActive && (
            <button
              type="button"
              onClick={handleCancel}
              disabled={cancelling}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
            >
              <Square className="h-3.5 w-3.5" />
              {cancelling ? 'Cancelling...' : 'Cancel Run'}
            </button>
          )}
          {run.report && (
            <>
              <a
                href={api.getHtmlReportUrl(run.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:border-indigo-500/50"
              >
                <Download className="h-3.5 w-3.5" /> HTML Report
              </a>
              <a
                href={api.getJsonReportUrl(run.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:border-indigo-500/50"
              >
                <FileJson className="h-3.5 w-3.5" /> JSON Report
              </a>
            </>
          )}
        </div>
      </div>

      {/* 7-Agent LangGraph Pipeline */}
      <div className="space-y-2">
        <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
          LangGraph Multi-Agent Pipeline
        </div>
        <AgentPipelineGrid agents={run.agentExecutions} />
      </div>

      {/* Quick Summary Bar */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 px-4 py-2.5">
          <div className="text-[11px] text-zinc-500">Explored Pages</div>
          <div className="text-lg font-bold text-zinc-100">{pages.length}</div>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 px-4 py-2.5">
          <div className="text-[11px] text-zinc-500">Discovered Elements</div>
          <div className="text-lg font-bold text-zinc-100">{totalElements}</div>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 px-4 py-2.5">
          <div className="text-[11px] text-zinc-500">Passed Tests</div>
          <div className="text-lg font-bold text-emerald-400">{passedCount}</div>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 px-4 py-2.5">
          <div className="text-[11px] text-zinc-500">Original Failures</div>
          <div className="text-lg font-bold text-rose-400">
            {failedTests.length}
          </div>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 px-4 py-2.5">
          <div className="text-[11px] text-zinc-500">Recovered</div>
          <div className="text-lg font-bold text-amber-400">
            {recoveredCount}
          </div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-zinc-800">
        {(
          [
            { key: 'monitor', label: 'Live Monitor & Logs', icon: Terminal },
            {
              key: 'exploration',
              label: `Exploration (${pages.length})`,
              icon: Globe,
            },
            {
              key: 'tests',
              label: `Test Results (${tests.length})`,
              icon: ListChecks,
            },
            {
              key: 'failures',
              label: `Failure Analysis (${failedTests.length})`,
              icon: AlertOctagon,
            },
            { key: 'report', label: 'Run Report', icon: FileBarChart2 },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
                active
                  ? 'border-indigo-500 text-indigo-300'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {activeTab === 'monitor' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 flex flex-col h-[460px]">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-zinc-100">
                Real-Time Agent Event Feed
              </h3>
              <span className="text-xs text-zinc-500">
                {liveEvents.length} event(s)
              </span>
            </div>
            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {liveEvents.length === 0 ? (
                <div className="text-xs text-zinc-500 py-8 text-center">
                  {isActive
                    ? 'Connected to SSE stream. Waiting for agent events...'
                    : 'No live events buffered for this historical run; inspect Execution Logs beside.'}
                </div>
              ) : (
                [...liveEvents].reverse().map((evt) => (
                  <div
                    key={evt.id}
                    className="rounded-lg border border-zinc-800/80 bg-zinc-950/70 p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between text-[11px] text-zinc-500">
                      <span className="font-mono text-indigo-400">
                        {evt.type}
                      </span>
                      <span>{formatTimestamp(evt.timestamp)}</span>
                    </div>
                    <div className="mt-1 text-zinc-200">{evt.message}</div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 flex flex-col h-[460px]">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-zinc-100">
                Execution Logs
              </h3>
              <select
                value={logLevelFilter}
                onChange={(e) => setLogLevelFilter(e.target.value)}
                className="rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-300"
              >
                <option value="all">All Levels</option>
                <option value="info">Info</option>
                <option value="warn">Warn</option>
                <option value="error">Error</option>
                <option value="debug">Debug</option>
              </select>
            </div>
            <div className="flex-1 overflow-y-auto rounded-lg bg-zinc-950 p-3 font-mono text-xs space-y-1.5 border border-zinc-800">
              {filteredLogs.length === 0 ? (
                <div className="text-zinc-500">No logs recorded yet.</div>
              ) : (
                filteredLogs.map((log, i) => (
                  <div key={log.id || i} className="leading-relaxed">
                    <span className="text-zinc-500">
                      [{new Date(log.timestamp).toLocaleTimeString()}]
                    </span>{' '}
                    <span
                      className={
                        log.level === 'error'
                          ? 'text-rose-400'
                          : log.level === 'warn'
                            ? 'text-amber-400'
                            : log.level === 'debug'
                              ? 'text-zinc-500'
                              : 'text-emerald-400'
                      }
                    >
                      {log.level.toUpperCase()}
                    </span>{' '}
                    {log.agentName && (
                      <span className="text-indigo-400">[{log.agentName}] </span>
                    )}
                    <span className="text-zinc-200">{log.message}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'exploration' && (
        <div className="space-y-6">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
            <input
              type="text"
              value={elementQuery}
              onChange={(e) => setElementQuery(e.target.value)}
              placeholder="Search discovered elements by role, name, label, placeholder, or type..."
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 pl-9 pr-3 py-2 text-sm text-zinc-100 placeholder-zinc-500"
            />
          </div>

          {pages.length === 0 ? (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-8 text-center text-sm text-zinc-500">
              No discovered pages persisted yet.
            </div>
          ) : (
            pages.map((p) => {
              const q = elementQuery.trim().toLowerCase();
              const filteredElements = p.elements.filter((el) => {
                if (!q) return true;
                return (
                  el.elementType.toLowerCase().includes(q) ||
                  (el.role || '').toLowerCase().includes(q) ||
                  (el.accessibleName || '').toLowerCase().includes(q) ||
                  (el.label || '').toLowerCase().includes(q) ||
                  (el.placeholder || '').toLowerCase().includes(q) ||
                  (el.visibleText || '').toLowerCase().includes(q)
                );
              });

              return (
                <div
                  key={p.id}
                  className="rounded-xl border border-zinc-800 bg-zinc-900/50 overflow-hidden"
                >
                  <div className="flex flex-col gap-3 border-b border-zinc-800 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <div className="text-sm font-semibold text-zinc-100">
                        {p.title}
                      </div>
                      <div className="font-mono text-xs text-indigo-400 break-all">
                        {p.url}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-3 text-xs text-zinc-400">
                        <span>Depth: {p.depth}</span>
                        <span>Elements: {p.elements.length}</span>
                        <span>Forms: {p.pageMetadata.formCount ?? 0}</span>
                        <span>Inputs: {p.pageMetadata.inputCount ?? 0}</span>
                        <span>Buttons: {p.pageMetadata.buttonCount ?? 0}</span>
                      </div>
                    </div>
                    {p.pageMetadata.screenshotPath && (
                      <a
                        href={p.pageMetadata.screenshotPath}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-200 hover:border-indigo-500"
                      >
                        <ImageIcon className="h-3.5 w-3.5" /> View Screenshot
                      </a>
                    )}
                  </div>

                  <div className="overflow-x-auto max-h-96 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-zinc-950 text-zinc-400 border-b border-zinc-800">
                        <tr>
                          <th className="px-4 py-2.5">ID</th>
                          <th className="px-4 py-2.5">Type / Role</th>
                          <th className="px-4 py-2.5">Accessible Name / Label</th>
                          <th className="px-4 py-2.5">Primary Locator</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/60">
                        {filteredElements.map((el) => (
                          <tr key={el.id} className="hover:bg-zinc-900/70">
                            <td className="px-4 py-2 font-mono text-zinc-400">
                              {el.elementKey}
                            </td>
                            <td className="px-4 py-2">
                              <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-zinc-200">
                                {el.elementType}
                              </span>
                              {el.role && (
                                <span className="ml-1.5 text-zinc-500">
                                  role={el.role}
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-2 text-zinc-200">
                              {el.accessibleName ||
                                el.label ||
                                el.placeholder ||
                                el.visibleText ||
                                '—'}
                            </td>
                            <td className="px-4 py-2 font-mono text-zinc-400">
                              {el.locatorMetadata[0]
                                ? `${el.locatorMetadata[0].strategy}: ${el.locatorMetadata[0].value}`
                                : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {activeTab === 'tests' && (
        <div className="space-y-3">
          {tests.length === 0 ? (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-8 text-center text-sm text-zinc-500">
              No test cases generated or executed yet.
            </div>
          ) : (
            tests.map((tc) => {
              const expanded = Boolean(expandedTests[tc.id]);
              return (
                <div
                  key={tc.id}
                  className="rounded-xl border border-zinc-800 bg-zinc-900/50 overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedTests((prev) => ({
                        ...prev,
                        [tc.id]: !prev[tc.id],
                      }))
                    }
                    className="flex w-full items-center justify-between gap-4 p-4 text-left hover:bg-zinc-900/80"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      {expanded ? (
                        <ChevronDown className="mt-0.5 h-4 w-4 text-zinc-400 flex-shrink-0" />
                      ) : (
                        <ChevronRight className="mt-0.5 h-4 w-4 text-zinc-400 flex-shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-xs text-indigo-400">
                            {tc.testId}
                          </span>
                          <span className="font-semibold text-sm text-zinc-100">
                            {tc.name}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-zinc-400">
                          {tc.description}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-shrink-0 flex-wrap">
                      <StatusBadge status={tc.priority} />
                      <span className="text-[11px] text-zinc-500">Original:</span>
                      <StatusBadge status={tc.status} />
                      {tc.recoveryStatus !== 'not_needed' && (
                        <>
                          <span className="text-[11px] text-zinc-500">Recovery:</span>
                          <StatusBadge status={tc.recoveryStatus} />
                        </>
                      )}
                      <span className="text-[11px] text-zinc-500">Final:</span>
                      <StatusBadge
                        status={
                          tc.recoveryStatus === 'recovered' ? 'recovered' : tc.status
                        }
                      />
                      <span className="font-mono text-xs text-zinc-400 w-16 text-right">
                        {formatDuration(tc.duration)}
                      </span>
                    </div>
                  </button>

                  {expanded && (
                    <div className="border-t border-zinc-800 bg-zinc-950/60 p-4 space-y-4">
                      {(() => {
                        const firstTarget = tc.steps[0]?.target as
                          | {
                              _requiredState?: string;
                              _preconditions?: string[];
                            }
                          | null
                          | undefined;
                        if (
                          !firstTarget?._requiredState &&
                          !firstTarget?._preconditions?.length
                        ) {
                          return null;
                        }
                        return (
                          <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3 text-xs space-y-1">
                            {firstTarget._requiredState && (
                              <div>
                                <span className="text-zinc-500">Required State:</span>{' '}
                                <span className="text-zinc-200">
                                  {firstTarget._requiredState}
                                </span>
                              </div>
                            )}
                            {firstTarget._preconditions &&
                              firstTarget._preconditions.length > 0 && (
                                <div>
                                  <span className="text-zinc-500">Preconditions:</span>{' '}
                                  <span className="text-zinc-300">
                                    {firstTarget._preconditions.join('; ')}
                                  </span>
                                </div>
                              )}
                          </div>
                        );
                      })()}
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-zinc-800 text-zinc-400">
                              <th className="py-2 pr-3">#</th>
                              <th className="py-2 pr-3">Phase</th>
                              <th className="py-2 pr-3">Action</th>
                              <th className="py-2 pr-3">Expected</th>
                              <th className="py-2 pr-3">Actual</th>
                              <th className="py-2 pr-3">Locator</th>
                              <th className="py-2 pr-3">Status</th>
                              <th className="py-2">Time</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-800/60">
                            {tc.steps.map((s) => {
                              const phase =
                                (s.target as { _phase?: string } | null)?._phase ||
                                (s.action === 'assert' ? 'assertion' : 'main');
                              return (
                              <tr key={s.id}>
                                <td className="py-2 pr-3 font-mono text-zinc-500">
                                  {s.stepNumber}
                                </td>
                                <td className="py-2 pr-3">
                                  <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] uppercase text-indigo-300">
                                    {phase}
                                  </span>
                                </td>
                                <td className="py-2 pr-3 font-mono text-zinc-200">
                                  {s.action}
                                  {s.input ? `("${s.input}")` : ''}
                                </td>
                                <td className="py-2 pr-3 text-zinc-300">
                                  {s.expectedResult}
                                </td>
                                <td className="py-2 pr-3 text-zinc-300">
                                  {s.actualResult || '—'}
                                  {s.errorMessage && (
                                    <div className="mt-1 text-rose-400">
                                      {s.errorMessage}
                                    </div>
                                  )}
                                </td>
                                <td className="py-2 pr-3 font-mono text-zinc-400">
                                  {s.resolvedStrategy || '—'}
                                </td>
                                <td className="py-2 pr-3">
                                  <StatusBadge status={s.status} />
                                </td>
                                <td className="py-2 font-mono text-zinc-400">
                                  {formatDuration(s.durationMs)}
                                </td>
                              </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {tc.screenshots.length > 0 && (
                        <div>
                          <div className="text-xs font-medium text-zinc-400 mb-2">
                            Captured Screenshots
                          </div>
                          <div className="flex flex-wrap gap-3">
                            {tc.screenshots.map((shot) => (
                              <a
                                key={shot.id}
                                href={shot.publicUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="group block w-52 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900"
                              >
                                <img
                                  src={shot.publicUrl}
                                  alt={shot.label}
                                  className="h-32 w-full object-cover group-hover:opacity-90"
                                />
                                <div className="px-2 py-1 text-[11px] text-zinc-400 truncate">
                                  {shot.label}
                                </div>
                              </a>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {activeTab === 'failures' && (
        <div className="space-y-4">
          {failedTests.length === 0 ? (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-8 text-center text-sm text-zinc-500">
              No failed tests in this run.
            </div>
          ) : (
            failedTests.map((ft) => {
              const analysis = ft.failureAnalysis;
              const failedStep = ft.steps.find(
                (s) => s.stepNumber === (analysis?.failedStepNumber ?? 1)
              );
              const shot = ft.screenshots[0];

              return (
                <div
                  key={ft.id}
                  className="rounded-xl border border-rose-500/30 bg-zinc-900/60 p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono text-xs text-rose-400">
                        {ft.testId}
                      </span>
                      <h3 className="text-base font-semibold text-zinc-100">
                        {ft.name}
                      </h3>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      {analysis && (
                        <span className="rounded-full border border-rose-500/30 bg-rose-500/15 px-2.5 py-0.5 text-xs font-medium text-rose-300">
                          {formatCategoryLabel(analysis.category)}
                        </span>
                      )}
                      <span className="text-[11px] text-zinc-500">Original:</span>
                      <StatusBadge status={ft.status} />
                      <span className="text-[11px] text-zinc-500">Recovery:</span>
                      <StatusBadge status={ft.recoveryStatus} />
                      <span className="text-[11px] text-zinc-500">Final:</span>
                      <StatusBadge
                        status={
                          ft.recoveryStatus === 'recovered' ? 'recovered' : ft.status
                        }
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                    <div className="lg:col-span-2 space-y-3 text-xs">
                      <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                        <div className="text-zinc-400 font-medium">
                          Failed Step #{failedStep?.stepNumber ?? 1}:{' '}
                          <span className="font-mono text-zinc-200">
                            {failedStep?.action}
                          </span>
                        </div>
                        <div className="mt-1 text-rose-400 font-mono">
                          {failedStep?.errorMessage || ft.description}
                        </div>
                      </div>

                      {analysis ? (
                        <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950 p-3.5">
                          <div className="flex items-center justify-between text-zinc-400">
                            <span className="font-semibold text-zinc-200">
                              AI Failure Diagnosis
                            </span>
                            <span>
                              Certainty: {analysis.certainty.replace(/_/g, ' ')} ·
                              Confidence: {analysis.confidence}
                            </span>
                          </div>
                          <p className="text-zinc-200">{analysis.explanation}</p>
                          <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                            <div>
                              <span className="text-zinc-500">Expected:</span>{' '}
                              <span className="text-zinc-300">
                                {analysis.expected}
                              </span>
                            </div>
                            <div>
                              <span className="text-zinc-500">Actual:</span>{' '}
                              <span className="text-zinc-300">
                                {analysis.actual}
                              </span>
                            </div>
                          </div>
                          <div>
                            <span className="text-zinc-500">Root Cause:</span>{' '}
                            <span className="text-zinc-300">
                              {analysis.rootCause}
                            </span>
                          </div>
                          <div>
                            <span className="text-zinc-500">
                              Suggested Fix:
                            </span>{' '}
                            <span className="text-emerald-300">
                              {analysis.recommendation}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="text-zinc-500">
                          Failure analysis pending or unavailable.
                        </div>
                      )}

                      {ft.recoveryAttempts.length > 0 && (
                        <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 space-y-1.5">
                          <div className="font-semibold text-zinc-200">
                            Recovery Attempts
                          </div>
                          {ft.recoveryAttempts.map((ra) => (
                            <div
                              key={ra.id}
                              className="flex items-center justify-between text-zinc-300"
                            >
                              <span>
                                Attempt #{ra.attemptNumber} ({ra.strategy}):{' '}
                                {ra.result}
                              </span>
                              <StatusBadge status={ra.status} />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      {shot ? (
                        <a
                          href={shot.publicUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="block overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950"
                        >
                          <img
                            src={shot.publicUrl}
                            alt={shot.label}
                            className="w-full object-cover"
                          />
                          <div className="px-3 py-1.5 text-[11px] text-zinc-400">
                            {shot.label}
                          </div>
                        </a>
                      ) : (
                        <div className="flex h-40 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-xs text-zinc-500">
                          No failure screenshot captured
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {activeTab === 'report' && (
        <div className="space-y-6">
          {run.report || tests.length > 0 || run.status === 'failed' ? (
            <RunReportView
              run={run}
              tests={tests}
              pages={pages}
              reportData={reportData as RawTestReportData | null}
            />
          ) : (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-8 text-center text-sm text-zinc-500">
              Report will appear once test execution and the Report Generator agent complete.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
