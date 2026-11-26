"use client";

import type { ReactNode } from "react";
import { BarChart3 } from "lucide-react";

import { HealthPill, RATING_FROM_API } from "@/components/project-charter/health-declaration";
import { STATUS_CATEGORIES } from "@/lib/status-categories";
import { useOpenAlertsForReport } from "@/lib/api/dashboard";
import { useProject } from "@/lib/api/projects";
import { useAccounts } from "@/lib/api/reference-data";
import {
  useReviewHealthDeclaration,
  useReviewStatusItems,
  useReviewStatusReports,
  type ReviewScope,
} from "@/lib/api/status-review";

// Section 1 of a Status Review page — a snapshot header (Revenue / Projects /
// ON:OFF FTE / overall RAG) plus a 2x2 grid of the 4 ProjectStatusCategory
// quadrants, each rendered as a plain read-only bullet list. Inspired by
// design-reference/Review-Overview.html's content/layout only — no AI
// confidence badges or "Source:" lines (this app has no live AI-extraction
// pipeline feeding this screen yet), and no fabricated per-quadrant severity
// color — every card uses the same neutral accent.

// Long values (e.g. a big TCV revenue) step the font size down so they stay
// inside the tile; anything still too long wraps rather than spilling out.
function statValueSize(value: ReactNode): string {
  if (typeof value !== "string" && typeof value !== "number") return "text-2xl";
  const len = String(value).length;
  if (len <= 9) return "text-2xl";
  if (len <= 12) return "text-xl";
  if (len <= 15) return "text-lg";
  return "text-base";
}

// Revenue is shown as a whole number (no decimals), with thousands separators.
function formatWholeNumber(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined || raw === "") return "—";
  const n = Number(raw);
  if (!Number.isFinite(n)) return String(raw);
  return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
}

function SnapshotStat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
      <p className="text-xs font-bold tracking-wide text-slate-500 uppercase">{label}</p>
      <div
        className={`mt-2 max-w-full leading-tight font-bold tracking-tight break-all text-slate-900 tabular-nums ${statValueSize(value)}`}
      >
        {value}
      </div>
    </div>
  );
}

function QuadrantCard({
  scope,
  scopeId,
  periodId,
  label,
  category,
  icon: Icon,
}: {
  scope: ReviewScope;
  scopeId: string;
  periodId: string;
  label: string;
  category: (typeof STATUS_CATEGORIES)[number]["category"];
  icon: (typeof STATUS_CATEGORIES)[number]["icon"];
}) {
  const { data: items = [] } = useReviewStatusItems(scope, scopeId, periodId, category);

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-200 border-l-4 border-l-[#1a6fc4] bg-white p-5 shadow-sm">
      <h3 className="flex items-center gap-2 text-sm font-bold tracking-wide text-slate-800 uppercase">
        <Icon className="size-4 text-[#1a6fc4]" />
        {label}
      </h3>
      {items.length === 0 ? (
        <p className="text-sm text-slate-400">No entries recorded for this period.</p>
      ) : (
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-700">
          {items.map((item) => (
            <li key={item.id}>{item.description}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Geo's Overview reads as a roll-up of that geo's accounts rather than a
// single entity's own status, so its heading calls that out explicitly;
// Project/Account scopes keep the generic "Overview" label.
const OVERVIEW_HEADING: Record<ReviewScope, string> = {
  project: "Overview",
  account: "Overview",
  geo: "Account Rollup",
};

export function OverviewSection({
  scope,
  scopeId,
  periodId,
  strip,
}: {
  scope: ReviewScope;
  scopeId: string;
  periodId: string;
  // Shown first, right under the heading (account dashboard row when the
  // report was opened from a risk dashboard).
  strip?: ReactNode;
}) {
  const { data: project } = useProject(scope === "project" ? scopeId : null);
  const { data: accounts } = useAccounts();
  const account = scope === "account" ? accounts?.find((a) => a.id === scopeId) : undefined;
  const detailsLabel =
    scope === "project" ? "Project Scope" : scope === "account" ? "Account Details" : null;
  const detailsText =
    scope === "project" ? project?.project_scope_description : account?.description;
  const { data: reports = [] } = useReviewStatusReports(scope, scopeId);
  const report = reports.find((r) => r.period_id === periodId);
  const { data: declaration } = useReviewHealthDeclaration(scope, scopeId, periodId);
  const openNcs = useOpenAlertsForReport(scope, scopeId, report);
  const openNcCount = openNcs?.open_ncs_count ?? null;

  // Decimal fields come back from the API as strings like "5.00" — trim the
  // trailing zeros so a whole-number FTE count doesn't show ".00".
  const fteRatio =
    report?.onsite_fte != null && report?.offshore_fte != null
      ? `${Number(report.onsite_fte)}:${Number(report.offshore_fte)}`
      : "—";

  return (
    <section className="flex flex-col gap-4">
      <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
        <BarChart3 className="size-5 text-[#1a6fc4]" />
        {OVERVIEW_HEADING[scope]}
      </h2>

      {strip}

      {detailsLabel ? (
        <div className="rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
          <p className="text-xs font-bold tracking-wide text-slate-500 uppercase">{detailsLabel}</p>
          <p className="mt-2 text-sm whitespace-pre-wrap text-slate-700">{detailsText || "—"}</p>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-5">
        <SnapshotStat label="TCV Revenue (USD)" value={formatWholeNumber(report?.revenue)} />
        <SnapshotStat label="Projects" value={report?.projects_count ?? "—"} />
        <SnapshotStat label="ON:OFF FTE" value={fteRatio} />
        <SnapshotStat
          label="RAG Status"
          value={
            declaration ? (
              <HealthPill rating={RATING_FROM_API[declaration.overall_rating]} />
            ) : (
              <span className="text-sm font-semibold text-slate-400">Not assessed</span>
            )
          }
        />
        <SnapshotStat
          label="Open Alerts"
          value={
            openNcCount === null ? (
              "—"
            ) : (
              <span className={openNcCount > 0 ? "text-red-600" : undefined}>{openNcCount}</span>
            )
          }
        />
      </div>

      <div className={scope === "geo" ? "grid grid-cols-1 gap-4" : "grid grid-cols-1 gap-4 md:grid-cols-2"}>
        {STATUS_CATEGORIES.map((c) => (
          <QuadrantCard
            key={c.category}
            scope={scope}
            scopeId={scopeId}
            periodId={periodId}
            label={c.label}
            category={c.category}
            icon={c.icon}
          />
        ))}
      </div>
    </section>
  );
}
