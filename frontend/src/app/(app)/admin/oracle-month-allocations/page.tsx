import type { Metadata } from "next";

import { OracleMonthAllocationScreen } from "@/components/admin/oracle-data-screens";

export const metadata: Metadata = {
  title: "Month Allocation | Governance One",
};

// Admin -> Integrations -> Month Allocation (read only). Shell (<main>, banner) comes from admin/layout.tsx.
export default function Page() {
  return <OracleMonthAllocationScreen />;
}
