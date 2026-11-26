import type { ActionLevel } from "@/lib/api/actions";
import { useQuery } from "@tanstack/react-query";

import { api, type Page } from "./client";
import type { ProjectHealthDashboardFilters, ReportSubmissionsSummary } from "./project-health-dashboard";

// Row data behind the Project Health dashboard's drill-down list screens
// (Project List, RAG, Risks, Issues — design-reference/project-health-screens.md).
// Same filter-building convention as project-health-dashboard.ts's
// useProjectHealthDashboardSummary, plus skip/limit paging and a title search.

// Display helper for the "Geo" column on every drill-down table: "<Geo> — <Region>"
// when the project has a region, plain "<Geo>" when it does not (region_id is nullable).
export function formatGeoRegion(geoName: string | null, regionName: string | null): string {
  if (!geoName) return "—";
  return regionName ? `${geoName} — ${regionName}` : geoName;
}

export type ProjectListRow = {
  project_id: string;
  project_code: string;
  project_name: string;
  project_type_name: string | null;
  geo_name: string | null;
  region_name: string | null;
  account_name: string | null;
  project_manager_name: string | null;
  project_owned: string | null;
  start_date: string | null;
  end_date: string | null;
  overall_health: string | null;
  status: string;
};

export type RagRow = {
  project_id: string;
  project_code: string;
  project_name: string;
  geo_name: string | null;
  region_name: string | null;
  account_name: string | null;
  overall_rating: string | null;
  core_delivery_rating: string | null;
  people_rating: string | null;
  operational_rating: string | null;
  customer_rating: string | null;
  financial_rating: string | null;
  compliance_rating: string | null;
  period_label: string | null;
  last_updated: string | null;
};

export type AccountRagRow = {
  account_id: string;
  account_name: string;
  geo_name: string | null;
  project_count: number;
  overall_rating: string | null;
  core_delivery_rating: string | null;
  people_rating: string | null;
  operational_rating: string | null;
  customer_rating: string | null;
  financial_rating: string | null;
  compliance_rating: string | null;
  period_label: string | null;
  last_updated: string | null;
};

export type RiskRow = {
  project_id: string;
  project_label: string;
  geo_name: string | null;
  region_name: string | null;
  account_name: string | null;
  risk_id: string;
  risk_title: string;
  risk_category: string | null;
  probability: string | null;
  impact: string | null;
  severity: string | null;
  mitigation_plan: string | null;
  owner_name: string | null;
  target_resolution_date: string | null;
  current_status: string;
};

export type IssueRow = {
  project_id: string;
  project_label: string;
  geo_name: string | null;
  region_name: string | null;
  account_name: string | null;
  issue_id: string;
  issue_title: string;
  issue_category: string | null;
  severity: string | null;
  owner_name: string | null;
  due_date: string | null;
  age_days: number | null;
  status: string;
};

export type DependencyRow = {
  project_id: string;
  project_label: string;
  geo_name: string | null;
  region_name: string | null;
  account_name: string | null;
  dependency_id: string;
  dependency_title: string;
  category: string | null;
  depends_on: string | null;
  owner_name: string | null;
  due_date: string | null;
  status: string;
};

export type AssumptionRow = {
  project_id: string;
  project_label: string;
  geo_name: string | null;
  region_name: string | null;
  account_name: string | null;
  assumption_id: string;
  title: string;
  owner_name: string | null;
  review_date: string | null;
  status: string;
};

export type OpportunityRow = {
  project_id: string;
  project_label: string;
  geo_name: string | null;
  region_name: string | null;
  account_name: string | null;
  opportunity_id: string;
  opportunity_title: string;
  category: string | null;
  priority: string | null;
  owner_name: string | null;
  target_date: string | null;
  status: string;
};

export type MetricRow = {
  project_id: string;
  project_label: string;
  geo_name: string | null;
  region_name: string | null;
  account_name: string | null;
  metric_name: string;
  target: string | null;
  actual: string | null;
  variance: string | null;
  status: string;
  period_label: string | null;
};

