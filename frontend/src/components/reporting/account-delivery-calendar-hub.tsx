"use client";

import { useParams, useSearchParams } from "next/navigation";

import { QueryErrorState } from "@/components/shared/query-error-state";
import { DeliveryCalendarView } from "@/components/reporting/delivery-calendar-view";
import { selectAccountHref } from "@/lib/account-context-targets";
import { VIA_CALENDAR, dashboardBackCrumbs, withBack } from "@/lib/report-links";
import { useAccounts } from "@/lib/api/reference-data";
import {
  useRegionalReportingActivityForYear,
  useRegionalStatusReports,
} from "@/lib/api/regional-status";

// Alternative landing page for Update Account Status Report (weekly) — the original
// hub is components/reporting/regional-reporting-hub.tsx. Customer
// Communications (Account) is its own left-menu entry, not part of this page.
export function AccountDeliveryCalendarHub() {
  const { accountId } = useParams<{ accountId: string }>();
  const { data: accounts = [] } = useAccounts();
  const reportsQuery = useRegionalStatusReports("account", accountId ?? null);
  const { data: reports = [] } = reportsQuery;
  // Opened from a dashboard grid (Account Health → Report Library): breadcrumb
  // returns to that grid instead of the account picker.
  const back = useSearchParams().get("back");
  const backCrumbs = dashboardBackCrumbs(back);

  const thisYear = new Date().getFullYear();
  const current = useRegionalReportingActivityForYear("account", accountId ?? null, thisYear);
  const previous = useRegionalReportingActivityForYear("account", accountId ?? null, thisYear - 1);
  const weeklyItems = [...(previous.data?.weekly.items ?? []), ...(current.data?.weekly.items ?? [])];

  const account = accounts.find((a) => a.id === accountId);
  // No reporting can be done before the account's reporting start date.
  const reportingStart = account?.tool_effective_date ?? null;

  if (reportsQuery.isError) {
    return <QueryErrorState error={reportsQuery.error} onRetry={() => reportsQuery.refetch()} />;
  }

  return (
    <DeliveryCalendarView
      title="Update Account Status Report"
      subtitle={account?.name}
      breadcrumb={[
        ...(backCrumbs ?? [{ label: "Update Account Status Report", href: selectAccountHref("account-reporting") }]),
        ...(account?.name ? [{ label: account.name }] : []),
      ]}
      weeklyItems={weeklyItems}
      reports={reports}
      hrefForPeriod={(periodId) => withBack(`/account-reporting/${accountId}/status?period=${periodId}${backCrumbs ? `&via=${VIA_CALENDAR}` : ""}`, backCrumbs ? back : null)}
      scopeStart={reportingStart}
    />
  );
}
