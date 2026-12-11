import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Code2,
  Download,
  ExternalLink,
  FileJson,
  FileText,
  Globe,
  Info,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { api } from '../services/api';
import { formatDuration, formatTimestamp } from '../utils/format';
import {
  buildHumanRunReport,
  exportReadableHtmlReport,
  exportReadableMarkdownReport,
  type HumanRunReport,
  type HumanTestCaseCard,
  type HumanTestFilterBucket,
  type RawTestReportData,
} from '../utils/humanReport';
import type {
  DiscoveredPageDto,
  RunDetailsDto,
  TestCaseDto,
} from '../types/api';
import { StatusBadge } from './StatusBadge';

interface RunReportViewProps {
  run: RunDetailsDto;
  tests: TestCaseDto[];
  pages: DiscoveredPageDto[];
  reportData: RawTestReportData | null;
}

function downloadBlob(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function CardStatusPill({
  status,
}: {
  status: HumanTestCaseCard['displayStatus'];
}) {
  const styles: Record<
    HumanTestCaseCard['displayStatus'],
    { wrap: string; icon: JSX.Element }
  > = {
    Passed: {
      wrap: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
      icon: <CheckCircle2 className="h-3.5 w-3.5" />,
    },
    'Auto-Healed': {
      wrap: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
      icon: <RefreshCw className="h-3.5 w-3.5" />,
    },
    Failed: {
      wrap: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
      icon: <XCircle className="h-3.5 w-3.5" />,
    },
    'Environment Blocked': {
      wrap: 'bg-orange-500/10 text-orange-300 border-orange-500/30',
      icon: <WifiOff className="h-3.5 w-3.5" />,
    },
    'Needs Review (Incomplete Check)': {
      wrap: 'bg-amber-500/10 text-amber-200 border-amber-500/30',
      icon: <AlertTriangle className="h-3.5 w-3.5" />,
    },
  };

  const current = styles[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${current.wrap}`}
    >
      {current.icon}
      <span>{status}</span>
    </span>
  );
}

function HumanTestCard({
  card,
  showDevDetails,
}: {
  card: HumanTestCaseCard;
  showDevDetails: boolean;
}) {
  const visibleScreenshots = useMemo(() => {
    if (showDevDetails) return card.screenshots;
    // In default Human Summary mode, show inline screenshots only when an issue/recovery occurred.
    if (card.filterBucket === 'passed') return [];
    const failureShots = card.screenshots.filter((s) => s.isFailureOrRecovery);
    return failureShots.length > 0 ? failureShots : card.screenshots;
  }, [card.screenshots, card.filterBucket, showDevDetails]);

  return (
    <article
      className={`rounded-xl border bg-zinc-900/55 p-5 space-y-4 transition-colors ${
        card.displayStatus === 'Needs Review (Incomplete Check)'
          ? 'border-amber-500/30'
          : card.filterBucket === 'failed'
            ? 'border-rose-500/30'
            : card.filterBucket === 'environment_blocked'
              ? 'border-orange-500/30'
              : card.filterBucket === 'auto_healed'
                ? 'border-amber-500/30'
                : 'border-zinc-800'
      }`}
    >
      {/* Card Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {showDevDetails && (
              <span className="font-mono text-xs font-semibold text-indigo-400">
                {card.testId}
              </span>
            )}
            <h4 className="text-base font-semibold text-zinc-100">
              {card.title}
            </h4>
            <span className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-[11px] text-zinc-400">
              {card.pageLabel}
            </span>
          </div>
          <p className="text-sm text-zinc-400 leading-relaxed">
            <span className="font-medium text-zinc-300">What we checked:</span>{' '}
            {card.goal}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
          <StatusBadge status={card.priority} />
          <CardStatusPill status={card.displayStatus} />
          <span className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-xs text-zinc-400">
            <Clock className="h-3 w-3 text-zinc-500" />
            {formatDuration(card.durationMs)}
          </span>
        </div>
      </div>

      {/* Step-by-Step Story (Clean Numbered Plain-English Bullets) */}
      <div className="rounded-lg border border-zinc-800/90 bg-zinc-950/75 p-4 space-y-2.5">
        <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
          Step-by-step story
        </div>
        <ol className="space-y-2">
          {card.story.map((item, idx) => (
            <li
              key={`story-${idx}`}
              className="flex items-start gap-2.5 text-xs leading-relaxed"
            >
              <span
                className={`mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                  item.status === 'failed'
                    ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                    : item.status === 'passed'
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                      : item.status === 'skipped'
                        ? 'bg-zinc-800 text-zinc-500 border border-zinc-700'
                        : 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30'
                }`}
              >
                {idx + 1}
              </span>
              <div className="min-w-0 pt-0.5">
                <span
                  className={
                    item.status === 'failed'
                      ? 'text-rose-200 font-medium'
                      : item.status === 'skipped'
                        ? 'text-zinc-500'
                        : 'text-zinc-200'
                  }
                >
                  {item.text}
                </span>
                {showDevDetails && item.detail && (
                  <div className="mt-0.5 font-mono text-[11px] text-rose-300/90 break-words">
                    {item.detail}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      </div>

      {/* Self-Healing Callout */}
      {card.recoveryCallout && (
        <div className="rounded-lg border border-amber-500/35 bg-amber-950/25 p-3.5 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
              <Sparkles className="h-3.5 w-3.5" />
              {card.recoveryCallout.title}
            </div>
            {showDevDetails && (
              <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] capitalize text-amber-200">
                {card.recoveryCallout.strategyLabel}
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-200 leading-relaxed">
            <span className="font-medium text-amber-200">What happened:</span>{' '}
            {card.recoveryCallout.whatBroke}
          </p>
          <p className="text-xs text-emerald-200 leading-relaxed">
            <span className="font-medium text-emerald-300">
              How TestForge fixed it:
            </span>{' '}
            {card.recoveryCallout.howFixed}
          </p>
        </div>
      )}

      {/* Plain-English Failure / Incomplete Callout */}
      {card.failureCallout && (
        <div
          className={`rounded-lg border p-3.5 space-y-1.5 ${
            card.failureCallout.failureKind === 'environment_timeout'
              ? 'border-orange-500/35 bg-orange-950/25'
              : card.failureCallout.failureKind === 'incomplete_coverage'
                ? 'border-amber-500/35 bg-amber-950/25'
                : 'border-rose-500/35 bg-rose-950/25'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                card.failureCallout.failureKind === 'environment_timeout'
                  ? 'text-orange-300'
                  : card.failureCallout.failureKind === 'incomplete_coverage'
                    ? 'text-amber-300'
                    : 'text-rose-300'
              }`}
            >
              {card.failureCallout.failureKind === 'environment_timeout' ? (
                <WifiOff className="h-3.5 w-3.5" />
              ) : card.failureCallout.failureKind === 'incomplete_coverage' ? (
                <AlertTriangle className="h-3.5 w-3.5" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5" />
              )}
              {card.failureCallout.classification}
            </div>
            {showDevDetails && card.failureCallout.confidence && (
              <span className="text-[11px] text-zinc-400">
                Confidence: {card.failureCallout.confidence}
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-100 leading-relaxed">
            {card.failureCallout.explanation}
          </p>
          <p className="text-xs text-emerald-300 leading-relaxed">
            <span className="font-semibold">Suggested next step:</span>{' '}
            {card.failureCallout.recommendation}
          </p>
        </div>
      )}

      {/* Inline Failure / Recovery Screenshots */}
      {visibleScreenshots.length > 0 && (
        <div className="space-y-2">
          <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
            Visual Evidence ({visibleScreenshots.length})
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visibleScreenshots.map((shot) => (
              <a
                key={shot.url}
                href={shot.url}
                target="_blank"
                rel="noreferrer"
                className="group overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950 hover:border-indigo-500/50 transition-colors"
              >
                <img
                  src={shot.url}
                  alt={shot.label}
                  className="h-36 w-full object-cover object-top group-hover:opacity-90"
                />
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] text-zinc-400">
                  <span className="truncate">{shot.label}</span>
                  <ExternalLink className="h-3 w-3 flex-shrink-0 text-zinc-500 group-hover:text-indigo-400" />
                </div>
              </a>
            ))}
          </div>
        </div>
      )}

      {/* Developer Telemetry Panel (ONLY rendered when Show Developer Details toggle is ON) */}
      {showDevDetails && (
        <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-4 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-indigo-300">
              <Code2 className="h-3.5 w-3.5" />
              Developer Telemetry
            </span>
            {card.cosmeticNoiseLabel && (
              <details className="group inline-block">
                <summary className="cursor-pointer list-none inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-0.5 text-[11px] text-zinc-400 hover:border-zinc-700 hover:text-zinc-300">
                  <Info className="h-3 w-3 text-zinc-500" />
                  <span>{card.cosmeticNoiseLabel}</span>
                </summary>
                <div className="mt-2 rounded-lg border border-zinc-800 bg-zinc-900 p-2.5 text-[11px] font-mono text-zinc-400 space-y-1 max-w-2xl">
                  {card.technicalDetails.cosmeticDiagnostics.map((diag, idx) => (
                    <div key={idx} className="break-all">
                      [{diag.category}] {diag.message}
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>

          {card.technicalDetails.executionStateBeforeTest && (
            <div className="space-y-1">
              <div className="font-semibold text-zinc-300">
                executionStateBeforeTest
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-4 rounded border border-zinc-800/80 bg-zinc-900/50 p-2.5 font-mono text-[11px] text-zinc-400">
                <div className="sm:col-span-2 truncate">
                  url: {card.technicalDetails.executionStateBeforeTest.url}
                </div>
                <div>
                  isolation:{' '}
                  {card.technicalDetails.executionStateBeforeTest.isolationMode}
                </div>
                <div>
                  domHash:{' '}
                  {card.technicalDetails.executionStateBeforeTest.domHash}
                </div>
              </div>
            </div>
          )}

          {card.technicalDetails.completenessIssues.length > 0 && (
            <div className="space-y-1">
              <div className="font-semibold text-amber-300">
                Completeness Validation Notes
              </div>
              <ul className="list-disc pl-5 text-amber-200/90 space-y-0.5">
                {card.technicalDetails.completenessIssues.map((issue, idx) => (
                  <li key={idx}>{issue}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="font-semibold text-zinc-300">
              Step Locators & Attempted Strategies
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left font-mono text-[11px]">
                <thead>
                  <tr className="border-b border-zinc-800 text-zinc-500">
                    <th className="py-1.5 pr-3">#</th>
                    <th className="py-1.5 pr-3">Phase</th>
                    <th className="py-1.5 pr-3">Action</th>
                    <th className="py-1.5 pr-3">resolvedStrategy</th>
                    <th className="py-1.5 pr-3">attemptedStrategies</th>
                    <th className="py-1.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {card.technicalDetails.steps.map((st) => (
                    <tr key={st.stepNumber}>
                      <td className="py-1.5 pr-3 text-zinc-500">
                        {st.stepNumber}
                      </td>
                      <td className="py-1.5 pr-3 text-indigo-300">{st.phase}</td>
                      <td className="py-1.5 pr-3 text-zinc-200">{st.action}</td>
                      <td className="py-1.5 pr-3 text-emerald-300 break-all">
                        {st.resolvedStrategy || '—'}
                      </td>
                      <td className="py-1.5 pr-3 text-zinc-400 break-all">
                        {st.attemptedStrategies.length > 0
                          ? st.attemptedStrategies.join(' | ')
                          : '—'}
                      </td>
                      <td className="py-1.5 text-zinc-300">{st.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {card.technicalDetails.recoveryAttempts.length > 0 && (
            <div className="space-y-1.5">
              <div className="font-semibold text-zinc-300">
                Recovery Locator Trace
              </div>
              <div className="space-y-1.5 font-mono text-[11px] text-zinc-400">
                {card.technicalDetails.recoveryAttempts.map((ra) => (
                  <div
                    key={`${ra.attemptNumber}-${ra.strategy}`}
                    className="rounded border border-zinc-800 bg-zinc-900/60 p-2 space-y-0.5"
                  >
                    <div className="text-zinc-200">
                      Attempt #{ra.attemptNumber} ({ra.strategy}) — {ra.status}
                    </div>
                    {ra.originalLocator && (
                      <div>originalLocator: {ra.originalLocator}</div>
                    )}
                    {ra.proposedLocator && (
                      <div>proposedLocator: {ra.proposedLocator}</div>
                    )}
                    {ra.actualRecoveryLocator && (
                      <div>actualRecoveryLocator: {ra.actualRecoveryLocator}</div>
                    )}
                    {ra.resolvedStrategy && (
                      <div>resolvedStrategy: {ra.resolvedStrategy}</div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {(card.technicalDetails.consoleErrors.length > 0 ||
            card.technicalDetails.networkErrors.length > 0 ||
            card.technicalDetails.relevantDiagnostics.length > 0) && (
            <div className="space-y-1.5">
              <div className="font-semibold text-zinc-300">
                Raw Console & Network Logs
              </div>
              <div className="max-h-48 overflow-y-auto rounded border border-zinc-800 bg-zinc-900/60 p-2.5 font-mono text-[11px] text-zinc-400 space-y-1">
                {card.technicalDetails.relevantDiagnostics.map((d, idx) => (
                  <div key={`diag-${idx}`} className="text-rose-300 break-all">
                    [{d.category}] {d.message}
                  </div>
                ))}
                {card.technicalDetails.consoleErrors.map((err, idx) => (
                  <div key={`con-${idx}`} className="break-all">
                    [console] {err}
                  </div>
                ))}
                {card.technicalDetails.networkErrors.map((err, idx) => (
                  <div key={`net-${idx}`} className="break-all">
                    [network] {err}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </article>
  );
}

export function RunReportView({
  run,
  tests,
  pages,
  reportData,
}: RunReportViewProps) {
  const [filter, setFilter] = useState<HumanTestFilterBucket>('all');
  const [showDevDetails, setShowDevDetails] = useState(false);

  const humanReport: HumanRunReport = useMemo(
    () =>
      buildHumanRunReport({
        runId: run.id,
        targetUrl: run.targetUrl,
        durationMs: run.duration,
        runStatus: run.status,
        authConfig: run.configuration.auth ?? null,
        reportData,
        reportSummary: run.report?.summary ?? null,
        tests,
        pages,
        screenshots: run.screenshots,
      }),
    [run, tests, pages, reportData]
  );

  const filteredCards = useMemo(() => {
    if (filter === 'all') return humanReport.testCards;
    return humanReport.testCards.filter((card) => card.filterBucket === filter);
  }, [humanReport.testCards, filter]);

  const filterTabs: Array<{
    key: HumanTestFilterBucket;
    label: string;
    count: number;
  }> = [
    { key: 'all', label: 'All', count: humanReport.testCards.length },
    {
      key: 'passed',
      label: 'Passed',
      count: humanReport.metrics.passedCount,
    },
    {
      key: 'auto_healed',
      label: 'Auto-Healed',
      count: humanReport.metrics.autoHealedCount,
    },
    {
      key: 'failed',
      label: 'Needs Review / Failed',
      count:
        humanReport.metrics.failedCount + humanReport.metrics.incompleteCount,
    },
    {
      key: 'environment_blocked',
      label: 'Environment Blocked',
      count: humanReport.metrics.envBlockedCount,
    },
  ];

  const handleDownloadMarkdown = () => {
    const md = exportReadableMarkdownReport(humanReport);
    downloadBlob(
      md,
      `testforge-summary-${run.id}.md`,
      'text/markdown;charset=utf-8'
    );
  };

  const handleDownloadReadableHtml = () => {
    const html = exportReadableHtmlReport(humanReport);
    downloadBlob(
      html,
      `testforge-summary-${run.id}.html`,
      'text/html;charset=utf-8'
    );
  };

  return (
    <div className="space-y-6">
      {/* Top Executive Verdict Banner & Controls */}
      <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6 space-y-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-2 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-indigo-300">
                Human Summary
              </div>
              {humanReport.authenticated && (
                <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Authenticated Run
                </div>
              )}
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-zinc-100 leading-snug">
              {humanReport.executiveVerdict}
            </h2>
            <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400">
              <span>
                App Type:{' '}
                <strong className="text-zinc-200 font-medium">
                  {humanReport.inferredDomain}
                </strong>
              </span>
              <span>·</span>
              <span>Duration: {formatDuration(humanReport.durationMs)}</span>
              {run.report && (
                <>
                  <span>·</span>
                  <span>
                    Finished {formatTimestamp(run.report.generatedAt)}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Top-level Mode Switch & Export Actions */}
          <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={showDevDetails}
              onClick={() => setShowDevDetails((prev) => !prev)}
              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                showDevDetails
                  ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-200'
                  : 'border-zinc-700 bg-zinc-950 text-zinc-300 hover:border-zinc-600'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>Show Developer Details</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  showDevDetails
                    ? 'bg-indigo-500 text-white'
                    : 'bg-zinc-800 text-zinc-400'
                }`}
              >
                {showDevDetails ? 'ON' : 'OFF'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleDownloadMarkdown}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors"
            >
              <FileText className="h-3.5 w-3.5" />
              Export Summary (.md)
            </button>
            <button
              type="button"
              onClick={handleDownloadReadableHtml}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-indigo-500 transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              HTML
            </button>
            {run.report && (
              <a
                href={api.getJsonReportUrl(run.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-indigo-500 transition-colors"
              >
                <FileJson className="h-3.5 w-3.5" />
                JSON
              </a>
            )}
          </div>
        </div>

        {/* Pass Rate & Completeness Score Bars (shown when checks executed) */}
        {humanReport.testCards.length > 0 && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-zinc-800 bg-zinc-950/75 p-4 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-300">Checks Passed</span>
                <span className="font-bold text-emerald-400">
                  {humanReport.metrics.passRatePercent}%
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all"
                  style={{ width: `${humanReport.metrics.passRatePercent}%` }}
                />
              </div>
              {showDevDetails && (
                <div className="text-[11px] font-mono text-zinc-500">
                  {humanReport.passRateFormula}
                </div>
              )}
            </div>

            <div className="rounded-lg border border-zinc-800 bg-zinc-950/75 p-4 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-300">
                  Check Completeness
                </span>
                <span className="font-bold text-indigo-300">
                  {humanReport.metrics.completenessRatePercent}%
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full rounded-full bg-indigo-500 transition-all"
                  style={{
                    width: `${humanReport.metrics.completenessRatePercent}%`,
                  }}
                />
              </div>
            </div>
          </div>
        )}

        {/* "What Was Tested" Page-by-Page Breakdown */}
        {humanReport.pageSummaries.length > 0 && (
          <div className="space-y-2.5 pt-1">
            <div className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
              <Globe className="h-3.5 w-3.5 text-indigo-400" />
              What Was Tested ({humanReport.pageSummaries.length}{' '}
              {humanReport.pageSummaries.length === 1 ? 'page' : 'pages'})
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {humanReport.pageSummaries.map((page) => (
                <div
                  key={`${page.pathLabel}-${page.pageName}`}
                  className="rounded-lg border border-zinc-800 bg-zinc-950/80 p-3 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-100 truncate">
                      {page.pageName}
                    </span>
                    <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[11px] text-indigo-300 border border-zinc-800 flex-shrink-0">
                      {page.pathLabel}
                    </span>
                  </div>
                  <div className="text-xs text-zinc-400">
                    {page.summaryText}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Quick Status Filter Tabs (hidden when run halted before generating checks) */}
        {humanReport.testCards.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-2 border-t border-zinc-800">
            {filterTabs.map((tab) => {
              const active = filter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFilter(tab.key)}
                  className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-200'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                      active
                        ? 'bg-indigo-500/30 text-indigo-100'
                        : 'bg-zinc-800 text-zinc-300'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Actionable Next-Step Card when Exploration Halted Early */}
      {humanReport.earlyStop && (
        <section
          className={`rounded-xl border p-6 space-y-4 ${
            humanReport.earlyStop.kind === 'waf_block'
              ? 'border-amber-500/40 bg-amber-950/20'
              : 'border-orange-500/40 bg-orange-950/20'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 text-base font-semibold text-amber-200">
              {humanReport.earlyStop.kind === 'waf_block' ? (
                <ShieldAlert className="h-5 w-5 text-amber-400" />
              ) : (
                <WifiOff className="h-5 w-5 text-orange-400" />
              )}
              <span>{humanReport.earlyStop.title}</span>
            </div>
            {showDevDetails && humanReport.earlyStop.technicalCode && (
              <span className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-zinc-300">
                {humanReport.earlyStop.technicalCode}
              </span>
            )}
          </div>

          <div className="space-y-1">
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Why this happened
            </div>
            <p className="text-sm text-zinc-100 leading-relaxed">
              {humanReport.earlyStop.whyHappened}
            </p>
          </div>

          <div className="space-y-2 rounded-lg border border-zinc-800/90 bg-zinc-950/75 p-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
              What you can do
            </div>
            <ul className="list-disc pl-5 space-y-1.5 text-xs text-zinc-200 leading-relaxed">
              {humanReport.earlyStop.whatYouCanDo.map((tip, idx) => (
                <li key={idx}>{tip}</li>
              ))}
            </ul>
          </div>

          {humanReport.earlyStop.screenshots.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                What TestForge Saw
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {humanReport.earlyStop.screenshots.map((shot) => (
                  <a
                    key={shot.url}
                    href={shot.url}
                    target="_blank"
                    rel="noreferrer"
                    className="group overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950 hover:border-indigo-500/50 transition-colors"
                  >
                    <img
                      src={shot.url}
                      alt={shot.label}
                      className="h-44 w-full object-cover object-top group-hover:opacity-90"
                    />
                    <div className="flex items-center justify-between gap-2 px-3 py-1.5 text-[11px] text-zinc-400">
                      <span className="truncate">{shot.label}</span>
                      <ExternalLink className="h-3 w-3 flex-shrink-0 text-zinc-500 group-hover:text-indigo-400" />
                    </div>
                  </a>
                ))}
              </div>
            </div>
          )}

          {showDevDetails && humanReport.earlyStop.technicalDetail && (
            <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 font-mono text-[11px] text-zinc-400 break-words">
              {humanReport.earlyStop.technicalDetail}
            </div>
          )}
        </section>
      )}

      {/* Human-Readable Test Case Cards */}
      {humanReport.testCards.length > 0 && (
        <section className="space-y-4">
          {filteredCards.length === 0 ? (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-8 text-center text-sm text-zinc-500">
              No checks match the selected filter.
            </div>
          ) : (
            filteredCards.map((card) => (
              <HumanTestCard
                key={card.id}
                card={card}
                showDevDetails={showDevDetails}
              />
            ))
          )}
        </section>
      )}

      {/* Recommendations & Friendly Coverage Scope Notice */}
      <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-4">
        {humanReport.recommendations.length > 0 && (
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
              Recommendations
            </h3>
            <ul className="list-disc pl-5 space-y-1 text-xs text-zinc-300">
              {humanReport.recommendations.map((rec, idx) => (
                <li key={idx}>{rec}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="rounded-lg border border-indigo-500/30 bg-indigo-950/25 p-3.5 text-xs text-indigo-200">
          <strong>Scope Note:</strong> {humanReport.coverageDisclaimer}
        </div>
      </section>

      {/* Developer-only Configuration & Raw JSON Report */}
      {showDevDetails && (
        <details className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 text-xs">
          <summary className="cursor-pointer font-semibold text-zinc-300">
            Run Configuration & Raw Report JSON
          </summary>
          <div className="mt-4 space-y-4">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div>
                <div className="text-zinc-500">Exploration Depth</div>
                <div className="text-zinc-200 font-medium">
                  {run.configuration.explorationDepth}
                </div>
              </div>
              <div>
                <div className="text-zinc-500">Max Pages</div>
                <div className="text-zinc-200 font-medium">
                  {run.configuration.maxPages}
                </div>
              </div>
              <div>
                <div className="text-zinc-500">Max Test Cases</div>
                <div className="text-zinc-200 font-medium">
                  {run.configuration.maxTestCases}
                </div>
              </div>
              <div>
                <div className="text-zinc-500">Recovery Enabled</div>
                <div className="text-zinc-200 font-medium">
                  {run.configuration.enableRecovery ? 'Yes' : 'No'}
                </div>
              </div>
            </div>

            {run.configuration.instructions && (
              <div>
                <div className="text-zinc-500">Custom Instructions</div>
                <div className="mt-1 text-zinc-300">
                  {run.configuration.instructions}
                </div>
              </div>
            )}

            {reportData && (
              <pre className="max-h-96 overflow-auto rounded-lg border border-zinc-800 bg-zinc-950 p-3 font-mono text-[11px] text-zinc-400">
                {JSON.stringify(reportData, null, 2)}
              </pre>
            )}
          </div>
        </details>
      )}
    </div>
  );
}
