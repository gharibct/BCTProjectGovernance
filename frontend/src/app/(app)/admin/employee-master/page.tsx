import type { Metadata } from "next";

import { EmployeeMaster } from "@/components/admin/employee-master";

export const metadata: Metadata = {
  title: "Employee Master | Governance One",
};

// Admin -> Employee Master. Shell (<main>, banner) comes from admin/layout.tsx.
export default function EmployeeMasterPage() {
  return <EmployeeMaster />;
}
