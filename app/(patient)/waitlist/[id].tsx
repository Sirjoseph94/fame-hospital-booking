import { useState } from "react";
import { ScrollView, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { CalendarClock, MapPin, UserRound } from "lucide-react-native";

import { waitlistPositionLabel } from "@/components/patient/waitlist-card";
import { BackButton } from "@/components/ui/back-button";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmSheet } from "@/components/ui/confirm-sheet";
import { ErrorState } from "@/components/ui/error-state";
import { CardSkeleton } from "@/components/ui/skeleton";
import { StatusChip } from "@/components/ui/status-chip";
import { Text } from "@/components/ui/text";
import { useToast } from "@/components/ui/toast";
import { useBeneficiaries } from "@/lib/queries/beneficiaries";
import { useDoctors } from "@/lib/queries/doctors";
import { useLeaveWaitlist, useMyWaitlist } from "@/lib/queries/visit-flow";
import { SchedulingError } from "@/lib/services/scheduling";
import { formatRoom, formatSessionDay, formatSessionTimes } from "@/lib/session-groups";
import { useBookingStore } from "@/lib/stores/booking";
import { useSessionStore } from "@/lib/stores/session";
import { colors } from "@/lib/theme-colors";

function goBack() {
  if (router.canGoBack()) {
    router.back();
  } else {
    router.replace("/visits");
  }
}

/** One waitlist place: where the patient is in line, another session, or leave. */
export default function WaitlistEntryScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const toast = useToast();
  const userId = useSessionStore((state) => state.session?.userId);
  const waitlistQuery = useMyWaitlist(userId);
  const beneficiariesQuery = useBeneficiaries(userId);
  const doctorsQuery = useDoctors();
  const leave = useLeaveWaitlist();
  const beginReturningFlow = useBookingStore((state) => state.beginReturningFlow);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);

  const entry = waitlistQuery.data?.find((row) => row.id === id);
  const beneficiary = beneficiariesQuery.data?.find((row) => row.id === entry?.beneficiaryId);
  const doctor = doctorsQuery.data?.find((row) => row.id === entry?.doctorId);
  const doctorName = doctor?.name ?? "the doctor";
  const patientName = beneficiary?.displayName ?? "Patient";

  const header = (
    <View className="w-full max-w-patient self-center px-2 py-2">
      <BackButton label="My visits" onPress={goBack} />
    </View>
  );

  if (!entry) {
    return (
      <View className="flex-1 bg-paper">
        {header}
        <View className="w-full max-w-patient gap-4 self-center px-4">
          {waitlistQuery.isPending ? (
            <CardSkeleton lines={4} />
          ) : (
            <ErrorState
              message={
                waitlistQuery.isError
                  ? "We couldn't load this waitlist place. Check your connection and try again."
                  : "You're no longer on this waitlist. You may have been given a place: check My visits."
              }
              onRetry={waitlistQuery.isError ? () => void waitlistQuery.refetch() : undefined}
              onSecondary={() => router.replace("/visits")}
              secondaryLabel="Go to My visits"
              title={waitlistQuery.isError ? "Couldn't load the waitlist" : "Not on this waitlist"}
            />
          )}
        </View>
      </View>
    );
  }

  const whenText = `${formatSessionDay(entry)}, ${formatSessionTimes(entry)}`;

  const leaveWaitlist = async () => {
    setLeaveError(null);
    try {
      await leave.mutateAsync(entry.id);
      setLeaveOpen(false);
      toast.show("You've left the waitlist.");
      goBack();
    } catch (cause) {
      setLeaveError(cause instanceof SchedulingError ? cause.message : "We couldn't take you off the waitlist. Try again.");
    }
  };

  const chooseAnother = () => {
    if (!beneficiary || beneficiary.archived || !doctor?.isAcceptingBookings) {
      router.push("/book/who");
      return;
    }
    beginReturningFlow({ beneficiaryId: beneficiary.id, doctorId: doctor.id, doctorName: doctor.name });
    router.push("/book/session");
  };

  return (
    <View className="flex-1 bg-paper">
      {header}
      <ScrollView contentContainerClassName="w-full max-w-patient gap-5 self-center px-4 pb-10">
        <View className="gap-2">
          <StatusChip status="waitlisted" />
          <Text accessibilityRole="header" variant="title">
            {doctor?.specialty ? `${doctor.specialty} clinic` : `Clinic with ${doctorName}`}
          </Text>
          <Text tone="muted" variant="body-lg">
            For {patientName}
          </Text>
        </View>

        <Card className="gap-3">
          {[
            { icon: CalendarClock, text: whenText },
            ...(entry.room ? [{ icon: MapPin, text: formatRoom(entry.room) }] : []),
            { icon: UserRound, text: doctorName },
          ].map(({ icon: Icon, text }) => (
            <View key={text} className="flex-row items-start gap-3">
              <Icon color={colors.primary} size={20} />
              <Text className="min-w-0 flex-1" selectable variant="body-lg">
                {text}
              </Text>
            </View>
          ))}
        </Card>

        <View accessibilityLiveRegion="polite" className="gap-1 rounded-card bg-prep-bg p-4">
          <Text bold tone="prep" variant="body-lg">
            {waitlistPositionLabel(entry.position)}
          </Text>
          <Text tone="prep" variant="body">
            If a place frees up, we&apos;ll book {beneficiary?.relationship === "self" ? "you" : patientName} automatically and
            let you know.
          </Text>
        </View>

        <View className="gap-3">
          <Button label="Choose another session" onPress={chooseAnother} variant="secondary" />
          <Button
            label="Leave the waitlist"
            onPress={() => {
              setLeaveError(null);
              setLeaveOpen(true);
            }}
            variant="danger-outline"
          />
        </View>
      </ScrollView>

      <ConfirmSheet
        busy={leave.isPending}
        busyLabel="Leaving…"
        cancelLabel="Stay on the waitlist"
        confirmLabel="Leave the waitlist"
        consequences={[
          `${beneficiary?.relationship === "self" ? "You" : patientName} won't be booked if a place frees up in this session.`,
        ]}
        destructive
        error={leaveError}
        message={`${whenText} with ${doctorName}.`}
        onConfirm={() => void leaveWaitlist()}
        onOpenChange={setLeaveOpen}
        open={leaveOpen}
        title="Leave the waitlist?"
      />
    </View>
  );
}
