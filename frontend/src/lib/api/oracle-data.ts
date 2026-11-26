import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { api, type Page } from "./client";

// Admin -> Integrations read-only screens over the Oracle man-month tables
// (backend endpoints/oracle_data.py). Rows come only from the integration,
// never from the UI. Employee Master lives in ./oracle-employees.ts.

export type OracleDataResource = "projects" | "allocations" | "month-allocations" | "feed-rows";

export type OracleProject = {
  id: string; // row key only, never shown
  project_number: string;
  project_name: string;
  account_name: string | null;
  project_type: string | null;
  project_ou: string | null;
  project_geo: string | null;
  region_name: string | null;
  geo_name: string | null;
  project_start_date: string | null;
  project_end_date: string | null;
  project_sbu_code: string | null;
  project_sbu_name: string | null;
  project_practice: string | null;
};

export type OracleAllocation = {
  id: string;
  employee_number: string;
  employee_name: string | null;
  project_number: string;
  project_name: string;
  project_geo: string | null;
  percentage_allocation: number | null; // 0-100
  allocation_start_date: string;
  allocation_end_date: string | null;
};

export type OracleMonthAllocation = OracleAllocation & {
  month: string; // "Aug-26"
  man_month: number;
};

export type OracleFeedRow = {
  id: string;
  month: string;
  man_month: number | null;
  employee_number: string;
  name: string | null;
  email: string | null;
  employment_type: string | null;
  designation: string | null;
  grade: string | null;
  department: string | null;
  employee_geo: string | null;
  operating_unit: string | null;
  doj: string | null;
  termination_date: string | null;
  location: string | null;
  account_name: string | null;
  project_number: string;
  project_name: string;
  project_type: string | null;
  project_ou: string | null;
  project_geo: string | null;
  project_start_date: string | null;
  project_end_date: string | null;
  project_sbu_code: string | null;
  project_sbu_name: string | null;
  project_practice: string | null;
  role: string | null;
  percentage_allocation: number | null;
  allocation_start_date: string | null;
  allocation_end_date: string | null;
  extra_columns: Record<string, unknown> | null;
};

export type MonthOption = { month_start: string; month: string };

export type OracleProjectFilterOptions = { project_geos: string[]; project_types: string[]; practices: string[] };
export type OracleAllocationFilterOptions = { project_geos: string[] };
export type OracleMonthFilterOptions = { months: MonthOption[]; project_geos: string[]; employee_geos: string[] };

// Query params by backend name; empty values are dropped.
export type OracleDataQuery = { search: string; skip: number; limit: number; filters: Record<string, string> };

export function oracleDataPath(resource: OracleDataResource, q: OracleDataQuery): string {
  const params = new URLSearchParams({ skip: String(q.skip), limit: String(q.limit) });
  if (q.search.trim()) params.set("search", q.search.trim());
  for (const [key, value] of Object.entries(q.filters)) if (value) params.set(key, value);
  return `/oracle-data/${resource}?${params.toString()}`;
}

export function useOracleDataFilterOptions<O>(resource: OracleDataResource) {
  return useQuery({
    queryKey: ["oracle-data", resource, "filter-options"],
    queryFn: () => api.get<O>(`/oracle-data/${resource}/filter-options`),
    staleTime: 5 * 60_000,
  });
}

export function useOracleData<T>(resource: OracleDataResource, q: OracleDataQuery) {
  return useQuery({
    queryKey: ["oracle-data", resource, "list", oracleDataPath(resource, q)],
    queryFn: () => api.get<Page<T>>(oracleDataPath(resource, q)),
    placeholderData: keepPreviousData,
  });
}
