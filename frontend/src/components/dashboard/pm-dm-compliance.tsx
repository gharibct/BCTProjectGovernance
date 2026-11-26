"use client";

import * as React from "react";
import { LayoutGrid } from "lucide-react";

import { ErrorBlock } from "@/components/dashboard/project-health-kpi";
import { Segmented } from "@/components/forms/form-primitives";
import { NativeSelect } from "@/components/ui/native-select";
import {
  usePmDmCompliance,
  usePmDmComplianceMonths,
  usePmDmCompliancePeriods,
  type PmDmComplianceCell,
  type PmDmComplianceRow,
  type PmDmComplianceView,
} from "@/lib/api/pm-dm-compliance";
import { saveBlob } from "@/lib/excel-io";
import { sectionAccentColor } from "@/lib/section-accent-colors";
import { cn } from "@/lib/utils";

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : null);
const fmtPct = (value: number | null) => (value === null ? "—" : `${value}%`);

const dayLabel = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "2-digit" });

const VIEW_OPTIONS = [
  { value: "week", label: "Weekly" },
  { value: "month", label: "Monthly" },
] as const;

const weeksText = (n: number) => `${n} ${n === 1 ? "week" : "weeks"}`;

// Same grid look as the High Risk Dashboard (governance-matrix.tsx): accent section header, blue
// uppercase header row, striped rows with a hover tint, hairline row dividers.
const th = "px-3 py-3 text-center";
const td = "px-3 py-2.5";

