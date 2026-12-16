import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { queryKeys } from "@/lib/query/keys";
import {
  invitesService,
  type CreateDoctorInviteInput,
  type CreateInviteInput,
} from "@/lib/services/invites";

/** Admin: recent doctor invites (all statuses). */
export function useDoctorInvites(enabled = true) {
  return useQuery({
    queryKey: queryKeys.invites,
    queryFn: () => invitesService.listDoctorInvites(),
    enabled,
  });
}

/** Admin: recent invite codes for every role (all statuses). */
export function useInvites(enabled = true) {
  return useQuery({
    queryKey: queryKeys.allInvites,
    queryFn: () => invitesService.listInvites(),
    enabled,
  });
}

export function useCreateDoctorInvite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateDoctorInviteInput) =>
      invitesService.createDoctorInvite(input),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.invites }),
  });
}

/** `queryKeys.invites` is a prefix of `allInvites`, so both lists refresh. */
export function useCreateInvite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateInviteInput) => invitesService.createInvite(input),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.invites }),
  });
}

export function useRevokeDoctorInvite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (inviteId: string) => invitesService.revokeDoctorInvite(inviteId),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.invites }),
  });
}

/** Patient → doctor or admin via invite code. Caller refreshes the session. */
export function useClaimInvite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (code: string) => invitesService.claimInvite(code),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.doctors.all }),
  });
}
