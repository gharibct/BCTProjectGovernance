import type { Metadata } from "next";
import { Suspense } from "react";

import { DeliveryStatusCalendarHub } from "@/components/project-reporting/delivery-status-calendar-hub";

export const metadata: Metadata = {
  title: "Update Project Status Report | Governance One",
};

// Alternative, calendar-style landing page for Update Project Status Report. The
// original hub stays at /project-reporting/{id}/delivery for side-by-side comparison.
export default function ReportDeliveryStatusCalendarPage() {
  return (
    // useSearchParams (?back=) needs a Suspense boundary.
    <Suspense fallback={null}>
      <DeliveryStatusCalendarHub />
    </Suspense>
  );
}
