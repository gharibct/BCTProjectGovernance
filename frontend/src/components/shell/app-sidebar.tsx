"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  Activity,
  Briefcase,
  Building2,
  ChartColumn,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Eye,
  FileBarChart2,
  FilePlus2,
  FileSearch,
  ClipboardList,
  FolderOpen,
  Globe,
  HeartPulse,
  IdCard,
  CalendarRange,
  FileSpreadsheet,
  FolderKanban,
  Network,
  LayoutGrid,
  ListChecks,
  LogIn,
  CalendarDays,
  CopyPlus,
  SlidersHorizontal,
  Coins,
  Map as MapIcon,
  Plug,
  Plus,
  Presentation,
  ShieldCheck,
  TriangleAlert,
  UserCog,
  Users,
  Wrench,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { NEW_PROJECT_SEGMENT } from "@/stores/new-project-ui";
import type { Geo } from "@/lib/api/reference-data";
import { MENU_LABEL_OVERRIDES, ROLE_MENU_SECTIONS, type MenuEntryId } from "@/lib/menu-config";
import { useSession } from "@/stores/session";
import { useReportingPeriods } from "@/lib/api/reference-data";
import { usePatchScope } from "@/hooks/use-patch-scope";
import { selectProjectHref } from "@/lib/project-context-targets";
import { selectAccountHref } from "@/lib/account-context-targets";
import { useAccountContext } from "@/stores/account-context";
import { useProjectContext } from "@/stores/project-context";

// --- Sidebar color system ---------------------------------------------------
// Centralized here (this file already owns the sidebar's styling — no
// separate design-token module exists for it) rather than hardcoded per call
// site, so the palette stays a single source of truth.
//
// Font size is NOT in here — it varies by menu level (see the `bold` prop on
// SimpleLink/CollapsibleGroup and CollapsibleSection's own hardcoded size).
const itemClass =
  "flex w-full items-center justify-start gap-3.5 rounded-lg px-4 py-2.5 text-left text-white transition-colors";

// "GovOne Dashboard" — the primary destination. Always shown in this
// strong accent regardless of active/idle (it's meant to look like the one
// place you're always one click from, not something that only lights up
// when you happen to be on it).
const dashboardClass = "bg-[#8B5CF6] hover:bg-[#7C3AED]";

// Group header ("My Worklist" / "My Reports") base tones — per
// design-reference/menu-style.png ("Option 5: Blue + Green" — teal for
// work/transactions, blue for reports/oversight; a deliberate, explicit
// exception to the sidebar's otherwise blue-only palette). Both use the same
// generic brightness-based hover since their base colors differ.
const SECTION_HEADER_COLORS: Record<string, string> = {
  "My Worklist": "bg-[#14B8A6]",
  "Team Worklist": "bg-[#14B8A6]",
  "DE Worklists": "bg-[#14B8A6]",
  "DE Approvals": "bg-[#14B8A6]",
  "Project Assessment": "bg-[#14B8A6]",
  "Account Assessment": "bg-[#14B8A6]",
  "My Reports": "bg-[#3B8DE3]",
  "Status & Performance Dashboards": "bg-[#3B8DE3]",
  "Update Status & Performance": "bg-[#14B8A6]",
  "Approvals & Assignments": "bg-[#14B8A6]",
  "DE & Actions": "bg-[#3B8DE3]",
  "Project Configuration": "bg-[#14B8A6]",
  Dashboards: "bg-[#3B8DE3]",
  "Geo/ Account/ Project Health": "bg-[#3B8DE3]",
  "Delivery Excellence": "bg-[#14B8A6]",
  // Admin
  "Users & Access": "bg-[#14B8A6]",
  "Organisation Setup": "bg-[#14B8A6]",
  "Reference Data": "bg-[#14B8A6]",
  "Bulk Operations": "bg-[#14B8A6]",
  Integrations: "bg-[#3B8DE3]",
};
const sectionHeaderHoverClass = "hover:brightness-110";

// Legacy solid highlight — still used by the handful of bare, out-of-scope
// role menus (Admin / PMO / Team Member) this styling pass doesn't touch.
const activeClass = "bg-[#3f8ce0]";
const idleClass = "hover:bg-white/10";

// Selected / hover treatment for CHILD items — a left accent bar plus a
// subtle tinted background, kept visually distinct from both the group
// header's own tone and a plain hover. `childBaseClass`'s border is always
// present (transparent when idle) so toggling active state never shifts
// layout. Square corners (no rounding) — a child item is a plain list row,
// not a button, unlike Dashboard/the group headers.
const childBaseClass = "border-l-[4px] rounded-none";
const childActiveClass = "border-[#3B8DE3] bg-[#3278B8]/40";
const childIdleClass = "border-transparent hover:bg-[#3278B8]/20";

// Hierarchy divider line (a group's children, and a nested project/entity
// list) — deliberately subdued so it doesn't compete with icons/text.
const hierarchyLineClass = "border-[#4D789C]/25";

// Shared open/close state for the two collapsible wrappers below. `persistKey`
// (only passed by CollapsibleSection, the "My Worklist"/"My Reports"
// headings) remembers the choice in localStorage across reloads; the
// per-item CollapsibleGroup below never passes one, so its behavior is
// unchanged (ephemeral, resets to defaultOpen on remount). `openByDefault`
// only matters the first time (no persisted choice yet, and not currently on
// an active route inside it) — CollapsibleSection passes true so a fresh
// visit shows the group open rather than closed; CollapsibleGroup leaves it
// at the default false (a project list shouldn't be open by default).
function useCollapsibleState(defaultOpen: boolean, persistKey?: string, openByDefault = false) {
  const [open, setOpen] = React.useState(() => {
    if (defaultOpen) return true;
    if (persistKey) {
      try {
        const raw = localStorage.getItem(persistKey);
        if (raw !== null) return raw === "1";
      } catch {
        // localStorage unavailable (private browsing, etc.) — non-critical.
      }
    }
    return openByDefault;
  });

  const toggle = React.useCallback(() => {
    setOpen((prev) => {
      const next = !prev;
      if (persistKey) {
        try {
          localStorage.setItem(persistKey, next ? "1" : "0");
        } catch {
          // ignore
        }
      }
      return next;
    });
  }, [persistKey]);

  return [open, toggle] as const;
}

