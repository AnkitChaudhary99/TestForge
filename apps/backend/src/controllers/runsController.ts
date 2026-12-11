import fs from 'node:fs/promises';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { CreateRunRequestSchema } from '@testforge/shared';
import { env } from '../config/env.js';
import { prisma } from '../db/prisma.js';
import { runEventBus } from '../events/runEventBus.js';
import { HttpError } from '../middleware/errorHandler.js';
import { runOrchestrator } from '../services/runOrchestrator.js';

function getParamId(req: Request): string {
  const raw = req.params.id;
  const val = Array.isArray(raw) ? raw[0] : raw;
  if (!val) {
    throw new HttpError(400, 'Missing run id parameter');
  }
  return val;
}

function assertSafeStoragePath(targetPath: string): string {
  const resolvedStorage = path.resolve(env.storageDir);
  const resolvedTarget = path.resolve(targetPath);
  if (
    !resolvedTarget.startsWith(resolvedStorage + path.sep) &&
    resolvedTarget !== resolvedStorage
  ) {
    throw new HttpError(403, 'Access outside storage directory denied');
  }
  return resolvedTarget;
}

function buildUserRunScope(userId?: string) {
  return userId ? { OR: [{ userId }, { userId: null }] } : {};
}

async function assertRunAccessible(runId: string, userId?: string) {
  const run = await prisma.testRun.findUnique({ where: { id: runId } });
  if (!run) {
    throw new HttpError(404, `Test run "${runId}" not found`);
  }
  if (userId && run.userId && run.userId !== userId) {
    throw new HttpError(403, 'You do not have access to this test run');
  }
  return run;
}

export async function createRun(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const parsed = CreateRunRequestSchema.parse(req.body);
    const run = await runOrchestrator.createAndStartRun(parsed, req.user?.id);
    res.status(201).json({ success: true, data: run });
  } catch (err) {
    next(err);
  }
}

export async function listRuns(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : undefined;
    const scope = buildUserRunScope(req.user?.id);

    const runs = await prisma.testRun.findMany({
      where: {
        ...scope,
        ...(status && status !== 'all' ? { status } : {}),
        ...(search
          ? { targetUrl: { contains: search, mode: 'insensitive' } }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        testCases: {
          select: { status: true, recoveryStatus: true },
        },
        _count: {
          select: { discoveredPages: true },
        },
      },
    });

    const formatted = runs.map((r) => ({
      id: r.id,
      targetUrl: r.targetUrl,
      status: r.status,
      configuration: r.configuration,
      browser:
        (r.configuration as { browser?: string } | null)?.browser ?? 'chromium',
      startedAt: r.startedAt,
      completedAt: r.completedAt,
      durationMs: r.duration,
      createdAt: r.createdAt,
      totalTests: r.testCases.length,
      passedTests: r.testCases.filter((t) => t.status === 'passed').length,
      failedTests: r.testCases.filter((t) => t.status === 'failed').length,
      recoveredTests: r.testCases.filter(
        (t) => t.recoveryStatus === 'recovered'
      ).length,
      exploredPages: r._count.discoveredPages,
    }));

    res.json({ success: true, data: formatted });
  } catch (err) {
    next(err);
  }
}

export async function getRunById(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = getParamId(req);
    const run = await prisma.testRun.findUnique({
      where: { id },
      include: {
        agentExecutions: true,
        screenshots: { orderBy: { capturedAt: 'asc' } },
        report: true,
        _count: {
          select: {
            discoveredPages: true,
            testCases: true,
            logs: true,
          },
        },
      },
    });

    if (!run) {
      throw new HttpError(404, `Test run "${id}" not found`);
    }
    if (req.user?.id && run.userId && run.userId !== req.user.id) {
      throw new HttpError(403, 'You do not have access to this test run');
    }

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({ success: true, data: run });
  } catch (err) {
    next(err);
  }
}

export async function streamRunEvents(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = getParamId(req);
    await assertRunAccessible(id, req.user?.id);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (data: unknown) => {
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    // Replay recent buffered events so mid-run clients catch up immediately.
    const history = runEventBus.getHistory(id);
    for (const evt of history) {
      writeEvent(evt);
    }

    const unsubscribe = runEventBus.subscribe(id, (evt) => {
      writeEvent(evt);
    });

    const heartbeat = setInterval(() => {
      res.write(': heartbeat\n\n');
    }, 15000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
      res.end();
    });
  } catch (err) {
    next(err);
  }
}

