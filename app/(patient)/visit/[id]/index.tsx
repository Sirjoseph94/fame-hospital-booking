import { useEffect, useMemo, useState } from "react";
import { AccessibilityInfo, RefreshControl, ScrollView, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { differenceInMinutes, isPast, parseISO } from "date-fns";
import { CalendarClock, CalendarPlus, Info, MapPin, UserRound, Users } from "lucide-react-native";

import { MoveSessionSheet } from "@/components/patient/move-session-sheet";
import { canScanQr } from "@/components/patient/qr-scanner";
import { QueueStatusCard } from "@/components/patient/queue-status-card";
import { BackButton } from "@/components/ui/back-button";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmSheet } from "@/components/ui/confirm-sheet";
import { ErrorState } from "@/components/ui/error-state";
import { CardSkeleton, ScreenLoadingSkeleton } from "@/components/ui/skeleton";
import { StatusChip, type QueueStatus } from "@/components/ui/status-chip";
import { Text } from "@/components/ui/text";
import { useToast } from "@/components/ui/toast";
import { useNow } from "@/lib/hooks/use-now";
import { useCancelAppointment, usePatientAppointments } from "@/lib/queries/appointments";
import { useBeneficiaries } from "@/lib/queries/beneficiaries";
import { useDoctors } from "@/lib/queries/doctors";
import { useHospitalInfo } from "@/lib/queries/hospital-info";
import { exportAppointmentToCalendar } from "@/lib/services/calendarExport";
import { SchedulingError } from "@/lib/services/scheduling";
import { formatRoom, formatSessionDay, formatSessionTimes } from "@/lib/session-groups";
import { useBookingStore } from "@/lib/stores/booking";
import { useSessionStore } from "@/lib/stores/session";
import { visitStage, visitStatusLabel } from "@/lib/visit-status-label";
import { colors } from "@/lib/theme-colors";
import type { VisitStage } from "@/types/scheduling";

const ARRIVAL_NOTE =
  "Patients are seen in order of arrival during the session. Check in with the app when you arrive.";

const chipByStage: Record<VisitStage, QueueStatus> = {
  booked: "booked",
  waiting: "waiting",
  "with-doctor": "with-doctor",
  seen: "seen",
  "no-show": "no-show",
  cancelled: "cancelled",
};

function goBack() {
  if (router.canGoBack()) {
    router.back();
  } else {
    router.replace("/visits");
  }
}

function InfoRow({ icon: Icon, children }: { icon: typeof MapPin; children: string }) {
  return (
    <View className="flex-row items-start gap-3">
      <View aria-hidden className="pt-0.5" importantForAccessibility="no">
        <Icon color={colors.primary} size={20} />
      </View>
      <Text className="min-w-0 flex-1" selectable variant="body-lg">
        {children}
      </Text>
    </View>
  );
}

function Detail({ label, value }: { label: string; value?: string }) {
  if (!value) return null;
  return (
    <View className="gap-0.5">
      <Text tone="muted" variant="overline">
        {label}
      </Text>
      <Text selectable variant="body">
        {value}
      </Text>
    </View>
  );
}

