import type { LangGraphRunnableConfig } from '@langchain/langgraph';
import {
  hasConfiguredAuth,
  isAllowedNavigationUrl,
  normalizeUrl,
  resolveRunAuthMode,
  type DiscoveredElement,
  type DiscoveredPage,
  type FailureAnalysisResult,
  type LogEntry,
  type NavigationDiagnostics,
  type ScreenshotRecord,
} from '@testforge/shared';
import type { Page } from 'playwright';
import {
  AuthenticationError,
  type BrowserManager,
  type PageTelemetry,
} from '../../browser/browserManager.js';
import { inspectPage } from '../../browser/domInspector.js';
import { resolveTargetLocator } from '../../browser/locatorResolver.js';
import type {
  AgentRuntimeContext,
  TestForgeGraphState,
} from '../../state/graphState.js';
import {
  createLogEntry,
  emitRunEvent,
  isCancelled,
  recordAgentStatus,
} from '../../utils/runtimeHelpers.js';

function normalizeUrlForVisit(rawUrl: string): string {
  return normalizeUrl(rawUrl);
}

function isErrorPageUrl(rawUrl: string): boolean {
  const lower = rawUrl.trim().toLowerCase();
  return (
    lower.startsWith('chrome-error://') ||
    lower.startsWith('about:neterror') ||
    !lower.startsWith('http')
  );
}

const LOGOUT_LINK_TEXT_RE =
  /\b(?:log\s*[-_]?\s*out|sign\s*[-_]?\s*out|logout|signout)\b/i;

function isSafeExplorationLink(
  href: string,
  targetOrigin: string,
  allowLocalTargets: boolean,
  linkLabel?: string
): boolean {
  const lower = href.toLowerCase();
  if (
    lower.startsWith('mailto:') ||
    lower.startsWith('tel:') ||
    lower.startsWith('javascript:') ||
    lower.includes('logout') ||
    lower.includes('signout') ||
    lower.includes('sign-out') ||
    lower.includes('log-out') ||
    lower.includes('delete') ||
    lower.includes('remove-account') ||
    (linkLabel && LOGOUT_LINK_TEXT_RE.test(linkLabel))
  ) {
    return false;
  }
  return isAllowedNavigationUrl(href, targetOrigin, { allowLocalTargets });
}

function scoreLinkPriority(el: DiscoveredElement): number {
  let score = 0;
  if (el.containerInfo?.includes('nav') || el.containerInfo?.includes('header')) {
    score += 3;
  }
  const text = `${el.accessibleName ?? ''} ${el.visibleText ?? ''} ${el.href ?? ''}`.toLowerCase();
  if (/login|sign|register|cart|product|shop|dashboard|task|todo|form|search|about|contact|settings/.test(text)) {
    score += 2;
  }
  return score;
}

function elementSignature(el: DiscoveredElement): string {
  return [
    el.elementType,
    el.role ?? '',
    (el.accessibleName ?? '').toLowerCase(),
    (el.label ?? '').toLowerCase(),
    (el.placeholder ?? '').toLowerCase(),
    (el.testId ?? '').toLowerCase(),
    (el.containerInfo ?? '').toLowerCase(),
  ].join('|');
}

function mergeUniqueElements(
  existing: DiscoveredElement[],
  incoming: DiscoveredElement[],
  tag?: { discoveryState: 'initial' | 'dynamic'; revealedByAction?: string }
): { merged: DiscoveredElement[]; addedCount: number } {
  const seen = new Set(existing.map(elementSignature));
  const merged = [...existing];
  let addedCount = 0;

  for (const el of incoming) {
    const sig = elementSignature(el);
    if (seen.has(sig)) continue;
    seen.add(sig);
    merged.push(
      tag
        ? {
            ...el,
            discoveryState: el.discoveryState ?? tag.discoveryState,
            revealedByAction: el.revealedByAction ?? tag.revealedByAction,
          }
        : el
    );
    addedCount++;
  }
  return { merged, addedCount };
}

