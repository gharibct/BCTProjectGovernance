import { useQuery } from "@tanstack/react-query";

import { api } from "./client";
import type { ProjectHealthPeriod } from "./project-health-dashboard";

// PM / DM Compliance — GET /dashboard/pm-dm-compliance. Per person, the weekly
// reports owed (as PM of projects / DM of accounts) vs filed.
//   - weekly view: the rolling 4 weeks ending at the selected Weekly period;
//   - monthly view: the completed weeks ending in the selected month (the month
//     combo lists the last 6 months).

export type PmDmComplianceView = "week" | "month";

export type PmDmComplianceCell = { expected: number; submitted: number; on_time: number };

export type PmDmComplianceRow = {
  user_id: string;
  name: string;
  weeks: PmDmComplianceCell[]; // aligned with the response's `weeks`
  expected: number;
  submitted: number;
  on_time: number;
  weeks_fully_submitted: number;
  weeks_owed: number;
};

export type PmDmComplianceMonth = { key: string; label: string; start_date: string; end_date: string };

export type PmDmComplianceResponse = {
  view: PmDmComplianceView;
  period: { id: string | null; label: string; start_date: string; end_date: string } | null;
  weeks: { period_id: string; label: string; end_date: string }[];
  rows: PmDmComplianceRow[];
  summary: {
    people: number;
    fully_compliant_people: number;
    expected: number;
    submitted: number;
    on_time: number;
    submitted_pct: number;
    on_time_pct: number;
  };
};

export function usePmDmCompliancePeriods() {
  return useQuery({
    queryKey: ["dashboard-pm-dm-compliance-periods"],
    queryFn: () => api.get<ProjectHealthPeriod[]>("/dashboard/pm-dm-compliance/periods"),
    staleTime: 5 * 60 * 1000,
  });
}

export function usePmDmComplianceMonths(enabled = true) {
  return useQuery({
    queryKey: ["dashboard-pm-dm-compliance-months"],
    queryFn: () => api.get<PmDmComplianceMonth[]>("/dashboard/pm-dm-compliance/months"),
    staleTime: 5 * 60 * 1000,
    enabled,
  });
}

// No arguments = weekly view, latest completed week (the widget).
// `selection` is a Weekly period id (weekly view) or "YYYY-MM" (monthly view).
export function usePmDmCompliance(view: PmDmComplianceView = "week", selection?: string, enabled = true) {
  const qs = new URLSearchParams();
  if (view === "month") qs.set("view", "month");
  if (selection) qs.set(view === "month" ? "month" : "period_id", selection);
  const query = qs.toString();
  return useQuery({
    queryKey: ["dashboard-pm-dm-compliance", view, selection ?? "latest"],
    queryFn: () => api.get<PmDmComplianceResponse>(`/dashboard/pm-dm-compliance${query ? `?${query}` : ""}`),
    enabled,
  });
}
