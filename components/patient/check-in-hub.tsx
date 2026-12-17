import { useMemo } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { isPast, isSameDay, parseISO } from "date-fns";

import { canScanQr } from "@/components/patient/qr-scanner";
import { QueueStatusCard } from "@/components/patient/queue-status-card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { RefreshErrorNotice } from "@/components/ui/refresh-error-notice";
import { VisitListSkeleton } from "@/components/ui/skeleton";
import { Text } from "@/components/ui/text";
import { VisitCard } from "@/components/ui/visit-card";
import { usePatientAppointments } from "@/lib/queries/appointments";
import { useBeneficiaries } from "@/lib/queries/beneficiaries";
import { useDoctors } from "@/lib/queries/doctors";
import { useSessionStore } from "@/lib/stores/session";
import type { Appointment } from "@/types/scheduling";

type TodayVisit = Appointment & { startsAt: string; endsAt: string; sessionId: string };

/** Today's visits that can still be checked in for (not cancelled, session not over). */
export function todaysVisits(rows: Appointment[] | undefined, now: Date = new Date()): TodayVisit[] {
  return (rows ?? []).flatMap((visit) =>
    visit.status === "upcoming" &&
    visit.sessionId &&
    !visit.sessionCancelled &&
    visit.startsAt &&
    visit.endsAt &&
    isSameDay(parseISO(visit.startsAt), now) &&
    !isPast(parseISO(visit.endsAt))
      ? [{ ...visit, startsAt: visit.startsAt, endsAt: visit.endsAt, sessionId: visit.sessionId }]
      : [],
  );
}

interface CheckInHubProps {
  /** Code from a scanned poster link, passed on to the typed-code screen. */
  code?: string | null;
}

/** Today's visits with their check-in state: when it opens, scan or type the code, or the live ticket. */
export function CheckInHub({ code }: CheckInHubProps) {
  const userId = useSessionStore((state) => state.session?.userId);
  const appointmentsQuery = usePatientAppointments(userId);
  const beneficiariesQuery = useBeneficiaries(userId);
  const doctorsQuery = useDoctors();
  const todays = useMemo(() => todaysVisits(appointmentsQuery.data), [appointmentsQuery.data]);

  const nameOf = (beneficiaryId: string) =>
    beneficiariesQuery.data?.find((row) => row.id === beneficiaryId)?.displayName ?? "Patient";
  const doctorOf = (doctorId: string) => doctorsQuery.data?.find((row) => row.id === doctorId)?.name ?? "Doctor";

  if (appointmentsQuery.data === undefined && appointmentsQuery.isPending) {
    return <VisitListSkeleton count={1} />;
  }
  if (appointmentsQuery.data === undefined && appointmentsQuery.isError) {
    return (
      <ErrorState
        message="We couldn't load today's visits. Check your connection and try again."
        onRetry={() => void appointmentsQuery.refetch()}
      />
    );
  }
  if (todays.length === 0) {
    return (
      <EmptyState
        actionLabel="Go to My visits"
        message="You have no visit to check in for today. On the day of a visit, check in here when you reach reception."
        onAction={() => router.navigate("/visits")}
        title="Nothing to check in for today"
      />
    );
  }

  return (
    <View className="gap-6">
      <RefreshErrorNotice message={appointmentsQuery.isError ? "We couldn't refresh today's visits." : null} />
      {todays.length > 1 ? (
        <Text tone="muted" variant="body-lg">
          You have {todays.length} visits today. Check in for the one you&apos;re at.
        </Text>
      ) : null}
      {todays.map((visit) => (
        <View key={visit.id} className="gap-3">
          <VisitCard
            beneficiaryName={nameOf(visit.beneficiaryId)}
            dbStatus={visit.dbStatus}
            doctorName={doctorOf(visit.doctorId)}
            endsAt={visit.endsAt}
            onPress={() => router.push({ pathname: "/visit/[id]", params: { id: visit.id } })}
            progress={visit}
            room={visit.room}
            startsAt={visit.startsAt}
            status={visit.status}
          />
          <QueueStatusCard
            onScan={canScanQr ? () => router.push({ pathname: "/visit/[id]/scan", params: { id: visit.id } }) : undefined}
            onTypeCode={() =>
              router.push({ pathname: "/visit/[id]/code", params: code ? { id: visit.id, code } : { id: visit.id } })
            }
            room={visit.room}
            visit={visit}
          />
        </View>
      ))}
    </View>
  );
}
