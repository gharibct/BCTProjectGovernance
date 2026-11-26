import type { Metadata } from "next";

import { OracleProjectAllocationScreen } from "@/components/admin/oracle-data-screens";

export const metadata: Metadata = {
  title: "Project Allocation | Governance One",
};

// Admin -> Integrations -> Project Allocation (read only). Shell (<main>, banner) comes from admin/layout.tsx.
export default function Page() {
  return <OracleProjectAllocationScreen />;
}
