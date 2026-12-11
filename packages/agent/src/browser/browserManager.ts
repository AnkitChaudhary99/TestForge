import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
  type Response,
} from 'playwright';
import {
  hasConfiguredAuth,
  isAllowedNavigationUrl,
  isMetadataHost,
  isRestrictedHost,
  normalizeUrl,
  resolveRunAuthMode,
  validateTargetUrl,
  type DiagnosticCategory,
  type DiagnosticRecord,
  type DiscoveredElement,
  type NavigationDiagnostics,
  type RunAuthConfig,
  type ScreenshotRecord,
  type SupportedBrowser,
  type TargetSelector,
} from '@testforge/shared';
import { inspectPage } from './domInspector.js';
import { resolveTargetLocator } from './locatorResolver.js';

export const DEFAULT_NAVIGATION_TIMEOUT_MS = 25000;
export const DEFAULT_DESKTOP_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function getDefaultNavigationTimeoutMs(): number {
  const parsed = Number(process.env.TESTFORGE_NAV_TIMEOUT_MS);
  return Number.isFinite(parsed) && parsed > 0
    ? parsed
    : DEFAULT_NAVIGATION_TIMEOUT_MS;
}

export type PlaywrightStorageState = Exclude<
  BrowserContextOptions['storageState'],
  string | undefined
>;

export class AuthenticationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthenticationError';
  }
}

export interface BrowserSessionConfig {
  browserType: SupportedBrowser;
  headless?: boolean;
  timeoutMs: number;
  navigationTimeoutMs?: number;
  targetOrigin: string;
  extraAllowedOrigins?: string[];
  allowLocalTargets: boolean;
  blockAdNetworks?: boolean;
  storageDir: string;
  storageState?: PlaywrightStorageState;
  extraHeaders?: Record<string, string>;
}

export interface PageTelemetry {
  consoleErrors: string[];
  networkErrors: string[];
  diagnostics: DiagnosticRecord[];
  dialogs: string[];
  networkErrorCode?: string;
}

const THIRD_PARTY_COSMETIC_EXT =
  /\.(?:woff2?|ttf|otf|eot|css|png|jpe?g|gif|webp|svg|ico)(?:\?|$)/i;
export const THIRD_PARTY_ANALYTICS_AND_AD_HOST_RE =
  /(?:^|\.)(?:optimizely\.com|google-analytics\.com|googletagmanager\.com|segment\.io|segment\.com|hotjar\.com|mixpanel\.com|amplitude\.com|clarity\.ms|fullstory\.com|heap\.io|doubleclick\.net|googlesyndication\.com|googleadservices\.com|connect\.facebook\.net|fonts\.googleapis\.com|fonts\.gstatic\.com|adsafeprotected\.com|criteo\.com|taboola\.com|outbrain\.com|amazon-adsystem\.com|pubmatic\.com|rubiconproject\.com)$|(?:^|\.)adservice\.google\./i;

export const BLOCKED_AD_VIGNETTE_HOST_RE =
  /(?:^|\.)(?:googlesyndication\.com|pagead2\.googlesyndication\.com|doubleclick\.net|googleadservices\.com|adsafeprotected\.com|criteo\.com|taboola\.com|outbrain\.com|amazon-adsystem\.com|pubmatic\.com|rubiconproject\.com)$|(?:^|\.)adservice\.google\./i;

export function isBlockedAdVignetteHost(
  hostname: string,
  targetOrigin: string
): boolean {
  try {
    const targetHost = new URL(targetOrigin).hostname.toLowerCase();
    const candidate = hostname.toLowerCase();
    if (candidate === targetHost) return false;
    return BLOCKED_AD_VIGNETTE_HOST_RE.test(candidate);
  } catch {
    return BLOCKED_AD_VIGNETTE_HOST_RE.test(hostname.toLowerCase());
  }
}

