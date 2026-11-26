"use client";

import { useParams, useSearchParams } from "next/navigation";

import { QueryErrorState } from "@/components/shared/query-error-state";
import { DeliveryCalendarView } from "@/components/reporting/delivery-calendar-view";
import { selectProjectHref } from "@/lib/project-context-targets";
import { VIA_CALENDAR, dashboardBackCrumbs, withBack } from "@/lib/report-links";
import { useProject } from "@/lib/api/projects";
import { useReportingActivityForYear, useStatusReports } from "@/lib/api/project-status";

// Alternative landing page for Update Project Status Report (weekly) — the original
// hub is components/project-reporting/reporting-hub.tsx. The report form itself
// (project-status page) is unchanged.
export function DeliveryStatusCalendarHub() {
  const { projectId } = useParams<{ projectId: string }>();
  const projectQuery = useProject(projectId ?? null);
  const { data: project } = projectQuery;
  const { data: reports = [] } = useStatusReports(projectId ?? null);
  // Opened from a dashboard grid (Project Health → Report Library): breadcrumb
  // returns to that grid instead of the project picker.
  const back = useSearchParams().get("back");
  const backCrumbs = dashboardBackCrumbs(back);

  const thisYear = new Date().getFullYear();
  const current = useReportingActivityForYear(projectId ?? null, thisYear);
  const previous = useReportingActivityForYear(projectId ?? null, thisYear - 1);
  const weeklyItems = [...(previous.data?.weekly.items ?? []), ...(current.data?.weekly.items ?? [])];

  if (projectQuery.isError) {
    return <QueryErrorState error={projectQuery.error} onRetry={() => projectQuery.refetch()} />;
  }

  return (
    <DeliveryCalendarView
      title={project?.project_code ? `${project.project_code} - Update Project Status Report` : "Update Project Status Report"}
      subtitle={project?.project_name}
      breadcrumb={[
        ...(backCrumbs ?? [{ label: "Update Project Status Report", href: selectProjectHref("delivery-reporting") }]),
        ...(project?.project_code ? [{ label: project.project_code }] : []),
      ]}
      weeklyItems={weeklyItems}
      reports={reports}
      hrefForPeriod={(periodId) => withBack(`/project-reporting/${projectId}/project-status?period=${periodId}${backCrumbs ? `&via=${VIA_CALENDAR}` : ""}`, backCrumbs ? back : null)}
      scopeStart={project?.tool_effective_date ?? project?.actual_start_date ?? project?.planned_start_date ?? null}
      scopeEnd={project?.actual_end_date ?? project?.planned_end_date ?? null}
      restrictedFrom={current.data?.weekly_restricted_from ?? previous.data?.weekly_restricted_from ?? null}
    />
  );
}
