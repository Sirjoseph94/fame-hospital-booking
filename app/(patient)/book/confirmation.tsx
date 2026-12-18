import { useEffect, useState, type ReactNode } from "react";
import { AccessibilityInfo, ScrollView, View } from "react-native";
import { router } from "expo-router";
import { differenceInMinutes, format, parseISO } from "date-fns";
import { CalendarPlus, Check, ListOrdered } from "lucide-react-native";

import { BookingStep } from "@/components/patient/booking-flow-shell";
import { SummaryRow } from "@/components/patient/summary-row";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SchedulingStatePanel } from "@/components/ui/scheduling-state-panel";
import { StickyFooter } from "@/components/ui/sticky-footer";
import { Text } from "@/components/ui/text";
import { checkInOpensAt } from "@/lib/check-in";
import { firstName, useBookingPatient } from "@/lib/hooks/use-booking-patient";
import { useBookSession } from "@/lib/queries/appointments";
import { useHospitalInfo } from "@/lib/queries/hospital-info";
import { useHospitalSettings } from "@/lib/queries/hospital-settings";
import { useJoinWaitlist } from "@/lib/queries/visit-flow";
import { exportAppointmentToCalendar } from "@/lib/services/calendarExport";
import { SchedulingError, type SchedulingErrorCode } from "@/lib/services/scheduling";
import { formatRoom, formatSessionDay, formatSessionTimes } from "@/lib/session-groups";
import { useBookingStore, type DraftSession } from "@/lib/stores/booking";
import { useSessionStore } from "@/lib/stores/session";
import { colors } from "@/lib/theme-colors";
import type { Appointment } from "@/types/scheduling";

const ARRIVAL_NOTE =
  "Patients are seen in order of arrival during the session. When you arrive, check in with the app by scanning the code at reception.";

const DEFAULT_CHECK_IN_OPENS_MINUTES = 120;

type Result = { kind: "booked"; appointment: Appointment } | { kind: "waitlisted"; position: number };

