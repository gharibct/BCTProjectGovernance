"use client";

import { GovernanceMatrix } from "@/components/dashboard/governance-matrix";
import { bubbleClass, formatFte, fteBubbleClass } from "@/components/dashboard/high-risks";
import { useHighRisks, type HighRiskAccountRow } from "@/lib/api/high-risks";

// Dashboards whose "View report" opens an account report with this strip.
const RISK_DASHBOARDS = ["/high-risks", "/executive-risk", "/delivery-health"];

export function cameFromRiskDashboard(back: string | null | undefined): boolean {
  return !!back && RISK_DASHBOARDS.some((prefix) => back.startsWith(prefix));
}

// The account's row from the High Risk / Executive Risk / Account Health grid
// (Account Name, Geo, Region, DM, FTE, Account RAG, Delivery RAG, the category
// RAGs, DE RAG) in the same format, shown on the report the row opened. Read
// from /dashboard/delivery-health (it includes Green accounts and is open to
// every role those dashboards are), filtered to this account and period.
export function AccountRiskStrip({ accountId, periodId }: { accountId: string; periodId: string }) {
  const { data, isLoading, isError } = useHighRisks({ periodId, accountId }, "delivery-health");
  const rows = data?.items.filter((r) => r.entity_id === accountId);

  return (
    <GovernanceMatrix<HighRiskAccountRow>
      entityColumnLabel="Account"
      rows={rows}
      entityHref={() => "#"}
      renderEntity={(row) => (
        <div className="flex flex-col gap-1.5">
          <span>{row.entity_label}</span>
          <div className="flex flex-wrap items-center gap-1.5">
            {row.geo_name ? <span className={bubbleClass}>{row.geo_name}</span> : null}
            {row.region_name ? <span className={bubbleClass}>{row.region_name}</span> : null}
            <span className="text-xs font-normal text-slate-500">DM: {row.delivery_manager_name ?? "—"}</span>
            {row.total_fte != null ? (
              <span className={fteBubbleClass} title="Total FTE = Onsite FTE + Offshore FTE">
                Total FTE: {formatFte(row.total_fte)}
              </span>
            ) : null}
          </div>
        </div>
      )}
      overallLabel="Delivery RAG"
      circleCategories
      riskColumns
      soft
      emptyLabel={isLoading ? "Loading…" : isError ? "Couldn't load the account's health." : "No health data for this period."}
    />
  );
}
