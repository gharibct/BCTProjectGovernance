import type { Metadata } from "next";

import { OracleManMonthFeedScreen } from "@/components/admin/oracle-data-screens";

export const metadata: Metadata = {
  title: "Man-Month Feed | Governance One",
};

// Admin -> Integrations -> Man-Month Feed (read only). Shell (<main>, banner) comes from admin/layout.tsx.
export default function Page() {
  return <OracleManMonthFeedScreen />;
}
