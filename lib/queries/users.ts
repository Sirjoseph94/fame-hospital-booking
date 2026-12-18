import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { queryKeys } from "@/lib/query/keys";
import { usersService, type InviteUserInput, type ManagedUser } from "@/lib/services/users";
import type { Role } from "@/types/scheduling";

const USERS_PAGE_SIZE = 30;

export interface UsersFilter {
  search: string;
  role: Role | null;
  includeInactive: boolean;
}

/** Admin: every account matching the filter, newest first, paged ("Load more"). */
export function useUsers(filter: UsersFilter) {
  const key = { ...filter, search: filter.search.trim().toLowerCase() };
  return useInfiniteQuery({
    queryKey: queryKeys.users.list(key),
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const page = await usersService.listUsers({
        search: key.search,
        role: filter.role ?? undefined,
        includeInactive: filter.includeInactive,
        limit: USERS_PAGE_SIZE,
        offset: pageParam,
      });
      return {
        users: page.users,
        nextOffset: page.hasMore ? pageParam + page.users.length : undefined,
      };
    },
    getNextPageParam: (lastPage) => lastPage.nextOffset,
    placeholderData: keepPreviousData,
  });
}

// admin_list_users returns at most 100 rows per call, and listUsers asks for
// one extra row to detect another page.
const DIRECTORY_PAGE_SIZE = 99;
const DIRECTORY_MAX_PAGES = 20;

/**
 * Admin: every account, read page by page with admin_list_users (inactive
 * included) for the Users pill counts and the Deactivated filter, which the
 * RPC can't filter on. Stops after 1,980 accounts (`truncated`).
 */
export function useUserDirectory() {
  return useQuery({
    queryKey: [...queryKeys.users.all, "directory"],
    staleTime: 60_000,
    queryFn: async () => {
      const users: ManagedUser[] = [];
      for (let page = 0; page < DIRECTORY_MAX_PAGES; page += 1) {
        const result = await usersService.listUsers({
          includeInactive: true,
          limit: DIRECTORY_PAGE_SIZE,
          offset: page * DIRECTORY_PAGE_SIZE,
        });
        users.push(...result.users);
        if (!result.hasMore) {
          return { users, truncated: false };
        }
      }
      return { users, truncated: true };
    },
  });
}

export function useManagedUser(userId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.users.detail(userId ?? ""),
    queryFn: () => usersService.getUser(userId!),
    enabled: Boolean(userId),
  });
}

// A user's role and status show up on the roster and patient screens too.
function invalidateUsers(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.users.all }),
    queryClient.invalidateQueries({ queryKey: queryKeys.doctors.all }),
    queryClient.invalidateQueries({ queryKey: queryKeys.patients.all }),
  ]);
}

export function useInviteUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: InviteUserInput) => usersService.inviteUserByEmail(input),
    onSettled: () => invalidateUsers(queryClient),
  });
}

export function useResendInvite() {
  return useMutation({
    mutationFn: (userId: string) => usersService.resendInvite(userId),
  });
}

export function useSetUserRole() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      userId: string;
      role: Role;
      specialty?: string;
      department?: string;
    }) =>
      usersService.setUserRole(input.userId, input.role, {
        specialty: input.specialty,
        department: input.department,
      }),
    onSettled: () => invalidateUsers(queryClient),
  });
}

export function useSetUserActive() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { userId: string; isActive: boolean }) =>
      usersService.setUserActive(input.userId, input.isActive),
    onSettled: () => invalidateUsers(queryClient),
  });
}
