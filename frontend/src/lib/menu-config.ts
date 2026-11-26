import type { RoleCode } from "@/lib/api/auth";
import { ACCOUNT_MANAGER_LABEL, PMO_LABEL } from "@/lib/role-labels";

// Which sidebar entries each role sees, and where their login lands them.
// Admin keeps only the admin-specific screens. Everything owned by PM /
// Account Head / Geo Head / DE / CXO / PMO is reached by switching the top-bar "Work as" combo to that role —
// see WORK_CONTEXTS below (and docs/ux-requirements.md §5).
export type MenuEntryId =
  | "dashboard"
  | "pm-findings"
  | "new-project"
  | "maintain-project"
  | "view-amend-projects"
  | "delivery-reporting"
  | "performance-reporting"
  | "de-assessment-report"
  | "project-activity-restriction"
  | "admin-dashboard"
  | "cxo-dashboard"
  | "project-health"
  | "account-manager-dashboard"
  | "geo-head-dashboard"
  | "project-manager-dashboard"
  | "delivery-excellence-dashboard"
  | "de-assessment"
  | "de-findings"
  | "de-projects"
  | "de-login-details"
  | "de-allocation"
  | "de-account-allocation"
  | "de-bulk-copy"
  | "de-account-audit"
  | "de-account-findings"
  | "account-findings"
  | "de-approval"
  | "de-project-requests"
  | "reassignment"
  | "pmo-dashboard"
  | "account-reporting"
  | "account-communications"
  | "geo-reporting"
  | "leadership-reporting"
  | "project-review"
  | "project-approval"
  | "project-performance"
  | "actions"
  | "account-review"
  | "account-approval"
  | "geo-review"
  | "executive-risk"
  | "high-risks"
  | "delivery-health"
  | "projects-health"
  | "pm-dm-compliance"
  | "account-qbr"
  | "admin-users-roles"
  | "admin-integrations"
  | "admin-regions"
  | "admin-exchange-rates"
  | "admin-integration-monitor"
  | "admin-employee-master"
  | "admin-oracle-projects"
  | "admin-oracle-allocations"
  | "admin-oracle-month-allocations"
  | "admin-man-month-feed"
  | "admin-reporting-periods"
  | "admin-bulk-projects"
  | "admin-bulk-status-projects"
  | "admin-bulk-status-accounts";

const DASHBOARD_ONLY_MENU: MenuEntryId[] = ["dashboard"];

// A labeled, collapsible group of sidebar items ("My Worklist", "Project
// Oversight"), or an ungrouped item list when `heading` is omitted (rendered
// bare, same as before this existed). Every RoleCode gets an entry — roles
// out of scope for grouping (PMO, TEAM_MEMBER) just get one
// heading-less section wrapping their flat list, so app-sidebar.tsx has a
// single render path for every role. See docs/ux-requirements.md and the
// left-nav regrouping plan for the source of this shape per role.
export type MenuSection = {
  heading?: string;
  items: MenuEntryId[];
};

// Leadership menu layout (Geo Head's full set). PM, Delivery Manager, Enablers
// and CXO use the same groups, order and labels, filtered down to the entries
// that role is entitled to — any screen not in this layout is hidden for those
// five roles.
const LEADERSHIP_MENU_LAYOUT: MenuSection[] = [
  {
    heading: "Dashboards",
    items: ["executive-risk", "high-risks", "pm-dm-compliance", "actions"],
  },
  {
    heading: "Geo/ Account/ Project Health",
    items: ["account-qbr", "delivery-health", "projects-health", "project-performance"],
  },
  {
    heading: "Delivery Excellence",
    // de-findings (Account/Geo/DE scope) and pm-findings (PM scope) are the
    // same "DE Findings" slot; a role only ever has one of them.
    items: ["de-assessment-report", "de-findings", "pm-findings"],
  },
  {
    heading: "Project Configuration",
    items: ["new-project", "maintain-project", "view-amend-projects", "reassignment"],
  },
];