export function isThirdPartyCosmeticUrl(
  url: string,
  targetOrigin: string
): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.origin === targetOrigin) return false;
    return (
      THIRD_PARTY_ANALYTICS_AND_AD_HOST_RE.test(parsed.hostname.toLowerCase()) ||
      THIRD_PARTY_COSMETIC_EXT.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

export function classifyNetworkFailureDiagnostic(
  url: string,
  method: string,
  failureText: string,
  opts: {
    targetOrigin: string;
    isTopNav: boolean;
    resourceType?: string;
  }
): {
  category: DiagnosticCategory;
  isRelevantToTest: boolean;
  isCosmeticThirdParty: boolean;
  message: string;
} {
  const message = `${method} ${url} failed: ${failureText}`;
  const cosmetic = isThirdPartyCosmeticUrl(url, opts.targetOrigin);
  if (opts.isTopNav) {
    return {
      category: 'navigation_failure',
      isRelevantToTest: true,
      isCosmeticThirdParty: false,
      message,
    };
  }
  if (cosmetic) {
    return {
      category: 'third_party_resource_failure',
      isRelevantToTest: false,
      isCosmeticThirdParty: true,
      message,
    };
  }
  const isApi = opts.resourceType === 'xhr' || opts.resourceType === 'fetch';
  return {
    category: isApi ? 'application_api_failure' : 'other_network_error',
    isRelevantToTest: isApi,
    isCosmeticThirdParty: false,
    message,
  };
}

export interface ConsoleDiagnosticClassification {
  category: DiagnosticCategory;
  isRelevantToTest: boolean;
  isCosmeticThirdParty: boolean;
  suppressConsoleErrorArray?: boolean;
}

export function classifyConsoleErrorDiagnostic(
  text: string,
  options: {
    locationUrl?: string;
    targetOrigin?: string;
    recentNonRelevantHttpStatuses?: Map<number, DiagnosticCategory>;
    recentNonRelevantErrorCodes?: Map<string, DiagnosticCategory>;
    recentNonRelevantAssetUrls?: Map<string, DiagnosticCategory>;
  } = {}
): ConsoleDiagnosticClassification {
  if (/net::ERR_BLOCKED_BY_CLIENT(?:\.Inspector)?/i.test(text)) {
    return {
      category: 'third_party_resource_failure',
      isRelevantToTest: false,
      isCosmeticThirdParty: true,
      suppressConsoleErrorArray: true,
    };
  }

  if (
    /mixed content|insecure (?:stylesheet|font|script|image|resource)|requested an insecure/i.test(
      text
    )
  ) {
    return {
      category: 'mixed_content',
      isRelevantToTest: false,
      isCosmeticThirdParty: true,
    };
  }

  const matchesThirdPartyHost =
    THIRD_PARTY_ANALYTICS_AND_AD_HOST_RE.test(text) ||
    (options.locationUrl &&
      options.targetOrigin &&
      isThirdPartyCosmeticUrl(options.locationUrl, options.targetOrigin));

  if (matchesThirdPartyHost) {
    return {
      category: 'third_party_resource_failure',
      isRelevantToTest: false,
      isCosmeticThirdParty: true,
    };
  }

  if (options.locationUrl && options.recentNonRelevantAssetUrls) {
    const urlCat = options.recentNonRelevantAssetUrls.get(options.locationUrl);
    if (urlCat) {
      return {
        category: urlCat,
        isRelevantToTest: false,
        isCosmeticThirdParty: urlCat === 'third_party_resource_failure',
      };
    }
  }

  const netCode = extractNetworkErrorCode(text);
  if (netCode && options.recentNonRelevantErrorCodes) {
    const codeCat = options.recentNonRelevantErrorCodes.get(netCode);
    if (codeCat) {
      return {
        category: codeCat,
        isRelevantToTest: false,
        isCosmeticThirdParty: codeCat === 'third_party_resource_failure',
      };
    }
  }

  if (
    /Failed to load resource:/i.test(text) &&
    options.locationUrl &&
    THIRD_PARTY_COSMETIC_EXT.test(options.locationUrl)
  ) {
    return {
      category: 'other_network_error',
      isRelevantToTest: false,
      isCosmeticThirdParty: true,
    };
  }

  const statusMatch = text.match(/responded with a status of\s+(\d{3})\b/i);
  if (statusMatch && options.recentNonRelevantHttpStatuses) {
    const statusCode = Number(statusMatch[1]);
    const matchedCat = options.recentNonRelevantHttpStatuses.get(statusCode);
    if (matchedCat) {
      return {
        category: matchedCat,
        isRelevantToTest: false,
        isCosmeticThirdParty: matchedCat === 'third_party_resource_failure',
      };
    }
  }

  return {
    category: 'javascript_runtime_error',
    isRelevantToTest: true,
    isCosmeticThirdParty: false,
  };
}

export function detectWafOrBotProtection(
  statusCode: number | undefined,
  title: string,
  bodyText: string
): boolean {
  if (statusCode === 403 || statusCode === 429) {
    return true;
  }
  const combined = `${title}\n${bodyText}`.toLowerCase();
  return /access denied|reference #|akamai|edgesuite|perimeterx|px-captcha|datadome|imperva|incapsula|bot protection|automated requests|security check|verify you are human|attention required!\s*\|\s*cloudflare|just a moment\.\.\.|checking your browser before accessing|cf-ray|cf-challenge|challenge-form/.test(
    combined
  );
}

export function detectCloudflareOrQueuePage(
  statusCode: number | undefined,
  title: string,
  bodyText: string
): boolean {
  const combined = `${title}\n${bodyText}`.toLowerCase();
  if (
    /you are now in line|queue is full|waiting room|cloudflare.*queue|virtual waiting room/.test(
      combined
    )
  ) {
    return true;
  }
  if (
    /attention required!\s*\|\s*cloudflare|just a moment\.\.\.|checking your browser before accessing|cf-ray|cf-challenge|challenge-form/.test(
      combined
    )
  ) {
    return true;
  }
  if (
    (statusCode === 503 || statusCode === 429 || statusCode === 403 || statusCode === 502 || statusCode === 504) &&
    /cloudflare|attention required|ddos protection|ray id|cf-ray/.test(
      combined
    )
  ) {
    return true;
  }
  if (
    statusCode === 503 &&
    /service unavailable|temporarily unavailable|server is busy|over capacity|try again later/.test(
      combined
    )
  ) {
    return true;
  }
  return false;
}

