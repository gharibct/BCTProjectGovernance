import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { api, type Page } from "./client";

// Admin -> Employee Master. Read-only view of backend oracle_employee_master —
// rows come only from the Oracle man-month integration, never from the UI.

export type OracleEmployee = {
  id: string; // row key only, never shown
  employee_number: string;
  name: string | null;
  email: string | null;
  employment_type: string | null;
  designation: string | null;
  grade: string | null;
  department: string | null;
  employee_geo: string | null;
  operating_unit: string | null;
  doj: string | null; // ISO date
  location: string | null;
};

export type OracleEmployeeFilters = { location: string; employeeGeo: string; grade: string };

export type OracleEmployeeQuery = OracleEmployeeFilters & { search: string; skip: number; limit: number };

export type OracleEmployeeFilterOptions = {
  locations: string[];
  employee_geos: string[];
  grades: string[];
};

export function oracleEmployeesPath(q: OracleEmployeeQuery): string {
  const params = new URLSearchParams({ skip: String(q.skip), limit: String(q.limit) });
  if (q.search.trim()) params.set("search", q.search.trim());
  if (q.location) params.set("location", q.location);
  if (q.employeeGeo) params.set("employee_geo", q.employeeGeo);
  if (q.grade) params.set("grade", q.grade);
  return `/oracle-employees?${params.toString()}`;
}

export function useOracleEmployeeFilterOptions() {
  return useQuery({
    queryKey: ["oracle-employees", "filter-options"],
    queryFn: () => api.get<OracleEmployeeFilterOptions>("/oracle-employees/filter-options"),
    staleTime: 5 * 60_000,
  });
}

export function useOracleEmployees(q: OracleEmployeeQuery) {
  return useQuery({
    queryKey: ["oracle-employees", "list", q.search.trim(), q.location, q.employeeGeo, q.grade, q.skip, q.limit],
    queryFn: () => api.get<Page<OracleEmployee>>(oracleEmployeesPath(q)),
    placeholderData: keepPreviousData,
  });
}