// The GovOne Dashboard link sits on top, ungrouped, above the layout groups.
function leadershipMenu(dashboardId: MenuEntryId, allowed: MenuEntryId[]): MenuSection[] {
  return [
    { items: [dashboardId] },
    ...LEADERSHIP_MENU_LAYOUT.map((section) => ({
      ...section,
      items: section.items.filter((id) => allowed.includes(id)),
    })).filter((section) => section.items.length > 0),
  ];
}

export const ROLE_MENU_SECTIONS: Record<RoleCode, MenuSection[]> = {
  PROJECT_MANAGER: leadershipMenu("project-manager-dashboard", [
    "actions",
    "projects-health",
    "project-performance",
    "de-assessment-report",
    "pm-findings",
    "new-project",
    "maintain-project",
    "view-amend-projects",
  ]),
  TEAM_MEMBER: [{ items: DASHBOARD_ONLY_MENU }],
  DELIVERY_EXCELLENCE: [
    { items: ["delivery-excellence-dashboard"] },
    { heading: "Account Assessment", items: ["de-account-audit", "de-account-findings", "de-account-allocation"] },
    { heading: "Project Assessment", items: ["de-assessment", "de-findings", "de-allocation"] },
    {
      heading: "DE Worklists",
      items: ["de-projects", "de-login-details", "de-bulk-copy", "actions", "reassignment"],
    },
    {
      heading: "DE Approvals",
      items: ["de-project-requests", "project-activity-restriction", "de-approval"],
    },
    {
      heading: "Status & Performance Dashboards",
      items: ["executive-risk", "high-risks", "delivery-health", "projects-health", "project-performance", "account-qbr", "pm-dm-compliance"],
    },
  ],
  // Enablers see the leadership dashboards they already had (no Project
  // Performance, no configuration screens).
  PMO: leadershipMenu("cxo-dashboard", ["executive-risk", "high-risks", "delivery-health", "projects-health"]),
  ACCOUNT_MANAGER: leadershipMenu("account-manager-dashboard", [
    "actions",
    "account-qbr",
    "delivery-health",
    "projects-health",
    "project-performance",
    "de-assessment-report",
    "de-findings",
    "new-project",
    "maintain-project",
    "view-amend-projects",
    "reassignment",
  ]),
  GEO_HEAD: leadershipMenu(
    "geo-head-dashboard",
    LEADERSHIP_MENU_LAYOUT.flatMap((section) => section.items).filter((id) => id !== "pm-findings")
  ),
  CXO: leadershipMenu("cxo-dashboard", [
    "executive-risk",
    "high-risks",
    "pm-dm-compliance",
    "account-qbr",
    "delivery-health",
    "projects-health",
    "project-performance",
  ]),
  // Admin-only screens. Everything else (PM / Account Head / Geo Head / DE /
  // CXO work) is reached via the top-bar "Work as" combo — see WORK_CONTEXTS.
  ADMIN: [
    { items: ["admin-dashboard"] },
    {
      heading: "Users & Access",
      // Reassign Owners is reachable org-wide for Admin without a "Work as" switch.
      items: ["admin-users-roles", "reassignment"],
    },
    {
      heading: "Organisation Setup",
      // admin-integrations renders the Accounts and Geos links.
      items: ["admin-integrations", "admin-regions"],
    },
    {
      heading: "Reference Data",
      items: ["admin-reporting-periods", "admin-exchange-rates"],
    },
    {
      heading: "Bulk Operations",
      items: ["admin-bulk-projects", "admin-bulk-status-projects", "admin-bulk-status-accounts"],
    },
    {
      heading: "Integrations",
      items: [
        "admin-integration-monitor",
        "admin-employee-master",
        "admin-oracle-projects",
        "admin-oracle-allocations",
        "admin-oracle-month-allocations",
        "admin-man-month-feed",
      ],
    },
  ],
};

