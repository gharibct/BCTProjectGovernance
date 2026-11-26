import type { Metadata } from "next";

import { OracleProjectMasterScreen } from "@/components/admin/oracle-data-screens";

export const metadata: Metadata = {
  title: "Project Master | Governance One",
};

// Admin -> Integrations -> Project Master (read only). Shell (<main>, banner) comes from admin/layout.tsx.
export default function Page() {
  return <OracleProjectMasterScreen />;
}