export async function getRunTests(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = getParamId(req);
    await assertRunAccessible(id, req.user?.id);

    const tests = await prisma.testCase.findMany({
      where: { runId: id },
      orderBy: { testId: 'asc' },
      include: {
        steps: {
          orderBy: { stepNumber: 'asc' },
          include: { screenshots: true },
        },
        failureAnalysis: true,
        recoveryAttempts: { orderBy: { attemptNumber: 'asc' } },
        screenshots: { orderBy: { capturedAt: 'asc' } },
      },
    });

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({ success: true, data: tests });
  } catch (err) {
    next(err);
  }
}

export async function getRunExploration(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = getParamId(req);
    await assertRunAccessible(id, req.user?.id);

    const pages = await prisma.discoveredPage.findMany({
      where: { runId: id },
      orderBy: [{ depth: 'asc' }, { discoveredAt: 'asc' }],
      include: {
        elements: true,
      },
    });

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({ success: true, data: pages });
  } catch (err) {
    next(err);
  }
}

export async function getRunLogs(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = getParamId(req);
    await assertRunAccessible(id, req.user?.id);

    const logs = await prisma.executionLog.findMany({
      where: { runId: id },
      orderBy: { timestamp: 'asc' },
      take: 1000,
    });

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({ success: true, data: logs });
  } catch (err) {
    next(err);
  }
}

