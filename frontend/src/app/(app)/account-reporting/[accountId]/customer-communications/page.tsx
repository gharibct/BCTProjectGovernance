import type { Metadata } from "next";
import { Suspense } from "react";

import { CustomerCommunicationsView } from "@/components/customer-communications/customer-communications-view";

export const metadata: Metadata = {
  title: "Update Account QBR | Governance One",
};

export default function AccountCustomerCommunicationsPage() {
  // useSearchParams (mode / from) needs a Suspense boundary.
  return (
    <Suspense fallback={null}>
      <CustomerCommunicationsView />
    </Suspense>
  );
}