export type CommitmentRow = {
  project_id: string;
  project_label: string;
  geo_name: string | null;
  region_name: string | null;
  account_name: string | null;
  commitment_id: string;
  commitment_name: string;
  type: string;
  owner_name: string | null;
  due_date: string | null;
  actual_date: string | null;
  status: string;
};

export type PaymentMilestoneRow = {
  project_id: string;
  project_label: string;
  geo_name: string | null;
  region_name: string | null;
  account_name: string | null;
  milestone_id: string;
  milestone_name: string;
  amount: string | null;
  currency: string | null;
  planned_date: string | null;
  actual_date: string | null;
  status: string;
};

export type AssessmentRow = {
  project_id: string;
  project_label: string;
  geo_id: string | null;
  geo_name: string | null;
  region_id: string | null;
  region_name: string | null;
  account_id: string | null;
  account_name: string | null;
  assessment_id: string | null;
  pm_health: string | null;
  de_health: string | null;
  pci_score: string | null;
  assessment_period: string | null;
  assessed_by_name: string | null;
  status: string;
};

export type FindingRow = {
  project_id: string;
  project_label: string;
  geo_name: string | null;
  region_name: string | null;
  account_name: string | null;
  finding_id: string;
  finding_title: string;
  category: string;
  classification: string;
  action_taken: string | null;
  owner_name: string | null;
  due_date: string | null;
  age_days: number | null;
  status: string;
};

export type ActionRow = {
  action_id: string;
  level: ActionLevel;
  level_value: string;
  scope_label: string;
  title: string;
  assigned_to_name: string | null;
  due_date: string;
  age_days: number;
  status: string;
};

export type DataIntegrityRow = {
  project_id: string;
  project_label: string;
  geo_name: string | null;
  region_name: string | null;
  account_name: string | null;
  item_id: string;
  check_name: string;
  category: string;
  status: string;
  issue: string | null;
  last_checked: string | null;
};

export type ReportSubmissionDetailRow = {
  row_key: string;
  report_type: string;
  entity_id: string;
  period_id: string;
  geo_name: string | null;
  account_name: string | null;
  project_label: string | null;
  project_manager_name: string | null;
  account_head_name: string | null;
  geo_head_name: string | null;
  period_label: string;
  // Not Submitted | Submitted | Approved (Geo: Not Baselined | Baselined | Auto Generated)
  status: string;
  submission_date: string | null;
};

// Customer reporting drill-downs (Customer Project Status Reporting / Customer
// Account Reporting cards) — `status` is one of the row `status` strings below.
export const CUSTOMER_REPORT_STATUSES = {
  shared: "Shared with Customer",
  notShared: "Not Shared",
  notSubmitted: "Not Submitted",
} as const;

export type CustomerProjectReportRow = {
  project_id: string;
  project_label: string;
  geo_name: string | null;
  region_name: string | null;
  account_name: string | null;
  project_manager_name: string | null;
  account_head_name: string | null;
  period_id: string;
  period_label: string;
  status: string; // "Shared with Customer" | "Not Shared" | "Not Submitted"
  customer_report_date: string | null;
  customer_remarks: string | null;
};

export type CustomerAccountReportRow = {
  account_id: string;
  account_name: string;
  geo_id: string | null;
  geo_name: string | null;
  region_id: string | null;
  region_name: string | null;
  account_head_name: string | null;
  geo_head_name: string | null;
  status: QbrReportStatus;
  // Conducted QBRs in each of the 3 quarters before the selected one, oldest first.
  previous_quarters_conducted: number[];
  // Selected quarter: Conducted (by actual date) and planned (Initiated / Scheduled).
  current_quarter_conducted: number;
  current_quarter_planned: number;
  next_quarter_open_count: number; // Initiated / Scheduled QBRs planned next quarter
  // Latest Conducted QBR held on or before the selected quarter's end.
  last_qbr_id: string | null;
  last_qbr_date: string | null;
  last_qbr_title: string | null;
  last_qbr_file_name: string | null;
};

