"use client";

import { useProjectHealthFilters } from "@/stores/project-health-filters";
import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { actionLevelsForRole } from "@/lib/api/action-permissions";
import { useEffectiveRole } from "@/stores/session";
import { ActionTrackingDrawer, type ActionTrackingDrawerState } from "./action-tracking-drawer";

import { PaginationBar } from "@/components/forms/pagination-bar";
import { RegisterTable, type RegisterColumn } from "@/components/forms/register-table";
import { useProjectHealthDashboardSummary } from "@/lib/api/project-health-dashboard";
import {
  fetchAllProjectHealthRows,
  PROJECT_HEALTH_LIST_PATHS,
  useProjectHealthActions,
  type ActionRow,
} from "@/lib/api/project-health-lists";
import { ProjectHealthExportButton } from "@/components/dashboard/project-health-export-button";
import { ProjectHealthFilterBar } from "@/components/dashboard/project-health-filter-bar";
import { ErrorBlock, formatDate, StatTile } from "@/components/dashboard/project-health-kpi";

const PAGE_SIZE = 10;

type Row = ActionRow & { id: string };

// Action Tracking Dashboard (/actions): governance actions across Geo,
// Account and Project levels, with the shared dashboard filters, status tiles
// and a searchable/exportable list. Standalone screen — more sections will be
// added here.
export function ActionTrackingDashboard() {
  const [filters, setFilters] = useProjectHealthFilters();
  const [search, setSearch] = React.useState("");
  const [skip, setSkip] = React.useState(0);
  const [drawer, setDrawer] = React.useState<ActionTrackingDrawerState>(null);
  const queryClient = useQueryClient();
  const effectiveRole = useEffectiveRole();
  // Every level this role can browse. Raising an action is open to any user at
  // any level server-side (actions.py create_action), so e.g. Geo Head / CXO
  // can raise Project actions here even though editing them stays with the
  // project's PM / Delivery Manager (or the assignee).
  const createLevels = actionLevelsForRole(effectiveRole);

  // The drawer's mutations only refresh the per-entity action caches — refresh
  // this dashboard's list and tiles when it closes.
  const closeDrawer = () => {
    setDrawer(null);
    queryClient.invalidateQueries({
      queryKey: ["dashboard-project-health-actions"],
    });
    queryClient.invalidateQueries({ queryKey: ["dashboard-project-health"] });
  };
  const isFiltered = Boolean(filters.geoId || filters.regionId || filters.accountId || filters.projectTypeId);

  const { data: summary } = useProjectHealthDashboardSummary(filters);
  const { data, isLoading, isError, error, refetch } = useProjectHealthActions({
    ...filters,
    search: search || undefined,
    skip,
    limit: PAGE_SIZE,
  });

  const columns: RegisterColumn<Row>[] = [
    { key: "level", label: "Level" },
    { key: "scope_label", label: "Geo/Account/Project" },
    {
      key: "title",
      label: "Action",
      render: (row) => <span className="font-semibold text-slate-900">{row.title}</span>,
    },
    { key: "assigned_to_name", label: "Assigned To" },
    {
      key: "due_date",
      label: "Due Date",
      render: (row) => formatDate(row.due_date),
    },
    { key: "age_days", label: "Age", render: (row) => `${row.age_days} Days` },
    { key: "status", label: "Status", badge: true },
  ];

  const rows: Row[] = (data?.items ?? []).map((row) => ({
    ...row,
    id: row.action_id,
  }));

  return (
    <div className="mx-auto flex max-w-[1400px] flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">Action Tracking Dashboard</h1>
        <p className="text-slate-500">Governance actions tracked across Geo, Account, and Project levels.</p>
      </header>

      <ProjectHealthFilterBar
        filters={filters}
        onChange={(next) => {
          setFilters(next);
          setSkip(0);
        }}
        showPeriod={false}
      />

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <StatTile label="Open" value={summary?.actions.open_count ?? "—"} />
        <StatTile label="In Progress" value={summary?.actions.in_progress_count ?? "—"} />
        <StatTile label="Overdue" value={summary?.actions.overdue_count ?? "—"} accentClassName="border-t-red-500" />
      </div>
      {isFiltered ? (
        <p className="-mt-3 text-[11px] text-slate-400">Geo/Account-level actions are excluded while a filter is active.</p>
      ) : null}

      {isError ? (
        <ErrorBlock title="Couldn't load actions." error={error} onRetry={() => refetch()} />
      ) : (
        <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setSkip(0);
              }}
              placeholder="Search actions…"
              className="w-full max-w-sm rounded-md border border-slate-200 px-3 py-2 text-sm focus:border-[#1a6fc4] focus:outline-none"
            />
            <div className="flex items-center gap-2">
              {createLevels.length > 0 ? (
                <Button onClick={() => setDrawer({ mode: "create" })}>
                  <Plus className="size-4" />
                  New Action
                </Button>
              ) : null}
              <ProjectHealthExportButton
                filename="action-tracking"
                columns={columns}
                fetchAll={() =>
                  fetchAllProjectHealthRows<Row>(PROJECT_HEALTH_LIST_PATHS.actions, {
                    ...filters,
                    search: search || undefined,
                  })
                }
              />
            </div>
          </div>

          <RegisterTable
            items={rows}
            columns={columns}
            emptyLabel={isLoading ? "Loading…" : "No actions found."}
            onRowClick={(row) =>
              setDrawer({
                mode: "detail",
                level: row.level,
                entityId: row.level_value,
                actionId: row.action_id,
                scopeLabel: row.scope_label,
              })
            }
          />

          <PaginationBar skip={skip} limit={PAGE_SIZE} total={data?.total ?? 0} onPageChange={setSkip} />
        </div>
      )}

      <ActionTrackingDrawer state={drawer} createLevels={createLevels} onClose={closeDrawer} />
    </div>
  );
}