// PM / DM Compliance (design-reference/Governance-One-Adoption-Flash.xlsx):
// per person, weekly reports owed (as PM of projects / DM of accounts) vs
// submitted. Weekly view: the combo lists completed weeks and the grid is a
// rolling 4-week score ending at the selected week. Monthly view: the combo
// lists the last 6 months and the grid shows the completed weeks of the
// selected month.
export function PmDmCompliance() {
  const [view, setView] = React.useState<PmDmComplianceView>("week");
  const weekly = usePmDmCompliancePeriods();
  const monthly = usePmDmComplianceMonths(view === "month");
  // The choice in each view is kept when switching back and forth.
  const [selectedWeek, setSelectedWeek] = React.useState("");
  const [selectedMonth, setSelectedMonth] = React.useState("");
  const [search, setSearch] = React.useState("");

  const options =
    view === "month"
      ? (monthly.data ?? []).map((m) => ({ value: m.key, label: m.label }))
      : (weekly.data ?? []).map((p) => ({ value: p.id, label: p.label }));
  const optionsLoading = view === "month" ? monthly.isLoading : weekly.isLoading;
  const selection = (view === "month" ? selectedMonth : selectedWeek) || options[0]?.value || "";
  const setSelection = view === "month" ? setSelectedMonth : setSelectedWeek;
  const { data, isLoading, isError, error, refetch } = usePmDmCompliance(view, selection || undefined, !!selection);

  const accent = sectionAccentColor(0);
  const rows = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    // Fully compliant (every owed report filed, all on time) are hidden; only people needing attention show.
    const list = (data?.rows ?? []).filter(
      (r) => (!q || r.name.toLowerCase().includes(q)) && !(r.expected > 0 && r.submitted >= r.expected && r.on_time >= r.expected)
    );
    // Worst first: lowest on-time submission ratio, then name.
    const ratio = (r: PmDmComplianceRow) => (r.expected ? r.on_time / r.expected : 1);
    return [...list].sort((a, b) => ratio(a) - ratio(b) || a.name.localeCompare(b.name));
  }, [data, search]);

  const [exporting, setExporting] = React.useState(false);
  // Same colours as the on-screen grid: pink = pending, amber = late.
  const exportToExcel = async () => {
    if (!data) return;
    setExporting(true);
    try {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("PM-DM Compliance");
      const edge = { style: "thin" as const, color: { argb: "FFE2E8F0" } };
      const border = { top: edge, left: edge, bottom: edge, right: edge };
      const fill = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb } });
      const toneArgb = (v: number | null) =>
        v === null ? "FF94A3B8" : v >= 90 ? "FF059669" : v >= 70 ? "FFD97706" : "FFDC2626";

      const head = ws.addRow([
        "DM / PM",
        "Ontime Submission",
        ...data.weeks.map((w) => dayLabel(w.end_date)),
        "Overall Submitted",
      ]);
      head.height = 24;
      head.eachCell((c, col) => {
        c.font = { bold: true, color: { argb: "FF475569" } };
        c.fill = fill("FFF8FAFC");
        c.border = border;
        c.alignment = { vertical: "middle", horizontal: col === 1 ? "left" : "center", wrapText: true };
      });

      for (const r of rows) {
        const overall = pct(r.weeks_fully_submitted, r.weeks_owed);
        const onTime = pct(r.on_time, r.expected);
        const row = ws.addRow([
          r.name,
          fmtPct(onTime),
          ...r.weeks.map((c) => (c.expected === 0 ? "—" : `${c.submitted} / ${c.expected}`)),
          fmtPct(overall),
        ]);
        row.eachCell((c, col) => {
          c.border = border;
          c.alignment = { vertical: "middle", horizontal: col === 1 ? "left" : "center" };
        });
        row.getCell(2).font = { color: { argb: toneArgb(onTime) } };
        row.getCell(3 + r.weeks.length).font = { bold: true, color: { argb: toneArgb(overall) } };
        r.weeks.forEach((c, i) => {
          const state = cellState(c);
          if (state === "pending") row.getCell(3 + i).fill = fill("FFFFCCFF");
          else if (state === "late") row.getCell(3 + i).fill = fill("FFFDE68A");
        });
      }
      ws.getColumn(1).width = 32;
      ws.getColumn(2).width = 18;
      data.weeks.forEach((_, i) => (ws.getColumn(3 + i).width = 14));
      ws.getColumn(3 + data.weeks.length).width = 18;
      ws.views = [{ state: "frozen", xSplit: 1, ySplit: 1 }];

      const buf = await wb.xlsx.writeBuffer();
      saveBlob(
        new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
        data.view === "month"
          ? `pm-dm-compliance-monthly-${data.period?.start_date.slice(0, 7) ?? "latest"}.xlsx`
          : `pm-dm-compliance-${data.period?.end_date ?? "latest"}.xlsx`
      );
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-[1400px] flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">PM / DM Compliance</h1>
          <p className="mt-1.5 text-slate-500">
            Weekly reports expected vs submitted, per Project Manager and Delivery Manager
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            <span>View</span>
            <Segmented<PmDmComplianceView>
              options={VIEW_OPTIONS}
              value={view}
              onChange={setView}
              activeClassName="bg-[#1a4a7a] text-white shadow-sm"
            />
          </div>
          <label className="flex w-56 flex-col gap-1 text-xs font-semibold text-slate-600">
            {view === "month" ? "Month" : "Period (week ending)"}
            <NativeSelect
              value={selection}
              onChange={(e) => setSelection(e.target.value)}
              disabled={options.length === 0}
              aria-label={view === "month" ? "Month" : "Period"}
            >
              {options.length === 0 ? (
                <option value="">{optionsLoading ? "Loading…" : view === "month" ? "No completed months" : "No completed weeks"}</option>
              ) : (
                options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))
              )}
            </NativeSelect>
          </label>
          <label className="flex w-56 flex-col gap-1 text-xs font-semibold text-slate-600">
            Search
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Person name"
              className="h-11 rounded-lg border border-[#5B9BE6] bg-[#F7FAFF] px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
            />
          </label>
          <button
            type="button"
            onClick={exportToExcel}
            disabled={!data || rows.length === 0 || exporting}
            className="h-11 rounded-lg bg-[#1a4a7a] px-5 text-sm font-semibold text-white shadow-sm hover:bg-[#15406b] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {exporting ? "Exporting…" : "Export to Excel"}
          </button>
        </div>
      </header>

      {isError ? (
        <ErrorBlock title="Couldn't load PM / DM Compliance." error={error} onRetry={() => refetch()} />
      ) : options.length === 0 && !optionsLoading ? (
        <p className="text-slate-400">No completed reporting periods yet.</p>
      ) : isLoading || !data || data.view !== view ? (
        <p className="text-slate-400">Loading…</p>
      ) : data.weeks.length === 0 ? (
        <p className="text-slate-400">No weekly reporting periods have ended up to {data.period?.label ?? "this period"}.</p>
      ) : (
        <>
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <h2
              className={cn("flex items-center gap-3 px-6 py-4 text-lg font-bold tracking-wide", accent.text)}
              style={{ backgroundColor: accent.bg }}
            >
              <LayoutGrid className="size-5 shrink-0" />
              {!data.period
                ? "PM / DM Compliance"
                : data.view === "month"
                  ? `PM / DM Compliance — ${data.period.label}`
                  : `PM / DM Compliance — week ending ${dayLabel(data.period.end_date)}`}
            </h2>
            <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-[#D6E9F8] text-xs font-bold tracking-wide text-[#205889] uppercase">
                  <th rowSpan={2} className={cn(th, "min-w-[220px] border-b border-[#8EBBE0] px-4 text-left")}>
                    DM / PM
                  </th>
                  <th rowSpan={2} className={cn(th, "border-b border-[#8EBBE0]")}>
                    Ontime Submission
                  </th>
                  <th colSpan={data.weeks.length + 1} className={cn(th, BOX_LEFT, BOX_RIGHT, BOX_TOP, "border-b border-b-[#8EBBE0]")}>
                    {data.view === "month"
                      ? `Submissions — ${data.period?.label ?? ""} (${weeksText(data.weeks.length)})`
                      : `Submissions — last ${weeksText(data.weeks.length)}`}
                  </th>
                </tr>
                <tr className="border-b border-[#8EBBE0] bg-[#D6E9F8] text-xs font-bold tracking-wide text-[#205889] uppercase">
                  {data.weeks.map((w, i) => (
                    <th key={w.period_id} className={cn(th, i === 0 && BOX_LEFT)}>
                      {dayLabel(w.end_date)}
                    </th>
                  ))}
                  <th className={cn(th, BOX_RIGHT, "border-l border-l-[#8EBBE0]")}>Overall Submitted</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={3 + data.weeks.length} className={cn(td, "text-center text-slate-400")}>
                      {search.trim() ? "No matching people." : "Everyone is fully compliant for this period."}
                    </td>
                  </tr>
                ) : (
                  rows.map((r, i) => <Row key={r.user_id} row={r} last={i === rows.length - 1} />)
                )}
              </tbody>
            </table>
            </div>
          </section>
          <div className="flex flex-col gap-2 text-xs text-slate-500">
            <p>
              Overall Submitted = weeks with every owed report filed. Ontime Submission = reports filed by the due date
              out of all reports owed. Cells show submitted / expected. Fully compliant people are hidden.
            </p>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <span className="font-semibold text-slate-600">Cell colours:</span>
              <Swatch className="bg-[#FFCCFF]" label="Pink — a report is still pending (not submitted)" />
              <Swatch className="bg-amber-200" label="Amber — all submitted, but some late (pink wins if both)" />
            </div>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <span className="font-semibold text-slate-600">Percentage colours:</span>
              <span className="font-semibold text-emerald-600">90% and above — Good</span>
              <span className="font-semibold text-amber-600">70% to 89% — Needs attention</span>
              <span className="font-semibold text-red-600">Below 70% — Poor</span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// Outline around the weekly columns + Overall Submitted, so they read as one block.
const BOX_LEFT = "border-l-2 border-l-[#1a6fc4]";
const BOX_RIGHT = "border-r-2 border-r-[#1a6fc4]";
const BOX_TOP = "border-t-2 border-t-[#1a6fc4]";
const BOX_BOTTOM = "border-b-2 border-b-[#1a6fc4]";

function Row({ row, last }: { row: PmDmComplianceRow; last: boolean }) {
  const overall = pct(row.weeks_fully_submitted, row.weeks_owed);
  const onTime = pct(row.on_time, row.expected);
  return (
    <tr className="border-b border-[#E4E9EE] bg-white last:border-b-0 even:bg-[#F8FAFB] hover:bg-[#EDF3F7]">
      <td className={cn(td, "px-4 font-semibold text-slate-900")}>{row.name}</td>
      <td className={cn(td, "text-center", tone(onTime))} title={`${row.on_time} / ${row.expected} reports`}>
        {fmtPct(onTime)}
      </td>
      {row.weeks.map((c, i) => (
        <td
          key={i}
          className={cn(td, "text-center tabular-nums", cellShade(c), i === 0 && BOX_LEFT, last && BOX_BOTTOM)}
        >
          {c.expected === 0 ? "—" : `${c.submitted} / ${c.expected}`}
        </td>
      ))}
      <td
        className={cn(td, "border-l border-l-[#8EBBE0] text-center font-bold", tone(overall), BOX_RIGHT, last && BOX_BOTTOM)}
        title={`${row.weeks_fully_submitted} / ${row.weeks_owed} weeks`}
      >
        {fmtPct(overall)}
      </td>
    </tr>
  );
}

// Pink: something is pending (also when late ones exist). Amber: all filed, some late.
function cellState(c: PmDmComplianceCell): "pending" | "late" | "ok" {
  if (c.expected === 0) return "ok";
  if (c.submitted < c.expected) return "pending";
  return c.on_time < c.submitted ? "late" : "ok";
}

function cellShade(c: PmDmComplianceCell): string {
  const state = cellState(c);
  return state === "pending" ? "bg-[#FFCCFF]" : state === "late" ? "bg-amber-200" : "";
}

function tone(value: number | null): string {
  if (value === null) return "text-slate-400";
  return value >= 90 ? "text-emerald-600" : value >= 70 ? "text-amber-600" : "text-red-600";
}

function Swatch({ className, label }: { className: string; label: string }) {
  return (
    <span className="flex items-center gap-2">
      <span className={cn("inline-block h-4 w-6 rounded border border-slate-300", className)} />
      {label}
    </span>
  );
}