export function extractNetworkErrorCode(message: string): string | undefined {
  const match = message.match(
    /\b(ERR_HTTP2_PING_FAILED|ERR_HTTP2_PROTOCOL_ERROR|ERR_CONNECTION_RESET|ERR_NAME_NOT_RESOLVED|ERR_TIMED_OUT|ERR_CONNECTION_REFUSED|ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|ERR_SSL_PROTOCOL_ERROR|ERR_FAILED|ECONNRESET|ETIMEDOUT|ENOTFOUND)\b/i
  );
  return match ? match[1].toUpperCase() : undefined;
}

export class BrowserManager {
  private browser: Browser | null = null;
  private readonly config: BrowserSessionConfig;
  private sessionStorageState?: PlaywrightStorageState;
  private sessionExtraHeaders?: Record<string, string>;
  private sessionAuthenticated = false;

  constructor(config: BrowserSessionConfig) {
    this.config = config;
    if (config.storageState) {
      this.sessionStorageState = config.storageState;
      this.sessionAuthenticated = true;
    }
    if (config.extraHeaders) {
      this.sessionExtraHeaders = config.extraHeaders;
    }
  }

  hasSessionAuth(): boolean {
    return this.sessionAuthenticated;
  }

  getSessionStorageState(): PlaywrightStorageState | undefined {
    return this.sessionStorageState;
  }

  setSessionAuth(opts: {
    storageState?: PlaywrightStorageState;
    extraHeaders?: Record<string, string>;
  }): void {
    this.sessionStorageState = opts.storageState;
    this.sessionExtraHeaders = opts.extraHeaders;
    this.sessionAuthenticated = Boolean(
      opts.storageState ||
        (opts.extraHeaders && Object.keys(opts.extraHeaders).length > 0)
    );
  }

  async launch(): Promise<void> {
    if (this.browser) return;
    const headless =
      this.config.headless ?? process.env.PLAYWRIGHT_HEADLESS !== 'false';
    const launcher =
      this.config.browserType === 'firefox'
        ? firefox
        : this.config.browserType === 'webkit'
          ? webkit
          : chromium;

    this.browser = await launcher.launch({
      headless,
      args:
        this.config.browserType === 'chromium'
          ? ['--no-sandbox', '--disable-dev-shm-usage']
          : undefined,
    });
  }