function ordinal(n: number): string {
  const suffix =
    n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${suffix}`;
}

function changeStep(pathname: "/book/who" | "/book/doctor" | "/book/session" | "/book/intake") {
  router.push({ pathname, params: { change: "1" } });
}

/** Booking step 5: check the answers, then book a place (or join the waitlist of a full session). */
export default function BookConfirmationScreen() {
  const session = useSessionStore((state) => state.session);
  const draft = useBookingStore();
  const setDraftSession = useBookingStore((state) => state.setSession);
  const patient = useBookingPatient();
  const settings = useHospitalSettings().data;
  const bookSession = useBookSession();
  const joinWaitlist = useJoinWaitlist();
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<SchedulingErrorCode | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [resultSession, setResultSession] = useState<DraftSession | null>(null);

  const waitlistMode = Boolean(draft.session?.full);
  const submitting = bookSession.isPending || joinWaitlist.isPending;
  const patientName = patient.name ?? "you";
  const opensMinutes = settings?.checkInOpensMinutes ?? DEFAULT_CHECK_IN_OPENS_MINUTES;

  const incomplete = !draft.doctorId || !draft.beneficiaryId;
  useEffect(() => {
    if (incomplete && !result) {
      const task = setTimeout(() => router.replace("/"), 0);
      return () => clearTimeout(task);
    }
  }, [incomplete, result]);

  const submit = async () => {
    if (!session || !draft.beneficiaryId || !draft.session || submitting) {
      return;
    }
    setError(null);
    setErrorCode(null);
    try {
      if (draft.session.full) {
        const { position } = await joinWaitlist.mutateAsync({
          sessionId: draft.session.id,
          beneficiaryId: draft.beneficiaryId,
          reason: draft.reason,
          notes: draft.notes,
        });
        setResultSession(draft.session);
        setResult({ kind: "waitlisted", position });
        AccessibilityInfo.announceForAccessibility("You're on the waitlist.");
      } else {
        const appointment = await bookSession.mutateAsync({
          accountHolderId: session.userId,
          beneficiaryId: draft.beneficiaryId,
          sessionId: draft.session.id,
          reason: draft.reason,
          notes: draft.notes,
        });
        setResultSession(draft.session);
        setResult({ kind: "booked", appointment });
        AccessibilityInfo.announceForAccessibility("Your appointment is booked.");
      }
    } catch (cause) {
      const message =
        cause instanceof SchedulingError
          ? cause.message
          : draft.session.full
            ? "We couldn't add you to the waitlist."
            : "We couldn't book this session.";
      setError(message);
      setErrorCode(cause instanceof SchedulingError ? cause.code : null);
      AccessibilityInfo.announceForAccessibility(message);
    }
  };

  if (result && resultSession) {
    return result.kind === "booked" ? (
      <BookedResult
        appointment={result.appointment}
        doctorName={draft.doctorName ?? "your doctor"}
        opensMinutes={opensMinutes}
        patientName={patientName}
        remindersEnabled={Boolean(settings?.remindersEnabled)}
        session={resultSession}
      />
    ) : (
      <WaitlistResult
        doctorName={draft.doctorName ?? "your doctor"}
        patientName={patientName}
        position={result.position}
        session={resultSession}
      />
    );
  }

  const sessionWhen = draft.session ? `${formatSessionDay(draft.session)}, ${formatSessionTimes(draft.session)}` : "Not chosen yet";
  const opensAt = draft.session ? checkInOpensAt(draft.session.startsAt, opensMinutes) : null;
  const note = [draft.reason.trim(), draft.notes.trim()].filter(Boolean).join(" · ");

  return (
    <BookingStep
      footer={
        <Button
          disabled={!draft.session}
          disabledHint="Choose a session"
          label={waitlistMode ? "Join the waitlist" : "Book appointment"}
          loading={submitting}
          loadingLabel={waitlistMode ? "Joining the waitlist…" : "Booking your appointment…"}
          onPress={() => void submit()}
        />
      }
      title={waitlistMode ? "Join the waitlist" : "Check and book"}
    >
      <Card className="py-1">
        <SummaryRow label="For" onChange={() => changeStep("/book/who")} value={patient.name ?? "…"} />
        <SummaryRow label="Doctor" onChange={() => changeStep("/book/doctor")} value={draft.doctorName ?? "…"} />
        <SummaryRow
          detail={
            draft.session?.room ? (
              <Text tone="muted" variant="body">
                {formatRoom(draft.session.room)}
              </Text>
            ) : null
          }
          label="Session"
          onChange={() => changeStep("/book/session")}
          value={sessionWhen}
        />
        <SummaryRow
          changeLabel={note ? "Change" : "Add"}
          label="Note for the doctor"
          last
          onChange={() => changeStep("/book/intake")}
          value={note || "None"}
        />
      </Card>

      {waitlistMode ? (
        <View className="gap-1 rounded-card bg-prep-bg p-4">
          <Text accessibilityRole="header" bold tone="prep" variant="body-lg">
            This session is full
          </Text>
          <Text tone="prep" variant="body">
            Join the waitlist and we&apos;ll book {patient.isSelf ? "you" : firstName(patientName)} automatically if a
            place frees up, then let you know.
            {draft.session?.waitlistCount
              ? ` ${draft.session.waitlistCount} ${draft.session.waitlistCount === 1 ? "person is" : "people are"} already waiting.`
              : ""}
          </Text>
        </View>
      ) : null}

      <View className="gap-1 rounded-card bg-primary-tint p-4">
        <Text accessibilityRole="header" bold tone="primary" variant="body-lg">
          How the queue works
        </Text>
        <Text variant="body">
          First come, first served. Your place in the queue is set when you check in, not when you book.
        </Text>
        {opensAt ? (
          <Text variant="body">Check-in opens at {format(opensAt, "h:mm a")} on the day.</Text>
        ) : null}
      </View>

      {error ? (
        <SchedulingStatePanel
          code={errorCode ?? undefined}
          message={error}
          onRepick={() => {
            setDraftSession(null);
            changeStep("/book/session");
          }}
          onRetry={errorCode === "NETWORK_ERROR" ? () => void submit() : undefined}
          title={waitlistMode ? "Couldn't join the waitlist" : "Couldn't book this appointment"}
        />
      ) : null}
    </BookingStep>
  );
}

function ResultHeader({ title, message }: { title: string; message: string }) {
  return (
    <View className="gap-3">
      <View
        aria-hidden
        className="h-16 w-16 items-center justify-center rounded-full bg-primary"
        importantForAccessibility="no"
      >
        <Check color={colors.surface} size={34} strokeWidth={3} />
      </View>
      <Text accessibilityRole="header" variant="display">
        {title}
      </Text>
      <Text tone="muted" variant="body-lg">
        {message}
      </Text>
    </View>
  );
}

function SessionTicket({
  session,
  doctorName,
  patientName,
  footer,
}: {
  session: DraftSession;
  doctorName: string;
  patientName: string;
  footer?: string;
}) {
  return (
    <View className="overflow-hidden rounded-panel border border-line bg-surface">
      <View className="gap-1 bg-primary-tint px-5 py-4">
        <Text bold tone="primary" variant="overline">
          {formatSessionDay(session)}
        </Text>
        <Text selectable variant="title">
          {formatSessionTimes(session)}
        </Text>
      </View>
      <View className="gap-1 border-t border-dashed border-line-strong px-5 py-4">
        <Text bold selectable variant="body-lg">
          {doctorName}
          {session.room ? ` · ${formatRoom(session.room)}` : ""}
        </Text>
        <Text selectable tone="muted" variant="body">
          For {patientName}
        </Text>
        {footer ? (
          <Text selectable tone="muted" variant="caption">
            {footer}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function ResultScreen({ children, footer }: { children: ReactNode; footer: ReactNode }) {
  return (
    <View className="flex-1 bg-paper">
      <ScrollView className="flex-1" contentContainerClassName="w-full max-w-patient gap-6 self-center px-4 pb-8 pt-10">
        {children}
      </ScrollView>
      <StickyFooter>{footer}</StickyFooter>
    </View>
  );
}

function BookedResult({
  appointment,
  session,
  doctorName,
  patientName,
  opensMinutes,
  remindersEnabled,
}: {
  appointment: Appointment;
  session: DraftSession;
  doctorName: string;
  patientName: string;
  opensMinutes: number;
  remindersEnabled: boolean;
}) {
  const { data: hospitalInfo } = useHospitalInfo();
  const resetBookingDraft = useBookingStore((state) => state.resetBookingDraft);
  const [calendarMessage, setCalendarMessage] = useState<string | null>(null);
  const visitWindow = appointment.startsAt && appointment.endsAt
    ? { ...session, startsAt: appointment.startsAt, endsAt: appointment.endsAt, room: appointment.room ?? session.room }
    : session;
  const opensAt = checkInOpensAt(visitWindow.startsAt, opensMinutes);
  const who = patientName === "you" ? "you" : firstName(patientName);

  const addToCalendar = async () => {
    const outcome = await exportAppointmentToCalendar({
      appointmentId: appointment.id,
      title: `Clinic with ${doctorName}`,
      startsAt: visitWindow.startsAt,
      durationMin: Math.max(differenceInMinutes(parseISO(visitWindow.endsAt), parseISO(visitWindow.startsAt)), 15),
      type: appointment.type,
      room: visitWindow.room,
      note: ARRIVAL_NOTE,
      hospitalName: hospitalInfo?.name,
      hospitalAddress: hospitalInfo?.address,
    });
    const text = outcome.ok ? "Added to your calendar." : outcome.message;
    setCalendarMessage(text);
    AccessibilityInfo.announceForAccessibility(text);
  };

  return (
    <ResultScreen
      footer={
        <>
          <Button icon={CalendarPlus} label="Add to my calendar" onPress={() => void addToCalendar()} variant="secondary" />
          <Button
            label="Done"
            onPress={() => {
              resetBookingDraft();
              router.replace("/");
            }}
          />
        </>
      }
    >
      <ResultHeader
        message={
          remindersEnabled
            ? `We'll remind ${who} the evening before and on the day.`
            : "You'll find it in My visits."
        }
        title="Your appointment is booked"
      />
      <SessionTicket
        doctorName={doctorName}
        footer={`Booking reference: ${appointment.id.slice(0, 8).toUpperCase()}`}
        patientName={patientName}
        session={visitWindow}
      />
      <View className="gap-1 rounded-card bg-primary-tint p-4">
        <Text bold tone="primary" variant="body-lg">
          Check-in opens at {format(opensAt, "h:mm a")}
        </Text>
        <Text variant="body">{ARRIVAL_NOTE}</Text>
      </View>
      {calendarMessage ? (
        <Text accessibilityLiveRegion="polite" variant="body">
          {calendarMessage}
        </Text>
      ) : null}
      <Button
        label="View this visit"
        onPress={() => {
          resetBookingDraft();
          router.replace({ pathname: "/visit/[id]", params: { id: appointment.id } });
        }}
        variant="ghost"
      />
    </ResultScreen>
  );
}

function WaitlistResult({
  session,
  doctorName,
  patientName,
  position,
}: {
  session: DraftSession;
  doctorName: string;
  patientName: string;
  position: number;
}) {
  const resetBookingDraft = useBookingStore((state) => state.resetBookingDraft);
  const who = patientName === "you" ? "you" : firstName(patientName);
  return (
    <ResultScreen
      footer={
        <>
          <Button
            icon={ListOrdered}
            label="See my waitlists"
            onPress={() => {
              resetBookingDraft();
              router.replace("/visits");
            }}
            variant="secondary"
          />
          <Button
            label="Done"
            onPress={() => {
              resetBookingDraft();
              router.replace("/");
            }}
          />
        </>
      }
    >
      <ResultHeader
        message={`${position === 1 ? "You're first" : `You're ${ordinal(position)}`} on the waitlist. If a place frees up, we'll book ${who} automatically and send a notification.`}
        title="You're on the waitlist"
      />
      <SessionTicket doctorName={doctorName} patientName={patientName} session={session} />
    </ResultScreen>
  );
}