/** Patient: one visit. Session details, then the action that fits its state, then change or cancel. */
export default function PatientVisitScreen() {
  const { id, code } = useLocalSearchParams<{ id: string; code?: string }>();
  const toast = useToast();
  const userId = useSessionStore((state) => state.session?.userId);
  const appointmentsQuery = usePatientAppointments(userId);
  const beneficiariesQuery = useBeneficiaries(userId);
  const doctorsQuery = useDoctors();
  const { data: hospitalInfo } = useHospitalInfo();
  const cancelAppointment = useCancelAppointment();
  const beginReturningFlow = useBookingStore((state) => state.beginReturningFlow);
  const beginStandardFlow = useBookingStore((state) => state.beginStandardFlow);
  useNow(30_000);

  const [moveOpen, setMoveOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // A scanned poster link carries the code: go straight to checking in with it.
  useEffect(() => {
    if (typeof code === "string" && code.length > 0) {
      router.setParams({ code: undefined });
      router.push({ pathname: "/visit/[id]/code", params: { id, code } });
    }
  }, [code, id]);

  const visit = useMemo(() => appointmentsQuery.data?.find((row) => row.id === id), [appointmentsQuery.data, id]);
  const beneficiary = beneficiariesQuery.data?.find((row) => row.id === visit?.beneficiaryId);
  const doctor = doctorsQuery.data?.find((row) => row.id === visit?.doctorId);
  const doctorName = doctor?.name ?? "your doctor";
  const patientName = beneficiary?.displayName ?? "Patient";

  const refresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([appointmentsQuery.refetch(), beneficiariesQuery.refetch()]);
    } finally {
      setRefreshing(false);
    }
  };

  const header = (
    <View className="w-full max-w-patient self-center px-2 py-2">
      <BackButton label="My visits" onPress={goBack} />
    </View>
  );

  if (!visit || !visit.startsAt || !visit.endsAt) {
    return (
      <View className="flex-1 bg-paper">
        {header}
        {appointmentsQuery.isPending ? (
          <ScreenLoadingSkeleton>
            <View className="w-full max-w-patient gap-4 self-center px-4">
              <CardSkeleton lines={4} />
              <CardSkeleton lines={2} />
            </View>
          </ScreenLoadingSkeleton>
        ) : (
          <View className="w-full max-w-patient flex-1 justify-center self-center px-4">
            <ErrorState
              message={
                appointmentsQuery.isError
                  ? "We couldn't load this visit. Check your connection and try again."
                  : "This visit isn't in your account any more."
              }
              onRetry={appointmentsQuery.isError ? () => void appointmentsQuery.refetch() : undefined}
              secondaryLabel="Go to My visits"
              onSecondary={() => router.replace("/visits")}
              title={appointmentsQuery.isError ? "Couldn't load the visit" : "Visit not found"}
            />
          </View>
        )}
      </View>
    );
  }

  const startsAt = visit.startsAt;
  const endsAt = visit.endsAt;
  const upcoming = visit.status === "upcoming" && !isPast(parseISO(endsAt));
  const canMove = upcoming && Boolean(visit.sessionId) && !visit.checkedInAt;
  const stage = visitStage(visit);
  const statusLabel = visitStatusLabel(visit.status, visit.dbStatus, "patient", startsAt, new Date(), visit);
  const sourceNote =
    visit.source === "follow_up"
      ? `Follow-up booked by ${doctor?.name ?? "your doctor"}.`
      : visit.source === "waitlist"
        ? "You got this place from the waitlist."
        : undefined;

  const addToCalendar = async () => {
    const result = await exportAppointmentToCalendar({
      appointmentId: visit.id,
      title: `Clinic with ${doctorName}`,
      startsAt,
      durationMin: Math.max(differenceInMinutes(parseISO(endsAt), parseISO(startsAt)), 15),
      type: visit.type,
      room: visit.room,
      note: ARRIVAL_NOTE,
      hospitalName: hospitalInfo?.name,
      hospitalAddress: hospitalInfo?.address,
    });
    toast.show(result.ok ? "Added to your calendar." : result.message, result.ok ? "success" : "danger");
  };

  const cancelVisit = async () => {
    setCancelError(null);
    try {
      await cancelAppointment.mutateAsync(visit.id);
      setCancelOpen(false);
      toast.show("Place cancelled. It has been offered to someone else.");
    } catch (cause) {
      setCancelError(cause instanceof SchedulingError ? cause.message : "We couldn't cancel the place. Try again.");
    }
  };

  const bookAgain = () => {
    if (!doctor?.isAcceptingBookings || !beneficiary || beneficiary.archived) {
      if (beneficiary && !beneficiary.archived) {
        beginStandardFlow(beneficiary.id);
      }
      router.push("/book/doctor");
      return;
    }
    beginReturningFlow({ beneficiaryId: beneficiary.id, doctorId: doctor.id, doctorName: doctor.name });
    router.push("/book/session");
  };

  const whenText = `${formatSessionDay({ startsAt })}, ${formatSessionTimes({ startsAt, endsAt })}`;

  return (
    <View className="flex-1 bg-paper">
      {header}
      <ScrollView
        contentContainerClassName="w-full max-w-patient gap-5 self-center px-4 pb-10"
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={<RefreshControl onRefresh={() => void refresh()} refreshing={refreshing} />}
      >
        <View className="gap-2">
          <StatusChip label={statusLabel} status={chipByStage[stage]} />
          <Text accessibilityRole="header" variant="title">
            {doctor?.specialty ? `${doctor.specialty} clinic` : `Clinic with ${doctorName}`}
          </Text>
          <Text tone="muted" variant="body-lg">
            For {patientName}
          </Text>
        </View>

        <Card className="gap-3">
          <InfoRow icon={CalendarClock}>{whenText}</InfoRow>
          {visit.room ? <InfoRow icon={MapPin}>{formatRoom(visit.room)}</InfoRow> : null}
          <InfoRow icon={UserRound}>{doctorName}</InfoRow>
          {beneficiary && beneficiary.relationship !== "self" ? (
            <InfoRow icon={Users}>{`Booked for ${beneficiary.displayName} (${beneficiary.relationship})`}</InfoRow>
          ) : null}
        </Card>

        {visit.status === "cancelled" && visit.sessionCancelled ? (
          <View className="gap-1 rounded-card bg-prep-bg p-4">
            <Text bold tone="prep" variant="body-lg">
              The clinic was cancelled
            </Text>
            <Text tone="prep" variant="body">
              {visit.sessionCancelled.reason ? `Reason: ${visit.sessionCancelled.reason}. ` : ""}Please book another
              session.
            </Text>
          </View>
        ) : null}

        {upcoming ? (
          <QueueStatusCard
            onScan={canScanQr ? () => router.push({ pathname: "/visit/[id]/scan", params: { id: visit.id } }) : undefined}
            onTypeCode={() => router.push({ pathname: "/visit/[id]/code", params: { id: visit.id } })}
            room={visit.room}
            visit={{ ...visit, startsAt, endsAt }}
          />
        ) : null}

        {visit.status === "missed" ? (
          <View className="gap-1 rounded-card bg-prep-bg p-4">
            <Text bold tone="prep" variant="body-lg">
              Missed visit
            </Text>
            <Text tone="prep" variant="body">
              You didn&apos;t check in before the session ended. Book another session when you&apos;re ready, and cancel
              in the app if you can&apos;t come, so someone else can have your place.
            </Text>
          </View>
        ) : null}

        {visit.reason || visit.notes || sourceNote ? (
          <Card className="gap-3">
            <Detail label="Reason for the visit" value={visit.reason} />
            <Detail label="Notes for the doctor" value={visit.notes} />
            {sourceNote ? (
              <Text tone="muted" variant="body">
                {sourceNote}
              </Text>
            ) : null}
          </Card>
        ) : null}

        <View className="gap-3">
          {upcoming ? (
            <Button icon={CalendarPlus} label="Add to my calendar" onPress={() => void addToCalendar()} variant="secondary" />
          ) : null}
          {canMove ? <Button label="Change session" onPress={() => setMoveOpen(true)} variant="secondary" /> : null}
          {upcoming ? (
            <Button
              label="Cancel this place"
              onPress={() => {
                setCancelError(null);
                setCancelOpen(true);
              }}
              variant="danger-outline"
            />
          ) : (
            <Button label={`Book again with ${doctorName}`} onPress={bookAgain} />
          )}
          <Button icon={Info} label="Contact the hospital" onPress={() => router.push("/about")} variant="ghost" />
        </View>
      </ScrollView>

      {moveOpen && visit.sessionId ? (
        <MoveSessionSheet
          appointmentId={visit.id}
          currentSessionId={visit.sessionId}
          doctorId={visit.doctorId}
          doctorName={doctorName}
          onMoved={() => {
            toast.show("Your place has been moved.", "success");
            AccessibilityInfo.announceForAccessibility("Booking moved.");
          }}
          onOpenChange={setMoveOpen}
          open={moveOpen}
        />
      ) : null}

      <ConfirmSheet
        busy={cancelAppointment.isPending}
        busyLabel="Cancelling…"
        cancelLabel="Keep my place"
        confirmLabel="Yes, cancel place"
        consequences={[
          "The place is given to the next person on the waitlist, or to anyone booking.",
          "This can't be undone. You can book again if there are places free.",
        ]}
        destructive
        error={cancelError}
        message={`${whenText} with ${doctorName}${beneficiary && beneficiary.relationship !== "self" ? `, for ${patientName}` : ""}.`}
        onConfirm={() => void cancelVisit()}
        onOpenChange={setCancelOpen}
        open={cancelOpen}
        title={beneficiary && beneficiary.relationship !== "self" ? `Cancel ${patientName}'s place?` : "Cancel your place?"}
      />
    </View>
  );
}
