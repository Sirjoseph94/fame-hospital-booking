import { useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, View } from "react-native";
import { router } from "expo-router";
import { format, parseISO } from "date-fns";

import { BookingStep } from "@/components/patient/booking-flow-shell";
import { returnToSummary, useChangeMode } from "@/components/patient/booking-step-header";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { EmptyState } from "@/components/ui/empty-state";
import { RefreshErrorNotice } from "@/components/ui/refresh-error-notice";
import { SchedulingStatePanel } from "@/components/ui/scheduling-state-panel";
import { SessionOption } from "@/components/ui/session-option";
import { SessionListSkeleton } from "@/components/ui/skeleton";
import { Text } from "@/components/ui/text";
import { useHospitalSettings } from "@/lib/queries/hospital-settings";
import { useBookableSessions } from "@/lib/queries/sessions";
import { SchedulingError } from "@/lib/services/scheduling";
import { groupSessionsByDate } from "@/lib/session-groups";
import { useBookingStore } from "@/lib/stores/booking";
import type { ClinicSession } from "@/types/scheduling";

const EMPTY_SESSIONS: ClinicSession[] = [];

function sessionsErrorMessage(cause: unknown): string {
  return cause instanceof SchedulingError ? cause.message : "We couldn't load this doctor's sessions.";
}

function waitlistNote(session: ClinicSession): string {
  const waiting =
    session.waitlistCount > 0
      ? ` ${session.waitlistCount} ${session.waitlistCount === 1 ? "person is" : "people are"} waiting.`
      : "";
  return `Full: join the waitlist. We'll book you automatically if a place frees up.${waiting}`;
}

/** Booking step 3: pick a clinic session; full sessions offer the waitlist. */
export default function BookSessionScreen() {
  const changing = useChangeMode();
  const doctorId = useBookingStore((state) => state.doctorId);
  const doctorName = useBookingStore((state) => state.doctorName);
  const draftSession = useBookingStore((state) => state.session);
  const skipIntake = useBookingStore((state) => state.skipIntake);
  const setSession = useBookingStore((state) => state.setSession);
  const beneficiaryId = useBookingStore((state) => state.beneficiaryId);
  const waitlistEnabled = useHospitalSettings().data?.waitlistEnabled ?? true;

  const sessionsQuery = useBookableSessions(doctorId ?? undefined);
  const sessions = sessionsQuery.data ?? EMPTY_SESSIONS;
  const sections = useMemo(() => groupSessionsByDate(sessions), [sessions]);
  const initialLoading = sessionsQuery.data === undefined && sessionsQuery.isPending;
  const blockingError = sessionsQuery.isError && sessionsQuery.data === undefined ? sessionsQuery.error : null;

  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const draftDay = sessions.find((row) => row.id === draftSession?.id)?.dateYmd;
  const day =
    [pickedDay, draftDay].find((key) => key && sections.some((section) => section.dateKey === key)) ??
    sections[0]?.dateKey ??
    null;
  const daySessions = sections.find((section) => section.dateKey === day)?.sessions ?? EMPTY_SESSIONS;
  const selectedId = pickedId ?? draftSession?.id ?? null;
  const selected = sessions.find((row) => row.id === selectedId) ?? null;
  const canChoose = (session: ClinicSession) => session.isBookable || (waitlistEnabled && Boolean(beneficiaryId));

  const didRedirect = useRef(false);
  useEffect(() => {
    if (!doctorId && !didRedirect.current) {
      didRedirect.current = true;
      router.replace("/");
    }
  }, [doctorId]);

  const continueBooking = () => {
    if (!selected || !canChoose(selected)) return;
    setSession({
      id: selected.id,
      startsAt: selected.startsAt,
      endsAt: selected.endsAt,
      room: selected.room,
      full: !selected.isBookable,
      waitlistCount: selected.waitlistCount,
    });
    if (changing) {
      returnToSummary();
    } else {
      router.push(skipIntake ? "/book/confirmation" : "/book/intake");
    }
  };

  return (
    <BookingStep
      footer={
        <Button
          disabled={!selected || !canChoose(selected)}
          disabledHint="Choose a session"
          label={selected && !selected.isBookable ? "Continue to the waitlist" : changing ? "Save" : "Continue"}
          onPress={continueBooking}
        />
      }
      subtitle={doctorName ? `With ${doctorName}` : undefined}
      title="Choose a session"
    >
      <Text tone="muted" variant="body">
        Patients are seen in order of arrival during the session, so there is no fixed appointment time.
      </Text>

      {initialLoading ? (
        <SessionListSkeleton />
      ) : blockingError ? (
        <SchedulingStatePanel message={sessionsErrorMessage(blockingError)} onRetry={() => void sessionsQuery.refetch()} />
      ) : sections.length === 0 ? (
        <EmptyState
          actionLabel="Choose another doctor"
          message="This doctor has no sessions open for booking yet. Try another doctor, or check back later."
          onAction={() => router.back()}
          title="No sessions yet"
        />
      ) : (
        <>
          <RefreshErrorNotice message={sessionsQuery.isError ? sessionsErrorMessage(sessionsQuery.error) : null} />
          <ScrollView
            horizontal
            accessibilityLabel="Choose a day"
            accessibilityRole="radiogroup"
            contentContainerClassName="gap-2"
            showsHorizontalScrollIndicator={false}
          >
            {sections.map((section) => {
              const date = parseISO(`${section.dateKey}T12:00:00`);
              const allFull = section.sessions.every((row) => !row.isBookable);
              return (
                <Chip
                  key={section.dateKey}
                  accessibilityLabel={`${format(date, "EEEE d MMMM")}${allFull ? ", full" : ""}`}
                  label={format(date, "EEE")}
                  onPress={() => setPickedDay(section.dateKey)}
                  selected={section.dateKey === day}
                  size="large"
                  sublabel={format(date, "d")}
                />
              );
            })}
          </ScrollView>

          <View accessibilityLabel="Sessions" accessibilityRole="radiogroup" className="gap-3">
            {day ? (
              <Text accessibilityRole="header" bold variant="body-lg">
                {format(parseISO(`${day}T12:00:00`), "EEEE d MMMM")}
              </Text>
            ) : null}
            {daySessions.map((session) => (
              <SessionOption
                key={session.id}
                disabled={!canChoose(session)}
                note={session.isBookable ? undefined : waitlistEnabled ? waitlistNote(session) : undefined}
                onPress={() => setPickedId(session.id)}
                selected={session.id === selectedId}
                session={session}
              />
            ))}
          </View>
        </>
      )}
    </BookingStep>
  );
}
