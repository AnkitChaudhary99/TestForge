import type {
  AuthUserDto,
  CreateRunPayload,
  DiscoveredPageDto,
  ExecutionLogDto,
  OverviewAnalyticsDto,
  ReportHistoryItemDto,
  RunDetailsDto,
  RunEventDto,
  RunListItem,
  TestCaseDto,
} from '../types/api';

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    cache: 'no-store',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.success) {
    const msg =
      body?.error?.message ||
      `Request failed with status ${res.status}`;
    throw new Error(msg);
  }
  return body.data as T;
}

export const api = {
  auth: {
    me: () => apiFetch<{ user: AuthUserDto }>('/api/auth/me'),
    login: (payload: { email: string; password: string }) =>
      apiFetch<{ user: AuthUserDto; token: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    signup: (payload: { name: string; email: string; password: string }) =>
      apiFetch<{ user: AuthUserDto; token: string }>('/api/auth/signup', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    logout: () =>
      apiFetch<{ loggedOut: boolean }>('/api/auth/logout', {
        method: 'POST',
      }),
  },

  getHealth: () =>
    apiFetch<{
      status: string;
      database: string;
      geminiConfigured: boolean;
      timestamp: string;
    }>('/api/health'),

  getOverview: () => apiFetch<OverviewAnalyticsDto>('/api/analytics/overview'),

  createRun: (payload: CreateRunPayload) =>
    apiFetch<{ id: string }>('/api/runs', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listRuns: (params?: { status?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status) qs.set('status', params.status);
    if (params?.search) qs.set('search', params.search);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch<RunListItem[]>(`/api/runs${suffix}`);
  },

  getRun: (runId: string) => apiFetch<RunDetailsDto>(`/api/runs/${runId}`),

  getRunTests: (runId: string) =>
    apiFetch<TestCaseDto[]>(`/api/runs/${runId}/tests`),

  getRunExploration: (runId: string) =>
    apiFetch<DiscoveredPageDto[]>(`/api/runs/${runId}/exploration`),

  getRunLogs: (runId: string) =>
    apiFetch<ExecutionLogDto[]>(`/api/runs/${runId}/logs`),

  getRunReport: (runId: string) =>
    apiFetch<{
      id: string;
      runId: string;
      summary: ReportHistoryItemDto['summary'];
      reportData: Record<string, unknown> | null;
      generatedAt: string;
    }>(`/api/runs/${runId}/report`),

  cancelRun: (runId: string) =>
    apiFetch<unknown>(`/api/runs/${runId}/cancel`, { method: 'POST' }),

  listReports: (search?: string) => {
    const qs = search ? `?search=${encodeURIComponent(search)}` : '';
    return apiFetch<ReportHistoryItemDto[]>(`/api/reports${qs}`);
  },

  getHtmlReportUrl: (runId: string) => `/api/runs/${runId}/report/html`,
  getJsonReportUrl: (runId: string) => `/api/runs/${runId}/report/json`,
};

export function subscribeRunEvents(
  runId: string,
  onEvent: (event: RunEventDto) => void,
  onError?: () => void
): () => void {
  const es = new EventSource(`/api/runs/${runId}/events`);
  es.onmessage = (msg) => {
    try {
      const parsed = JSON.parse(msg.data) as RunEventDto;
      onEvent(parsed);
    } catch {
      // Ignore malformed chunk
    }
  };
  es.onerror = () => {
    onError?.();
  };
  return () => es.close();
}
