"use client";

import { CalendarRange, FileSpreadsheet, FolderKanban, Users } from "lucide-react";

import type { RegisterColumn } from "@/components/forms/register-table";
import type {
  OracleAllocation,
  OracleAllocationFilterOptions,
  OracleFeedRow,
  OracleMonthAllocation,
  OracleMonthFilterOptions,
  OracleProject,
  OracleProjectFilterOptions,
} from "@/lib/api/oracle-data";
import {
  asChoices,
  dash,
  formatDate,
  formatManMonth,
  formatPercent,
  OracleDataScreen,
  type DrawerField,
  type OracleDataFilter,
} from "./oracle-data-screen";

// Admin -> Integrations: read-only screens over the Oracle man-month tables.
// Load bookkeeping (first/last seen month, load run, timestamps, ids) is not shown.

const strong = (v: string | null) => <span className="font-medium text-slate-900">{dash(v)}</span>;
const nowrap = "whitespace-nowrap";

const monthFilters = (o: OracleMonthFilterOptions | undefined): OracleDataFilter[] => [
  {
    param: "month_start",
    label: "Month",
    required: true,
    choices: o?.months.map((m) => ({ value: m.month_start, label: m.month })),
  },
  { param: "employee_geo", label: "Employee Geo", choices: asChoices(o?.employee_geos) },
  { param: "project_geo", label: "Project Geo", choices: asChoices(o?.project_geos) },
];

const allocationFields = (a: OracleAllocation): DrawerField[] => [
  { label: "Employee Number", value: a.employee_number },
  { label: "Employee Name", value: a.employee_name },
  { label: "Project Number", value: a.project_number },
  { label: "Project Geo", value: a.project_geo },
  { label: "Project Name", value: a.project_name, wide: true },
  { label: "Allocation %", value: formatPercent(a.percentage_allocation) },
  { label: "Allocation Start", value: formatDate(a.allocation_start_date) },
  { label: "Allocation End", value: a.allocation_end_date ? formatDate(a.allocation_end_date) : "Open-ended" },
];

// ------------------------------------------------------------------ Project Master

const projectColumns: RegisterColumn<OracleProject>[] = [
  { key: "project_number", label: "Project Number", className: nowrap },
  { key: "project_name", label: "Project Name", render: (p) => strong(p.project_name) },
  { key: "account_name", label: "Account", render: (p) => dash(p.account_name) },
  { key: "project_type", label: "Type", render: (p) => dash(p.project_type) },
  { key: "project_geo", label: "Project Geo", render: (p) => dash(p.project_geo) },
  { key: "project_practice", label: "Practice", render: (p) => dash(p.project_practice) },
  { key: "project_start_date", label: "Start", className: nowrap, render: (p) => formatDate(p.project_start_date) },
  { key: "project_end_date", label: "End", className: nowrap, render: (p) => formatDate(p.project_end_date) },
];

export function OracleProjectMasterScreen() {
  return (
    <OracleDataScreen<OracleProject, OracleProjectFilterOptions>
      resource="projects"
      title="Project Master"
      description="Oracle projects loaded from the man-month integration. Read only — click a project to see its details."
      icon={FolderKanban}
      sectionTitle="Projects"
      itemLabel="projects"
      searchPlaceholder="Search number, name, account, practice…"
      filters={(o) => [
        { param: "project_geo", label: "Project Geo", choices: asChoices(o?.project_geos) },
        { param: "project_type", label: "Type", choices: asChoices(o?.project_types) },
        { param: "project_practice", label: "Practice", choices: asChoices(o?.practices) },
      ]}
      columns={projectColumns}
      drawerTitle="Project Details"
      drawerSubtitle={(p) => `${p.project_name} · ${p.project_number}`}
      drawerSections={(p) => [
        {
          fields: [
            { label: "Project Number", value: p.project_number },
            { label: "Project Type", value: p.project_type },
            { label: "Project Name", value: p.project_name, wide: true },
            { label: "Account", value: p.account_name, wide: true },
            { label: "Start Date", value: formatDate(p.project_start_date) },
            { label: "End Date", value: formatDate(p.project_end_date) },
            { label: "Project OU", value: p.project_ou },
            { label: "Project Geo", value: p.project_geo },
            { label: "Region", value: p.region_name ?? "Not matched" },
            { label: "GEO", value: p.geo_name ?? "Not matched" },
            { label: "SBU Code", value: p.project_sbu_code },
            { label: "SBU Name", value: p.project_sbu_name },
            { label: "Practice", value: p.project_practice, wide: true },
          ],
        },
      ]}
    />
  );
}

