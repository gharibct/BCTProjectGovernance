"use client";

import * as React from "react";
import { Activity, CheckCircle2, Clock, MinusCircle, Percent, RefreshCw, TriangleAlert, XCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { SectionCard } from "@/components/forms/form-primitives";
import { PaginationBar } from "@/components/forms/pagination-bar";
import { ProjectHealthExportButton } from "@/components/dashboard/project-health-export-button";
import { RegisterTable, type RegisterColumn } from "@/components/forms/register-table";
import { api } from "@/lib/api/client";
import {
  integrationRunsPath,
  useIntegrationRunSummary,
  useIntegrationRuns,
  useIntegrations,
  type IntegrationRun,
  type IntegrationRunStatus,
} from "@/lib/api/integration-runs";
import { cn } from "@/lib/utils";
import { IntegrationRunDrawer } from "./integration-run-drawer";
import {
  formatDateTime,
  formatDuration,
  RUN_STATUS,
  RunStatusBadge,
  timeAgo,
  triggerLabel,
} from "./integration-run-status";

const PAGE_SIZE = 15;

const PERIODS = [
  { days: 1, label: "Last 24 hours" },
  { days: 7, label: "Last 7 days" },
  { days: 30, label: "Last 30 days" },
  { days: 90, label: "Last 90 days" },
  { days: 365, label: "Last 12 months" },
  { days: 3650, label: "All time" },
];

type StatusFilter = "" | IntegrationRunStatus;

function KpiTile({
  label,
  icon: Icon,
  value,
  hint,
  accent,
  active,
  onClick,
}: {
  label: string;
  icon: typeof Activity;
  value: React.ReactNode;
  hint: React.ReactNode;
  accent?: string;
  active?: boolean;
  onClick?: () => void;
}) {
  const body = (
    <>
      <div className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-slate-500 uppercase">
        <Icon className="size-3.5" aria-hidden />
        {label}
      </div>
      <div className="mt-1 text-3xl font-bold text-slate-900 tabular-nums">{value}</div>
      <div className="mt-1 text-sm text-slate-500">{hint}</div>
    </>
  );
  const className = cn(
    "rounded-xl border border-slate-200 bg-white px-5 py-4 text-left shadow-sm",
    accent && cn("border-l-4", accent),
  );
  if (!onClick) return <div className={className}>{body}</div>;
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(className, "transition-all hover:shadow-md", active && "ring-2 ring-[#1a6fc4] ring-offset-1")}
    >
      {body}
    </button>
  );
}