const RISKY_CONTROL_PATTERN =
  /\b(delete|remove|destroy|clear|reset|logout|log out|signout|sign out|pay|checkout|purchase|buy|order|unsubscribe|deactivate)\b/i;

async function hoverItemContainersToRevealControls(page: Page): Promise<void> {
  const itemContainers = page.locator(
    'li, tr, [role="listitem"], [role="row"], article'
  );
  const count = Math.min(await itemContainers.count().catch(() => 0), 3);
  for (let i = 0; i < count; i++) {
    const item = itemContainers.nth(i);
    if (await item.isVisible().catch(() => false)) {
      await item.hover().catch(() => undefined);
    }
  }
}

async function probeSafeDynamicStates(
  browserManager: BrowserManager,
  url: string,
  baseElements: DiscoveredElement[],
  timeoutMs: number
): Promise<DiscoveredElement[]> {
  let merged = [...baseElements];
  const { context, page, telemetry } = await browserManager.createIsolatedContext();

  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    await browserManager.waitForPageStable(page);

    // 1. Safe non-destructive tab / expander / disclosure probes (max 2)
    const safeToggleControls = baseElements
      .filter(
        (el) =>
          (el.role === 'tab' ||
            el.elementType === 'tab' ||
            (el.elementType === 'button' &&
              !RISKY_CONTROL_PATTERN.test(
                `${el.accessibleName ?? ''} ${el.visibleText ?? ''}`
              ))) &&
          el.isVisible &&
          el.isEnabled
      )
      .slice(0, 2);

    for (const ctrl of safeToggleControls) {
      try {
        const res = await resolveTargetLocator(
          page,
          { elementId: ctrl.elementId, description: ctrl.accessibleName || 'safe control' },
          merged
        );
        await res.locator.click({ timeout: Math.min(timeoutMs, 5000) });
        await browserManager.waitForPageStable(page);
        await hoverItemContainersToRevealControls(page);
        const inspected = await inspectPage(page, 0, telemetry, 0);
        const triggerLabel =
          ctrl.accessibleName || ctrl.visibleText || ctrl.elementType;
        merged = mergeUniqueElements(merged, inspected.elements, {
          discoveryState: 'dynamic',
          revealedByAction: `After clicking "${triggerLabel}"`,
        }).merged;
      } catch {
        // Ignore non-interactive or transient probe errors
      }
    }

    // 2. Standalone safe text/search input probe (e.g. search bars, quick-add inputs)
    // Skip auth/password/email/multi-field checkout forms.
    const hasPasswordOrEmail = baseElements.some(
      (e) => e.elementType === 'password_input' || e.elementType === 'email_input'
    );
    const primaryTextInput = !hasPasswordOrEmail
      ? baseElements.find(
          (e) =>
            (e.elementType === 'text_input' || e.elementType === 'search_input') &&
            e.isVisible &&
            e.isEnabled
        )
      : undefined;

    if (primaryTextInput) {
      try {
        const inputLoc = await resolveTargetLocator(
          page,
          {
            elementId: primaryTextInput.elementId,
            description: primaryTextInput.accessibleName || 'primary text input',
          },
          merged
        );
        await inputLoc.locator.fill('TestForge Sample Item');
        await inputLoc.locator.press('Enter');
        await browserManager.waitForPageStable(page);
        await hoverItemContainersToRevealControls(page);
        const afterInput = await inspectPage(page, 0, telemetry, 0);
        const inputLabel =
          primaryTextInput.accessibleName ||
          primaryTextInput.placeholder ||
          primaryTextInput.label ||
          'primary input';
        merged = mergeUniqueElements(merged, afterInput.elements, {
          discoveryState: 'dynamic',
          revealedByAction: `After entering sample text into "${inputLabel}" and pressing Enter`,
        }).merged;
      } catch {
        // Input may require explicit button click or form fields; skip safely.
      }
    }
  } catch {
    // Non-fatal; return whatever elements were discovered safely.
  } finally {
    await context.close().catch(() => undefined);
  }

  return merged;
}