// -------------------------------------------------------------- Project Allocation

const allocationColumns: RegisterColumn<OracleAllocation>[] = [
  { key: "employee_number", label: "Employee Number", className: nowrap },
  { key: "employee_name", label: "Employee Name", render: (a) => strong(a.employee_name) },
  { key: "project_number", label: "Project Number", className: nowrap },
  { key: "project_name", label: "Project Name", render: (a) => a.project_name },
  {
    key: "percentage_allocation",
    label: "Allocation %",
    align: "right",
    render: (a) => formatPercent(a.percentage_allocation),
  },
  { key: "allocation_start_date", label: "Start", className: nowrap, render: (a) => formatDate(a.allocation_start_date) },
  {
    key: "allocation_end_date",
    label: "End",
    className: nowrap,
    render: (a) => (a.allocation_end_date ? formatDate(a.allocation_end_date) : "Open-ended"),
  },
];

export function OracleProjectAllocationScreen() {
  return (
    <OracleDataScreen<OracleAllocation, OracleAllocationFilterOptions>
      resource="allocations"
      title="Project Allocation"
      description="Allocation periods of employees on Oracle projects, from the man-month integration. Read only."
      icon={Users}
      sectionTitle="Allocations"
      itemLabel="allocations"
      searchPlaceholder="Search employee or project…"
      filters={(o) => [
        {
          param: "state",
          label: "Status",
          choices: [
            { value: "active", label: "Active" },
            { value: "ended", label: "Ended" },
          ],
        },
        { param: "project_geo", label: "Project Geo", choices: asChoices(o?.project_geos) },
      ]}
      columns={allocationColumns}
      drawerTitle="Allocation Details"
      drawerSubtitle={(a) => `${a.employee_name ?? a.employee_number} · ${a.project_number}`}
      drawerSections={(a) => [{ fields: allocationFields(a) }]}
    />
  );
}

// ---------------------------------------------------------------- Month Allocation

const monthAllocationColumns: RegisterColumn<OracleMonthAllocation>[] = [
  { key: "month", label: "Month", className: nowrap },
  { key: "employee_number", label: "Employee Number", className: nowrap },
  { key: "employee_name", label: "Employee Name", render: (m) => strong(m.employee_name) },
  { key: "project_number", label: "Project Number", className: nowrap },
  { key: "project_name", label: "Project Name", render: (m) => m.project_name },
  {
    key: "percentage_allocation",
    label: "Allocation %",
    align: "right",
    render: (m) => formatPercent(m.percentage_allocation),
  },
  { key: "man_month", label: "Man-Month", align: "right", render: (m) => formatManMonth(m.man_month) },
];

export function OracleMonthAllocationScreen() {
  return (
    <OracleDataScreen<OracleMonthAllocation, OracleMonthFilterOptions>
      resource="month-allocations"
      title="Month Allocation"
      description="Man-month of each allocation per month, from the man-month integration. Read only."
      icon={CalendarRange}
      sectionTitle="Month Allocations"
      itemLabel="month allocations"
      searchPlaceholder="Search employee or project…"
      filters={monthFilters}
      columns={monthAllocationColumns}
      drawerTitle="Month Allocation Details"
      drawerSubtitle={(m) => `${m.month} · ${m.employee_name ?? m.employee_number} · ${m.project_number}`}
      drawerSections={(m) => [
        {
          fields: [
            { label: "Month", value: m.month },
            { label: "Man-Month", value: formatManMonth(m.man_month) },
            ...allocationFields(m),
          ],
        },
      ]}
    />
  );
}

