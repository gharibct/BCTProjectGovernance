import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "./client";

// Create Project -> "+ New Project Manager": search the Oracle employee master
// and create a missing PM as an app user (backend /pm-onboarding).

// no_email          -> Oracle has no email; no user can be created
// available         -> not a user yet; can be created as Project Manager
// existing_eligible -> already a user with a PM-candidate role; select directly
// existing_blocked  -> already a user with another role; Admin must change it
export type PmEmployeeStatus = "no_email" | "available" | "existing_eligible" | "existing_blocked";

export type PmEmployeeOption = {
  id: string;
  employee_number: string;
  name: string | null;
  email: string | null;
  designation: string | null;
  department: string | null;
  location: string | null;
  status: PmEmployeeStatus;
  user_id: string | null;
  user_is_active: boolean | null;
  role_label: string | null;
};

export type PmUserCreated = { id: string; full_name: string; email: string };

export function usePmEmployeeSearch(search: string, enabled: boolean) {
  const term = search.trim();
  return useQuery({
    queryKey: ["pm-onboarding", "employees", term],
    queryFn: () => {
      const params = new URLSearchParams({ limit: "20" });
      if (term) params.set("search", term);
      return api.get<PmEmployeeOption[]>(`/pm-onboarding/employees?${params.toString()}`);
    },
    enabled,
    staleTime: 0,
    gcTime: 0,
  });
}

export function useCreatePmUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (oracleEmployeeId: string) =>
      api.post<PmUserCreated>("/pm-onboarding/users", { oracle_employee_id: oracleEmployeeId }),
    onSuccess: () => {
      // The PM combo (EmployeePicker) caches under ["users", ...].
      void queryClient.invalidateQueries({ queryKey: ["users"] });
      void queryClient.invalidateQueries({ queryKey: ["pm-onboarding"] });
    },
  });
}