// Flat, ordered fallback derived from ROLE_MENU_SECTIONS — kept for any
// caller that just wants "does this role have id X" / "in what order",
// without caring about section grouping.
export const ROLE_MENUS: Record<RoleCode, MenuEntryId[]> = Object.fromEntries(
  Object.entries(ROLE_MENU_SECTIONS).map(([role, sections]) => [
    role,
    sections.flatMap((s) => s.items),
  ])
) as Record<RoleCode, MenuEntryId[]>;

// Per-role label overrides for ids whose display label depends on the
// viewing role — every other id's label is fixed in app-sidebar.tsx's
// MENU_ITEMS registry regardless of role.
// Labels for the leadership layout (PM, Delivery Manager, Geo Head, Enablers,
// CXO). DE keeps the registry defaults.
const LEADERSHIP_LABELS: Partial<Record<MenuEntryId, string>> = {
  "pm-dm-compliance": "PM/ DM Compliance Dashboard",
  actions: "Action Tracking Dashboard",
  "account-qbr": "Account QBR",
  "delivery-health": "Account Health",
  "projects-health": "Project Health",
  "view-amend-projects": "Amend Project",
  reassignment: "Assign Role",
};

export const MENU_LABEL_OVERRIDES: Partial<Record<RoleCode, Partial<Record<MenuEntryId, string>>>> = {
  PROJECT_MANAGER: LEADERSHIP_LABELS,
  ACCOUNT_MANAGER: LEADERSHIP_LABELS,
  GEO_HEAD: LEADERSHIP_LABELS,
  PMO: LEADERSHIP_LABELS,
  CXO: LEADERSHIP_LABELS,
  DELIVERY_EXCELLENCE: {
    reassignment: "Assign Role",
    "de-findings": "Project Findings",
    "de-allocation": "Assign DE – Projects",
  },
};

// Where a successful login sends each role — the first item in their menu
// (the GovOne Dashboard for every role except Team Member and Admin). Also where the top-bar Work Context switch navigates to
// (ROLE_LANDING_ROUTE[effectiveRole]).
export const ROLE_LANDING_ROUTE: Record<RoleCode, string> = {
  PROJECT_MANAGER: "/project-health",
  TEAM_MEMBER: "/dashboard",
  DELIVERY_EXCELLENCE: "/project-health",
  PMO: "/project-health",
  ACCOUNT_MANAGER: "/project-health",
  GEO_HEAD: "/project-health",
  CXO: "/project-health",
  ADMIN: "/dashboard/admin",
};

// Which roles each role may "act as" via the top-bar Work Context combo.
// The first entry is that role's own role — the default when workContext is null.
// Roles not listed here get no combo. Only Admin gets one now: Delivery Manager
// and Geo Head reach the PM-level work through their "Team Worklist" menu
// section instead. The backend independently permits an Account/Geo Head to do
// the lower role's writes within their own accounts/geo (see backend
// require_project_access / require_account_or_geo_scope), so this map only
// drives the menu + list scoping + landing route on the client.
export const WORK_CONTEXTS: Partial<Record<RoleCode, RoleCode[]>> = {
  ADMIN: [
    "ADMIN",
    "PROJECT_MANAGER",
    "ACCOUNT_MANAGER",
    "GEO_HEAD",
    "PMO",
    "DELIVERY_EXCELLENCE",
    "CXO",
  ],
};

export const WORK_CONTEXT_LABEL: Record<RoleCode, string> = {
  PROJECT_MANAGER: "PM",
  ACCOUNT_MANAGER: ACCOUNT_MANAGER_LABEL,
  GEO_HEAD: "Geo Head",
  CXO: "CXO",
  TEAM_MEMBER: "Team Member",
  DELIVERY_EXCELLENCE: "DE",
  PMO: PMO_LABEL,
  ADMIN: "Admin",
};