function CollapsibleGroup({
  icon: Icon,
  label,
  active,
  children,
  defaultOpen,
  persistKey,
  bold = true,
}: {
  icon: React.ElementType;
  label: string;
  active: boolean;
  children: React.ReactNode;
  defaultOpen: boolean;
  persistKey?: string;
  bold?: boolean;
}) {
  const [open, toggle] = useCollapsibleState(defaultOpen, persistKey);
  // Selected state is slightly bolder than a plain child item's normal
  // weight, but never competes with a group header's own semibold.
  const weightClass = bold || active ? "font-semibold" : "font-normal";
  const stateClass = bold
    ? active
      ? activeClass
      : idleClass
    : cn(childBaseClass, active ? childActiveClass : childIdleClass);

  return (
    <div>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className={cn(
          itemClass,
          "w-full justify-between",
          bold ? "text-[13px]" : "text-[12px]",
          weightClass,
          stateClass
        )}
      >
        <span className="flex items-center gap-3.5">
          <Icon className="size-5 shrink-0" />
          {renderLabel(label)}
        </span>
        <ChevronDown
          className={cn("size-4 shrink-0 transition-transform", open && "rotate-180")}
        />
      </button>
      {open ? (
        <div className={cn("mt-1 mb-1 ml-6 flex flex-col gap-0.5 border-l pl-3", hierarchyLineClass)}>
          {children}
        </div>
      ) : null}
    </div>
  );
}

// Wraps a labeled group of *different* menu items ("My Worklist", "Project
// Oversight") — as opposed to CollapsibleGroup, which wraps one item's own
// project/entity list. Renders as a solid, subdued-accent rounded box
// (always on, not just on hover/active like a plain nav row) so it reads as
// its own header control, distinct from both the Dashboard's stronger
// accent and a selected child item's lighter highlight; items below sit
// flush-left with no indent/border, per
// design-reference/left-menu-reference.png.
function CollapsibleSection({
  icon: Icon,
  label,
  persistKey,
  defaultOpen,
  children,
  colorClass,
}: {
  icon: React.ElementType;
  label: string;
  persistKey: string;
  defaultOpen: boolean;
  children: React.ReactNode;
  colorClass: string;
}) {
  const [open, toggle] = useCollapsibleState(defaultOpen, persistKey, true);

  return (
    <div>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className={cn(
          itemClass,
          // rounded-md (6px) — slightly less rounded than Dashboard's
          // rounded-lg (8px, from itemClass), so the header reads as a
          // section, not another destination-style control.
          "w-full justify-between rounded-md py-2 text-[13px] font-semibold",
          colorClass,
          sectionHeaderHoverClass
        )}
      >
        <span className="flex items-center gap-3.5">
          <Icon className="size-5 shrink-0" />
          {label}
        </span>
        <ChevronDown
          className={cn("size-4 shrink-0 transition-transform", open && "rotate-180")}
        />
      </button>
      {open ? (
        <div className={cn("mt-1 mb-1 ml-2 flex flex-col gap-1 border-l pl-2", hierarchyLineClass)}>
          {children}
        </div>
      ) : null}
    </div>
  );
}

// "Update|Approve <Account|Project|Leadership|Project Performance> ... Report" — the verb
// and noun repeat across these menu items, so the distinguishing word is bolded.
function renderLabel(label: string): React.ReactNode {
  const m = /^(Update|Approve) (Account|Project Performance|Project|Leadership)( Status)? Report$/.exec(label);
  if (!m) return label;
  return (
    <span>
      {m[1]} <strong className="font-extrabold">{m[2]}</strong>
      {m[3] ?? ""} Report
    </span>
  );
}

function SimpleLink({
  href,
  icon: Icon,
  label,
  active,
  bold = true,
  tone,
}: {
  href: string;
  icon: React.ElementType;
  label: string;
  active: boolean;
  bold?: boolean;
  // "dashboard" — the "GovOne Dashboard" links specifically: always
  // shown in the strong dashboardClass accent, not the plain active/idle
  // toggle every other link uses.
  tone?: "dashboard";
}) {
  const weightClass = bold || active ? "font-semibold" : "font-normal";
  const stateClass =
    tone === "dashboard"
      ? dashboardClass
      : bold
        ? active
          ? activeClass
          : idleClass
        : cn(childBaseClass, active ? childActiveClass : childIdleClass);

  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(itemClass, bold ? "text-[13px]" : "text-[12px]", weightClass, stateClass)}
    >
      <Icon className="size-5 shrink-0" />
      {renderLabel(label)}
    </Link>
  );
}

function EntityNavList<T extends { id: string; name: string }>({
  entities,
  activeId,
  hrefFor,
  emptyLabel,
}: {
  entities: T[];
  activeId: string | undefined;
  hrefFor: (entity: T) => string;
  emptyLabel: string;
}) {
  if (entities.length === 0) {
    return <p className="px-3 py-2 text-[12px] text-slate-400">{emptyLabel}</p>;
  }
  return (
    <>
      {entities.map((entity) => {
        const active = entity.id === activeId;
        return (
          <Link
            key={entity.id}
            href={hrefFor(entity)}
            aria-current={active ? "page" : undefined}
            className={cn(
              "block w-full rounded-md px-3 py-2 text-left text-[12px] transition-colors",
              active
                ? "bg-white/15 font-semibold text-white"
                : "text-slate-300 hover:bg-white/5 hover:text-white"
            )}
          >
            {entity.name}
          </Link>
        );
      })}
    </>
  );
}

