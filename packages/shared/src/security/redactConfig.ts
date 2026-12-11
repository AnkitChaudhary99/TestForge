import type { RunAuthConfig, RunAuthMode, RunConfiguration } from '../types/index.js';

const SENSITIVE_HEADER_KEY_RE =
  /^(?:authorization|proxy-authorization|cookie|cookie2|set-cookie|x-api-key|api-key|x-auth-token|x-access-token|x-csrf-token|x-xsrf-token|x-session-token)$|token|secret|password|credential|session|auth/i;

export function resolveRunAuthMode(auth?: RunAuthConfig | null): RunAuthMode {
  if (!auth) return 'none';
  if (auth.mode === 'none') return 'none';
  if (auth.mode === 'storage_state' || auth.storageStateJson) return 'storage_state';
  if (auth.mode === 'form_login' || (auth.username && auth.password)) {
    return 'form_login';
  }
  return 'none';
}

export function hasConfiguredAuth(auth?: RunAuthConfig | null): boolean {
  return resolveRunAuthMode(auth) !== 'none';
}

/**
 * Redacts credentials, cookies, storageState payloads, and sensitive HTTP headers
 * before storing RunConfiguration in the database, emitting SSE payloads, or writing reports.
 */
export function sanitizeRunConfigForStorage<T extends RunConfiguration>(config: T): T {
  if (!config.auth) {
    return { ...config };
  }

  const sanitizedAuth: RunAuthConfig = {
    ...config.auth,
  };

  if (sanitizedAuth.password && sanitizedAuth.password.length > 0) {
    sanitizedAuth.password = '********';
  }

  if (sanitizedAuth.storageStateJson && sanitizedAuth.storageStateJson.length > 0) {
    sanitizedAuth.storageStateJson = '[REDACTED]';
  }

  if (sanitizedAuth.extraHeaders) {
    const redactedHeaders: Record<string, string> = {};
    for (const [key, value] of Object.entries(sanitizedAuth.extraHeaders)) {
      const isSensitive =
        SENSITIVE_HEADER_KEY_RE.test(key) ||
        /^(?:bearer|basic)\s+/i.test(value.trim());
      redactedHeaders[key] = isSensitive ? '[REDACTED]' : value;
    }
    sanitizedAuth.extraHeaders = redactedHeaders;
  }

  return {
    ...config,
    auth: sanitizedAuth,
  };
}
