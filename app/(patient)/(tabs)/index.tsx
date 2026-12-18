import { useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, RefreshControl, ScrollView, View } from "react-native";
import { router } from "expo-router";
import { History, Plus } from "lucide-react-native";

import { QueueStatusCard } from "@/components/patient/queue-status-card";
import { RecentUpdatesCard } from "@/components/patient/recent-updates-card";
import { ShellHeader } from "@/components/shell-header";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { RefreshErrorNotice } from "@/components/ui/refresh-error-notice";
import { SchedulingStatePanel } from "@/components/ui/scheduling-state-panel";
import { HomeScreenSkeleton, ScreenLoadingSkeleton } from "@/components/ui/skeleton";
import { Text } from "@/components/ui/text";
import { VisitCard } from "@/components/ui/visit-card";
import { firstName } from "@/lib/hooks/use-booking-patient";
import { useNow } from "@/lib/hooks/use-now";
import {
  doctorNameById,
  lastBookedDoctorId,
  nextUpcomingAppointment,
  pickSelfBeneficiary,
} from "@/lib/patient-booking-helpers";
import { usePatientAppointments } from "@/lib/queries/appointments";
import { useBeneficiaries, useEnsureSelfBeneficiary } from "@/lib/queries/beneficiaries";
import { useDoctors } from "@/lib/queries/doctors";
import { useHospitalInfo } from "@/lib/queries/hospital-info";
import { queryKeys } from "@/lib/query/keys";
import { useRefreshOnFocus } from "@/lib/query/use-refresh-on-focus";
import { SchedulingError } from "@/lib/services/scheduling";
import { useBookingStore } from "@/lib/stores/booking";
import { usePendingCheckIn } from "@/lib/stores/pending-check-in";
import { useSessionStore } from "@/lib/stores/session";
import type { Appointment, Beneficiary, Doctor } from "@/types/scheduling";

const EMPTY_BENEFICIARIES: Beneficiary[] = [];
const EMPTY_DOCTORS: Doctor[] = [];

function homeErrorMessage(cause: unknown): string {
  return cause instanceof SchedulingError ? cause.message : "We couldn't load your home screen.";
}

