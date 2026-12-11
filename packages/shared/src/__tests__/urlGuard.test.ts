import { describe, expect, it } from 'vitest';
import {
  CreateRunRequestSchema,
  DEFAULT_RUN_CONFIG,
  hasConfiguredAuth,
  isAllowedNavigationUrl,
  normalizeExplorationUrl,
  normalizeUrl,
  sanitizeRunConfigForStorage,
  sanitizeUntrustedText,
  TestPlanSchema,
  validateTargetUrl,
} from '../index.js';

describe('URL Security Guard (SSRF Protection)', () => {
  it('allows valid public http/https URLs', () => {
    const res = validateTargetUrl('https://demo.playwright.dev/todomvc/#/');
    expect(res.valid).toBe(true);
    expect(res.origin).toBe('https://demo.playwright.dev');
    expect(res.normalizedUrl).toBe('https://demo.playwright.dev/todomvc/');
  });

  it('blocks non-http protocols', () => {
    expect(validateTargetUrl('file:///etc/passwd').valid).toBe(false);
    expect(validateTargetUrl('javascript:alert(1)').valid).toBe(false);
    expect(validateTargetUrl('ftp://example.com').valid).toBe(false);
  });

  it('blocks embedded credentials in URLs', () => {
    const res = validateTargetUrl('https://user:pass@example.com/login');
    expect(res.valid).toBe(false);
  });

  it('blocks cloud metadata endpoints even when allowLocalTargets is true', () => {
    expect(
      validateTargetUrl('http://169.254.169.254/latest/meta-data', {
        allowLocalTargets: true,
      }).valid
    ).toBe(false);
    expect(
      validateTargetUrl('http://metadata.google.internal/computeMetadata', {
        allowLocalTargets: true,
      }).valid
    ).toBe(false);
  });

  it('blocks localhost and private RFC1918 IPs by default', () => {
    expect(validateTargetUrl('http://localhost:3000').valid).toBe(false);
    expect(validateTargetUrl('http://127.0.0.1:8080').valid).toBe(false);
    expect(validateTargetUrl('http://10.0.0.5/admin').valid).toBe(false);
    expect(validateTargetUrl('http://192.168.1.10').valid).toBe(false);
    expect(validateTargetUrl('http://172.16.0.2').valid).toBe(false);
  });

  it('allows localhost only when allowLocalTargets is explicitly enabled', () => {
    const res = validateTargetUrl('http://127.0.0.1:4173/app', {
      allowLocalTargets: true,
    });
    expect(res.valid).toBe(true);
    expect(res.origin).toBe('http://127.0.0.1:4173');
  });

  it('enforces same-origin navigation checks', () => {
    expect(
      isAllowedNavigationUrl('https://example.com/cart', 'https://example.com')
    ).toBe(true);
    expect(
      isAllowedNavigationUrl('https://evil.com/phish', 'https://example.com')
    ).toBe(false);
  });
});

describe('Zod Schemas & Sanitization', () => {
  it('validates CreateRunRequestSchema defaults and bounds', () => {
    const parsed = CreateRunRequestSchema.parse({
      targetUrl: 'https://example.com',
    });
    expect(parsed.browser).toBe('chromium');
    expect(parsed.explorationDepth).toBe(2);
    expect(parsed.enableRecovery).toBe(true);
  });

  it('rejects TestStep missing required target or url', () => {
    const invalid = TestPlanSchema.safeParse({
      applicationSummary: 'Summary of demo app',
      inferredDomain: 'Demo',
      coverageNotes: 'Covers home page',
      testCases: [
        {
          testId: 'TC-1',
          name: 'Broken step',
          description: 'Missing url for navigate',
          category: 'functional',
          priority: 'High',
          startUrl: 'https://example.com',
          steps: [
            {
              stepNumber: 1,
              action: 'navigate',
              description: 'Navigate without URL',
              expectedResult: 'Should fail validation',
            },
          ],
          expectedOutcome: 'Fails schema check',
        },
      ],
    });
    expect(invalid.success).toBe(false);
  });

  it('strips control characters and truncates untrusted text', () => {
    const dirty = 'Hello\u0000\u0007   world\n\tfrom page';
    expect(sanitizeUntrustedText(dirty, 50)).toBe('Hello world from page');
    expect(sanitizeUntrustedText('a'.repeat(40), 10)).toBe('aaaaaaa...');
  });
});