export type QbrReportStatus = "Initiated" | "Scheduled" | "Conducted" | "Not Planned";
// Display order on the Account QBR Reporting card and its drill-down.
export const QBR_REPORT_STATUSES: QbrReportStatus[] = ["Conducted", "Scheduled", "Initiated", "Not Planned"];

// Project Health -> Oracle Projects. Not for Project Managers / Team Members
// (the endpoints 403 for them). `mapped` = a governance project carries this
// Oracle project's number.
export type OracleProjectMappingStatus = "unmapped" | "mapped" | "all";

export type OracleProjectRow = {
  oracle_project_id: string;
  project_number: string;
  project_name: string;
  account_name: string | null;
  project_type: string | null;
  project_ou: string | null;
  project_geo: string | null;
  geo_name: string | null;
  region_name: string | null;
  start_date: string | null;
  end_date: string | null;
  last_seen_month: string;
  mapped: boolean;
  governance_project_code: string | null;
  // This Oracle project's Contract Documents link (SharePoint), when captured.
  contract_url: string | null;
};

export type OracleProjectSummary = {
  mapped_count: number;
  unmapped_count: number;
  unmapped_no_geo_count: number;
};

export type OracleProjectDemographyEntry = {
  project_type: string | null;
  description: string | null;
  count: number;
};

export type ProjectHealthListParams = ProjectHealthDashboardFilters & {
  // Narrow to one status / KPI bucket (customer reporting, RAG, Account RAG and
  // Assessment drill-downs); undefined = all.
  status?: string;
  skip?: number;
  limit?: number;
  search?: string;
  // Findings screen only — narrow to one classification, and/or split on
  // overdue (true) / not overdue (false); undefined = no narrowing.
  classification?: string;
  overdue?: boolean;
  // Report Submissions KPI-scoped sub screens only — narrow to one stream
  // (a ReportSubmissionDetailRow.report_type value) and/or to pending
  // (true = Not Submitted only) / filed (false = Submitted only); undefined = both.
  reportType?: string;
  pending?: boolean;
  // Selected-week stream screens only — narrow to one Project Manager /
  // Delivery Manager (user ids).
  projectManagerId?: string;
  accountHeadId?: string;
};

// Single source for the drill-down list endpoint paths — shared by the
// per-screen hooks below and by fetchAllProjectHealthRows (the grids'
// "Download to Excel" action).
export const PROJECT_HEALTH_LIST_PATHS = {
  projects: "/dashboard/project-health/projects",
  rag: "/dashboard/project-health/rag",
  accountRag: "/dashboard/project-health/account-rag",
  risks: "/dashboard/project-health/risks",
  issues: "/dashboard/project-health/issues",
  dependencies: "/dashboard/project-health/dependencies",
  assumptions: "/dashboard/project-health/assumptions",
  opportunities: "/dashboard/project-health/opportunities",
  metrics: "/dashboard/project-health/metrics",
  commitments: "/dashboard/project-health/commitments",
  paymentMilestones: "/dashboard/project-health/payment-milestones",
  assessments: "/dashboard/project-health/assessments",
  findings: "/dashboard/project-health/findings",
  actions: "/dashboard/project-health/actions",
  dataIntegrity: "/dashboard/project-health/data-integrity",
  reportSubmissions: "/dashboard/project-health/report-submissions",
  customerProjectReports: "/dashboard/project-health/customer-project-reports",
  customerAccountReports: "/dashboard/project-health/customer-account-reports",
  oracleProjects: "/dashboard/project-health/oracle-projects",
} as const;

// The four KPI-scoped Report Submissions sub screens — each drilled into from
// its own card in the Project Health dashboard's "Report Submissions" section.
// `reportType` matches the backend ReportSubmissionDetailRow.report_type string;
// `summaryKey` picks this stream's adherence KPI out of ReportSubmissionsSummary.
export type ReportSubmissionStreamKey =
  | "delivery-status-projects"
  | "metrics-projects"
  | "delivery-status-account"
  | "delivery-status-geo";