export async function websiteExplorerNode(
  state: TestForgeGraphState,
  langConfig?: LangGraphRunnableConfig
): Promise<Partial<TestForgeGraphState>> {
  const runtime = langConfig?.configurable as AgentRuntimeContext | undefined;
  const { runId, config, targetOrigin, allowLocalTargets } = state;
  const logs: LogEntry[] = [];
  const newScreenshots: ScreenshotRecord[] = [];

  if (!runtime?.browserManager) {
    const errMsg = 'BrowserManager is not initialized in runtime context.';
    const status = await recordAgentStatus(runId, runtime, 'explorer', 'failed', errMsg);
    return { agentStatuses: { ...state.agentStatuses, explorer: status }, error: errMsg };
  }

  if (isCancelled(state, runtime)) {
    const status = await recordAgentStatus(runId, runtime, 'explorer', 'skipped', 'Run cancelled before exploration.');
    return { agentStatuses: { ...state.agentStatuses, explorer: status }, cancelled: true };
  }

  const runningStatus = await recordAgentStatus(
    runId,
    runtime,
    'explorer',
    'running',
    `Exploring ${config.targetUrl} (depth=${config.explorationDepth}, maxPages=${config.maxPages})`
  );

  logs.push(
    await createLogEntry(
      runId,
      runtime,
      'info',
      `Starting Website Explorer at ${config.targetUrl}`,
      'explorer'
    )
  );

  const discoveredPages: DiscoveredPage[] = [];
  const visitedUrls = new Set<string>();
  const seenDomHashes = new Set<string>();
  let rootNavigationDiagnostics: NavigationDiagnostics | undefined;

  const queue: Array<{ url: string; depth: number }> = [
    { url: normalizeUrlForVisit(config.targetUrl), depth: 0 },
  ];

  // One-time authentication bootstrap before exploration contexts are opened.
  if (hasConfiguredAuth(config.auth) && !runtime.browserManager.hasSessionAuth()) {
    const authMode = resolveRunAuthMode(config.auth);
    try {
      logs.push(
        await createLogEntry(
          runId,
          runtime,
          'info',
          `Authenticating browser session before exploration (mode: ${authMode})`,
          'explorer'
        )
      );
      await runtime.browserManager.authenticateSession(config.auth!, config.targetUrl);
      logs.push(
        await createLogEntry(
          runId,
          runtime,
          'info',
          `Authenticated browser session ready (mode: ${authMode})`,
          'explorer'
        )
      );
    } catch (authErr) {
      const authMsg =
        authErr instanceof Error ? authErr.message : String(authErr);
      const authAnalysis: FailureAnalysisResult = {
        testId: 'RUN-AUTH',
        failedStepNumber: 0,
        category:
          authErr instanceof AuthenticationError
            ? 'invalid_test_data'
            : 'environment_network_failure',
        certainty: 'confirmed_failure',
        explanation: authMsg,
        expected: 'Configured authentication succeeds and establishes an authenticated session',
        actual: authMsg,
        rootCause: 'Pre-exploration session authentication failed.',
        evidence: [authMsg],
        recommendation:
          'Verify login URL, credentials/field hints, or Playwright storageState JSON before re-running.',
        confidence: 'High',
      };
      if (runtime.onPersistFailureAnalyses) {
        await runtime.onPersistFailureAnalyses(runId, [authAnalysis]).catch(() => undefined);
      }
      logs.push(
        await createLogEntry(runId, runtime, 'error', authMsg, 'explorer')
      );
      const failedStatus = await recordAgentStatus(
        runId,
        runtime,
        'explorer',
        'failed',
        authMsg
      );
      return {
        discoveredPages: [],
        visitedUrls: [],
        failureAnalyses: [authAnalysis],
        screenshots: newScreenshots,
        logs,
        error: authMsg,
        agentStatuses: { ...state.agentStatuses, explorer: failedStatus },
      };
    }
  }

  const { context, page, telemetry } = await runtime.browserManager.createIsolatedContext();

  try {

    while (queue.length > 0 && discoveredPages.length < config.maxPages) {
      if (isCancelled(state, runtime)) {
        const cancelledStatus = await recordAgentStatus(
          runId,
          runtime,
          'explorer',
          'failed',
          'Exploration aborted due to run cancellation.'
        );
        return {
          discoveredPages,
          visitedUrls: Array.from(visitedUrls),
          screenshots: newScreenshots,
          logs,
          cancelled: true,
          agentStatuses: { ...state.agentStatuses, explorer: cancelledStatus },
        };
      }

      const next = queue.shift()!;
      const normalized = normalizeUrlForVisit(next.url);
      if (visitedUrls.has(normalized)) continue;
      visitedUrls.add(normalized);

      const navStart = Date.now();
      try {
        telemetry.consoleErrors.length = 0;
        telemetry.networkErrors.length = 0;
        telemetry.diagnostics.length = 0;

        const navRes = await runtime.browserManager.navigateWithDiagnostics(
          page,
          normalized,
          { timeoutMs: config.timeoutMs, maxTransientRetries: 1 }
        );
        const currentBrowserUrl = page.url();
        const isRootSeed = next.depth === 0 && discoveredPages.length === 0;
        const unreachable =
          isErrorPageUrl(currentBrowserUrl) ||
          Boolean(navRes.networkErrorCode) ||
          Boolean(navRes.providerBlockDetected) ||
          navRes.isCloudflareOrQueue ||
          navRes.isServerError ||
          navRes.isTimeout;

        if (navRes.failureMessage || unreachable) {
          if (isRootSeed) {
            rootNavigationDiagnostics = {
              ...navRes,
              finalUrl: isErrorPageUrl(currentBrowserUrl)
                ? normalized
                : navRes.finalUrl,
            };
          }
          if (unreachable || navRes.failureMessage) {
            logs.push(
              await createLogEntry(
                runId,
                runtime,
                'warn',
                `Exploration navigation issue at ${normalized}: ${
                  navRes.failureMessage || `Unreachable browser URL ${currentBrowserUrl}`
                }`,
                'explorer'
              )
            );
            if (isRootSeed) {
              if (!page.isClosed()) {
                const failShot = await runtime.browserManager
                  .captureScreenshot(page, runId, 'explore-root-env-failure')
                  .catch(() => null);
                if (failShot) {
                  newScreenshots.push(failShot);
                  await runtime.onPersistScreenshot
                    ?.(runId, failShot)
                    .catch(() => undefined);
                }
              }
              break;
            }
            if (
              isErrorPageUrl(currentBrowserUrl) ||
              navRes.networkErrorCode ||
              navRes.isCloudflareOrQueue ||
              navRes.isServerError
            ) {
              continue;
            }
          }
        }
        await runtime.browserManager.waitForPageStable(page);
        if (isErrorPageUrl(page.url())) {
          if (isRootSeed) {
            rootNavigationDiagnostics =
              rootNavigationDiagnostics ?? {
                ...navRes,
                failureMessage: `Browser landed on error page (${page.url()})`,
              };
            break;
          }
          continue;
        }
        const loadTimeMs = Date.now() - navStart;

        const finalUrl = normalizeUrlForVisit(page.url());
        visitedUrls.add(finalUrl);

        const shot = await runtime.browserManager.captureScreenshot(
          page,
          runId,
          `explore-p${discoveredPages.length + 1}`
        );
        newScreenshots.push(shot);
        if (runtime.onPersistScreenshot) {
          await runtime.onPersistScreenshot(runId, shot).catch(() => undefined);
        }

        const inspected = await inspectPage(
          page,
          next.depth,
          telemetry,
          loadTimeMs,
          shot.publicUrl
        );
        inspected.metadata.statusCode = navRes.statusCode;
        inspected.metadata.diagnostics = [...telemetry.diagnostics];

        // Avoid cataloging duplicate DOM states reached via query variants.
        if (seenDomHashes.has(inspected.metadata.domHash) && discoveredPages.length > 0) {
          logs.push(
            await createLogEntry(
              runId,
              runtime,
              'debug',
              `Skipped duplicate DOM state at ${finalUrl}`,
              'explorer'
            )
          );
          continue;
        }
        seenDomHashes.add(inspected.metadata.domHash);

        // Tag all elements found on initial load as 'initial' state.
        inspected.elements = inspected.elements.map((el) => ({
          ...el,
          discoveryState: 'initial',
        }));

        // Safe bounded interactive probe for dynamically rendered controls on depth 0..1 pages.
        if (config.explorationDepth > 0 && discoveredPages.length < 3) {
          const initialCount = inspected.elements.length;
          const enrichedElements = await probeSafeDynamicStates(
            runtime.browserManager,
            inspected.url,
            inspected.elements,
            config.timeoutMs
          );
          if (enrichedElements.length > initialCount) {
            inspected.elements = enrichedElements;
            inspected.metadata.initialElementsCount = initialCount;
            inspected.metadata.dynamicElementsCount =
              enrichedElements.length - initialCount;
            logs.push(
              await createLogEntry(
                runId,
                runtime,
                'info',
                `Dynamic state probe discovered ${
                  enrichedElements.length - initialCount
                } additional conditional element(s) on ${inspected.url}`,
                'explorer'
              )
            );
          } else {
            inspected.metadata.initialElementsCount = initialCount;
            inspected.metadata.dynamicElementsCount = 0;
          }
        }

        discoveredPages.push(inspected);

        await emitRunEvent(
          runId,
          runtime,
          'explorer:page_discovered',
          `Discovered "${inspected.title}" (${inspected.elements.length} interactive elements)`,
          'explorer',
          {
            url: inspected.url,
            title: inspected.title,
            depth: inspected.depth,
            elementCount: inspected.elements.length,
            screenshotUrl: shot.publicUrl,
          }
        );

        logs.push(
          await createLogEntry(
            runId,
            runtime,
            'info',
            `Explored ${inspected.url} — ${inspected.elements.length} elements (${loadTimeMs}ms)`,
            'explorer'
          )
        );

        // Enqueue same-origin links if within configured exploration depth.
        if (next.depth < config.explorationDepth) {
          const linkCandidates = inspected.elements
            .filter(
              (el) =>
                el.elementType === 'link' &&
                el.href &&
                isSafeExplorationLink(
                  el.href,
                  targetOrigin,
                  allowLocalTargets,
                  `${el.accessibleName ?? ''} ${el.visibleText ?? ''} ${el.label ?? ''}`
                )
            )
            .sort((a, b) => scoreLinkPriority(b) - scoreLinkPriority(a));

          for (const linkEl of linkCandidates) {
            const targetLink = normalizeUrlForVisit(linkEl.href!);
            if (
              !visitedUrls.has(targetLink) &&
              !queue.some((q) => q.url === targetLink)
            ) {
              queue.push({ url: targetLink, depth: next.depth + 1 });
            }
          }
        }
      } catch (pageErr) {
        logs.push(
          await createLogEntry(
            runId,
            runtime,
            'warn',
            `Failed to explore ${normalized}: ${
              pageErr instanceof Error ? pageErr.message : String(pageErr)
            }`,
            'explorer'
          )
        );
      }
    }

    if (discoveredPages.length === 0) {
      const rootErr =
        rootNavigationDiagnostics?.failureMessage ||
        `Explorer could not load or inspect any page at ${config.targetUrl}`;
      const blockedStatus =
        rootNavigationDiagnostics?.httpStatus ??
        rootNavigationDiagnostics?.statusCode;
      const isWafOrBotBlock = Boolean(
        rootNavigationDiagnostics?.providerBlockDetected ||
          rootNavigationDiagnostics?.isCloudflareOrQueue ||
          blockedStatus === 403 ||
          blockedStatus === 429
      );
      const isInfra = Boolean(
        isWafOrBotBlock ||
          rootNavigationDiagnostics?.networkErrorCode ||
          rootNavigationDiagnostics?.isServerError ||
          rootNavigationDiagnostics?.isTimeout ||
          rootNavigationDiagnostics?.failureMessage
      );
      const rootAnalysis: FailureAnalysisResult = {
        testId: 'RUN-EXPLORATION',
        failedStepNumber: 0,
        category: 'environment_network_failure',
        certainty: 'confirmed_failure',
        explanation: isWafOrBotBlock
          ? `The target website (${config.targetUrl}) actively blocked automated browser traffic (HTTP ${
              blockedStatus ?? 403
            } security/bot protection). Try testing a staging URL, providing valid session cookies, or allowlisting TestForge.`
          : isInfra
            ? `Environment/network failure prevented initial exploration of ${config.targetUrl}: ${rootErr}`
            : rootErr,
        expected: `Target URL ${config.targetUrl} loads cleanly`,
        actual: rootErr,
        rootCause: rootNavigationDiagnostics?.networkErrorCode
          ? `Network transport failure (${rootNavigationDiagnostics.networkErrorCode}) while loading target URL.`
          : isWafOrBotBlock
            ? `Upstream security/bot protection (HTTP ${
                blockedStatus ?? 'block'
              }) intercepted headless browser exploration.`
            : rootNavigationDiagnostics?.isServerError
              ? `Upstream HTTP ${blockedStatus} response.`
              : 'Target URL failed to load valid application HTML.',
        evidence: [rootErr],
        recommendation: isWafOrBotBlock
          ? 'Test against a staging/pre-production URL without WAF blocking, provide valid Session Storage JSON cookies, or allowlist TestForge.'
          : 'Verify target URL DNS resolution, network reachability, and upstream server availability before re-running.',
        confidence: 'High',
        httpStatus: blockedStatus,
        providerBlockDetected: isWafOrBotBlock,
        timeoutPhase: rootNavigationDiagnostics?.timeoutPhase ?? 'none',
        networkErrorCode: rootNavigationDiagnostics?.networkErrorCode,
      };
      if (runtime.onPersistFailureAnalyses) {
        await runtime.onPersistFailureAnalyses(runId, [rootAnalysis]).catch(() => undefined);
      }
      logs.push(
        await createLogEntry(
          runId,
          runtime,
          'error',
          `[environment_network_failure] Fail-fast halting run before planning: ${rootErr}`,
          'explorer'
        )
      );
      const failedStatus = await recordAgentStatus(
        runId,
        runtime,
        'explorer',
        'failed',
        rootErr
      );
      return {
        discoveredPages: [],
        visitedUrls: Array.from(visitedUrls),
        failureAnalyses: [rootAnalysis],
        screenshots: newScreenshots,
        logs,
        error: rootErr,
        agentStatuses: { ...state.agentStatuses, explorer: failedStatus },
      };
    }

    if (runtime.onPersistExploration) {
      await runtime.onPersistExploration(runId, discoveredPages);
    }

    const totalElements = discoveredPages.reduce(
      (sum, p) => sum + p.elements.length,
      0
    );
    const completedStatus = await recordAgentStatus(
      runId,
      runtime,
      'explorer',
      'completed',
      `Explored ${discoveredPages.length} page(s), discovered ${totalElements} element(s).`,
      {
        pagesCount: discoveredPages.length,
        elementsCount: totalElements,
      }
    );

    return {
      discoveredPages,
      visitedUrls: Array.from(visitedUrls),
      screenshots: newScreenshots,
      logs,
      agentStatuses: {
        ...state.agentStatuses,
        explorer: { ...runningStatus, ...completedStatus, startedAt: runningStatus.startedAt },
      },
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    logs.push(await createLogEntry(runId, runtime, 'error', errMsg, 'explorer'));
    const failedStatus = await recordAgentStatus(
      runId,
      runtime,
      'explorer',
      'failed',
      errMsg
    );
    return {
      discoveredPages,
      visitedUrls: Array.from(visitedUrls),
      screenshots: newScreenshots,
      logs,
      error: errMsg,
      agentStatuses: { ...state.agentStatuses, explorer: failedStatus },
    };
  } finally {
    await context.close().catch(() => undefined);
  }
}