function greeting(now: Date): string {
  const hour = now.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export default function PatientHomeScreen() {
  const session = useSessionStore((state) => state.session);
  const userId = session?.userId;
  const hospitalName = useHospitalInfo().data?.name;

  const beneficiariesQuery = useBeneficiaries(userId);
  const doctorsQuery = useDoctors();
  const appointmentsQuery = usePatientAppointments(userId);
  const ensureSelf = useEnsureSelfBeneficiary();
  const [refreshing, setRefreshing] = useState(false);
  const [startingReturning, setStartingReturning] = useState(false);
  const startingRef = useRef(false);

  // Silently refresh whenever Home regains focus (e.g. returning from the
  // booking flow), so the upcoming card isn't stale.
  useRefreshOnFocus([
    queryKeys.beneficiaries(userId ?? ""),
    queryKeys.doctors.list,
    queryKeys.appointments.patient(userId ?? ""),
  ]);

  // Signed in after scanning the reception poster: continue to check-in.
  const pendingCheckInCode = usePendingCheckIn((state) => state.code);
  const clearPendingCheckIn = usePendingCheckIn((state) => state.setCode);
  useEffect(() => {
    if (pendingCheckInCode) {
      clearPendingCheckIn(null);
      router.push({ pathname: "/check-in", params: { code: pendingCheckInCode } });
    }
  }, [clearPendingCheckIn, pendingCheckInCode]);

  // Re-render every minute so the next-visit card drops visits whose session ended.
  const nowMs = useNow(60_000);

  const beginReturningFlow = useBookingStore((state) => state.beginReturningFlow);
  const beginStandardFlow = useBookingStore((state) => state.beginStandardFlow);
  const resetBookingDraft = useBookingStore((state) => state.resetBookingDraft);

  const beneficiaries = beneficiariesQuery.data ?? EMPTY_BENEFICIARIES;
  const doctors = doctorsQuery.data ?? EMPTY_DOCTORS;
  const appointmentRows = appointmentsQuery.data;
  const self = pickSelfBeneficiary(beneficiaries);

  // Create the account holder's "self" beneficiary once if it's missing.
  const missingSelf = beneficiariesQuery.data !== undefined && !self;
  const { mutate: ensureSelfBeneficiary, isIdle: ensureSelfIdle, isPending: ensureSelfPending } = ensureSelf;
  useEffect(() => {
    if (userId && missingSelf && ensureSelfIdle) {
      ensureSelfBeneficiary(userId);
    }
  }, [ensureSelfBeneficiary, ensureSelfIdle, missingSelf, userId]);

  const homeQueries = [beneficiariesQuery, doctorsQuery, appointmentsQuery];
  const initialLoading =
    homeQueries.some((query) => query.data === undefined && query.isPending) ||
    (missingSelf && (ensureSelfIdle || ensureSelfPending));
  const blockingError = homeQueries.find((query) => query.isError && query.data === undefined)?.error;
  const refreshError = homeQueries.find((query) => query.isError)?.error;
  const refetchAll = () => Promise.all(homeQueries.map((query) => query.refetch()));

  const returningDoctor = useMemo(() => {
    const lastDoctorId = lastBookedDoctorId(appointmentRows ?? []);
    const doctor = lastDoctorId ? doctors.find((row) => row.id === lastDoctorId) : undefined;
    return self && doctor ? doctor : null;
  }, [appointmentRows, doctors, self]);

  const upcoming = useMemo(() => {
    const next = nextUpcomingAppointment(appointmentRows ?? [], new Date(nowMs));
    if (!next?.startsAt || !next.endsAt) {
      return null;
    }
    const beneficiary = beneficiaries.find((row) => row.id === next.beneficiaryId) ?? self;
    return {
      visit: { ...next, startsAt: next.startsAt, endsAt: next.endsAt },
      beneficiaryName: beneficiary?.displayName ?? "Patient",
      doctorName: doctorNameById(doctors, next.doctorId) ?? "Doctor",
    };
  }, [appointmentRows, beneficiaries, doctors, nowMs, self]);

  const startBooking = () => {
    resetBookingDraft();
    router.push("/book/who");
  };

  /** "Book again with Dr X": straight to that doctor's sessions, for yourself. */
  const bookAgain = async () => {
    if (startingRef.current || !self || !returningDoctor) {
      return;
    }
    startingRef.current = true;
    setStartingReturning(true);
    let appointments: Appointment[];
    try {
      // Use fresh history so the shortcut still points at the latest doctor.
      const result = await appointmentsQuery.refetch();
      appointments = result.isError ? [] : (result.data ?? []);
    } catch {
      appointments = [];
    } finally {
      startingRef.current = false;
      setStartingReturning(false);
    }
    const lastDoctorId = lastBookedDoctorId(appointments) ?? returningDoctor.id;
    const doctor = doctors.find((row) => row.id === lastDoctorId);
    if (!doctor?.isAcceptingBookings) {
      AccessibilityInfo.announceForAccessibility("This doctor is not taking new bookings. Choose another doctor.");
      beginStandardFlow(self.id);
      router.push("/book/doctor");
      return;
    }
    beginReturningFlow({ beneficiaryId: self.id, doctorId: doctor.id, doctorName: doctor.name });
    router.push("/book/session");
  };

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await refetchAll();
    } finally {
      setRefreshing(false);
    }
  };

  const name = session?.displayName ? `, ${firstName(session.displayName)}` : "";

  return (
    <View className="flex-1 bg-paper">
      <ShellHeader overline={hospitalName} size="large" subtitle={null} title={`${greeting(new Date(nowMs))}${name}`} />
      {initialLoading ? (
        <ScreenLoadingSkeleton>
          <View className="w-full max-w-patient self-center">
            <HomeScreenSkeleton />
          </View>
        </ScreenLoadingSkeleton>
      ) : blockingError ? (
        <View className="w-full max-w-patient flex-1 justify-center self-center px-4">
          <SchedulingStatePanel message={homeErrorMessage(blockingError)} onRetry={() => void refetchAll()} />
        </View>
      ) : (
        <ScrollView
          contentContainerClassName="w-full max-w-patient gap-5 self-center px-4 pb-8 pt-2"
          contentInsetAdjustmentBehavior="automatic"
          refreshControl={<RefreshControl onRefresh={() => void onRefresh()} refreshing={refreshing} />}
        >
          <RefreshErrorNotice message={refreshError ? homeErrorMessage(refreshError) : null} />

          {upcoming ? (
            <View className="gap-3">
              <Text accessibilityRole="header" tone="muted" variant="overline">
                Your next visit
              </Text>
              <VisitCard
                beneficiaryName={upcoming.beneficiaryName}
                dbStatus={upcoming.visit.dbStatus}
                doctorName={upcoming.doctorName}
                endsAt={upcoming.visit.endsAt}
                onPress={() => router.push({ pathname: "/visit/[id]", params: { id: upcoming.visit.id } })}
                progress={upcoming.visit}
                room={upcoming.visit.room}
                sessionCancelled={upcoming.visit.sessionCancelled}
                startsAt={upcoming.visit.startsAt}
                status="upcoming"
              />
              <QueueStatusCard
                compact
                onCheckIn={() => router.push({ pathname: "/visit/[id]", params: { id: upcoming.visit.id } })}
                room={upcoming.visit.room}
                visit={upcoming.visit}
              />
            </View>
          ) : (
            <EmptyState message="When you book a place in a clinic session, it shows here." title="No upcoming visits" />
          )}

          <View className="gap-3">
            <Button icon={Plus} label="Book Appointment" onPress={startBooking} size="hero" />
            {returningDoctor ? (
              <Button
                icon={History}
                label={`Book again with ${returningDoctor.name}`}
                loading={startingReturning}
                loadingLabel="Opening sessions…"
                onPress={() => void bookAgain()}
                variant="secondary"
              />
            ) : null}
          </View>

          {userId ? <RecentUpdatesCard userId={userId} /> : null}
        </ScrollView>
      )}
    </View>
  );
}
