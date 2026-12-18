import { useMemo, useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { UserPlus } from "lucide-react-native";

import { AddBeneficiarySheet, type AddBeneficiaryFields } from "@/components/patient/add-beneficiary-sheet";
import { BookingStep } from "@/components/patient/booking-flow-shell";
import { returnToSummary, useChangeMode } from "@/components/patient/booking-step-header";
import {
  SetupSelfBeneficiarySheet,
  type SetupSelfBeneficiaryFields,
} from "@/components/patient/setup-self-beneficiary-sheet";
import { BeneficiaryPill } from "@/components/ui/beneficiary-pill";
import { Button } from "@/components/ui/button";
import { RefreshErrorNotice } from "@/components/ui/refresh-error-notice";
import { SchedulingStatePanel } from "@/components/ui/scheduling-state-panel";
import { SessionListSkeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { afterSheetCloses } from "@/components/ui/sheet";
import { pickSelfBeneficiary } from "@/lib/patient-booking-helpers";
import { useBeneficiaries, useCreateBeneficiary } from "@/lib/queries/beneficiaries";
import { queryKeys } from "@/lib/query/keys";
import { useBookingStore } from "@/lib/stores/booking";
import { usePatientBookingPrefs } from "@/lib/stores/patient-booking-prefs";
import { useSessionStore } from "@/lib/stores/session";
import type { Beneficiary } from "@/types/scheduling";

function errorText(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

/** Booking step 1: who the place is for (yourself or a family member). */
export default function BookWhoScreen() {
  const changing = useChangeMode();
  const toast = useToast();
  const queryClient = useQueryClient();
  const session = useSessionStore((state) => state.session);
  const userId = session?.userId;
  const beneficiariesQuery = useBeneficiaries(userId);
  const createSelf = useCreateBeneficiary();
  const createDependent = useCreateBeneficiary();
  const draftBeneficiaryId = useBookingStore((state) => state.beneficiaryId);
  const setBeneficiaryId = useBookingStore((state) => state.setBeneficiaryId);
  const beginStandardFlow = useBookingStore((state) => state.beginStandardFlow);
  const preferredId = usePatientBookingPrefs((state) => state.selectedBeneficiaryId);
  const setPreferredId = usePatientBookingPrefs((state) => state.setSelectedBeneficiaryId);
  const resetToSelf = usePatientBookingPrefs((state) => state.resetToSelf);

  const people = useMemo(() => {
    const rows = (beneficiariesQuery.data ?? []).filter((row) => !row.archived);
    return [...rows].sort((left, right) => Number(right.relationship === "self") - Number(left.relationship === "self"));
  }, [beneficiariesQuery.data]);
  const self = pickSelfBeneficiary(people);

  const [picked, setPicked] = useState<string | null>(null);
  const defaultId =
    [draftBeneficiaryId, preferredId, self?.id].find((id) => id && people.some((row) => row.id === id)) ?? null;
  const selectedId = picked ?? defaultId;

  const [addOpen, setAddOpen] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);

  const initialLoading = beneficiariesQuery.data === undefined && beneficiariesQuery.isPending;
  const blockingError = beneficiariesQuery.isError && beneficiariesQuery.data === undefined;

  const cacheCreated = (created: Beneficiary) => {
    if (!userId) return;
    queryClient.setQueryData<Beneficiary[]>(queryKeys.beneficiaries(userId), (rows) =>
      rows && !rows.some((row) => row.id === created.id) ? [...rows, created] : rows,
    );
  };

  const saveDependent = async (values: AddBeneficiaryFields): Promise<boolean> => {
    if (!userId) return false;
    setAddError(null);
    try {
      const created = await createDependent.mutateAsync({
        accountHolderId: userId,
        displayName: values.displayName,
        relationship: values.relationship,
        dob: values.dob,
        gender: values.gender,
        nationalId: values.nationalId,
        hospitalFileId: values.hospitalFileId,
      });
      cacheCreated(created);
      setPicked(created.id);
      setAddOpen(false);
      afterSheetCloses(() => toast.show(`Added ${created.displayName}.`, "success"));
      return true;
    } catch (cause) {
      setAddError(errorText(cause, "Could not save this person."));
      return false;
    }
  };

  const saveSelf = async (values: SetupSelfBeneficiaryFields): Promise<boolean> => {
    if (!userId) return false;
    setSetupError(null);
    try {
      const created = await createSelf.mutateAsync({
        accountHolderId: userId,
        displayName: values.displayName,
        relationship: "self",
        dob: values.dob,
        gender: values.gender,
      });
      cacheCreated(created);
      setPicked(created.id);
      setSetupOpen(false);
      return true;
    } catch (cause) {
      setSetupError(errorText(cause, "Could not save your details."));
      return false;
    }
  };

  const continueWith = (beneficiaryId: string) => {
    if (beneficiaryId === self?.id) {
      resetToSelf();
    } else {
      setPreferredId(beneficiaryId);
    }
    if (changing) {
      setBeneficiaryId(beneficiaryId);
      returnToSummary();
      return;
    }
    beginStandardFlow(beneficiaryId);
    router.push("/book/doctor");
  };

  return (
    <BookingStep
      footer={
        <Button
          disabled={!selectedId}
          disabledHint="Choose who the appointment is for"
          label={changing ? "Save" : "Continue"}
          onPress={() => selectedId && continueWith(selectedId)}
        />
      }
      overlay={
        <>
          <AddBeneficiarySheet
            errorMessage={addError}
            onOpenChange={setAddOpen}
            onSubmit={saveDependent}
            open={addOpen}
            submitting={createDependent.isPending}
            title="Add a family member"
          />
          <SetupSelfBeneficiarySheet
            defaultDisplayName={session?.displayName ?? ""}
            errorMessage={setupError}
            onOpenChange={setSetupOpen}
            onSubmit={saveSelf}
            open={setupOpen}
            submitting={createSelf.isPending}
          />
        </>
      }
      subtitle="You can book for yourself or someone in your family."
      title="Who is the appointment for?"
    >
      {initialLoading ? (
        <SessionListSkeleton count={3} />
      ) : blockingError ? (
        <SchedulingStatePanel
          message={errorText(beneficiariesQuery.error, "We couldn't load your family members.")}
          onRetry={() => void beneficiariesQuery.refetch()}
        />
      ) : (
        <>
          <RefreshErrorNotice
            message={beneficiariesQuery.isError ? "We couldn't refresh your family members." : null}
          />
          <View accessibilityLabel="Who the appointment is for" accessibilityRole="radiogroup" className="gap-3">
            {people.map((person) => (
              <BeneficiaryPill
                key={person.id}
                displayName={person.displayName}
                onPress={() => setPicked(person.id)}
                relationship={person.relationship}
                selected={person.id === selectedId}
              />
            ))}
          </View>
          {!self ? (
            <Button
              label="Set up booking for myself"
              onPress={() => setSetupOpen(true)}
              variant="secondary"
            />
          ) : null}
          <Button icon={UserPlus} label="Add a family member" onPress={() => setAddOpen(true)} variant="secondary" />
        </>
      )}
    </BookingStep>
  );
}
