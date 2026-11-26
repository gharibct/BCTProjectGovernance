import type { Metadata } from "next";

import { IntegrationMonitor } from "@/components/admin/integration-monitor";

export const metadata: Metadata = {
  title: "Integration Monitor | Governance One",
};

// Admin -> Integration Monitor. Shell (<main>, banner) comes from admin/layout.tsx.
export default function IntegrationMonitorPage() {
  return <IntegrationMonitor />;
}
