import net from 'node:net';

export interface UrlValidationResult {
  valid: boolean;
  normalizedUrl?: string;
  origin?: string;
  reason?: string;
}

const CLOUD_METADATA_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
  'metadata.goog',
  '100.100.100.200',
  '169.254.170.2',
]);

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a >= 224) return true; // multicast/reserved
  return false;
}

function isPrivateOrReservedIpv6(ip: string): boolean {
  const lower = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (lower === '::' || lower === '::1') return true;
  if (lower.startsWith('::ffff:')) {
    const v4 = lower.slice(7);
    if (net.isIPv4(v4)) return isPrivateOrReservedIpv4(v4);
  }
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // ULA fc00::/7
  if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
    return true; // fe80::/10 link-local
  }
  return false;
}

export function isMetadataHost(hostname: string): boolean {
  const clean = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return CLOUD_METADATA_HOSTS.has(clean);
}

export function isRestrictedHost(hostname: string): boolean {
  const clean = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!clean) return true;
  if (isMetadataHost(clean)) return true;

  if (
    clean === 'localhost' ||
    clean.endsWith('.localhost') ||
    clean.endsWith('.local') ||
    clean.endsWith('.internal') ||
    clean.endsWith('.home.arpa')
  ) {
    return true;
  }

  const ipVersion = net.isIP(clean);
  if (ipVersion === 4) {
    return isPrivateOrReservedIpv4(clean);
  }
  if (ipVersion === 6) {
    return isPrivateOrReservedIpv6(clean);
  }

  return false;
}

export interface UrlGuardOptions {
  allowLocalTargets?: boolean;
}

export function validateTargetUrl(
  rawUrl: string,
  options: UrlGuardOptions = {}
): UrlValidationResult {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, reason: 'Invalid URL syntax' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      valid: false,
      reason: `Unsupported URL protocol "${parsed.protocol}". Only http and https are allowed.`,
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      reason: 'Embedded credentials in target URLs are not permitted.',
    };
  }

  const hostname = parsed.hostname;
  if (isMetadataHost(hostname)) {
    return {
      valid: false,
      reason: `Access to cloud metadata host "${hostname}" is strictly prohibited.`,
    };
  }

  if (!options.allowLocalTargets && isRestrictedHost(hostname)) {
    return {
      valid: false,
      reason: `Access to local or private network host "${hostname}" is blocked by SSRF policy.`,
    };
  }

  parsed.hash = '';
  return {
    valid: true,
    normalizedUrl: parsed.toString(),
    origin: parsed.origin,
  };
}

export function isAllowedNavigationUrl(
  candidateUrl: string,
  targetOrigin: string,
  options: UrlGuardOptions = {}
): boolean {
  const check = validateTargetUrl(candidateUrl, options);
  if (!check.valid || !check.origin) return false;
  return check.origin === targetOrigin;
}

export function sanitizeUntrustedText(
  input: string | null | undefined,
  maxLength = 300
): string {
  if (!input) return '';
  const cleaned = input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxLength) return cleaned;
  return `${cleaned.slice(0, maxLength - 3)}...`;
}

const TRACKING_QUERY_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'utm_source_platform',
  'utm_creative_format',
  'utm_marketing_tactic',
  'fbclid',
  'gclid',
  'gbraid',
  'wbraid',
  'dclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'yclid',
  '_hsenc',
  '_hsmi',
  'mkt_tok',
  'igshid',
  'ref_src',
  'ref_url',
  '_ga',
  '_gl',
]);

/**
 * Normalizes a URL for exploration and page deduplication by:
 * - lowercasing scheme and host
 * - stripping URL fragments (#...)
 * - stripping known tracking/analytics parameters (utm_*, gclid, fbclid, msclkid, mc_cid, mc_eid, _ga, _gl, ref_src, etc.)
 * - sorting remaining functional query parameters canonically by key and value
 * - normalizing trailing slashes on non-root paths while preserving root '/'
 */
export function normalizeUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    parsed.protocol = parsed.protocol.toLowerCase();
    parsed.hostname = parsed.hostname.toLowerCase();
    parsed.hash = '';

    const keptEntries: Array<[string, string]> = [];
    parsed.searchParams.forEach((value, key) => {
      const lowerKey = key.toLowerCase();
      if (lowerKey.startsWith('utm_') || TRACKING_QUERY_PARAMS.has(lowerKey)) {
        return;
      }
      keptEntries.push([key, value]);
    });

    keptEntries.sort(([aKey, aVal], [bKey, bVal]) => {
      if (aKey !== bKey) return aKey.localeCompare(bKey);
      return aVal.localeCompare(bVal);
    });

    const nextSearch = new URLSearchParams();
    for (const [k, v] of keptEntries) {
      nextSearch.append(k, v);
    }
    parsed.search = nextSearch.toString() ? `?${nextSearch.toString()}` : '';

    if (parsed.pathname.length > 1 && parsed.pathname.endsWith('/')) {
      parsed.pathname = parsed.pathname.slice(0, -1);
    }

    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

export function normalizeExplorationUrl(rawUrl: string): string {
  return normalizeUrl(rawUrl);
}