// ------------------------------------------------------------------ Man-Month Feed

const feedColumns: RegisterColumn<OracleFeedRow>[] = [
  { key: "month", label: "Month", className: nowrap },
  { key: "employee_number", label: "Employee Number", className: nowrap },
  { key: "name", label: "Name", render: (r) => strong(r.name) },
  { key: "project_number", label: "Project Number", className: nowrap },
  { key: "project_name", label: "Project Name", render: (r) => r.project_name },
  { key: "role", label: "Role", render: (r) => dash(r.role) },
  {
    key: "percentage_allocation",
    label: "Allocation %",
    align: "right",
    render: (r) => formatPercent(r.percentage_allocation),
  },
  { key: "man_month", label: "Man-Month", align: "right", render: (r) => formatManMonth(r.man_month) },
];

function extraValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

export function OracleManMonthFeedScreen() {
  return (
    <OracleDataScreen<OracleFeedRow, OracleMonthFilterOptions>
      resource="feed-rows"
      title="Man-Month Feed"
      description="Rows of the Oracle man-month feed exactly as loaded, one month at a time. Read only — click a row to see every column."
      icon={FileSpreadsheet}
      sectionTitle="Feed Rows"
      itemLabel="feed rows"
      searchPlaceholder="Search employee, email, project, account…"
      filters={monthFilters}
      columns={feedColumns}
      drawerTitle="Feed Row Details"
      drawerSubtitle={(r) => `${r.month} · ${r.name ?? r.employee_number} · ${r.project_number}`}
      drawerSections={(r) => {
        const extras = Object.entries(r.extra_columns ?? {});
        return [
          {
            fields: [
              { label: "Month", value: r.month },
              { label: "Man-Month", value: formatManMonth(r.man_month) },
            ],
          },
          {
            heading: "Employee",
            fields: [
              { label: "Employee Number", value: r.employee_number },
              { label: "Name", value: r.name },
              { label: "Email", value: r.email, wide: true },
              { label: "Employment Type", value: r.employment_type },
              { label: "Date of Joining", value: formatDate(r.doj) },
              { label: "Designation", value: r.designation },
              { label: "Grade", value: r.grade },
              { label: "Department", value: r.department },
              { label: "Location", value: r.location },
              { label: "Employee Geo", value: r.employee_geo },
              { label: "Operating Unit", value: r.operating_unit },
              { label: "Termination Date", value: formatDate(r.termination_date) },
            ],
          },
          {
            heading: "Project",
            fields: [
              { label: "Project Number", value: r.project_number },
              { label: "Project Type", value: r.project_type },
              { label: "Project Name", value: r.project_name, wide: true },
              { label: "Account", value: r.account_name, wide: true },
              { label: "Start Date", value: formatDate(r.project_start_date) },
              { label: "End Date", value: formatDate(r.project_end_date) },
              { label: "Project OU", value: r.project_ou },
              { label: "Project Geo", value: r.project_geo },
              { label: "SBU Code", value: r.project_sbu_code },
              { label: "SBU Name", value: r.project_sbu_name },
              { label: "Practice", value: r.project_practice, wide: true },
            ],
          },
          {
            heading: "Allocation",
            fields: [
              { label: "Role", value: r.role },
              { label: "Allocation %", value: formatPercent(r.percentage_allocation) },
              { label: "Allocation Start", value: formatDate(r.allocation_start_date) },
              { label: "Allocation End", value: formatDate(r.allocation_end_date) },
            ],
          },
          ...(extras.length
            ? [
                {
                  heading: "Other Feed Columns",
                  fields: extras.map(([k, v]) => ({ label: k, value: extraValue(v) })),
                },
              ]
            : []),
        ];
      }}
    />
  );
}