  async createIsolatedContext(options?: {
    skipSessionAuth?: boolean;
    extraHeadersOverride?: Record<string, string>;
  }): Promise<{
    context: BrowserContext;
    page: Page;
    telemetry: PageTelemetry;
  }> {
    if (!this.browser) {
      await this.launch();
    }
    const storageState = options?.skipSessionAuth
      ? undefined
      : this.sessionStorageState ?? this.config.storageState;
    const extraHTTPHeaders = options?.skipSessionAuth
      ? options?.extraHeadersOverride
      : options?.extraHeadersOverride ??
        this.sessionExtraHeaders ??
        this.config.extraHeaders;

    const mergedExtraHeaders: Record<string, string> = {
      'Accept-Language': 'en-US,en;q=0.9',
      ...(extraHTTPHeaders ?? {}),
    };

    const context = await this.browser!.newContext({
      viewport: { width: 1366, height: 768 },
      userAgent: DEFAULT_DESKTOP_USER_AGENT,
      locale: 'en-US',
      ignoreHTTPSErrors: false,
      extraHTTPHeaders: mergedExtraHeaders,
      ...(storageState ? { storageState } : {}),
    });

    await context.addInitScript(() => {
      try {
        Object.defineProperty(navigator, 'webdriver', {
          get: () => undefined,
          configurable: true,
        });
      } catch {
        // Ignore non-configurable navigator.webdriver in restricted runtimes
      }
    });
    const navTimeout =
      this.config.navigationTimeoutMs ??
      (process.env.TESTFORGE_NAV_TIMEOUT_MS
        ? getDefaultNavigationTimeoutMs()
        : this.config.timeoutMs || getDefaultNavigationTimeoutMs());
    context.setDefaultTimeout(this.config.timeoutMs);
    context.setDefaultNavigationTimeout(navTimeout);

    const allowedOrigins = new Set<string>([
      this.config.targetOrigin,
      ...(this.config.extraAllowedOrigins ?? []),
    ]);

    const page = await context.newPage();
    const telemetry: PageTelemetry = {
      consoleErrors: [],
      networkErrors: [],
      diagnostics: [],
      dialogs: [],
    };

    page.on('dialog', async (dialog) => {
      const entry = `${dialog.type()}: ${dialog.message().slice(0, 300)}`;
      telemetry.dialogs.push(entry);
      await dialog.accept().catch(() => undefined);
    });

    const recordDiagnostic = (
      category: DiagnosticCategory,
      message: string,
      opts: {
        url?: string;
        statusCode?: number;
        isRelevantToTest: boolean;
        isCosmeticThirdParty: boolean;
      }
    ) => {
      telemetry.diagnostics.push({
        timestamp: new Date().toISOString(),
        category,
        message: message.slice(0, 500),
        url: opts.url,
        statusCode: opts.statusCode,
        isRelevantToTest: opts.isRelevantToTest,
        isCosmeticThirdParty: opts.isCosmeticThirdParty,
      });
    };

    const blockAds =
      this.config.blockAdNetworks ?? process.env.TESTFORGE_BLOCK_ADS !== 'false';
    const abortedAdUrls = new Set<string>();
    const recentNonRelevantHttpStatuses = new Map<number, DiagnosticCategory>();
    const recentNonRelevantErrorCodes = new Map<string, DiagnosticCategory>();
    const recentNonRelevantAssetUrls = new Map<string, DiagnosticCategory>();

    // Enforce SSRF, origin safety, and third-party ad-vignette blocking on network requests.
    await context.route('**/*', async (route) => {
      const request = route.request();
      const url = request.url();

      if (url.startsWith('data:') || url.startsWith('blob:') || url === 'about:blank') {
        await route.continue();
        return;
      }

      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        await route.abort('blockedbyclient');
        return;
      }

      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        await route.abort('accessdenied');
        return;
      }

      if (
        blockAds &&
        isBlockedAdVignetteHost(parsed.hostname, this.config.targetOrigin)
      ) {
        abortedAdUrls.add(url);
        recordDiagnostic(
          'third_party_resource_failure',
          `Blocked third-party ad/vignette request: ${url}`,
          {
            url,
            isRelevantToTest: false,
            isCosmeticThirdParty: true,
          }
        );
        await route.abort('blockedbyclient');
        return;
      }

      if (isMetadataHost(parsed.hostname)) {
        const msg = `Blocked metadata access: ${url}`;
        telemetry.networkErrors.push(msg);
        recordDiagnostic('other_network_error', msg, {
          url,
          isRelevantToTest: false,
          isCosmeticThirdParty: true,
        });
        await route.abort('accessdenied');
        return;
      }

      if (!this.config.allowLocalTargets && isRestrictedHost(parsed.hostname)) {
        const msg = `Blocked private network access: ${url}`;
        telemetry.networkErrors.push(msg);
        recordDiagnostic('other_network_error', msg, {
          url,
          isRelevantToTest: false,
          isCosmeticThirdParty: true,
        });
        await route.abort('accessdenied');
        return;
      }

      const isTopLevelNav =
        request.isNavigationRequest() && request.frame() === page.mainFrame();

      if (isTopLevelNav) {
        const originAllowed =
          allowedOrigins.has(parsed.origin) ||
          isAllowedNavigationUrl(url, this.config.targetOrigin, {
            allowLocalTargets: this.config.allowLocalTargets,
          });
        if (!originAllowed) {
          const check = validateTargetUrl(url, {
            allowLocalTargets: this.config.allowLocalTargets,
          });
          const msg = `Blocked off-origin navigation to ${url}${
            check.reason ? ` (${check.reason})` : ''
          }`;
          telemetry.networkErrors.push(msg);
          recordDiagnostic('navigation_failure', msg, {
            url,
            isRelevantToTest: false,
            isCosmeticThirdParty: true,
          });
          await route.abort('accessdenied');
          return;
        }
      }

      if (isTopLevelNav) {
        const reqHeaders = request.headers();
        const targetAcceptLang =
          mergedExtraHeaders['Accept-Language'] ??
          mergedExtraHeaders['accept-language'] ??
          'en-US,en;q=0.9';
        await route.continue({
          headers: {
            ...reqHeaders,
            'accept-language': targetAcceptLang,
          },
        });
        return;
      }

      await route.continue();
    });

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text().slice(0, 500);
        const locationUrl = msg.location()?.url;
        const diag = classifyConsoleErrorDiagnostic(text, {
          locationUrl,
          targetOrigin: this.config.targetOrigin,
          recentNonRelevantHttpStatuses,
          recentNonRelevantErrorCodes,
          recentNonRelevantAssetUrls,
        });
        if (!diag.suppressConsoleErrorArray) {
          telemetry.consoleErrors.push(text);
        }
        recordDiagnostic(diag.category, text, {
          url: locationUrl,
          isRelevantToTest: diag.isRelevantToTest,
          isCosmeticThirdParty: diag.isCosmeticThirdParty,
        });
      }
    });

    page.on('pageerror', (err) => {
      const msg = `Uncaught PageError: ${err.message.slice(0, 500)}`;
      telemetry.consoleErrors.push(msg);
      recordDiagnostic('javascript_runtime_error', msg, {
        isRelevantToTest: true,
        isCosmeticThirdParty: false,
      });
    });

    page.on('requestfailed', (req) => {
      const failureText = req.failure()?.errorText ?? 'unknown error';
      const url = req.url();
      if (failureText === 'net::ERR_ABORTED' || abortedAdUrls.has(url)) return;

      const isTopNav = req.isNavigationRequest() && req.frame() === page.mainFrame();
      const extractedCode = extractNetworkErrorCode(failureText);
      if (isTopNav && extractedCode) {
        telemetry.networkErrorCode = extractedCode;
      }

      const diag = classifyNetworkFailureDiagnostic(url, req.method(), failureText, {
        targetOrigin: this.config.targetOrigin,
        isTopNav,
        resourceType: req.resourceType(),
      });
      if (!diag.isRelevantToTest) {
        recentNonRelevantAssetUrls.set(url, diag.category);
        if (extractedCode) {
          recentNonRelevantErrorCodes.set(extractedCode, diag.category);
        }
      }
      if (!diag.isCosmeticThirdParty) {
        telemetry.networkErrors.push(diag.message);
      }

      recordDiagnostic(diag.category, diag.message, {
        url,
        isRelevantToTest: diag.isRelevantToTest,
        isCosmeticThirdParty: diag.isCosmeticThirdParty,
      });
    });

    page.on('response', (res) => {
      const status = res.status();
      if (status < 400) return;
      const req = res.request();
      const url = res.url();
      const isTopNav = req.isNavigationRequest() && req.frame() === page.mainFrame();
      const resourceType = req.resourceType();
      const isApi = resourceType === 'xhr' || resourceType === 'fetch';
      const cosmetic = isThirdPartyCosmeticUrl(url, this.config.targetOrigin);

      const relevant = isTopNav || (isApi && !cosmetic);
      const isNonRelevantAsset =
        !relevant &&
        (cosmetic ||
          ['image', 'stylesheet', 'font', 'media', 'other'].includes(resourceType));

      if (status >= 500 || isTopNav || (isApi && !cosmetic)) {
        if (!isNonRelevantAsset) {
          telemetry.networkErrors.push(`${req.method()} ${url} returned HTTP ${status}`);
        }
        const category: DiagnosticCategory = isTopNav
          ? 'http_server_error'
          : cosmetic
            ? 'third_party_resource_failure'
            : isApi
              ? 'application_api_failure'
              : 'http_server_error';
        if (!relevant) {
          recentNonRelevantHttpStatuses.set(status, category);
        }
        recordDiagnostic(category, `${req.method()} ${url} returned HTTP ${status}`, {
          url,
          statusCode: status,
          isRelevantToTest: relevant,
          isCosmeticThirdParty: cosmetic,
        });
      } else if (status >= 400 && isNonRelevantAsset) {
        const assetCat: DiagnosticCategory = cosmetic
          ? 'third_party_resource_failure'
          : 'other_network_error';
        recentNonRelevantHttpStatuses.set(status, assetCat);
      }
    });

    return { context, page, telemetry };
  }

  async navigateWithDiagnostics(
    page: Page,
    url: string,
    options: { timeoutMs?: number; maxTransientRetries?: number } = {}
  ): Promise<NavigationDiagnostics> {
    const timeoutMs =
      options.timeoutMs ??
      this.config.navigationTimeoutMs ??
      (process.env.TESTFORGE_NAV_TIMEOUT_MS
        ? getDefaultNavigationTimeoutMs()
        : this.config.timeoutMs || getDefaultNavigationTimeoutMs());
    const maxRetries = options.maxTransientRetries ?? 1;

    let initialFailureMessage: string | undefined;
    let retried = false;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      let response: Response | null = null;
      let isTimeout = false;
      let gotoErrorMsg: string | undefined;

      try {
        response = await page.goto(url, {
          waitUntil: 'domcontentloaded',
          timeout: timeoutMs,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        gotoErrorMsg = msg;
        isTimeout =
          err instanceof Error &&
          (err.name === 'TimeoutError' || /timeout/i.test(msg));
      }

      const statusCode = response?.status();
      const finalUrl = page.url() || url;
      const title = await page.title().catch(() => '');
      const bodyText = await page
        .evaluate(() => document.body?.innerText?.slice(0, 1500) || '')
        .catch(() => '');

      const isCloudflareOrQueue = detectCloudflareOrQueuePage(
        statusCode,
        title,
        bodyText
      );
      const isWafOrBotBlock = detectWafOrBotProtection(
        statusCode,
        title,
        bodyText
      );
      const isServerError =
        statusCode !== undefined &&
        (statusCode === 502 ||
          statusCode === 503 ||
          statusCode === 504 ||
          statusCode === 429 ||
          statusCode >= 500);
      const isPermanentClientError =
        statusCode !== undefined &&
        statusCode >= 400 &&
        statusCode < 500 &&
        statusCode !== 429 &&
        !isCloudflareOrQueue;
      const networkErrorCode = gotoErrorMsg
        ? extractNetworkErrorCode(gotoErrorMsg)
        : undefined;

      let failureMessage: string | undefined = gotoErrorMsg;
      if (!failureMessage && isCloudflareOrQueue) {
        failureMessage = `Availability/bot protection block detected at ${finalUrl} (HTTP ${
          statusCode ?? 'unknown'
        }): ${title || bodyText.slice(0, 140)}`;
      } else if (!failureMessage && isWafOrBotBlock) {
        failureMessage = `Security/bot protection block detected at ${finalUrl} (HTTP ${
          statusCode ?? 'unknown'
        }): ${title || bodyText.slice(0, 140)}`;
      } else if (!failureMessage && isServerError) {
        failureMessage = `Server returned HTTP ${statusCode} for ${finalUrl}`;
      } else if (!failureMessage && isPermanentClientError) {
        failureMessage = `Client error HTTP ${statusCode} for ${finalUrl}`;
      }

      if (!failureMessage) {
        return {
          url,
          finalUrl,
          statusCode,
          httpStatus: statusCode,
          providerBlockDetected: false,
          timeoutPhase: 'none',
          isTimeout: false,
          isCloudflareOrQueue: false,
          isServerError: false,
          isPermanentClientError: false,
          retried,
          initialFailureMessage,
        };
      }

      if (attempt === 0) {
        initialFailureMessage = failureMessage;
      }

      // Never retry permanent 4xx errors (including 403 WAF blocks); only bounded retry on transient timeout/5xx/queue/network reset.
      const canRetry =
        attempt < maxRetries &&
        !isPermanentClientError &&
        (isTimeout || isServerError || isCloudflareOrQueue || Boolean(networkErrorCode));

      if (!canRetry) {
        return {
          url,
          finalUrl,
          statusCode,
          httpStatus: statusCode,
          providerBlockDetected: isCloudflareOrQueue || isWafOrBotBlock,
          timeoutPhase: isTimeout ? 'navigation' : 'none',
          networkErrorCode,
          isTimeout,
          isCloudflareOrQueue,
          isServerError,
          isPermanentClientError,
          retried,
          initialFailureMessage,
          failureMessage,
        };
      }

      retried = true;
      await page.waitForTimeout(1200 * (attempt + 1)).catch(() => undefined);
    }

    return {
      url,
      finalUrl: page.url() || url,
      providerBlockDetected: false,
      timeoutPhase: 'none',
      isTimeout: false,
      isCloudflareOrQueue: false,
      isServerError: false,
      isPermanentClientError: false,
      retried,
      initialFailureMessage,
      failureMessage: initialFailureMessage || `Navigation failed for ${url}`,
    };
  }

  async waitForPageStable(page: Page): Promise<void> {
    try {
      await page.waitForLoadState('domcontentloaded', {
        timeout: Math.min(this.config.timeoutMs, 10000),
      });
    } catch {
      // Proceed even if load event took longer; inspect current DOM.
    }
    try {
      await page.waitForLoadState('networkidle', {
        timeout: Math.min(this.config.timeoutMs, 3500),
      });
    } catch {
      // Many SPAs keep long-polling connections open; short settle is sufficient.
    }
    await page.waitForTimeout(250);
  }

  async captureScreenshot(
    page: Page,
    runId: string,
    label: string,
    testId?: string,
    stepNumber?: number
  ): Promise<ScreenshotRecord> {
    const dir = path.resolve(this.config.storageDir, 'screenshots', runId);
    await fs.mkdir(dir, { recursive: true });

    const safeLabel = label
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 50);
    const id = crypto.randomUUID().slice(0, 8);
    const filename = `${Date.now()}-${safeLabel || 'capture'}-${id}.png`;
    const filePath = path.join(dir, filename);

    await page.screenshot({
      path: filePath,
      fullPage: false,
      timeout: 6000,
      animations: 'disabled',
    });

    return {
      id: crypto.randomUUID(),
      runId,
      testId,
      stepNumber,
      label,
      filePath,
      publicUrl: `/api/screenshots/${encodeURIComponent(runId)}/${encodeURIComponent(filename)}`,
      capturedAt: new Date().toISOString(),
    };
  }

  private parseAndValidateStorageState(rawJson: string): PlaywrightStorageState {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      throw new AuthenticationError(
        'Invalid storageStateJson: payload is not valid JSON.'
      );
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new AuthenticationError(
        'Invalid storageStateJson: expected a JSON object with "cookies" and/or "origins".'
      );
    }

    const obj = parsed as { cookies?: unknown; origins?: unknown };
    const hasCookies = Array.isArray(obj.cookies);
    const hasOrigins = Array.isArray(obj.origins);
    if (!hasCookies && !hasOrigins) {
      throw new AuthenticationError(
        'Invalid storageStateJson: must include a "cookies" array or "origins" array.'
      );
    }

    const cookiesRaw = hasCookies ? (obj.cookies as unknown[]) : [];
    const cookies = cookiesRaw.map((item, idx) => {
      if (!item || typeof item !== 'object') {
        throw new AuthenticationError(
          `Invalid storageStateJson: cookie at index ${idx} must be an object.`
        );
      }
      const c = item as Record<string, unknown>;
      if (typeof c.name !== 'string' || typeof c.value !== 'string') {
        throw new AuthenticationError(
          `Invalid storageStateJson: cookie at index ${idx} must contain string "name" and "value".`
        );
      }
      if (typeof c.domain !== 'string' && typeof c.url !== 'string') {
        throw new AuthenticationError(
          `Invalid storageStateJson: cookie "${c.name}" must specify "domain" or "url".`
        );
      }
      const sameSite: 'Strict' | 'Lax' | 'None' =
        c.sameSite === 'Strict' || c.sameSite === 'None' || c.sameSite === 'Lax'
          ? c.sameSite
          : 'Lax';
      return {
        name: c.name,
        value: c.value,
        domain: typeof c.domain === 'string' ? c.domain : new URL(String(c.url)).hostname,
        path: typeof c.path === 'string' && c.path ? c.path : '/',
        expires: typeof c.expires === 'number' ? c.expires : -1,
        httpOnly: Boolean(c.httpOnly),
        secure: Boolean(c.secure),
        sameSite,
      };
    });

    const originsRaw = hasOrigins ? (obj.origins as unknown[]) : [];
    const origins = originsRaw.map((item, idx) => {
      if (!item || typeof item !== 'object') {
        throw new AuthenticationError(
          `Invalid storageStateJson: origin at index ${idx} must be an object.`
        );
      }
      const o = item as Record<string, unknown>;
      if (typeof o.origin !== 'string' || !Array.isArray(o.localStorage)) {
        throw new AuthenticationError(
          `Invalid storageStateJson: origin at index ${idx} must contain "origin" and "localStorage" array.`
        );
      }
      return {
        origin: o.origin,
        localStorage: (o.localStorage as Array<{ name: string; value: string }>).map(
          (entry) => ({
            name: String(entry.name),
            value: String(entry.value),
          })
        ),
      };
    });

    return { cookies, origins };
  }

  private buildAuthTargetHint(hint: string, defaultLabel: string): TargetSelector {
    const trimmed = hint.trim();
    const looksLikeCss = /^[#.\[]|^input\b|^button\b|>/.test(trimmed);
    return {
      description: `${defaultLabel} (${trimmed})`,
      label: looksLikeCss ? undefined : trimmed,
      accessibleName: looksLikeCss ? undefined : trimmed,
      placeholder: looksLikeCss ? undefined : trimmed,
      text: looksLikeCss ? undefined : trimmed,
      cssFallback: looksLikeCss ? trimmed : undefined,
    };
  }

  private async resolveAuthControl(
    page: Page,
    elements: DiscoveredElement[],
    hint: string | undefined,
    discoveredCandidates: DiscoveredElement[],
    fallbackSelectors: TargetSelector[],
    controlLabel: string
  ) {
    if (hint && hint.trim()) {
      try {
        return await resolveTargetLocator(
          page,
          this.buildAuthTargetHint(hint, controlLabel),
          elements,
          { requireVisible: true, allowAmbiguous: false }
        );
      } catch (err) {
        throw new AuthenticationError(
          `Could not locate configured ${controlLabel} ("${hint.trim()}"): ${
            err instanceof Error ? err.message : String(err)
          }`
        );
      }
    }

    for (const el of discoveredCandidates) {
      try {
        return await resolveTargetLocator(
          page,
          { elementId: el.elementId, description: controlLabel },
          elements,
          { requireVisible: true, allowAmbiguous: true }
        );
      } catch {
        // Try next discovered candidate
      }
    }

    for (const sel of fallbackSelectors) {
      try {
        return await resolveTargetLocator(page, sel, elements, {
          requireVisible: true,
          allowAmbiguous: true,
        });
      } catch {
        // Try next fallback
      }
    }

    throw new AuthenticationError(
      `Could not locate ${controlLabel} control on login page.`
    );
  }

  /**
   * Authenticates a browser session once before exploration using either injected Playwright
   * storageState or a form-based login flow, storing resulting cookies/localStorage in memory.
   */
  async authenticateSession(
    auth: RunAuthConfig,
    targetUrl: string
  ): Promise<{
    storageState?: PlaywrightStorageState;
    extraHeaders?: Record<string, string>;
  }> {
    if (!hasConfiguredAuth(auth)) {
      return {};
    }

    const mode = resolveRunAuthMode(auth);
    if (mode === 'storage_state') {
      if (!auth.storageStateJson?.trim()) {
        throw new AuthenticationError(
          'Authentication mode "storage_state" requires storageStateJson.'
        );
      }
      const storageState = this.parseAndValidateStorageState(auth.storageStateJson);
      this.setSessionAuth({
        storageState,
        extraHeaders: auth.extraHeaders,
      });
      return { storageState, extraHeaders: auth.extraHeaders };
    }

    // mode === 'form_login'
    const username = auth.username?.trim();
    const password = auth.password;
    if (!username || !password) {
      throw new AuthenticationError(
        'Form login authentication requires both username and password.'
      );
    }

    const loginUrl = auth.loginUrl?.trim() || targetUrl;
    const urlCheck = validateTargetUrl(loginUrl, {
      allowLocalTargets: this.config.allowLocalTargets,
    });
    if (!urlCheck.valid || !urlCheck.normalizedUrl) {
      throw new AuthenticationError(
        `Invalid or blocked login URL "${loginUrl}": ${urlCheck.reason || 'SSRF validation failed'}`
      );
    }

    const { context, page, telemetry } = await this.createIsolatedContext({
      skipSessionAuth: true,
      extraHeadersOverride: auth.extraHeaders,
    });

    try {
      const navRes = await this.navigateWithDiagnostics(page, urlCheck.normalizedUrl, {
        timeoutMs: this.config.navigationTimeoutMs ?? this.config.timeoutMs,
        maxTransientRetries: 1,
      });
      if (navRes.failureMessage) {
        throw new AuthenticationError(
          `Failed to load login page at ${urlCheck.normalizedUrl}: ${navRes.failureMessage}`
        );
      }

      await this.waitForPageStable(page);
      const initialLoginUrl = normalizeUrl(page.url());
      const inspection = await inspectPage(page, 0, telemetry, 0);

      const userCandidates = inspection.elements.filter(
        (e) =>
          e.isVisible &&
          (e.elementType === 'email_input' ||
            ((e.elementType === 'text_input' || e.role === 'textbox') &&
              /email|user|login|account/i.test(
                `${e.label ?? ''} ${e.placeholder ?? ''} ${e.accessibleName ?? ''}`
              )))
      );
      const passCandidates = inspection.elements.filter(
        (e) => e.isVisible && (e.elementType === 'password_input' || e.inputType === 'password')
      );
      const submitCandidates = inspection.elements.filter(
        (e) =>
          e.isVisible &&
          e.elementType === 'button' &&
          /log\s*in|sign\s*in|submit|continue|enter/i.test(
            `${e.accessibleName ?? ''} ${e.visibleText ?? ''}`
          )
      );

      const userResolved = await this.resolveAuthControl(
        page,
        inspection.elements,
        auth.usernameTarget,
        userCandidates,
        [
          { role: 'textbox', label: 'Username', accessibleName: 'Username', description: 'Username field' },
          { role: 'textbox', label: 'Email', accessibleName: 'Email', description: 'Email field' },
          { cssFallback: 'input[type="email"], input[name*="user" i], input[name*="email" i], input[type="text"]', description: 'Username input' },
        ],
        'username/email input'
      );

      const passResolved = await this.resolveAuthControl(
        page,
        inspection.elements,
        auth.passwordTarget,
        passCandidates,
        [
          { role: 'textbox', label: 'Password', accessibleName: 'Password', description: 'Password field' },
          { cssFallback: 'input[type="password"]', description: 'Password input' },
        ],
        'password input'
      );

      const submitResolved = await this.resolveAuthControl(
        page,
        inspection.elements,
        auth.submitTarget,
        submitCandidates,
        [
          { role: 'button', accessibleName: 'Login', description: 'Login button' },
          { role: 'button', accessibleName: 'Log in', description: 'Log in button' },
          { role: 'button', accessibleName: 'Sign in', description: 'Sign in button' },
          { cssFallback: 'button[type="submit"], input[type="submit"]', description: 'Submit button' },
        ],
        'login submit button'
      );

      await userResolved.locator.fill(username);
      await passResolved.locator.fill(password);

      await Promise.all([
        page.waitForLoadState('domcontentloaded', { timeout: Math.min(this.config.timeoutMs, 10000) }).catch(() => undefined),
        submitResolved.locator.click(),
      ]);
      await this.waitForPageStable(page);

      const successHint = auth.successIndicator?.trim();
      if (successHint) {
        const isUrlMatch =
          (successHint.startsWith('/') || /^https?:\/\//i.test(successHint)) &&
          page.url().includes(successHint);

        if (!isUrlMatch) {
          const looksCss = /^[#.\[]/.test(successHint);
          const indicatorLoc = looksCss
            ? page.locator(successHint).first()
            : page.getByText(successHint).first();
          const visible = await indicatorLoc
            .waitFor({
              state: 'visible',
              timeout: Math.min(this.config.timeoutMs, 6000),
            })
            .then(() => true)
            .catch(() => false);
          if (!visible) {
            throw new AuthenticationError(
              `Authentication failed: expected success indicator "${successHint}" did not appear after login submission (current URL: ${page.url()}).`
            );
          }
        }
      } else {
        const postUrl = normalizeUrl(page.url());
        const postInspection = await inspectPage(page, 0, telemetry, 0);
        const bodyText = await page
          .evaluate(() => document.body?.innerText?.slice(0, 1500) || '')
          .catch(() => '');
        const stillHasPasswordField = postInspection.elements.some(
          (e) =>
            e.isVisible &&
            (e.elementType === 'password_input' || e.inputType === 'password')
        );
        const hasExplicitAuthError =
          /\b(invalid credentials|invalid username|invalid password|incorrect password|incorrect username|wrong password|login failed|authentication failed|unauthorized|access denied)\b/i.test(
            bodyText
          );

        if (
          hasExplicitAuthError ||
          (stillHasPasswordField && postUrl === initialLoginUrl)
        ) {
          throw new AuthenticationError(
            `Form authentication failed at ${page.url()}: ${
              hasExplicitAuthError
                ? 'login page reported invalid credentials'
                : 'remained on login form after submitting credentials'
            }.`
          );
        }
      }

      const storageState = await context.storageState();
      this.setSessionAuth({
        storageState,
        extraHeaders: auth.extraHeaders,
      });
      return { storageState, extraHeaders: auth.extraHeaders };
    } finally {
      await context.close().catch(() => undefined);
    }
  }

  async close(): Promise<void> {
    if (this.browser) {
      await this.browser.close().catch(() => undefined);
      this.browser = null;
    }
    this.sessionStorageState = undefined;
    this.sessionExtraHeaders = undefined;
    this.sessionAuthenticated = false;
  }
}
