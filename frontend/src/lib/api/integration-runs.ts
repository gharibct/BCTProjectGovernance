import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { api, type Page } from "./client";

// Admin -> Integration Monitor. Read-only view of backend integration_runs —
// rows are written by the integrations themselves (see
// backend/app/services/integration_runs.py), never from the UI.

export type IntegrationRunStatus = "SUCCESS" | "FAILED" | "SKIPPED";

export type IntegrationInfo = {
  code: string;
  name: string;
  description: string | null;
  overdue_after_hours: number | null;
  last_run_at: string | null;
  last_status: IntegrationRunStatus | null;
  last_success_at: string | null;
  // Scheduled integration with no run logged within overdue_after_hours.
  overdue: boolean;
};

export type IntegrationRun = {
  id: string;
  integration_code: string;
  integration_name: string;
  status: IntegrationRunStatus;
  trigger_type: "SCHEDULED" | "MANUAL" | string;
  source: string | null;
  started_at: string;
  finished_at: string | null;
  records_read: number | null;
  records_loaded: number | null;
  records_skipped: number | null;
  message: string | null;
  error_message: string | null;
  host: string | null;
};

export type IntegrationRunDetail = IntegrationRun & {
  error_details: string | null;
  details: Record<string, unknown> | null;
};

export type IntegrationRunSummary = {
  total: number;
  success: number;
  failed: number;
  skipped: number;
  success_rate: number | null;
  last_run: IntegrationRun | null;
  last_success_at: string | null;
  last_failure_at: string | null;
};

export type IntegrationRunQuery = {
  integrationCode?: string;
  status?: IntegrationRunStatus;
  days: number;
  skip: number;
  limit: number;
};

// The screen is a monitor: keep it current without a manual refresh.
const REFRESH_MS = 60_000;

export function integrationRunsPath(q: IntegrationRunQuery): string {
  const params = new URLSearchParams({ days: String(q.days), skip: String(q.skip), limit: String(q.limit) });
  if (q.integrationCode) params.set("integration_code", q.integrationCode);
  if (q.status) params.set("status", q.status);
  return `/integration-runs?${params.toString()}`;
}

export function useIntegrations() {
  return useQuery({
    queryKey: ["integration-runs", "integrations"],
    queryFn: () => api.get<IntegrationInfo[]>("/integration-runs/integrations"),
    refetchInterval: REFRESH_MS,
  });
}

export function useIntegrationRunSummary(integrationCode: string | undefined, days: number) {
  return useQuery({
    queryKey: ["integration-runs", "summary", integrationCode ?? null, days],
    queryFn: () => {
      const params = new URLSearchParams({ days: String(days) });
      if (integrationCode) params.set("integration_code", integrationCode);
      return api.get<IntegrationRunSummary>(`/integration-runs/summary?${params.toString()}`);
    },
    placeholderData: keepPreviousData,
    refetchInterval: REFRESH_MS,
  });
}

export function useIntegrationRuns(q: IntegrationRunQuery) {
  return useQuery({
    queryKey: ["integration-runs", "list", q.integrationCode ?? null, q.status ?? null, q.days, q.skip, q.limit],
    queryFn: () => api.get<Page<IntegrationRun>>(integrationRunsPath(q)),
    placeholderData: keepPreviousData,
    refetchInterval: REFRESH_MS,
  });
}

export function useIntegrationRun(id: string | null) {
  return useQuery({
    queryKey: ["integration-runs", "detail", id],
    queryFn: () => api.get<IntegrationRunDetail>(`/integration-runs/${id}`),
    enabled: !!id,
  });
}
