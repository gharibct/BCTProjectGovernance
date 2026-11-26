import type { Metadata } from "next";

import { ActionTrackingDashboard } from "@/components/actions/action-tracking-dashboard";

export const metadata: Metadata = {
  title: "Action Tracking Dashboard | Governance One",
};

export default function ActionsPage() {
  return <ActionTrackingDashboard />;
}
