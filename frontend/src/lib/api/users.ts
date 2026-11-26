import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "./client";
import type { User } from "./reference-data";

export type UserPayload = {
  ldap_username: string;
  full_name: string;
  email: string;
  role_id: string;
  geo_id?: string | null;
  region_id?: string | null;
  is_active?: boolean;
};

export function useCreateUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: UserPayload) => api.post<User>("/users", payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
    },
  });
}

export function useUpdateUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: UserPayload }) =>
      api.put<User>(`/users/${id}`, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
    },
  });
}

export function useDeleteUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/users/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
    },
  });
}

// Current scope, fetched on demand when starting an edit (the user list
// itself doesn't carry account_ids/geo_ids — see useUsers in reference-data.ts).
export function useUserAccounts(userId: string | null) {
  return useQuery({
    queryKey: ["user-accounts", userId],
    queryFn: () => api.get<string[]>(`/users/${userId}/accounts`),
    enabled: !!userId,
  });
}

export function useUserGeos(userId: string | null) {
  return useQuery({
    queryKey: ["user-geos", userId],
    queryFn: () => api.get<string[]>(`/users/${userId}/geos`),
    enabled: !!userId,
  });
}

// Reverse lookup for Project Profile's read-only "Geo Head" field — the user
// currently mapped as Geo Head for the given geo (via the same user_geos
// scope Admin's User Directory manages), or null if none is mapped yet.
export function useGeoHead(geoId: string | null) {
  return useQuery({
    queryKey: ["geo-head", geoId],
    queryFn: () => api.get<User | null>(`/geos/${geoId}/geo-head`),
    enabled: !!geoId,
  });
}

// Reverse lookup of user_accounts (account -> user): the Account Head
// (ACCOUNT_MANAGER assigned to the account), or null if none is mapped yet.
// Used to default an Account-level Action's owner.
export function useAccountHead(accountId: string | null) {
  return useQuery({
    queryKey: ["account-head", accountId],
    queryFn: () => api.get<User | null>(`/accounts/${accountId}/account-head`),
    enabled: !!accountId,
  });
}

// Secondary (proxy) Delivery Managers of an account, for the Delivery Team section.
export function useAccountProxyDeliveryManagers(accountId: string | null) {
  return useQuery({
    queryKey: ["account-proxy-dms", accountId],
    queryFn: () => api.get<User[]>(`/accounts/${accountId}/proxy-delivery-managers`),
    enabled: !!accountId,
  });
}

// Secondary (proxy) Project Managers of a project, for the Delivery Team section.
export function useProjectProxyManagers(projectId: string | null) {
  return useQuery({
    queryKey: ["project-proxy-pms", projectId],
    queryFn: () => api.get<User[]>(`/projects/${projectId}/proxy-project-managers`),
    enabled: !!projectId,
  });
}

// Single-owner Account Head / Geo Head assignment from the Admin creation
// screens. `userId = null` clears the head. Replaces any existing head link
// (see backend PUT /accounts/{id}/account-head).
export function useSetAccountHead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ accountId, userId }: { accountId: string; userId: string | null }) =>
      api.put<User | null>(`/accounts/${accountId}/account-head`, { user_id: userId }),
    onSuccess: (_data, { accountId }) => {
      queryClient.invalidateQueries({ queryKey: ["account-head", accountId] });
      queryClient.invalidateQueries({ queryKey: ["account-head"] });
    },
  });
}

export function useSetGeoHead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ geoId, userId }: { geoId: string; userId: string | null }) =>
      api.put<User | null>(`/geos/${geoId}/geo-head`, { user_id: userId }),
    onSuccess: (_data, { geoId }) => {
      queryClient.invalidateQueries({ queryKey: ["geo-head", geoId] });
      queryClient.invalidateQueries({ queryKey: ["geo-head"] });
    },
  });
}

export function useSetUserAccounts() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, accountIds }: { userId: string; accountIds: string[] }) =>
      api.put<string[]>(`/users/${userId}/accounts`, { account_ids: accountIds }),
    onSuccess: (_data, { userId }) => {
      queryClient.invalidateQueries({ queryKey: ["user-accounts", userId] });
      // Same rationale as useSetUserGeos below — this can reassign the Account
      // Head for any account, so refetch every mounted "Account Head" display.
      queryClient.invalidateQueries({ queryKey: ["account-head"] });
    },
  });
}

export function useSetUserGeos() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, geoIds }: { userId: string; geoIds: string[] }) =>
      api.put<string[]>(`/users/${userId}/geos`, { geo_ids: geoIds }),
    onSuccess: (_data, { userId }) => {
      queryClient.invalidateQueries({ queryKey: ["user-geos", userId] });
      // This mutation can add/remove the Geo Head for any geo (not just this
      // user's own list), so refetch every mounted "Geo Head" display rather
      // than trying to figure out which specific geo_id(s) changed.
      queryClient.invalidateQueries({ queryKey: ["geo-head"] });
    },
  });
}

// Local password admin (AUTH_TYPE=password). Set replaces the hash; clear
// removes it so that user can no longer sign in with a password. Both 204.
export function useSetUserPassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, password }: { userId: string; password: string }) =>
      api.put<void>(`/users/${userId}/password`, { password }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
    },
  });
}

export function useClearUserPassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => api.delete(`/users/${userId}/password`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
    },
  });
}

// DE / Admin "User Login Details" — who has signed in, newest login first.
export type UserLoginDetail = {
  id: string;
  full_name: string;
  email: string;
  ldap_username: string;
  role_id: string;
  is_active: boolean;
  last_login_at: string | null;
};

export type UserLoginDetailQuery = {
  search?: string;
  roleCode?: string;
  isActive?: boolean;
  neverLoggedIn?: boolean;
  skip: number;
  limit: number;
};

export function userLoginDetailsPath(q: UserLoginDetailQuery): string {
  const params = new URLSearchParams({ skip: String(q.skip), limit: String(q.limit) });
  if (q.search?.trim()) params.set("search", q.search.trim());
  if (q.roleCode) params.append("role_code", q.roleCode);
  if (q.isActive !== undefined) params.set("is_active", String(q.isActive));
  if (q.neverLoggedIn) params.set("never_logged_in", "true");
  return `/users/login-details?${params.toString()}`;
}

export function useUserLoginDetails(q: UserLoginDetailQuery) {
  return useQuery({
    queryKey: [
      "users",
      "login-details",
      q.search?.trim() ?? "",
      q.roleCode ?? null,
      q.isActive ?? null,
      q.neverLoggedIn ?? false,
      q.skip,
      q.limit,
    ],
    queryFn: () => api.get<{ items: UserLoginDetail[]; total: number }>(userLoginDetailsPath(q)),
    placeholderData: keepPreviousData,
  });
}