export const REPORT_SUBMISSION_STREAMS: Record<
  ReportSubmissionStreamKey,
  { heading: string; reportType: string; summaryKey: keyof ReportSubmissionsSummary; route: string }
> = {
  "delivery-status-projects": {
    heading: "Delivery Status (Projects) — Submission Reporting",
    reportType: "Delivery Status - Project",
    summaryKey: "delivery_status_projects",
    route: "/project-health/report-submissions/delivery-status-projects",
  },
  "metrics-projects": {
    heading: "Project Performance — Submission Reporting",
    reportType: "Metrics - Project",
    summaryKey: "project_performance",
    route: "/project-health/report-submissions/metrics-projects",
  },
  "delivery-status-account": {
    heading: "Delivery Status (Account) — Submission Reporting",
    reportType: "Delivery Status - Account",
    summaryKey: "delivery_status_accounts",
    route: "/project-health/report-submissions/delivery-status-account",
  },
  "delivery-status-geo": {
    heading: "Delivery Status (Geo) — Submission Reporting",
    reportType: "Delivery Status - Geo",
    summaryKey: "delivery_status_geos",
    route: "/project-health/report-submissions/delivery-status-geo",
  },
};

// Backend caps the page limit at 200 (pagination_params, le=200), so the
// export walks the endpoint page by page until it has the full result set.
const EXPORT_PAGE_SIZE = 200;
const EXPORT_MAX_ROWS = 20000;

// Pulls every row matching the current filters — the "Download to Excel"
// action must export the whole filtered result set, not just the page the
// user happens to be looking at.
export async function fetchAllProjectHealthRows<T>(
  path: string,
  params: Omit<ProjectHealthListParams, "skip" | "limit">,
): Promise<T[]> {
  const out: T[] = [];
  for (let skip = 0; skip < EXPORT_MAX_ROWS; skip += EXPORT_PAGE_SIZE) {
    const query = buildParams({ ...params, skip, limit: EXPORT_PAGE_SIZE });
    const page = await api.get<Page<T>>(`${path}?${query}`);
    out.push(...page.items);
    if (page.items.length === 0 || out.length >= page.total) break;
  }
  return out;
}

function buildParams(params: ProjectHealthListParams): string {
  const q = new URLSearchParams();
  if (params.geoId) q.set("geo_id", params.geoId);
  if (params.regionId) q.set("region_id", params.regionId);
  if (params.accountId) q.set("account_id", params.accountId);
  if (params.projectTypeId) q.set("project_type_id", params.projectTypeId);
  if (params.projectOwned) q.set("project_owned", params.projectOwned);
  if (params.periodId) q.set("period_id", params.periodId);
  if (params.search) q.set("search", params.search);
  if (params.classification) q.set("classification", params.classification);
  if (params.overdue !== undefined) q.set("overdue", String(params.overdue));
  if (params.reportType) q.set("report_type", params.reportType);
  if (params.pending !== undefined) q.set("pending", String(params.pending));
  if (params.status) q.set("status", params.status);
  if (params.projectManagerId) q.set("project_manager_id", params.projectManagerId);
  if (params.accountHeadId) q.set("account_head_id", params.accountHeadId);
  q.set("skip", String(params.skip ?? 0));
  q.set("limit", String(params.limit ?? 10));
  return q.toString();
}

export function useProjectHealthProjectList(params: ProjectHealthListParams) {
  const query = buildParams(params);
  return useQuery({
    queryKey: ["dashboard-project-health-projects", params],
    queryFn: () => api.get<Page<ProjectListRow>>(`${PROJECT_HEALTH_LIST_PATHS.projects}?${query}`),
  });
}

