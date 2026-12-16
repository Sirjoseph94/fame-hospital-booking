import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { queryKeys } from "@/lib/query/keys";
import { usersService, type InviteUserInput } from "@/lib/services/users";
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
