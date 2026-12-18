import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";

import { queryKeys } from "@/lib/query/keys";
import {
  schedulingService,
  type CreateBeneficiaryInput,
} from "@/lib/services/scheduling";

export function useBeneficiaries(userId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.beneficiaries(userId ?? ""),
    queryFn: () => schedulingService.listBeneficiaries(userId!),
    enabled: Boolean(userId),
  });
}

/**
 * Staff: each beneficiary's date of birth for the given account holders
 * (reception's "Born …" line). Read once and kept, not polled.
 */
export function useBeneficiaryBirthDates(accountHolderIds: readonly string[]): Map<string, string> {
  const ids = [...new Set(accountHolderIds)].sort();
  return useQueries({
    queries: ids.map((id) => ({
      queryKey: queryKeys.beneficiaries(id),
      queryFn: () => schedulingService.listBeneficiaries(id),
      staleTime: 10 * 60_000,
    })),
    combine: (results) => {
      const dobById = new Map<string, string>();
      for (const result of results) {
        for (const beneficiary of result.data ?? []) {
          dobById.set(beneficiary.id, beneficiary.dob);
        }
      }
      return dobById;
    },
  });
}

export function useCreateBeneficiary() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateBeneficiaryInput) =>
      schedulingService.createBeneficiary(input),
    onSettled: (_data, _error, input) =>
      queryClient.invalidateQueries({
        queryKey: queryKeys.beneficiaries(input.accountHolderId),
      }),
  });
}

export function useUpdateBeneficiary(accountHolderId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      beneficiaryId: string;
      changes: Parameters<typeof schedulingService.updateBeneficiary>[1];
    }) => schedulingService.updateBeneficiary(input.beneficiaryId, input.changes),
    onSettled: () =>
      queryClient.invalidateQueries({
        queryKey: queryKeys.beneficiaries(accountHolderId ?? ""),
      }),
  });
}

export function useRemoveBeneficiary(accountHolderId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (beneficiaryId: string) => schedulingService.removeBeneficiary(beneficiaryId),
    onSettled: () =>
      queryClient.invalidateQueries({
        queryKey: queryKeys.beneficiaries(accountHolderId ?? ""),
      }),
  });
}

/** Creates the account holder's "self" beneficiary when missing. */
export function useEnsureSelfBeneficiary() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (accountHolderId: string) =>
      schedulingService.ensureSelfBeneficiary(accountHolderId),
    onSettled: (_data, _error, accountHolderId) =>
      queryClient.invalidateQueries({
        queryKey: queryKeys.beneficiaries(accountHolderId),
      }),
  });
}
