"use client";

import * as React from "react";
import { Search } from "lucide-react";

import { ButtonSpinner } from "@/components/forms/form-primitives";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/utils";
import {
  useCreatePmUser,
  usePmEmployeeSearch,
  type PmEmployeeOption,
} from "@/lib/api/pm-onboarding";

export type SelectedPm = { id: string; full_name: string };

// Create Project -> "+ New Project Manager". Search the Oracle employee master;
// an employee who is not yet a user is created as a Project Manager, one who is
// already a PM / Delivery Manager / Geo Head is just selected, and any other
// existing user is blocked (Admin must change their role). `onSelected` hands
// the user back to the PM combo.
export function NewPmDialog({
  open,
  onOpenChange,
  onSelected,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelected: (user: SelectedPm) => void;
}) {
  // The body mounts only while open, so every open starts blank.
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? <NewPmBody onOpenChange={onOpenChange} onSelected={onSelected} /> : null}
    </Dialog>
  );
}

function blockReason(row: PmEmployeeOption): string | null {
  switch (row.status) {
    case "no_email":
      return "No email in Oracle. A user cannot be created.";
    case "existing_blocked":
      return `Already a user as ${row.role_label ?? "another role"}. Ask Admin to change the role.`;
    case "existing_eligible":
      return row.user_is_active ? null : "Inactive user. Contact Admin.";
    default:
      return null;
  }
}

function StatusBadge({ row }: { row: PmEmployeeOption }) {
  const [label, tone] =
    row.status === "available"
      ? ["New", "bg-emerald-50 text-emerald-700 ring-emerald-200"]
      : row.status === "existing_eligible" && row.user_is_active
        ? [`Existing ${row.role_label ?? "user"}`, "bg-sky-50 text-sky-700 ring-sky-200"]
        : ["Not eligible", "bg-slate-100 text-slate-600 ring-slate-200"];
  return (
    <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ring-1", tone)}>
      {label}
    </span>
  );
}

function NewPmBody({
  onOpenChange,
  onSelected,
}: {
  onOpenChange: (open: boolean) => void;
  onSelected: (user: SelectedPm) => void;
}) {
  const [search, setSearch] = React.useState("");
  const debounced = useDebouncedValue(search, 300);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const term = debounced.trim();
  const results = usePmEmployeeSearch(term, term.length >= 2);
  const createPm = useCreatePmUser();

  const rows = term.length >= 2 ? (results.data ?? []) : [];
  const selected = rows.find((row) => row.id === selectedId) ?? null;
  const selectable = selected !== null && blockReason(selected) === null;
  const isExisting = selected?.status === "existing_eligible";

  const confirm = async () => {
    if (!selected || !selectable) return;
    setError(null);
    if (isExisting && selected.user_id) {
      onSelected({ id: selected.user_id, full_name: selected.name ?? selected.email ?? "" });
      onOpenChange(false);
      return;
    }
    try {
      const user = await createPm.mutateAsync(selected.id);
      onSelected({ id: user.id, full_name: user.full_name });
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create the Project Manager.");
    }
  };

  return (
    <DialogContent className="max-w-2xl">
      <DialogHeader>
        <DialogTitle>New Project Manager</DialogTitle>
        <DialogDescription>
          Search the Oracle employee master. An employee who is not yet a Governance One user is
          created with the Project Manager role.
        </DialogDescription>
      </DialogHeader>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
        <Input
          autoFocus
          className="h-11 pl-9"
          placeholder="Name, employee number or email (min. 2 characters)…"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setSelectedId(null);
            setError(null);
          }}
        />
      </div>

      <div className="max-h-80 min-h-32 overflow-y-auto rounded-md border border-slate-200">
        {term.length < 2 ? (
          <p className="p-4 text-sm text-slate-500">Type at least 2 characters to search.</p>
        ) : results.isFetching && rows.length === 0 ? (
          <p className="p-4 text-sm text-slate-500">Searching…</p>
        ) : results.isError ? (
          <p className="p-4 text-sm text-red-600">
            {results.error instanceof Error ? results.error.message : "Search failed."}
          </p>
        ) : rows.length === 0 ? (
          <p className="p-4 text-sm text-slate-500">No current employees match “{term}”.</p>
        ) : (
          <ul role="listbox" aria-label="Employees" className="divide-y divide-slate-100">
            {rows.map((row) => {
              const reason = blockReason(row);
              const active = row.id === selectedId;
              return (
                <li key={row.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    aria-disabled={reason !== null}
                    disabled={reason !== null}
                    onClick={() => {
                      setSelectedId(row.id);
                      setError(null);
                    }}
                    className={cn(
                      "flex w-full items-start gap-3 px-4 py-2.5 text-left text-sm",
                      reason !== null
                        ? "cursor-not-allowed bg-slate-50/60 text-slate-400"
                        : "hover:bg-slate-50",
                      active && "bg-emerald-50 hover:bg-emerald-50"
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-slate-900">
                        {row.name ?? "(no name)"}{" "}
                        <span className="font-normal text-slate-500">· {row.employee_number}</span>
                      </div>
                      <div className="truncate text-xs text-slate-500">
                        {[row.designation, row.department, row.location, row.email]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                      {reason ? <div className="mt-0.5 text-xs text-amber-700">{reason}</div> : null}
                    </div>
                    <StatusBadge row={row} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {error ? <p className="text-sm text-red-600">{error}</p> : null}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button type="button" disabled={!selectable || createPm.isPending} onClick={confirm}>
          {createPm.isPending ? <ButtonSpinner /> : null}
          {isExisting ? "Use this user" : "Create Project Manager"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