// Admin: is every integration running, and if not, why. One screen — alerts,
// KPI tiles (which also filter the grid by status), and the run log; clicking a
// run opens its full error / details in a drawer.
export function IntegrationMonitor() {
  const [code, setCode] = React.useState("");
  const [days, setDays] = React.useState(30);
  const [status, setStatus] = React.useState<StatusFilter>("");
  const [skip, setSkip] = React.useState(0);
  const [openRunId, setOpenRunId] = React.useState<string | null>(null);

  const integrations = useIntegrations();
  const summary = useIntegrationRunSummary(code || undefined, days);
  const query = { integrationCode: code || undefined, status: status || undefined, days, skip, limit: PAGE_SIZE };
  const runs = useIntegrationRuns(query);

  const s = summary.data;
  const items = runs.data?.items ?? [];
  const total = runs.data?.total ?? 0;
  const inScope = (integrations.data ?? []).filter((i) => !code || i.code === code);
  const overdue = inScope.filter((i) => i.overdue);
  const lastFailed = inScope.filter((i) => i.last_status === "FAILED");
  const refreshing = integrations.isFetching || summary.isFetching || runs.isFetching;

  const refresh = () => {
    void integrations.refetch();
    void summary.refetch();
    void runs.refetch();
  };
  const pickStatus = (next: StatusFilter) => {
    setStatus((current) => (current === next ? "" : next));
    setSkip(0);
  };

  const columns: RegisterColumn<IntegrationRun>[] = [
    {
      key: "started_at",
      label: "Started",
      render: (r) => <span className="whitespace-nowrap">{formatDateTime(r.started_at)}</span>,
      excelValue: (r) => formatDateTime(r.started_at),
    },
    { key: "integration_name", label: "Integration" },
    {
      key: "status",
      label: "Status",
      render: (r) => <RunStatusBadge status={r.status} />,
      excelValue: (r) => RUN_STATUS[r.status].label,
    },
    {
      key: "trigger_type",
      label: "Trigger",
      render: (r) => triggerLabel(r.trigger_type),
      excelValue: (r) => triggerLabel(r.trigger_type),
    },
    {
      key: "duration",
      label: "Duration",
      render: (r) => formatDuration(r.started_at, r.finished_at),
      excelValue: (r) => formatDuration(r.started_at, r.finished_at),
    },
    {
      key: "records",
      label: "Read / Loaded / Skipped",
      render: (r) => (
        <span className="tabular-nums">
          {r.records_read ?? "—"} / {r.records_loaded ?? "—"} / {r.records_skipped ?? "—"}
        </span>
      ),
      excelValue: (r) => `${r.records_read ?? ""} / ${r.records_loaded ?? ""} / ${r.records_skipped ?? ""}`,
    },
    {
      key: "message",
      label: "Outcome",
      render: (r) => (
        <div className="max-w-[460px]">
          <div className="text-slate-700">{r.message || "—"}</div>
          {r.error_message ? (
            <div className="mt-0.5 line-clamp-2 text-xs font-medium text-red-700" title={r.error_message}>
              {r.error_message}
            </div>
          ) : null}
        </div>
      ),
      excelValue: (r) => [r.message, r.error_message].filter(Boolean).join(" — "),
    },
    { key: "source", label: "Source", render: (r) => r.source || "—", excelValue: (r) => r.source ?? "" },
  ];

  const fetchAll = async (): Promise<IntegrationRun[]> => {
    const all: IntegrationRun[] = [];
    const size = 200;
    for (let at = 0; ; at += size) {
      const page = await api.get<{ items: IntegrationRun[]; total: number }>(
        integrationRunsPath({ ...query, skip: at, limit: size }),
      );
      all.push(...page.items);
      if (all.length >= page.total || page.items.length === 0) return all;
    }
  };

  const last = s?.last_run ?? null;

  return (
    <div className="mx-auto flex max-w-[1400px] flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-4xl font-bold tracking-tight text-slate-900">Integration Monitor</h1>
          <p className="mt-1 text-sm text-slate-500">
            Every run of each data integration — whether it succeeded, and the error when it didn&apos;t. Refreshes
            every minute.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-60">
            <NativeSelect
              aria-label="Integration Name"
              className="h-9 text-sm"
              value={code}
              onChange={(e) => {
                setCode(e.target.value);
                setSkip(0);
              }}
            >
              <option value="">Integration Name [All]</option>
              {(integrations.data ?? []).map((i) => (
                <option key={i.code} value={i.code}>
                  {i.name}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="w-44">
            <NativeSelect
              aria-label="Period"
              className="h-9 text-sm"
              value={String(days)}
              onChange={(e) => {
                setDays(Number(e.target.value));
                setSkip(0);
              }}
            >
              {PERIODS.map((p) => (
                <option key={p.days} value={p.days}>
                  {p.label}
                </option>
              ))}
            </NativeSelect>
          </div>
          <Button variant="outline" className="h-9 gap-2 px-4 text-sm font-semibold" onClick={refresh} disabled={refreshing}>
            <RefreshCw className={cn("size-4", refreshing && "animate-spin")} aria-hidden />
            Refresh
          </Button>
        </div>
      </header>

      {/* Alerts: stay visible regardless of the period picked. */}
      {overdue.length > 0 || lastFailed.length > 0 ? (
        <div className="flex flex-col gap-2" role="status">
          {overdue.map((i) => (
            <div
              key={`overdue-${i.code}`}
              className="flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900"
            >
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <div>
                <span className="font-semibold">{i.name} is overdue:</span>{" "}
                {i.last_run_at
                  ? `no run logged since ${formatDateTime(i.last_run_at)} (${timeAgo(i.last_run_at)}).`
                  : "no run has ever been logged."}{" "}
                Expected at least every {i.overdue_after_hours} hours — check the scheduled job on the server.
              </div>
            </div>
          ))}
          {lastFailed.map((i) => (
            <div
              key={`failed-${i.code}`}
              className="flex items-start gap-3 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900"
            >
              <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <div>
                <span className="font-semibold">The latest run of {i.name} failed</span> ({formatDateTime(i.last_run_at)}).
                {i.last_success_at ? ` Last success: ${formatDateTime(i.last_success_at)}.` : " It has never succeeded."}{" "}
                {code === i.code || !code ? (
                  <button
                    type="button"
                    className="font-semibold underline underline-offset-2"
                    onClick={() => {
                      setCode(i.code);
                      setStatus("FAILED");
                      setSkip(0);
                    }}
                  >
                    Show failed runs
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <KpiTile
          label="Last Run"
          icon={Clock}
          accent={
            last?.status === "FAILED" ? "border-l-red-600" : last?.status === "SUCCESS" ? "border-l-emerald-600" : undefined
          }
          value={last ? <RunStatusBadge status={last.status} className="px-3 py-1 text-sm" /> : "—"}
          hint={last ? `${timeAgo(last.started_at)} · ${triggerLabel(last.trigger_type)}` : "No runs in this period"}
          onClick={last ? () => setOpenRunId(last.id) : undefined}
        />
        <KpiTile
          label="Total Runs"
          icon={Activity}
          value={s?.total ?? "—"}
          hint="All statuses"
          active={status === ""}
          onClick={() => pickStatus("")}
        />
        <KpiTile
          label="Successful"
          icon={CheckCircle2}
          accent="border-l-emerald-600"
          value={s?.success ?? "—"}
          hint={`Last: ${s?.last_success_at ? timeAgo(s.last_success_at) : "none"}`}
          active={status === "SUCCESS"}
          onClick={() => pickStatus("SUCCESS")}
        />
        <KpiTile
          label="Failed"
          icon={XCircle}
          accent={s && s.failed > 0 ? "border-l-red-600" : undefined}
          value={s?.failed ?? "—"}
          hint={`Last: ${s?.last_failure_at ? timeAgo(s.last_failure_at) : "none"}`}
          active={status === "FAILED"}
          onClick={() => pickStatus("FAILED")}
        />
        <KpiTile
          label="Skipped"
          icon={MinusCircle}
          value={s?.skipped ?? "—"}
          hint="Ran, nothing new to load"
          active={status === "SKIPPED"}
          onClick={() => pickStatus("SKIPPED")}
        />
        <KpiTile
          label="Success Rate"
          icon={Percent}
          value={s?.success_rate != null ? `${s.success_rate}%` : "—"}
          hint="Successful ÷ (successful + failed)"
        />
      </div>

      <SectionCard
        icon={Activity}
        title={status ? `Runs — ${RUN_STATUS[status].label}` : "Runs"}
        aside={
          <div className="flex items-center gap-3">
            {status ? (
              <button
                type="button"
                onClick={() => pickStatus("")}
                className="text-sm font-semibold text-[#1a6fc4] hover:underline"
              >
                Show all statuses
              </button>
            ) : null}
            <ProjectHealthExportButton filename="integration-runs.xlsx" columns={columns} fetchAll={fetchAll} />
          </div>
        }
      >
        <RegisterTable
          items={items}
          columns={columns}
          onRowClick={(r) => setOpenRunId(r.id)}
          emptyLabel={
            runs.isLoading
              ? "Loading…"
              : runs.isError
                ? "Couldn't load the runs."
                : "No runs logged for these filters. Scheduled integrations log every run, so an empty list for a scheduled one means it isn't running."
          }
        />
        <PaginationBar skip={skip} limit={PAGE_SIZE} total={total} onPageChange={setSkip} />
        <p className="mt-3 text-xs text-slate-400">Click a run to see its full error and details.</p>
      </SectionCard>

      <IntegrationRunDrawer runId={openRunId} onClose={() => setOpenRunId(null)} />
    </div>
  );
}
