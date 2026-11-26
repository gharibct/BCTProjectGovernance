"use client";

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useIntegrationRun } from "@/lib/api/integration-runs";
import { formatDateTime, formatDuration, RunStatusBadge, triggerLabel } from "./integration-run-status";

// "employees_new" -> "Employees new"
function humanize(key: string): string {
  const text = key.replace(/_/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function DetailValue({ value }: { value: unknown }) {
  if (value === null || value === undefined || value === "") return <span className="text-slate-400">—</span>;
  if (Array.isArray(value)) {
    return (
      <ul className="list-disc space-y-0.5 pl-5">
        {value.map((item, i) => (
          <li key={i} className="break-words">
            {typeof item === "object" ? JSON.stringify(item) : String(item)}
          </li>
        ))}
      </ul>
    );
  }
  if (typeof value === "object") {
    return (
      <dl className="space-y-0.5">
        {Object.entries(value as Record<string, unknown>).map(([k, v]) => (
          <div key={k} className="flex gap-2">
            <dt className="text-slate-500">{k}:</dt>
            <dd className="break-words">{typeof v === "object" ? JSON.stringify(v) : String(v)}</dd>
          </div>
        ))}
      </dl>
    );
  }
  return <span className="break-words">{String(value)}</span>;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs font-bold tracking-wide text-slate-500 uppercase">{label}</div>
      <div className="mt-0.5 text-sm text-slate-900">{children}</div>
    </div>
  );
}

// Right drawer with everything logged for one run: the error and its full
// details (traceback) first when it failed, then the integration's own details
// (rendered generically — each integration decides what it logs).
export function IntegrationRunDrawer({ runId, onClose }: { runId: string | null; onClose: () => void }) {
  const { data: run, isLoading, isError } = useIntegrationRun(runId);

  return (
    <Sheet open={runId !== null} onOpenChange={(next) => (next ? null : onClose())}>
      <SheetContent className="gap-0 p-0">
        <SheetHeader>
          <SheetTitle>Run Details</SheetTitle>
          <SheetDescription>{run ? `${run.integration_name} · ${formatDateTime(run.started_at)}` : " "}</SheetDescription>
        </SheetHeader>
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {isLoading ? <p className="text-sm text-slate-400">Loading…</p> : null}
          {isError ? <p className="text-sm text-red-700">Couldn&apos;t load this run.</p> : null}
          {run ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <RunStatusBadge status={run.status} />
                <span className="text-sm text-slate-600">{run.message}</span>
              </div>

              {run.status === "FAILED" ? (
                <div className="rounded-lg border border-red-200 bg-red-50 p-4">
                  <div className="text-xs font-bold tracking-wide text-red-800 uppercase">Error</div>
                  <p className="mt-1 text-sm break-words text-red-900">{run.error_message || "No error message was logged."}</p>
                  {run.error_details ? (
                    <pre className="mt-3 max-h-72 overflow-auto rounded border border-red-200 bg-white p-3 text-xs whitespace-pre-wrap text-slate-800">
                      {run.error_details}
                    </pre>
                  ) : null}
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-4">
                <Row label="Integration">{run.integration_name}</Row>
                <Row label="Trigger">{triggerLabel(run.trigger_type)}</Row>
                <Row label="Started">{formatDateTime(run.started_at)}</Row>
                <Row label="Duration">{formatDuration(run.started_at, run.finished_at)}</Row>
                <Row label="Source">{run.source || "—"}</Row>
                <Row label="Server">{run.host || "—"}</Row>
                <Row label="Records Read">{run.records_read ?? "—"}</Row>
                <Row label="Loaded / Skipped">
                  {run.records_loaded ?? "—"} / {run.records_skipped ?? "—"}
                </Row>
              </div>

              {run.details && Object.keys(run.details).length > 0 ? (
                <div className="border-t border-slate-200 pt-4">
                  <div className="mb-3 text-sm font-bold text-slate-900">Integration Details</div>
                  <div className="space-y-3">
                    {Object.entries(run.details).map(([key, value]) => (
                      <Row key={key} label={humanize(key)}>
                        <DetailValue value={value} />
                      </Row>
                    ))}
                  </div>
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
