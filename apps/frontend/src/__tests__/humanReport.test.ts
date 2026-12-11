import { describe, expect, it } from 'vitest';
import {
  buildHumanRunReport,
  exportReadableHtmlReport,
  exportReadableMarkdownReport,
  isAuthenticatedRunConfig,
  translateStepToEnglish,
  type RawTestReportData,
} from '../utils/humanReport';

describe('humanReport conversational formatter', () => {
  it('generates executive verdict and page-by-page summaries for all-passing run', () => {
    const reportData: RawTestReportData = {
      summary: {
        targetUrl: 'https://example.com',
        totalDurationMs: 12400,
        generatedTestCases: 5,
        passedTests: 5,
        failedTests: 0,
        recoveredTests: 0,
        environmentBlockedTests: 0,
        incompleteTests: 0,
        passRatePercent: 100,
        completenessRatePercent: 100,
        exploredPagesCount: 3,
      },
      exploredPages: [
        { url: 'https://example.com/', title: 'Home', depth: 0, elementsCount: 15 },
        { url: 'https://example.com/login', title: 'Login', depth: 1, elementsCount: 6 },
        { url: 'https://example.com/large_form', title: 'Form', depth: 1, elementsCount: 22 },
      ],
      testResults: [
        ...Array.from({ length: 3 }, (_, i) => ({
          testId: `TC-00${i + 1}`,
          name: `Home check ${i + 1}`,
          description: `Verify home section ${i + 1}`,
          priority: 'High' as const,
          status: 'passed',
          finalStatus: 'passed',
          recoveryStatus: 'not_needed',
          startUrl: 'https://example.com/',
          steps: [
            {
              stepNumber: 1,
              phase: 'assertion' as const,
              action: 'assert',
              targetSummary: 'Heading',
              expectedResult: 'Verify heading is visible',
              actualResult: 'Text "Welcome" is visible on page',
              status: 'passed' as const,
            },
          ],
        })),
        {
          testId: 'TC-004',
          name: 'Verify valid sign-in flow',
          description: 'Confirm user can sign in cleanly',
          priority: 'Critical',
          status: 'passed',
          finalStatus: 'passed',
          recoveryStatus: 'not_needed',
          startUrl: 'https://example.com/login',
          steps: [
            {
              stepNumber: 1,
              phase: 'assertion',
              action: 'assert',
              targetSummary: 'Welcome message',
              expectedResult: 'Welcome appears',
              actualResult: 'Text "Welcome" is visible on page',
              status: 'passed',
            },
          ],
        },
        {
          testId: 'TC-005',
          name: 'Verify large form inputs',
          description: 'Confirm country dropdown and text fields work',
          priority: 'Medium',
          status: 'passed',
          finalStatus: 'passed',
          recoveryStatus: 'not_needed',
          startUrl: 'https://example.com/large_form',
          steps: [
            {
              stepNumber: 1,
              phase: 'main',
              action: 'select_option',
              targetSummary: 'Country dropdown',
              input: 'Canada',
              expectedResult: 'Canada selected',
              status: 'passed',
            },
          ],
        },
      ],
    };

    const human = buildHumanRunReport({
      runId: 'run-pass-all',
      targetUrl: 'https://example.com',
      reportData,
    });

    expect(human.executiveVerdict).toBe(
      'All 5 checks passed across 3 pages with zero application issues.'
    );
    expect(human.pageSummaries).toHaveLength(3);
    expect(human.pageSummaries[0]).toMatchObject({
      pathLabel: '/',
      pageName: 'Home Page',
      summaryText: '3 checks passed',
    });
    expect(human.pageSummaries[1]).toMatchObject({
      pathLabel: '/login',
      pageName: 'Login Page',
      summaryText: 'Verify valid sign-in flow',
    });
    expect(human.pageSummaries[2]).toMatchObject({
      pathLabel: '/large_form',
      pageName: 'Large Form',
      summaryText: 'Verify large form inputs',
    });
  });

  it('translates actions and assertions into conversational plain English without jargon', () => {
    expect(
      translateStepToEnglish({
        stepNumber: 1,
        action: 'fill',
        targetSummary: 'Username input',
        input: 'tomsmith',
        expectedResult: 'Username entered',
        status: 'passed',
      })
    ).toBe("Typed 'tomsmith' into the Username field");

    expect(
      translateStepToEnglish({
        stepNumber: 2,
        action: 'fill',
        targetSummary: 'Password field',
        target: { inputType: 'password', description: 'Password field' },
        input: 'SuperSecretPassword!',
        expectedResult: 'Password entered',
        status: 'passed',
      })
    ).toBe('Typed password (••••••••) into the Password field');

    expect(
      translateStepToEnglish({
        stepNumber: 3,
        action: 'select_option',
        targetSummary: 'Country dropdown',
        input: 'Canada',
        expectedResult: 'Canada selected',
        status: 'passed',
      })
    ).toBe("Selected 'Canada' from the Country dropdown");

    expect(
      translateStepToEnglish({
        stepNumber: 4,
        action: 'click',
        targetSummary: 'role=button[name="Login"]',
        expectedResult: 'Clicked login',
        status: 'passed',
      })
    ).toBe("Clicked the 'Login' button");

    expect(
      translateStepToEnglish({
        stepNumber: 5,
        action: 'click',
        targetSummary: 'role=link[name="A/B Testing"]',
        expectedResult: 'Opened link',
        status: 'passed',
      })
    ).toBe("Opened the 'A/B Testing' link");

    expect(
      translateStepToEnglish({
        stepNumber: 6,
        action: 'assert',
        targetSummary: 'Username input',
        expectedResult: 'Username field is visible',
        actualResult: 'Element "Username input" is visible',
        status: 'passed',
      })
    ).toBe('Confirmed the Username field appeared on screen');

    expect(
      translateStepToEnglish({
        stepNumber: 7,
        action: 'assert',
        targetSummary: 'Username input',
        expectedResult: 'Username field is enabled',
        actualResult: 'Element "Username input" is enabled',
        status: 'passed',
      })
    ).toBe('Confirmed the Username field is ready for typing');

    expect(
      translateStepToEnglish({
        stepNumber: 8,
        action: 'assert',
        targetSummary: 'URL check',
        expectedResult: 'URL matches /abtest',
        actualResult: 'URL matched: "https://example.com/abtest"',
        status: 'passed',
      })
    ).toBe('Confirmed the browser navigated to /abtest');

    expect(
      translateStepToEnglish({
        stepNumber: 9,
        action: 'assert',
        targetSummary: 'Flash banner',
        expectedResult: 'Verify "You logged into a secure area!" is visible',
        actualResult: 'Text "You logged into a secure area!" is visible on page',
        status: 'passed',
      })
    ).toBe("Confirmed the message 'You logged into a secure area!' appeared");
  });

  it('formats incomplete checks cleanly and renders verdict + Needs Review badge', () => {
    const reportData: RawTestReportData = {
      summary: {
        targetUrl: 'https://demo.example.com',
        totalDurationMs: 18000,
        generatedTestCases: 7,
        passedTests: 6,
        failedTests: 0,
        incompleteTests: 1,
        exploredPagesCount: 3,
      },
      exploredPages: [
        { url: 'https://demo.example.com/', title: 'Home', depth: 0, elementsCount: 10 },
        {
          url: 'https://demo.example.com/two_factor_login',
          title: 'Two-Factor Login',
          depth: 1,
          elementsCount: 5,
        },
      ],
      testResults: [
        ...Array.from({ length: 6 }, (_, i) => ({
          testId: `TC-00${i + 1}`,
          name: `Passing check ${i + 1}`,
          description: `Check ${i + 1}`,
          priority: 'High' as const,
          status: 'passed',
          finalStatus: 'passed',
          recoveryStatus: 'not_needed',
          startUrl: 'https://demo.example.com/',
          steps: [
            {
              stepNumber: 1,
              phase: 'assertion' as const,
              action: 'assert',
              targetSummary: 'Heading',
              expectedResult: 'Heading visible',
              actualResult: 'Text "Dashboard" is visible on page',
              status: 'passed' as const,
            },
          ],
        })),
        {
          testId: 'TC-007',
          name: 'Submit two-factor login form',
          description: 'Fill two-factor login fields and click "Next"',
          priority: 'High',
          status: 'passed',
          finalStatus: 'incomplete',
          completenessStatus: 'incomplete_test_specification',
          completenessIssues: [
            'Form submission test filled fields without clicking "Next" submit button.',
          ],
          startUrl: 'https://demo.example.com/two_factor_login',
          recoveryStatus: 'not_needed',
          steps: [
            {
              stepNumber: 1,
              phase: 'main',
              action: 'fill',
              targetSummary: 'Code input',
              input: '123456',
              expectedResult: 'Code entered',
              status: 'passed',
            },
            {
              stepNumber: 2,
              phase: 'assertion',
              action: 'assert',
              targetSummary: 'Code input',
              expectedResult: 'Code field is visible',
              actualResult: 'Element "Code input" is visible',
              status: 'passed',
            },
          ],
        },
      ],
    };

    const human = buildHumanRunReport({
      runId: 'run-incomplete-1',
      targetUrl: 'https://demo.example.com',
      reportData,
    });

    expect(human.executiveVerdict).toBe('6 of 7 checks passed — 1 check stopped early');

    const incompleteCard = human.testCards.find((c) => c.testId === 'TC-007');
    expect(incompleteCard?.displayStatus).toBe('Needs Review (Incomplete Check)');
    expect(incompleteCard?.failureCallout?.classification).toBe(
      'Needs Review (Incomplete Check)'
    );
    expect(incompleteCard?.failureCallout?.explanation).toContain(
      "TestForge opened the Two-Factor Login page and checked the fields, but stopped before clicking 'Next'—so this test wasn't counted as a full pass."
    );
    expect(incompleteCard?.story).toHaveLength(2);
    expect(incompleteCard?.story[0].text).toBe("Typed '123456' into the Code field");
    expect(incompleteCard?.story[1].text).toBe('Confirmed the Code field appeared on screen');
  });

  it('builds self-healing callout, failure classification labels, and cosmetic noise grouping for developer telemetry', () => {
    const reportData: RawTestReportData = {
      summary: {
        targetUrl: 'https://demo.example.com',
        totalDurationMs: 24500,
        generatedTestCases: 3,
        passedTests: 0,
        finalPassesAfterRecovery: 1,
        failedTests: 2,
        recoveredTests: 1,
        environmentBlockedTests: 1,
        incompleteTests: 0,
        passRatePercent: 33,
        completenessRatePercent: 100,
        exploredPagesCount: 2,
      },
      exploredPages: [
        { url: 'https://demo.example.com/', title: 'Home', depth: 0, elementsCount: 15 },
        { url: 'https://demo.example.com/login', title: 'Login', depth: 1, elementsCount: 8 },
      ],
      testResults: [
        {
          testId: 'TC-001',
          name: 'Sign in with password',
          description: 'Log in using valid credentials and verify dashboard loads',
          priority: 'Critical',
          status: 'failed',
          finalStatus: 'recovered',
          recoveryStatus: 'recovered',
          requiredState: 'User starts on the Login page',
          preconditions: ['Test account is registered'],
          executionStateBeforeTest: {
            url: 'https://demo.example.com/login',
            title: 'Login',
            visibleElementCount: 8,
            domHash: 'abc123',
            isolationMode: 'isolated',
          },
          steps: [
            {
              stepNumber: 1,
              phase: 'setup',
              action: 'navigate',
              targetSummary: 'https://demo.example.com/login',
              expectedResult: 'Open login page',
              status: 'passed',
            },
            {
              stepNumber: 2,
              phase: 'main',
              action: 'fill',
              targetSummary: 'Password textbox',
              input: 'TopSecret123',
              expectedResult: 'Fill password',
              status: 'passed',
              resolvedStrategy: 'label(Password)',
              attemptedStrategies: ['label(Password)'],
            },
            {
              stepNumber: 3,
              phase: 'main',
              action: 'click',
              targetSummary: 'role=button[name="Close"]',
              expectedResult: 'Click submit',
              status: 'failed',
              errorMessage: 'Original locator failed',
              resolvedStrategy: null,
              attemptedStrategies: ['role(button, Close)', 'text(Close)'],
            },
            {
              stepNumber: 4,
              phase: 'assertion',
              action: 'assert',
              targetSummary: 'Welcome banner',
              expectedResult: 'Verify "Welcome back" is visible',
              actualResult: 'Text "Welcome back" is visible on page',
              status: 'passed',
            },
          ],
          diagnostics: [
            {
              category: 'third_party_resource_failure',
              message:
                'Failed to load https://298279967.log.optimizely.com/event: ERR_NAME_NOT_RESOLVED',
              isCosmeticThirdParty: true,
              isRelevantToTest: false,
            },
            {
              category: 'mixed_content',
              message: 'Mixed Content: http://fonts.googleapis.com/css skipped',
              isCosmeticThirdParty: true,
              isRelevantToTest: false,
            },
            {
              category: 'application_api_failure',
              message: 'POST /api/session returned 500',
              isCosmeticThirdParty: false,
              isRelevantToTest: true,
            },
          ],
          screenshotPaths: ['/storage/screenshots/tc001-recovery.png'],
        },
        {
          testId: 'TC-002',
          name: 'Verify dashboard heading',
          description: 'Confirm main section heading renders',
          priority: 'High',
          status: 'failed',
          finalStatus: 'failed',
          recoveryStatus: 'unrecoverable',
          steps: [
            {
              stepNumber: 1,
              phase: 'assertion',
              action: 'assert',
              targetSummary: 'Account Overview heading',
              expectedResult: 'Verify "Account Overview" heading is visible',
              actualResult: 'Heading not found',
              status: 'failed',
              errorMessage: 'Timeout waiting for heading',
            },
          ],
          screenshotPaths: ['/storage/screenshots/tc002-fail.png'],
        },
        {
          testId: 'TC-003',
          name: 'Open billing portal',
          description: 'Verify billing portal loads cleanly',
          priority: 'Medium',
          status: 'failed',
          finalStatus: 'failed',
          recoveryStatus: 'not_needed',
          environmentBlocked: true,
          steps: [
            {
              stepNumber: 1,
              phase: 'main',
              action: 'navigate',
              targetSummary: 'https://demo.example.com/billing',
              expectedResult: 'Page loads',
              status: 'failed',
              errorMessage: 'Navigation timeout 25000ms exceeded',
            },
          ],
        },
      ],
      failureAnalyses: [
        {
          testId: 'TC-001',
          failedStepNumber: 3,
          category: 'locator_failure',
          certainty: 'inconclusive',
          explanation: 'The Sign In button label changed in the DOM.',
          expected: 'Login button clickable',
          actual: 'Old Close label did not match',
          rootCause: 'Outdated selector',
          recommendation: 'Use accessible button name',
          confidence: 'High',
        },
        {
          testId: 'TC-002',
          failedStepNumber: 1,
          category: 'application_failure',
          certainty: 'confirmed_failure',
          explanation:
            'The Account Overview heading was missing from the dashboard page.',
          expected: 'Account Overview heading visible',
          actual: 'Heading not found',
          rootCause: 'Component failed to render',
          recommendation: 'Inspect dashboard header template',
          confidence: 'High',
        },
        {
          testId: 'TC-003',
          failedStepNumber: 1,
          category: 'navigation_timeout',
          certainty: 'confirmed_failure',
          explanation:
            'The server took too long to respond when loading the billing route.',
          expected: 'HTTP 200',
          actual: 'Timeout after 25s',
          rootCause: 'Slow upstream response',
          recommendation: 'Retry once host capacity stabilizes',
          confidence: 'High',
        },
      ],
      recoveryAttempts: [
        {
          testId: 'TC-001',
          attemptNumber: 1,
          strategy: 'alternative_locator',
          status: 'recovered',
          result: 'Resolved Sign In button and completed test',
          originalLocator: 'role=button[name="Close"]',
          proposedLocator: 'role=button[name="Sign In"]',
          actualRecoveryLocator: 'role=button[name="Sign In"]',
          resolvedStrategy: 'role(button, Sign In)',
        },
      ],
    };

    const human = buildHumanRunReport({
      runId: 'run-mixed',
      targetUrl: 'https://demo.example.com',
      reportData,
    });

    expect(human.executiveVerdict).toBe(
      '1 of 3 checks passed — 1 auto-healed, 1 failed due to a missing heading, 1 blocked by a slow server response'
    );

    const tc1 = human.testCards[0];
    expect(tc1.filterBucket).toBe('auto_healed');
    expect(tc1.displayStatus).toBe('Auto-Healed');
    expect(tc1.story.map((s) => s.text)).toContain(
      'Typed password (••••••••) into the Password field'
    );
    expect(tc1.story.map((s) => s.text).join(' ')).not.toContain('TopSecret123');
    expect(tc1.recoveryCallout).not.toBeNull();
    expect(tc1.recoveryCallout?.howFixed).toContain('role=button[name="Sign In"]');
    expect(tc1.cosmeticNoiseCount).toBe(2);
    expect(tc1.cosmeticNoiseLabel).toBe('2 third-party analytics requests ignored');
    expect(tc1.technicalDetails.relevantDiagnostics).toHaveLength(1);
    expect(tc1.technicalDetails.executionStateBeforeTest?.domHash).toBe('abc123');
    expect(tc1.screenshots[0].isFailureOrRecovery).toBe(true);

    const tc2 = human.testCards[1];
    expect(tc2.filterBucket).toBe('failed');
    expect(tc2.failureCallout?.classification).toBe('Application Issue');
    expect(tc2.failureCallout?.recommendation).toBe(
      'Inspect dashboard header template'
    );

    const tc3 = human.testCards[2];
    expect(tc3.filterBucket).toBe('environment_blocked');
    expect(tc3.failureCallout?.classification).toBe(
      'Network / Environment Timeout'
    );

    // Verify Markdown & HTML export stay clean and never expose passwords or analytics noise
    const md = exportReadableMarkdownReport(human);
    expect(md).toContain('Executive Verdict');
    expect(md).toContain('What Was Tested');
    expect(md).toContain('Typed password (••••••••) into the Password field');
    expect(md).not.toContain('TopSecret123');
    expect(md).not.toContain('2 third-party analytics requests ignored');

    const html = exportReadableHtmlReport(human);
    expect(html).toContain('TESTFORGE SUMMARY REPORT');
    expect(html).toContain('What Was Tested');
    expect(html).toContain('Application Issue');
    expect(html).toContain('Network / Environment Timeout');
    expect(html).not.toContain('TopSecret123');
  });

  it('detects authenticated runs cleanly without exposing passwords', () => {
    expect(isAuthenticatedRunConfig({ mode: 'none' }, null)).toBe(false);
    expect(
      isAuthenticatedRunConfig(
        { mode: 'form_login', username: 'alice', password: '********' },
        null
      )
    ).toBe(true);
    expect(
      isAuthenticatedRunConfig(undefined, {
        authenticated: true,
        authMode: 'storage_state',
      })
    ).toBe(true);

    const report = buildHumanRunReport({
      runId: 'run-auth-ui',
      targetUrl: 'https://app.example.com/dashboard',
      authConfig: {
        mode: 'form_login',
        username: 'alice',
        password: '********',
      },
      reportData: {
        summary: {
          authenticated: true,
          authMode: 'form_login',
          generatedTestCases: 1,
          passedTests: 1,
          exploredPagesCount: 1,
        },
        testResults: [],
      },
    });
    expect(report.authenticated).toBe(true);
    expect(report.authMode).toBe('form_login');
  });

  it('produces plain-English firewall and unreachable verdicts with actionable next steps when exploration halts early', () => {
    const wafReport = buildHumanRunReport({
      runId: 'run-cricbuzz-waf',
      targetUrl: 'https://www.cricbuzz.com/',
      runStatus: 'failed',
      reportData: {
        summary: {
          targetUrl: 'https://www.cricbuzz.com/',
          generatedTestCases: 0,
          passedTests: 0,
          exploredPagesCount: 0,
        },
        testResults: [],
        failureAnalyses: [
          {
            testId: 'RUN-EXPLORATION',
            failedStepNumber: 0,
            category: 'environment_network_failure',
            certainty: 'confirmed_failure',
            explanation:
              'The target website (https://www.cricbuzz.com/) actively blocked automated browser traffic (HTTP 403 security/bot protection).',
            expected: 'Target URL loads cleanly',
            actual: 'Security/bot protection block detected (HTTP 403)',
            rootCause: 'Upstream CDN/WAF returned HTTP 403',
            recommendation: 'Try a staging URL or session cookies',
            confidence: 'High',
            httpStatus: 403,
            providerBlockDetected: true,
          },
        ],
        screenshots: [
          {
            runId: 'run-cricbuzz-waf',
            label: 'explore-root-env-failure',
            publicUrl: '/api/screenshots/run-cricbuzz-waf/waf.png',
          },
        ],
      },
    });

    expect(wafReport.executiveVerdict).toBe(
      "Could not test Cricbuzz — the website's security firewall blocked automated browser access (HTTP 403)."
    );
    expect(wafReport.earlyStop?.kind).toBe('waf_block');
    expect(wafReport.earlyStop?.whatYouCanDo.length).toBeGreaterThanOrEqual(2);
    expect(wafReport.earlyStop?.screenshots).toHaveLength(1);
    expect(wafReport.earlyStop?.technicalCode).toContain('RUN-EXPLORATION (Step 0)');

    const md = exportReadableMarkdownReport(wafReport);
    expect(md).toContain("security firewall blocked automated browser access (HTTP 403)");
    expect(md).toContain('What you can do');
    expect(md).not.toContain('RUN-EXPLORATION');
    expect(md).not.toContain('Pass Rate Formula');

    const unreachableReport = buildHumanRunReport({
      runId: 'run-timeout',
      targetUrl: 'https://down.example.com/',
      runStatus: 'failed',
      reportData: {
        summary: { generatedTestCases: 0, passedTests: 0, exploredPagesCount: 0 },
        testResults: [],
        failureAnalyses: [
          {
            testId: 'RUN-EXPLORATION',
            failedStepNumber: 0,
            category: 'environment_network_failure',
            certainty: 'confirmed_failure',
            explanation:
              'Environment/network failure prevented initial exploration: ERR_NAME_NOT_RESOLVED',
            expected: 'Loads cleanly',
            actual: 'ERR_NAME_NOT_RESOLVED',
            rootCause: 'DNS failure',
            recommendation: 'Verify DNS',
            confidence: 'High',
            networkErrorCode: 'ERR_NAME_NOT_RESOLVED',
          },
        ],
      },
    });

    expect(unreachableReport.executiveVerdict).toBe(
      'Could not reach the website — the server did not respond in time or the URL could not be loaded.'
    );
    expect(unreachableReport.earlyStop?.kind).toBe('unreachable');
  });
});