export async function getRunReportMetadata(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = getParamId(req);
    const report = await prisma.testReport.findUnique({
      where: { runId: id },
      include: { run: { select: { userId: true } } },
    });
    if (!report) {
      throw new HttpError(404, `Report for run "${id}" is not yet available`);
    }
    if (
      req.user?.id &&
      report.run?.userId &&
      report.run.userId !== req.user.id
    ) {
      throw new HttpError(403, 'You do not have access to this report');
    }
    if (report.runId !== id) {
      throw new HttpError(
        409,
        `Report record runId mismatch: expected "${id}", got "${report.runId}"`
      );
    }

    let reportJson: Record<string, unknown> | null = null;
    try {
      const safePath = assertSafeStoragePath(report.jsonPath);
      const raw = await fs.readFile(safePath, 'utf-8');
      const parsed = JSON.parse(raw) as { summary?: { runId?: string } };
      if (parsed?.summary?.runId && parsed.summary.runId !== id) {
        throw new HttpError(
          409,
          `Stored JSON report belongs to run "${parsed.summary.runId}", not "${id}"`
        );
      }
      reportJson = parsed as Record<string, unknown>;
    } catch (err) {
      if (err instanceof HttpError) throw err;
      reportJson = null;
    }

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({
      success: true,
      data: {
        ...report,
        reportData: reportJson,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function downloadHtmlReport(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = getParamId(req);
    const report = await prisma.testReport.findUnique({
      where: { runId: id },
      include: { run: { select: { userId: true } } },
    });
    if (!report) {
      throw new HttpError(404, `HTML report for run "${id}" not found`);
    }
    if (
      req.user?.id &&
      report.run?.userId &&
      report.run.userId !== req.user.id
    ) {
      throw new HttpError(403, 'You do not have access to this report');
    }
    if (report.runId !== id) {
      throw new HttpError(
        409,
        `HTML report record runId mismatch: expected "${id}", got "${report.runId}"`
      );
    }
    const safePath = assertSafeStoragePath(report.htmlPath);
    const html = await fs.readFile(safePath, 'utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="testforge-report-${id}.html"`
    );
    res.send(html);
  } catch (err) {
    next(err);
  }
}

export async function downloadJsonReport(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = getParamId(req);
    const report = await prisma.testReport.findUnique({
      where: { runId: id },
      include: { run: { select: { userId: true } } },
    });
    if (!report) {
      throw new HttpError(404, `JSON report for run "${id}" not found`);
    }
    if (
      req.user?.id &&
      report.run?.userId &&
      report.run.userId !== req.user.id
    ) {
      throw new HttpError(403, 'You do not have access to this report');
    }
    if (report.runId !== id) {
      throw new HttpError(
        409,
        `JSON report record runId mismatch: expected "${id}", got "${report.runId}"`
      );
    }
    const safePath = assertSafeStoragePath(report.jsonPath);
    const jsonText = await fs.readFile(safePath, 'utf-8');
    const parsed = JSON.parse(jsonText) as { summary?: { runId?: string } };
    if (parsed?.summary?.runId && parsed.summary.runId !== id) {
      throw new HttpError(
        409,
        `Stored JSON report belongs to run "${parsed.summary.runId}", not "${id}"`
      );
    }
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="testforge-report-${id}.json"`
    );
    res.send(jsonText);
  } catch (err) {
    next(err);
  }
}

export async function cancelRun(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = getParamId(req);
    await assertRunAccessible(id, req.user?.id);
    const updated = await runOrchestrator.cancelRun(id);
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
}

export async function listReports(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : undefined;
    const scope = buildUserRunScope(req.user?.id);
    const reports = await prisma.testReport.findMany({
      where: {
        run: {
          ...scope,
          ...(search ? { targetUrl: { contains: search, mode: 'insensitive' } } : {}),
        },
      },
      orderBy: { generatedAt: 'desc' },
      take: 50,
      include: {
        run: {
          select: {
            id: true,
            targetUrl: true,
            status: true,
            duration: true,
            createdAt: true,
            configuration: true,
          },
        },
      },
    });
    res.json({ success: true, data: reports });
  } catch (err) {
    next(err);
  }
}

export async function getAnalyticsOverview(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const scope = buildUserRunScope(req.user?.id);
    const [runs, testCases, failureAnalyses, totalRuns] = await Promise.all([
      prisma.testRun.findMany({
        where: scope,
        orderBy: { createdAt: 'desc' },
        take: 30,
        include: {
          testCases: { select: { status: true, recoveryStatus: true } },
          _count: { select: { discoveredPages: true } },
        },
      }),
      prisma.testCase.findMany({
        where: { run: scope },
        select: { status: true, recoveryStatus: true },
      }),
      prisma.failureAnalysis.findMany({
        where: { testCase: { run: scope } },
        select: { category: true },
      }),
      prisma.testRun.count({ where: scope }),
    ]);
    const totalTestsExecuted = testCases.filter(
      (t) => t.status === 'passed' || t.status === 'failed'
    ).length;
    const passedTests = testCases.filter((t) => t.status === 'passed').length;
    const failedTests = testCases.filter((t) => t.status === 'failed').length;
    const recoveredTests = testCases.filter(
      (t) => t.recoveryStatus === 'recovered'
    ).length;

    const overallPassRate =
      totalTestsExecuted > 0
        ? Math.round((passedTests / totalTestsExecuted) * 100)
        : 0;

    const categoryMap = new Map<string, number>();
    for (const fa of failureAnalyses) {
      categoryMap.set(fa.category, (categoryMap.get(fa.category) ?? 0) + 1);
    }

    const recentRuns = runs.slice(0, 10).map((r) => ({
      id: r.id,
      targetUrl: r.targetUrl,
      status: r.status,
      durationMs: r.duration,
      createdAt: r.createdAt,
      totalTests: r.testCases.length,
      passedTests: r.testCases.filter((t) => t.status === 'passed').length,
      failedTests: r.testCases.filter((t) => t.status === 'failed').length,
      recoveredTests: r.testCases.filter(
        (t) => t.recoveryStatus === 'recovered'
      ).length,
      exploredPages: r._count.discoveredPages,
    }));

    const trend = [...runs]
      .reverse()
      .slice(-12)
      .map((r, idx) => ({
        name: `Run ${idx + 1}`,
        runId: r.id,
        passed: r.testCases.filter((t) => t.status === 'passed').length,
        failed: r.testCases.filter((t) => t.status === 'failed').length,
        recovered: r.testCases.filter((t) => t.recoveryStatus === 'recovered')
          .length,
      }));

    const uniqueTargets = Array.from(
      new Set(runs.map((r) => r.targetUrl))
    ).slice(0, 6);

    res.json({
      success: true,
      data: {
        kpis: {
          totalRuns,
          totalTestsExecuted,
          passedTests,
          failedTests,
          recoveredTests,
          overallPassRate,
        },
        recentRuns,
        recentTargets: uniqueTargets,
        trend,
        failureBreakdown: Array.from(categoryMap.entries()).map(
          ([category, count]) => ({ category, count })
        ),
      },
    });
  } catch (err) {
    next(err);
  }
}