export function useProjectHealthRag(params: ProjectHealthListParams) {
  const query = buildParams(params);
  return useQuery({
    queryKey: ["dashboard-project-health-rag", params],
    queryFn: () => api.get<Page<RagRow>>(`${PROJECT_HEALTH_LIST_PATHS.rag}?${query}`),
  });
}

export function useProjectHealthAccountRag(params: ProjectHealthListParams) {
  const query = buildParams(params);
  return useQuery({
    queryKey: ["dashboard-project-health-account-rag", params],
    queryFn: () => api.get<Page<AccountRagRow>>(`${PROJECT_HEALTH_LIST_PATHS.accountRag}?${query}`),
  });
}

export function useProjectHealthRisks(params: ProjectHealthListParams) {
  const query = buildParams(params);
  return useQuery({
    queryKey: ["dashboard-project-health-risks", params],
    queryFn: () => api.get<Page<RiskRow>>(`${PROJECT_HEALTH_LIST_PATHS.risks}?${query}`),
  });
}

export function useProjectHealthIssues(params: ProjectHealthListParams) {
  const query = buildParams(params);
  return useQuery({
    queryKey: ["dashboard-project-health-issues", params],
    queryFn: () => api.get<Page<IssueRow>>(`${PROJECT_HEALTH_LIST_PATHS.issues}?${query}`),
  });
}

export function useProjectHealthDependencies(params: ProjectHealthListParams) {
  const query = buildParams(params);
  return useQuery({
    queryKey: ["dashboard-project-health-dependencies", params],
    queryFn: () => api.get<Page<DependencyRow>>(`${PROJECT_HEALTH_LIST_PATHS.dependencies}?${query}`),
  });
}

export function useProjectHealthAssumptions(params: ProjectHealthListParams) {
  const query = buildParams(params);
  return useQuery({
    queryKey: ["dashboard-project-health-assumptions", params],
    queryFn: () => api.get<Page<AssumptionRow>>(`${PROJECT_HEALTH_LIST_PATHS.assumptions}?${query}`),
  });
}

export function useProjectHealthOpportunities(params: ProjectHealthListParams) {
  const query = buildParams(params);
  return useQuery({
    queryKey: ["dashboard-project-health-opportunities", params],
    queryFn: () => api.get<Page<OpportunityRow>>(`${PROJECT_HEALTH_LIST_PATHS.opportunities}?${query}`),
  });
}

export function useProjectHealthMetrics(params: ProjectHealthListParams) {
  const query = buildParams(params);
  return useQuery({
    queryKey: ["dashboard-project-health-metrics", params],
    queryFn: () => api.get<Page<MetricRow>>(`${PROJECT_HEALTH_LIST_PATHS.metrics}?${query}`),
  });
}

export function useProjectHealthCommitments(params: ProjectHealthListParams) {
  const query = buildParams(params);
  return useQuery({
    queryKey: ["dashboard-project-health-commitments", params],
    queryFn: () => api.get<Page<CommitmentRow>>(`${PROJECT_HEALTH_LIST_PATHS.commitments}?${query}`),
  });
}

export function useProjectHealthPaymentMilestones(params: ProjectHealthListParams) {
  const query = buildParams(params);
  return useQuery({
    queryKey: ["dashboard-project-health-payment-milestones", params],
    queryFn: () => api.get<Page<PaymentMilestoneRow>>(`${PROJECT_HEALTH_LIST_PATHS.paymentMilestones}?${query}`),
  });
}

export function useProjectHealthAssessments(params: ProjectHealthListParams) {
  const query = buildParams(params);
  return useQuery({
    queryKey: ["dashboard-project-health-assessments", params],
    queryFn: () => api.get<Page<AssessmentRow>>(`${PROJECT_HEALTH_LIST_PATHS.assessments}?${query}`),
  });
}

export function useProjectHealthFindings(params: ProjectHealthListParams) {
  const query = buildParams(params);
  return useQuery({
    queryKey: ["dashboard-project-health-findings", params],
    queryFn: () => api.get<Page<FindingRow>>(`${PROJECT_HEALTH_LIST_PATHS.findings}?${query}`),
  });
}