// Everything a MENU_ITEMS render function might need — route-derived
// booleans/ids and patch-scoped lists computed once per render in AppSidebar,
// plus the label-override lookup.
type SidebarCtx = {
  pathname: string;
  labelFor: (id: MenuEntryId, fallback: string) => string;
  routeActive: Partial<Record<MenuEntryId, boolean>>;
  // Group headings ("My Worklist"/"My Reports", via CollapsibleSection) are
  // always bold; items rendered inside one of those sections are normal
  // weight, per design-reference/left-menu-reference.png. An item outside
  // any heading (e.g. the top "GovOne Dashboard" link, or a flat
  // out-of-scope role's whole menu) stays bold. Computed per-section in
  // AppSidebar's render loop, not per-item.
  bold: boolean;
  isDashboard: boolean;
  isNewProject: boolean;
  isMaintaining: boolean;
  isAmendProject: boolean;
  isProjectReporting: boolean;
  isDeAssessmentReport: boolean;
  isAccountReporting: boolean;
  isGeoReporting: boolean;
  isLeadershipReporting: boolean;
  reportingGeoId: string | undefined;
  isProjectReview: boolean;
  isProjectPerformance: boolean;
  isAccountReview: boolean;
  isGeoReview: boolean;
  reviewGeoId: string | undefined;
  reviewGeos: Geo[];
  reportingGeos: Geo[];
};

// One render function per MenuEntryId — the single place each item's JSX is
// defined, regardless of how many roles/sections include it. Ordering and
// grouping come entirely from ROLE_MENU_SECTIONS, not from this registry.
// Update Project Status Report (Weekly) / Update Project Performance Report (Monthly). Both
// live under /project-reporting/:projectId; which one is active comes from the
// hub route itself, else from the open period's type (?period=).
// `asProjectPerformance`: the "Project Performance Dashboard" menu entry, which opens
// the same Update Project Performance Report flow (/select-project/performance-reporting
// → the performance calendar, where new reports are created) under its own label/icon.
function ReportingLink({
  kind,
  ctx,
  asProjectPerformance = false,
}: {
  kind: "delivery" | "performance";
  ctx: SidebarCtx;
  asProjectPerformance?: boolean;
}) {
  const period = useSearchParams().get("period");
  const { data: periods = [] } = useReportingPeriods();
  const type = periods.find((p) => p.id === period)?.period_type;
  const hubKind = ctx.pathname.endsWith("/delivery") || ctx.pathname.endsWith("/delivery-calendar")
    ? "delivery"
    : ctx.pathname.endsWith("/performance")
      ? "performance"
      : null;
  const openKind = hubKind ?? (type === "Weekly" ? "delivery" : type === "Monthly" ? "performance" : null);
  const target = kind === "delivery" ? "delivery-reporting" : "performance-reporting";
  return (
    <SimpleLink
      href={selectProjectHref(target)}
      icon={asProjectPerformance ? ChartColumn : kind === "delivery" ? FolderOpen : FileBarChart2}
      label={
        asProjectPerformance
          ? ctx.labelFor("project-performance", "Project Performance Dashboard")
          : ctx.labelFor(target, kind === "delivery" ? "Update Project Status Report" : "Update Project Performance Report")
      }
      active={
        (ctx.isProjectReporting && (openKind === kind || (openKind === null && kind === "delivery"))) ||
        ctx.pathname === selectProjectHref(target) ||
        (asProjectPerformance && ctx.isProjectPerformance)
      }
      bold={ctx.bold}
    />
  );
}