describe('URL Normalization for Exploration Deduplication', () => {
  it('strips tracking query parameters (utm_*, fbclid, gclid, _ga, _gl, ref_src) and lowercases scheme/host', () => {
    expect(
      normalizeUrl(
        'HTTPS://AutomationExercise.COM/?utm_source=chatgpt.com&utm_medium=referral&_ga=1.2.3&_gl=4.5.6&ref_src=x'
      )
    ).toBe('https://automationexercise.com/');
    expect(
      normalizeExplorationUrl(
        'https://automationexercise.com/products/?fbclid=abc123&gclid=xyz&msclkid=9&mc_cid=1&mc_eid=2'
      )
    ).toBe('https://automationexercise.com/products');
    expect(
      normalizeUrl('https://automationexercise.com/products')
    ).toBe('https://automationexercise.com/products');
  });

  it('preserves meaningful functional query parameters and sorts them canonically', () => {
    const urlA = normalizeUrl(
      'https://example.com/products/?page=2&search=shirt&filter=cotton&utm_source=chatgpt.com'
    );
    const urlB = normalizeUrl(
      'https://example.com/products?search=shirt&filter=cotton&page=2&gclid=123'
    );
    expect(urlA).toBe('https://example.com/products?filter=cotton&page=2&search=shirt');
    expect(urlA).toBe(urlB);
    expect(
      normalizeUrl('https://example.com/products?search=dress&page=2')
    ).not.toBe(urlA);
  });

  it('strips URL fragments (#...) during normalization', () => {
    expect(
      normalizeUrl(
        'https://demo.playwright.dev/todomvc/?utm_source=test#/active'
      )
    ).toBe('https://demo.playwright.dev/todomvc');
  });
});

describe('Run Auth Validation & Credential Redaction', () => {
  it('validates form_login and storage_state auth configs via Zod', () => {
    const formOk = CreateRunRequestSchema.safeParse({
      targetUrl: 'https://example.com/dashboard',
      auth: {
        mode: 'form_login',
        loginUrl: 'https://example.com/login',
        username: 'alice',
        password: 'super-secret-password',
      },
    });
    expect(formOk.success).toBe(true);

    const formMissingPassword = CreateRunRequestSchema.safeParse({
      targetUrl: 'https://example.com/dashboard',
      auth: {
        mode: 'form_login',
        username: 'alice',
      },
    });
    expect(formMissingPassword.success).toBe(false);

    const storageOk = CreateRunRequestSchema.safeParse({
      targetUrl: 'https://example.com/dashboard',
      auth: {
        mode: 'storage_state',
        storageStateJson: JSON.stringify({
          cookies: [
            {
              name: 'session',
              value: 'secret_cookie_val',
              domain: 'example.com',
              path: '/',
            },
          ],
          origins: [],
        }),
      },
    });
    expect(storageOk.success).toBe(true);

    const badStorage = CreateRunRequestSchema.safeParse({
      targetUrl: 'https://example.com/dashboard',
      auth: {
        mode: 'storage_state',
        storageStateJson: 'not valid json',
      },
    });
    expect(badStorage.success).toBe(false);
  });

  it('redacts passwords, storageStateJson, and sensitive headers cleanly in sanitizeRunConfigForStorage', () => {
    const sanitizedForm = sanitizeRunConfigForStorage({
      ...DEFAULT_RUN_CONFIG,
      targetUrl: 'https://example.com/dashboard',
      auth: {
        mode: 'form_login',
        loginUrl: 'https://example.com/login',
        username: 'alice',
        password: 'my-raw-password',
        extraHeaders: {
          Authorization: 'Bearer secret-token-123',
          'X-API-Key': 'key-999',
          Accept: 'application/json',
        },
      },
    });

    expect(hasConfiguredAuth(sanitizedForm.auth)).toBe(true);
    expect(sanitizedForm.auth?.username).toBe('alice');
    expect(sanitizedForm.auth?.password).toBe('********');
    expect(sanitizedForm.auth?.extraHeaders?.Authorization).toBe('[REDACTED]');
    expect(sanitizedForm.auth?.extraHeaders?.['X-API-Key']).toBe('[REDACTED]');
    expect(sanitizedForm.auth?.extraHeaders?.Accept).toBe('application/json');

    const sanitizedStorage = sanitizeRunConfigForStorage({
      ...DEFAULT_RUN_CONFIG,
      targetUrl: 'https://example.com/dashboard',
      auth: {
        mode: 'storage_state',
        storageStateJson: '{"cookies":[{"name":"sid","value":"xyz","domain":"example.com","path":"/"}]}',
      },
    });
    expect(sanitizedStorage.auth?.storageStateJson).toBe('[REDACTED]');
  });
});
