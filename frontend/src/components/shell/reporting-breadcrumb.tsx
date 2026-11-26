"use client";

import { useParams, useSearchParams } from "next/navigation";

import { PageBreadcrumb } from "@/components/shell/page-breadcrumb";
import { useReportingPeriods } from "@/lib/api/reference-data";
import { useReportingPeriod } from "@/components/shell/reporting-period-badge";
import { VIA_CALENDAR, dashboardBackCrumbs, withBack } from "@/lib/report-links";

// `periodLabel` lets a screen with a real reporting_periods selection (see
// components/shell/project-header.tsx) override the generic sample-data
// period shown by default — every other caller is unaffected.
export function ReportingBreadcrumb({ periodLabel }: { periodLabel?: string } = {}) {
  const { projectId } = useParams<{ projectId: string }>();
  const genericPeriod = useReportingPeriod();
  const period = periodLabel ?? genericPeriod;

  // Weekly periods belong to Update Project Status Report, Monthly to Report Project
  // Performance — link back to the matching hub.
  const searchParams = useSearchParams();
  const periodId = searchParams.get("period");
  const { data: periods = [] } = useReportingPeriods();
  const back = searchParams.get("back");
  const backCrumbs = dashboardBackCrumbs(back);
  const viaCalendar = searchParams.get("via") === VIA_CALENDAR;
  const isPerformance = periods.find((p) => p.id === periodId)?.period_type === "Monthly";

  return (
    <PageBreadcrumb
      items={[
        // Opened from a dashboard grid (?back=, e.g. Project Health): [GovOne Dashboard >]
        // <that grid> > period (View Current Report), plus the calendar step (?back= kept)
        // only when it came via Report Library.
        ...(backCrumbs ?? []),
        ...(!backCrumbs || viaCalendar
          ? [
              {
                label: isPerformance ? "Update Project Performance Report" : "Update Project Status Report",
                href: withBack(`/project-reporting/${projectId}/${isPerformance ? "performance" : "delivery-calendar"}`, backCrumbs ? back : null),
              },
            ]
          : []),
        { label: period },
      ]}
    />
  );
}