export function useProjectHealthActions(params: ProjectHealthListParams) {
  const query = buildParams(params);
  return useQuery({
    queryKey: ["dashboard-project-health-actions", params],
    queryFn: () => api.get<Page<ActionRow>>(`${PROJECT_HEALTH_LIST_PATHS.actions}?${query}`),
  });
}

export function useProjectHealthDataIntegrity(params: ProjectHealthListParams) {
  const query = buildParams(params);
  return useQuery({
    queryKey: ["dashboard-project-health-data-integrity", params],
    queryFn: () => api.get<Page<DataIntegrityRow>>(`${PROJECT_HEALTH_LIST_PATHS.dataIntegrity}?${query}`),
  });
}

export function useProjectHealthReportSubmissions(params: ProjectHealthListParams, options?: { enabled?: boolean }) {
  const query = buildParams(params);
  return useQuery({
    enabled: options?.enabled ?? true,
    queryKey: ["dashboard-project-health-report-submissions", params],
    queryFn: () =>
      api.get<Page<ReportSubmissionDetailRow>>(`${PROJECT_HEALTH_LIST_PATHS.reportSubmissions}?${query}`),
  });
}

export function useProjectHealthCustomerProjectReports(params: ProjectHealthListParams) {
  const query = buildParams(params);
  return useQuery({
    queryKey: ["dashboard-project-health-customer-project-reports", params],
    queryFn: () =>
      api.get<Page<CustomerProjectReportRow>>(`${PROJECT_HEALTH_LIST_PATHS.customerProjectReports}?${query}`),
  });
}

export function useProjectHealthCustomerAccountReports(params: ProjectHealthListParams) {
  const query = buildParams(params);
  return useQuery({
    queryKey: ["dashboard-project-health-customer-account-reports", params],
    queryFn: () =>
      api.get<Page<CustomerAccountReportRow>>(`${PROJECT_HEALTH_LIST_PATHS.customerAccountReports}?${query}`),
  });
}

export function useProjectHealthOracleProjects(
  params: Omit<ProjectHealthListParams, "status"> & { status: OracleProjectMappingStatus },
  enabled = true,
) {
  const query = buildParams(params);
  return useQuery({
    queryKey: ["dashboard-project-health-oracle-projects", params],
    queryFn: () => api.get<Page<OracleProjectRow>>(`${PROJECT_HEALTH_LIST_PATHS.oracleProjects}?${query}`),
    enabled,
  });
}

export function useProjectHealthOracleProjectDemography(filters: ProjectHealthDashboardFilters, enabled = true) {
  const q = new URLSearchParams();
  if (filters.geoId) q.set("geo_id", filters.geoId);
  if (filters.regionId) q.set("region_id", filters.regionId);
  if (filters.accountId) q.set("account_id", filters.accountId);
  const query = q.toString();
  return useQuery({
    queryKey: ["dashboard-project-health-oracle-project-demography", filters],
    queryFn: () =>
      api.get<OracleProjectDemographyEntry[]>(
        `${PROJECT_HEALTH_LIST_PATHS.oracleProjects}/demography${query ? `?${query}` : ""}`
      ),
    enabled,
  });
}

export function useProjectHealthOracleProjectSummary(filters: ProjectHealthDashboardFilters, enabled = true) {
  const q = new URLSearchParams();
  if (filters.geoId) q.set("geo_id", filters.geoId);
  if (filters.regionId) q.set("region_id", filters.regionId);
  if (filters.accountId) q.set("account_id", filters.accountId);
  const query = q.toString();
  return useQuery({
    queryKey: ["dashboard-project-health-oracle-project-summary", filters],
    queryFn: () =>
      api.get<OracleProjectSummary>(`${PROJECT_HEALTH_LIST_PATHS.oracleProjects}/summary${query ? `?${query}` : ""}`),
    enabled,
  });
}