const MENU_ITEMS: Record<MenuEntryId, (ctx: SidebarCtx) => React.ReactNode> = {
  dashboard: (ctx) => (
    <SimpleLink href="/dashboard" icon={LayoutGrid} label="My Summary" active={ctx.isDashboard} bold={ctx.bold} />
  ),
  "project-manager-dashboard": (ctx) => (
    <SimpleLink
      href="/project-health"
      icon={LayoutGrid}
      label={ctx.labelFor("project-manager-dashboard", "GovOne Dashboard")}
      active={ctx.pathname.startsWith("/project-health")}
      bold={ctx.bold}
      tone="dashboard"
    />
  ),
  "delivery-excellence-dashboard": (ctx) => (
    <SimpleLink
      href="/project-health"
      icon={LayoutGrid}
      label={ctx.labelFor("delivery-excellence-dashboard", "GovOne Dashboard")}
      active={ctx.pathname.startsWith("/project-health")}
      bold={ctx.bold}
      tone="dashboard"
    />
  ),
  "de-project-requests": (ctx) => (
    <SimpleLink
      href="/de-project-requests"
      icon={FilePlus2}
      label={ctx.labelFor("de-project-requests", "Approve Project Creation")}
      active={ctx.pathname.startsWith("/de-project-requests")}
      bold={ctx.bold}
    />
  ),
  "de-allocation": (ctx) => (
    <SimpleLink
      href="/de-allocation"
      icon={Users}
      label={ctx.labelFor("de-allocation", "Assign DE")}
      active={ctx.pathname.startsWith("/de-allocation")}
      bold={ctx.bold}
    />
  ),
  "de-account-audit": (ctx) => (
    <SimpleLink
      href="/de-account-audit"
      icon={ClipboardCheck}
      label={ctx.labelFor("de-account-audit", "Account Assessment")}
      active={ctx.pathname.startsWith("/de-account-audit")}
      bold={ctx.bold}
    />
  ),
  "de-account-findings": (ctx) => (
    <SimpleLink
      href="/de-account-findings"
      icon={FileSearch}
      label={ctx.labelFor("de-account-findings", "Account Findings")}
      active={ctx.pathname.startsWith("/de-account-findings")}
      bold={ctx.bold}
    />
  ),
  "account-findings": (ctx) => (
    <SimpleLink
      href="/account-findings"
      icon={FileSearch}
      label={ctx.labelFor("account-findings", "Account DE Findings")}
      active={ctx.pathname.startsWith("/account-findings")}
      bold={ctx.bold}
    />
  ),
  "de-account-allocation": (ctx) => (
    <SimpleLink
      href="/de-account-allocation"
      icon={Building2}
      label={ctx.labelFor("de-account-allocation", "Assign DE – Accounts")}
      active={ctx.pathname.startsWith("/de-account-allocation")}
      bold={ctx.bold}
    />
  ),
  "de-bulk-copy": (ctx) => (
    <SimpleLink
      href="/de-bulk-copy"
      icon={CopyPlus}
      label={ctx.labelFor("de-bulk-copy", "Bulk Copy Assessments")}
      active={ctx.pathname.startsWith("/de-bulk-copy")}
      bold={ctx.bold}
    />
  ),
  "de-approval": (ctx) => (
    <SimpleLink
      href="/de-approval"
      icon={ShieldCheck}
      label={ctx.labelFor("de-approval", "Approve Project Setup / Amendment")}
      active={ctx.pathname.startsWith("/de-approval")}
      bold={ctx.bold}
    />
  ),
  "de-assessment": (ctx) => (
    <SimpleLink
      href="/de-assessment"
      icon={ClipboardCheck}
      label={ctx.labelFor("de-assessment", "Project Assessment")}
      active={ctx.pathname.startsWith("/de-assessment")}
      bold={ctx.bold}
    />
  ),
  "de-findings": (ctx) => (
    <SimpleLink
      href="/de-findings"
      icon={FileSearch}
      label={ctx.labelFor("de-findings", "DE Findings")}
      active={ctx.pathname.startsWith("/de-findings")}
      bold={ctx.bold}
    />
  ),
  "de-projects": (ctx) => (
    <SimpleLink
      href="/de-projects"
      icon={FolderOpen}
      label={ctx.labelFor("de-projects", "View Projects")}
      active={ctx.pathname.startsWith("/de-projects")}
      bold={ctx.bold}
    />
  ),
  "de-login-details": (ctx) => (
    <SimpleLink
      href="/de-login-details"
      icon={LogIn}
      label={ctx.labelFor("de-login-details", "User Login Details")}
      active={ctx.pathname.startsWith("/de-login-details")}
      bold={ctx.bold}
    />
  ),
  "pmo-dashboard": (ctx) => (
    <SimpleLink
      href="/dashboard/pmo"
      icon={LayoutGrid}
      label="My Summary"
      active={ctx.pathname === "/dashboard/pmo"}
      bold={ctx.bold}
    />
  ),
  "admin-dashboard": (ctx) => (
    <SimpleLink
      href="/dashboard/admin"
      icon={LayoutGrid}
      label="Admin Dashboard"
      active={ctx.pathname === "/dashboard/admin"}
      bold={ctx.bold}
    />
  ),
  "cxo-dashboard": (ctx) => (
    <SimpleLink
      href="/project-health"
      icon={LayoutGrid}
      label={ctx.labelFor("cxo-dashboard", "GovOne Dashboard")}
      active={ctx.pathname.startsWith("/project-health")}
      bold={ctx.bold}
      tone="dashboard"
    />
  ),
  "project-health": (ctx) => (
    <SimpleLink
      href="/project-health"
      icon={HeartPulse}
      label="GovOne Dashboard"
      active={ctx.pathname.startsWith("/project-health")}
      bold={ctx.bold}
    />
  ),
  "account-manager-dashboard": (ctx) => (
    <SimpleLink
      href="/project-health"
      icon={LayoutGrid}
      label={ctx.labelFor("account-manager-dashboard", "GovOne Dashboard")}
      active={ctx.pathname.startsWith("/project-health")}
      bold={ctx.bold}
      tone="dashboard"
    />
  ),
  "geo-head-dashboard": (ctx) => (
    <SimpleLink
      href="/project-health"
      icon={LayoutGrid}
      label={ctx.labelFor("geo-head-dashboard", "GovOne Dashboard")}
      active={ctx.pathname.startsWith("/project-health")}
      bold={ctx.bold}
      tone="dashboard"
    />
  ),
  "new-project": (ctx) => (
    <SimpleLink
      href="/new-project/new/create"
      icon={Plus}
      label={ctx.labelFor("new-project", "Create Project")}
      active={ctx.isNewProject && !ctx.isMaintaining}
      bold={ctx.bold}
    />
  ),
  "geo-reporting": (ctx) => (
    <CollapsibleGroup
      icon={Globe}
      label={ctx.labelFor("geo-reporting", "Report Geo Status")}
      active={ctx.isGeoReporting}
      defaultOpen={ctx.isGeoReporting}
      bold={ctx.bold}
    >
      <EntityNavList
        entities={ctx.reportingGeos}
        activeId={ctx.reportingGeoId}
        hrefFor={(geo) => `/geo-reporting/${geo.id}`}
        emptyLabel="No geos assigned yet."
      />
    </CollapsibleGroup>
  ),
  "leadership-reporting": (ctx) => (
    <CollapsibleGroup
      icon={Globe}
      label={ctx.labelFor("leadership-reporting", "Update Leadership Status Report")}
      active={ctx.isLeadershipReporting}
      defaultOpen={ctx.isLeadershipReporting}
      bold={ctx.bold}
    >
      <EntityNavList
        entities={ctx.reportingGeos}
        activeId={ctx.reportingGeoId}
        hrefFor={(geo) => `/leadership-reporting/${geo.id}`}
        emptyLabel="No geos assigned yet."
      />
    </CollapsibleGroup>
  ),
  "account-reporting": (ctx) => (
    <SimpleLink
      href={selectAccountHref("account-reporting")}
      icon={Building2}
      label={ctx.labelFor("account-reporting", "Update Account Status Report")}
      active={ctx.isAccountReporting || ctx.pathname === selectAccountHref("account-reporting")}
      bold={ctx.bold}
    />
  ),
  "account-communications": (ctx) => (
    <SimpleLink
      href={selectAccountHref("account-communications")}
      icon={Presentation}
      label={ctx.labelFor("account-communications", "Update Account QBR")}
      active={!!ctx.routeActive["account-communications"] || ctx.pathname === selectAccountHref("account-communications")}
      bold={ctx.bold}
    />
  ),
  "maintain-project": (ctx) => (
    <SimpleLink
      href={selectProjectHref("maintain-project")}
      icon={Wrench}
      label={ctx.labelFor("maintain-project", "Project Setup")}
      active={ctx.isMaintaining || ctx.pathname === selectProjectHref("maintain-project")}
      bold={ctx.bold}
    />
  ),
  "view-amend-projects": (ctx) => (
    <SimpleLink
      href={selectProjectHref("view-amend-projects")}
      icon={Eye}
      label={ctx.labelFor("view-amend-projects", "Amend Setup")}
      active={ctx.isAmendProject || ctx.pathname === selectProjectHref("view-amend-projects")}
      bold={ctx.bold}
    />
  ),
  "delivery-reporting": (ctx) => (
    <React.Suspense fallback={null}>
      <ReportingLink kind="delivery" ctx={ctx} />
    </React.Suspense>
  ),
  "performance-reporting": (ctx) => (
    <React.Suspense fallback={null}>
      <ReportingLink kind="performance" ctx={ctx} />
    </React.Suspense>
  ),
  "geo-review": (ctx) => (
    <CollapsibleGroup
      icon={CheckCircle2}
      label={ctx.labelFor("geo-review", "Geo Delivery Status")}
      active={ctx.isGeoReview}
      defaultOpen={ctx.isGeoReview}
      bold={ctx.bold}
    >
      <EntityNavList
        entities={ctx.reviewGeos}
        activeId={ctx.reviewGeoId}
        hrefFor={(geo) => `/geo-review/${geo.id}`}
        emptyLabel="No geos to review yet."
      />
    </CollapsibleGroup>
  ),
  "executive-risk": (ctx) => (
    <SimpleLink
      href="/executive-risk"
      icon={TriangleAlert}
      label={ctx.labelFor("executive-risk", "Executive Risk Dashboard")}
      active={ctx.pathname.startsWith("/executive-risk")}
      bold={ctx.bold}
    />
  ),
  "high-risks": (ctx) => (
    <SimpleLink
      href="/high-risks"
      icon={TriangleAlert}
      label={ctx.labelFor("high-risks", "High Risk Dashboard")}
      active={ctx.pathname.startsWith("/high-risks")}
      bold={ctx.bold}
    />
  ),
  "pm-dm-compliance": (ctx) => (
    <SimpleLink
      href="/pm-dm-compliance"
      icon={ClipboardCheck}
      label={ctx.labelFor("pm-dm-compliance", "PM / DM Compliance")}
      active={ctx.pathname.startsWith("/pm-dm-compliance")}
      bold={ctx.bold}
    />
  ),
  "delivery-health": (ctx) => (
    <SimpleLink
      href="/delivery-health"
      icon={TriangleAlert}
      label={ctx.labelFor("delivery-health", "Account Health Dashboard")}
      active={ctx.pathname.startsWith("/delivery-health")}
      bold={ctx.bold}
    />
  ),
  "account-qbr": (ctx) => (
    <SimpleLink
      href="/account-qbr"
      icon={Presentation}
      label={ctx.labelFor("account-qbr", "Account QBR Dashboard")}
      active={ctx.pathname.startsWith("/account-qbr")}
      bold={ctx.bold}
    />
  ),
  "projects-health": (ctx) => (
    <SimpleLink
      href="/projects-health"
      icon={TriangleAlert}
      label={ctx.labelFor("projects-health", "Project Health Dashboard")}
      active={ctx.pathname.startsWith("/projects-health")}
      bold={ctx.bold}
    />
  ),
  "account-review": (ctx) => (
    <SimpleLink
      href={selectAccountHref("account-review")}
      icon={ShieldCheck}
      label={ctx.labelFor("account-review", "Account Delivery Status")}
      active={ctx.isAccountReview || ctx.pathname === selectAccountHref("account-review")}
      bold={ctx.bold}
    />
  ),
  "account-approval": (ctx) => (
    <SimpleLink
      href="/account-approval"
      icon={CheckCircle2}
      label={ctx.labelFor("account-approval", "Approve Account Status Report")}
      active={!!ctx.routeActive["account-approval"]}
      bold={ctx.bold}
    />
  ),
  "admin-users-roles": (ctx) => (
    <SimpleLink
      href="/admin/users"
      icon={Users}
      label="Users & Roles"
      active={ctx.pathname.startsWith("/admin/users")}
      bold={ctx.bold}
    />
  ),
  "admin-integrations": (ctx) => (
    <>
      <SimpleLink
        href="/admin/accounts"
        icon={Plug}
        label="Accounts"
        active={ctx.pathname.startsWith("/admin/accounts")}
        bold={ctx.bold}
      />
      <SimpleLink
        href="/admin/geos"
        icon={Globe}
        label="Geos"
        active={ctx.pathname.startsWith("/admin/geos")}
        bold={ctx.bold}
      />
    </>
  ),
  "admin-regions": (ctx) => (
    <SimpleLink
      href="/admin/regions"
      icon={MapIcon}
      label="Regions"
      active={ctx.pathname.startsWith("/admin/regions")}
      bold={ctx.bold}
    />
  ),
  "admin-integration-monitor": (ctx) => (
    <SimpleLink
      href="/admin/integration-monitor"
      icon={Activity}
      label="Integration Monitor"
      active={ctx.pathname.startsWith("/admin/integration-monitor")}
      bold={ctx.bold}
    />
  ),
  "admin-employee-master": (ctx) => (
    <SimpleLink
      href="/admin/employee-master"
      icon={IdCard}
      label="Employee Master"
      active={ctx.pathname.startsWith("/admin/employee-master")}
      bold={ctx.bold}
    />
  ),
  "admin-oracle-projects": (ctx) => (
    <SimpleLink
      href="/admin/oracle-projects"
      icon={FolderKanban}
      label="Project Master"
      active={ctx.pathname.startsWith("/admin/oracle-projects")}
      bold={ctx.bold}
    />
  ),
  "admin-oracle-allocations": (ctx) => (
    <SimpleLink
      href="/admin/oracle-allocations"
      icon={Network}
      label="Project Allocation"
      active={ctx.pathname.startsWith("/admin/oracle-allocations")}
      bold={ctx.bold}
    />
  ),
  "admin-oracle-month-allocations": (ctx) => (
    <SimpleLink
      href="/admin/oracle-month-allocations"
      icon={CalendarRange}
      label="Month Allocation"
      active={ctx.pathname.startsWith("/admin/oracle-month-allocations")}
      bold={ctx.bold}
    />
  ),
  "admin-man-month-feed": (ctx) => (
    <SimpleLink
      href="/admin/man-month-feed"
      icon={FileSpreadsheet}
      label="Man-Month Feed"
      active={ctx.pathname.startsWith("/admin/man-month-feed")}
      bold={ctx.bold}
    />
  ),
  "admin-exchange-rates": (ctx) => (
    <SimpleLink
      href="/admin/exchange-rates"
      icon={Coins}
      label="Exchange Rates"
      active={ctx.pathname.startsWith("/admin/exchange-rates")}
      bold={ctx.bold}
    />
  ),
  "admin-reporting-periods": (ctx) => (
    <SimpleLink
      href="/admin/reporting-periods"
      icon={CalendarDays}
      label="Reporting Periods"
      active={ctx.pathname.startsWith("/admin/reporting-periods")}
      bold={ctx.bold}
    />
  ),
  "admin-bulk-projects": (ctx) => (
    <SimpleLink
      href="/admin/projects/bulk"
      icon={FolderOpen}
      label="Bulk Projects"
      active={ctx.pathname.startsWith("/admin/projects/bulk")}
      bold={ctx.bold}
    />
  ),
  "admin-bulk-status-projects": (ctx) => (
    <SimpleLink
      href="/admin/delivery-status/projects"
      icon={ClipboardList}
      label="Bulk DSR - Projects"
      active={ctx.pathname.startsWith("/admin/delivery-status/projects")}
      bold={ctx.bold}
    />
  ),
  "admin-bulk-status-accounts": (ctx) => (
    <SimpleLink
      href="/admin/delivery-status/accounts"
      icon={ClipboardList}
      label="Bulk DSR - Accounts"
      active={ctx.pathname.startsWith("/admin/delivery-status/accounts")}
      bold={ctx.bold}
    />
  ),
  "project-review": (ctx) => (
    <SimpleLink
      href={selectProjectHref("project-review")}
      icon={ClipboardCheck}
      label={ctx.labelFor("project-review", "Project Delivery Status")}
      active={ctx.isProjectReview || ctx.pathname === selectProjectHref("project-review")}
      bold={ctx.bold}
    />
  ),
  "project-approval": (ctx) => (
    <SimpleLink
      href="/project-approval"
      icon={CheckCircle2}
      label={ctx.labelFor("project-approval", "Approve Project Status Report")}
      active={!!ctx.routeActive["project-approval"]}
      bold={ctx.bold}
    />
  ),
  // Opens Update Project Performance Report (/select-project/performance-reporting →
  // the project's performance calendar), so a new report can be created from here.
  "project-performance": (ctx) => (
    <React.Suspense fallback={null}>
      <ReportingLink kind="performance" ctx={ctx} asProjectPerformance />
    </React.Suspense>
  ),
  actions: (ctx) => (
    <SimpleLink
      href="/actions"
      icon={ListChecks}
      label={ctx.labelFor("actions", "Actions Tracking")}
      active={ctx.pathname.startsWith("/actions")}
      bold={ctx.bold}
    />
  ),
  "de-assessment-report": (ctx) => (
    <SimpleLink
      href={selectProjectHref("de-assessment-report")}
      icon={ShieldCheck}
      label={ctx.labelFor("de-assessment-report", "DE Assessment")}
      active={ctx.isDeAssessmentReport || ctx.pathname === selectProjectHref("de-assessment-report")}
      bold={ctx.bold}
    />
  ),
  "project-activity-restriction": (ctx) => (
    <SimpleLink
      href={selectProjectHref("project-activity-restriction")}
      icon={SlidersHorizontal}
      label={ctx.labelFor("project-activity-restriction", "Configure Project Activities")}
      active={
        ctx.pathname.startsWith("/project-activity-restriction") ||
        ctx.pathname === selectProjectHref("project-activity-restriction")
      }
      bold={ctx.bold}
    />
  ),
  "pm-findings": (ctx) => (
    <SimpleLink
      href="/pm-findings"
      icon={FileSearch}
      label={ctx.labelFor("pm-findings", "DE Findings")}
      active={ctx.pathname.startsWith("/pm-findings")}
      bold={ctx.bold}
    />
  ),
  reassignment: (ctx) => (
    <SimpleLink
      href="/reassignment"
      icon={UserCog}
      label={ctx.labelFor("reassignment", "Reassign Owners")}
      active={ctx.pathname.startsWith("/reassignment")}
      bold={ctx.bold}
    />
  ),
};

const SECTION_ICONS: Record<string, React.ElementType> = {
  "My Worklist": Briefcase,
  "My Reports": FileBarChart2,
  "Team Worklist": Users,
  "DE Worklists": Briefcase,
  "DE Approvals": CheckCircle2,
  "Project Assessment": ClipboardCheck,
  "Account Assessment": Building2,
  "Status & Performance Dashboards": ChartColumn,
  "Update Status & Performance": FileBarChart2,
  "Approvals & Assignments": CheckCircle2,
  "DE & Actions": FileSearch,
  "Project Configuration": Wrench,
  Dashboards: ChartColumn,
  "Geo/ Account/ Project Health": TriangleAlert,
  "Delivery Excellence": ShieldCheck,
  // Admin
  "Users & Access": UserCog,
  "Organisation Setup": Building2,
  "Reference Data": SlidersHorizontal,
  "Bulk Operations": CopyPlus,
  Integrations: Plug,
};

export function AppSidebar() {
  const pathname = usePathname();
  const user = useSession((s) => s.user);
  const workContext = useSession((s) => s.workContext);

  // The role whose menu applies right now: the chosen Work Context, else the
  // real role. `realRole` still governs which accounts/projects the user may
  // touch — a Geo Head "acting as PM" is still bounded by their own geo(s).
  const realRole = user?.role.code;
  const effectiveRole = workContext ?? realRole;

  // The user's real patch — the accounts / geo(s) / projects they own,
  // independent of the chosen context (Geo Head: everything in their geo;
  // Account Head: their accounts; PM/Admin/CXO: everything). Shared with the
  // standalone Actions page — see use-patch-scope.ts.
  const { reportingGeos } = usePatchScope();

  // The "review" (one level up) lists — now that every list is already
  // patch-scoped, review and reporting scopes coincide.
  const reviewGeos = reportingGeos;

  const isDashboard = pathname === "/dashboard";
  const isNewProject = pathname.startsWith("/new-project");
  const isProjectReporting = pathname.startsWith("/project-reporting");
  const isAccountCommunications = /^\/account-reporting\/[^/]+\/customer-communications/.test(pathname);
  const isAccountReporting = pathname.startsWith("/account-reporting") && !isAccountCommunications;
  const isGeoReporting = pathname.startsWith("/geo-reporting");
  const isLeadershipReporting = pathname.startsWith("/leadership-reporting");
  const isProjectReview = pathname.startsWith("/project-review");
  const isProjectApproval = pathname.startsWith("/project-approval");
  const isProjectPerformance = pathname.startsWith("/project-performance");
  const isAccountReview = pathname.startsWith("/account-review");
  const isAccountApproval = pathname.startsWith("/account-approval");
  const isGeoReview = pathname.startsWith("/geo-review");
  // The :projectId route segment is the single source of truth for which of
  // "New Project" (segment === "new") vs "Maintain Project" (a real id) is
  // active — no separate client-side intent flag to keep in sync.
  const routeProjectId = isNewProject ? pathname.split("/")[2] : undefined;
  const isMaintaining = isNewProject && routeProjectId !== NEW_PROJECT_SEGMENT;
  // Amend Project is its own route tree (mirrors /project-reporting), so
  // "Maintain" vs "Amend" is now a plain path-prefix check — no status
  // disambiguation needed.
  const isAmendProject = pathname.startsWith("/amend-project");
  const amendProjectId = isAmendProject ? pathname.split("/")[2] : undefined;
  // /project-reporting/{projectId}(/...) — every project-reporting route is
  // nested under a :projectId segment, including the hub page itself.
  const reportingProjectId = isProjectReporting ? pathname.split("/")[2] : undefined;
  const isDeAssessmentReport = pathname.startsWith("/de-assessment");
  const deAssessmentReportProjectId = isDeAssessmentReport ? pathname.split("/")[2] : undefined;
  const reportingAccountId = isAccountReporting ? pathname.split("/")[2] : undefined;
  const reportingGeoId = isGeoReporting || isLeadershipReporting ? pathname.split("/")[2] : undefined;
  const reviewProjectId = isProjectReview || isProjectApproval ? pathname.split("/")[2] : undefined;
  const performanceProjectId = isProjectPerformance ? pathname.split("/")[2] : undefined;
  const reviewAccountId = isAccountReview || isAccountApproval ? pathname.split("/")[2] : undefined;
  const reviewGeoId = isGeoReview ? pathname.split("/")[2] : undefined;

  // Remember whichever project screen is open as the "current" project, so the
  // Project Context page offers it (and the recent list) next time — also covers
  // deep links (dashboards, notifications) that skip the Context page.
  const openProjectId =
    (isMaintaining && routeProjectId) ||
    amendProjectId ||
    reportingProjectId ||
    deAssessmentReportProjectId ||
    reviewProjectId ||
    performanceProjectId ||
    undefined;
  const { touch: touchProject } = useProjectContext();
  React.useEffect(() => {
    if (openProjectId) touchProject(openProjectId);
  }, [openProjectId, touchProject]);

  // Same for the account screens (Update Account Status Report / Account Delivery Status).
  const openAccountId = reportingAccountId || reviewAccountId || undefined;
  const { touch: touchAccount } = useAccountContext();
  React.useEffect(() => {
    if (openAccountId) touchAccount(openAccountId);
  }, [openAccountId, touchAccount]);

  const labelFor = React.useCallback(
    (id: MenuEntryId, fallback: string) =>
      (effectiveRole && MENU_LABEL_OVERRIDES[effectiveRole]?.[id]) ?? fallback,
    [effectiveRole]
  );

  const routeActive: Partial<Record<MenuEntryId, boolean>> = {
    "maintain-project": isMaintaining,
    "view-amend-projects": isAmendProject,
    "delivery-reporting": isProjectReporting,
    "performance-reporting": isProjectReporting,
    "de-assessment-report": isDeAssessmentReport,
    "project-review": isProjectReview,
    "project-approval": isProjectApproval,
    "project-performance": isProjectPerformance,
    "account-review": isAccountReview,
    "account-approval": isAccountApproval,
    "geo-review": isGeoReview,
    "executive-risk": pathname.startsWith("/executive-risk"),
    "high-risks": pathname.startsWith("/high-risks"),
    "delivery-health": pathname.startsWith("/delivery-health"),
    "pm-dm-compliance": pathname.startsWith("/pm-dm-compliance"),
    "projects-health": pathname.startsWith("/projects-health"),
    "account-qbr": pathname.startsWith("/account-qbr"),
    "account-reporting": isAccountReporting,
    "account-communications": isAccountCommunications,
    "geo-reporting": isGeoReporting,
    "leadership-reporting": isLeadershipReporting,
    "new-project": isNewProject && !isMaintaining,
    reassignment: pathname.startsWith("/reassignment"),
    actions: pathname.startsWith("/actions"),
    "de-findings": pathname.startsWith("/de-findings"),
    "de-assessment": pathname.startsWith("/de-assessment"),
    "de-account-audit": pathname.startsWith("/de-account-audit"),
    "de-account-findings": pathname.startsWith("/de-account-findings"),
    "de-allocation": pathname.startsWith("/de-allocation"),
    "de-account-allocation": pathname.startsWith("/de-account-allocation"),
    "de-bulk-copy": pathname.startsWith("/de-bulk-copy"),
    "pm-findings": pathname.startsWith("/pm-findings"),
    // Admin: open the group holding the current screen.
    "admin-users-roles": pathname.startsWith("/admin/users"),
    "admin-integrations": pathname.startsWith("/admin/accounts") || pathname.startsWith("/admin/geos"),
    "admin-regions": pathname.startsWith("/admin/regions"),
    "admin-reporting-periods": pathname.startsWith("/admin/reporting-periods"),
    "admin-exchange-rates": pathname.startsWith("/admin/exchange-rates"),
    "admin-bulk-projects": pathname.startsWith("/admin/projects/bulk"),
    "admin-bulk-status-projects": pathname.startsWith("/admin/delivery-status/projects"),
    "admin-bulk-status-accounts": pathname.startsWith("/admin/delivery-status/accounts"),
    "admin-integration-monitor": pathname.startsWith("/admin/integration-monitor"),
    "admin-employee-master": pathname.startsWith("/admin/employee-master"),
    "admin-oracle-projects": pathname.startsWith("/admin/oracle-projects"),
    "admin-oracle-allocations": pathname.startsWith("/admin/oracle-allocations"),
    "admin-oracle-month-allocations": pathname.startsWith("/admin/oracle-month-allocations"),
    "admin-man-month-feed": pathname.startsWith("/admin/man-month-feed"),
  };

  const ctx: SidebarCtx = {
    pathname,
    labelFor,
    routeActive,
    // Overridden per-section in the render loop below (bare vs. headed).
    bold: true,
    isDashboard,
    isNewProject,
    isMaintaining,
    isAmendProject,
    isProjectReporting,
    isDeAssessmentReport,
    isAccountReporting,
    isGeoReporting,
    isLeadershipReporting,
    reportingGeoId,
    isProjectReview,
    isProjectPerformance,
    isAccountReview,
    isGeoReview,
    reviewGeoId,
    reviewGeos,
    reportingGeos,
  };

  const sections = effectiveRole ? (ROLE_MENU_SECTIONS[effectiveRole] ?? []) : [];

  return (
    <aside className="w-64 shrink-0 bg-[#174F7E] py-6">
      <nav className="flex flex-col gap-2 px-3">
        {sections.map((section, index) => {
          // Items directly under a heading ("My Worklist"/"My Reports")
          // are normal weight; a bare (heading-less) section's items stay
          // bold — see design-reference/left-menu-reference.png.
          const sectionCtx: SidebarCtx = { ...ctx, bold: !section.heading };
          const rendered = section.items.map((id) => (
            <React.Fragment key={id}>{MENU_ITEMS[id](sectionCtx)}</React.Fragment>
          ));
          if (!section.heading) {
            return <React.Fragment key={index}>{rendered}</React.Fragment>;
          }
          const defaultOpen = section.items.some((id) => routeActive[id]);
          return (
            <CollapsibleSection
              key={section.heading}
              icon={SECTION_ICONS[section.heading] ?? FolderOpen}
              label={section.heading}
              persistKey={`sidebar:section:${effectiveRole}:${section.heading}`}
              defaultOpen={defaultOpen}
              colorClass={SECTION_HEADER_COLORS[section.heading] ?? "bg-[#28679F]"}
            >
              {rendered}
            </CollapsibleSection>
          );
        })}
      </nav>
    </aside>
  );
}
