import { useState } from "react";
import { RefreshControl, View } from "react-native";
import { addDays, format, parseISO, subDays } from "date-fns";
import { router } from "expo-router";
import { ChevronLeft, ChevronRight, Plus, Printer } from "lucide-react-native";

import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AdminScreen } from "@/components/admin/admin-screen";
import { AdminStatusChip } from "@/components/admin/admin-status-chip";
import { CapacityBar } from "@/components/admin/capacity-bar";
import { NewSessionDialog } from "@/components/admin/new-session-dialog";
import { StatusBanner } from "@/components/admin/status-banner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { RefreshErrorNotice } from "@/components/ui/refresh-error-notice";
import { CardSkeleton } from "@/components/ui/skeleton";
import { Text } from "@/components/ui/text";
import { capacityLine, dayTotals, formatSessionRange, repeatRule, sessionRunState, type SessionRunState } from "@/lib/admin-sessions";
import { checkInOpensAt } from "@/lib/check-in";
import { useHospitalClock } from "@/lib/hooks/use-hospital-clock";
import { useSessionCancellations, useSessionSeries } from "@/lib/queries/admin-console";
import { useDoctorRoster } from "@/lib/queries/doctors";
import { useHospitalSettings } from "@/lib/queries/hospital-settings";
import { useSessionsOnDate } from "@/lib/queries/sessions";
import { useSessionProgress } from "@/lib/queries/visit-flow";
import { queryKeys } from "@/lib/query/keys";
import { useRefreshOnFocus } from "@/lib/query/use-refresh-on-focus";
import type { SessionCancellation, SessionSeries } from "@/lib/services/admin-console";
import { SchedulingError } from "@/lib/services/scheduling";
import { formatRoom, placesLeftLabel } from "@/lib/session-groups";
import type { ClinicSession, SessionProgress } from "@/types/scheduling";

function errorText(cause: unknown, fallback: string): string {
  return cause instanceof SchedulingError ? cause.message : fallback;
}

/** "8 bookings cancelled · 6 of 7 patients told, 1 not reached". */
function cancellationLine(cancellation: SessionCancellation): string {
  const told = `${cancellation.patientsNotified} of ${cancellation.patientsToNotify} patient${cancellation.patientsToNotify === 1 ? "" : "s"} notified`;
  const extra = [
    cancellation.patientsPending > 0 ? `${cancellation.patientsPending} still sending` : null,
    cancellation.patientsNotReached > 0 ? `${cancellation.patientsNotReached} not reached` : null,
  ].filter(Boolean);
  return [
    `${cancellation.cancelledBookings} booking${cancellation.cancelledBookings === 1 ? "" : "s"} cancelled`,
    extra.length > 0 ? `${told} (${extra.join(", ")})` : told,
  ].join(" · ");
}

function Tile({ label, value, tone }: { label: string; value: number; tone?: "danger" }) {
  return (
    <View accessibilityLabel={`${label}: ${value}`} className="min-w-col-sm flex-1 gap-0.5 rounded-control bg-paper px-3 py-2">
      <Text bold tone={tone === "danger" && value > 0 ? "danger" : "ink"} variant="sheet-title">
        {value}
      </Text>
      <Text numberOfLines={1} tone="muted" variant="caption">
        {label}
      </Text>
    </View>
  );
}

function statusChip(state: SessionRunState, session: ClinicSession) {
  switch (state) {
    case "running":
      return <AdminStatusChip status="running" />;
    case "upcoming":
      return <AdminStatusChip label={`Starts ${format(parseISO(session.startsAt), "HH:mm")}`} status="starts" />;
    case "cancelled":
      return <AdminStatusChip status="session-cancelled" />;
    default:
      return <AdminStatusChip label="Ended" status="booked" />;
  }
}

interface SessionCardProps {
  session: ClinicSession;
  progress?: SessionProgress;
  doctorName: string;
  specialty?: string;
  state: SessionRunState;
  checkInOpensMinutes: number;
  now: Date;
  series?: SessionSeries;
  cancellation?: SessionCancellation;
}

/** One session today: who, where, how full, and what's happening in it. */
function SessionCard({
  session,
  progress,
  doctorName,
  specialty,
  state,
  checkInOpensMinutes,
  now,
  series,
  cancellation,
}: SessionCardProps) {
  const opensAt = checkInOpensAt(session.startsAt, checkInOpensMinutes);
  const openQueue = () =>
    state === "running"
      ? router.push({ pathname: "/reception", params: { session: session.id } })
      : router.push({ pathname: "/session/[id]", params: { id: session.id } });

  return (
    <Card className="min-w-col-xl flex-1 gap-3 p-5">
      <View className="flex-row items-start justify-between gap-3">
        <View className="min-w-0 flex-1 gap-0.5">
          <Text accessibilityRole="header" bold selectable variant="body-lg">
            {doctorName}
          </Text>
          <Text tone="muted" variant="caption">
            {[specialty, session.room ? formatRoom(session.room) : null].filter(Boolean).join(" · ") || "No room set"}
          </Text>
          <Text variant="body-compact">
            {formatSessionRange(session)}
            {series ? ` · ${repeatRule(series)}` : ""}
          </Text>
        </View>
        {statusChip(state, session)}
      </View>

      <CapacityBar
        booked={session.bookedCount}
        capacity={session.capacity}
        label={capacityLine(session.bookedCount, session.capacity, state === "cancelled" ? 0 : session.waitlistCount)}
        muted={state === "cancelled"}
      />

      {state === "running" && progress ? (
        <>
          <View className="flex-row flex-wrap gap-2">
            <Tile label="Waiting" value={progress.waiting} />
            <Tile label="With doctor" value={progress.withDoctor} />
            <Tile label="Seen" value={progress.seen} />
            <Tile label="No-show" tone="danger" value={progress.noShow} />
          </View>
          <Button label="Open reception queue" onPress={openQueue} size="compact" />
        </>
      ) : null}

      {state === "upcoming" ? (
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <Text tone="muted" variant="body-compact">
            {now.getTime() >= opensAt.getTime() ? "Check-in is open" : `Check-in opens at ${format(opensAt, "HH:mm")}`} ·{" "}
            {placesLeftLabel(session.placesLeft).toLowerCase()}
          </Text>
          <Button label="Open queue" onPress={openQueue} size="compact" variant="ghost" />
        </View>
      ) : null}

      {state === "ended" && progress ? (
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <Text tone="muted" variant="body-compact">
            Seen {progress.seen} · No-shows {progress.noShow}
          </Text>
          <Button label="Open queue" onPress={openQueue} size="compact" variant="ghost" />
        </View>
      ) : null}

      {state === "cancelled" ? (
        <View className="gap-1">
          <Text variant="body-compact">
            {session.cancelReason ? `Reason patients saw: “${session.cancelReason}”` : "No reason was given to patients."}
          </Text>
          {cancellation ? (
            <Text tone="muted" variant="caption">
              {cancellationLine(cancellation)}
            </Text>
          ) : progress && progress.cancelled > 0 ? (
            <Text tone="muted" variant="caption">
              {progress.cancelled === 1 ? "1 booking was cancelled." : `${progress.cancelled} bookings were cancelled.`}
            </Text>
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}

/** Admin home: every session on a day (today by default), live counts and the new-session dialog. */
export default function AdminDashboardScreen() {
  const { now, todayYmd } = useHospitalClock();
  const [pickedYmd, setPickedYmd] = useState<string | null>(null);
  const dateYmd = pickedYmd ?? todayYmd;
  const isToday = dateYmd === todayYmd;
  const [newSessionOpen, setNewSessionOpen] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const sessionsQuery = useSessionsOnDate(dateYmd);
  const progressQuery = useSessionProgress(dateYmd, { live: isToday });
  const rosterQuery = useDoctorRoster();
  const seriesQuery = useSessionSeries(dateYmd);
  const cancellationsQuery = useSessionCancellations(dateYmd);
  const checkInOpensMinutes = useHospitalSettings().data?.checkInOpensMinutes ?? 120;
  useRefreshOnFocus([queryKeys.sessions.day(dateYmd), queryKeys.sessionProgress(dateYmd)]);

  const sessions = [...(sessionsQuery.data ?? [])].sort((left, right) => left.startsAt.localeCompare(right.startsAt));
  const progressById = new Map((progressQuery.data ?? []).map((row) => [row.sessionId, row]));
  const doctorById = new Map((rosterQuery.data ?? []).map((doctor) => [doctor.id, doctor]));
  const totals = dayTotals(progressQuery.data ?? []);

  const shiftDay = (days: number) => {
    const base = parseISO(`${dateYmd}T12:00:00`);
    const next = format(days > 0 ? addDays(base, days) : subDays(base, -days), "yyyy-MM-dd");
    setPickedYmd(next === todayYmd ? null : next);
  };

  const refresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([sessionsQuery.refetch(), progressQuery.refetch(), cancellationsQuery.refetch()]);
    } finally {
      setRefreshing(false);
    }
  };

  const dayLabel = format(parseISO(`${dateYmd}T12:00:00`), "EEEE d MMMM");

  return (
    <AdminScreen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
      <AdminPageHeader
        actions={
          <>
            <Button icon={Printer} label="Check-in poster" onPress={() => router.navigate("/settings")} size="compact" variant="secondary" />
            <Button icon={Plus} label="New session" onPress={() => setNewSessionOpen(true)} size="compact" />
          </>
        }
        overline={isToday ? `${dayLabel} · live` : dayLabel}
        title={isToday ? "Today's sessions" : "Sessions"}
      />
      <View className="flex-row flex-wrap items-center gap-2">
        <Button accessibilityLabel="Previous day" icon={ChevronLeft} label="Previous day" onPress={() => shiftDay(-1)} size="compact" variant="ghost" />
        {!isToday ? <Button label="Back to today" onPress={() => setPickedYmd(null)} size="compact" variant="secondary" /> : null}
        <Button accessibilityLabel="Next day" icon={ChevronRight} label="Next day" onPress={() => shiftDay(1)} size="compact" variant="ghost" />
      </View>
      <StatusBanner message={banner} onDismiss={() => setBanner(null)} />

      {sessionsQuery.isPending ? (
        <View className="gap-4">
          <CardSkeleton lines={2} />
          <CardSkeleton lines={4} />
        </View>
      ) : sessionsQuery.isError && !sessionsQuery.data ? (
        <ErrorState message={errorText(sessionsQuery.error, "Could not load the sessions.")} onRetry={() => void sessionsQuery.refetch()} />
      ) : (
        <>
          <RefreshErrorNotice
            message={
              sessionsQuery.isError
                ? errorText(sessionsQuery.error, "Could not refresh the sessions.")
                : progressQuery.isError
                  ? errorText(progressQuery.error, "Could not refresh the counts.")
                  : null
            }
          />
          {sessions.length > 0 ? (
            <Card className="flex-row flex-wrap gap-2 p-3">
              <Tile label="Places booked" value={totals.booked} />
              <Tile label="Waiting now" value={totals.waiting} />
              <Tile label="With a doctor" value={totals.withDoctor} />
              <Tile label="Seen" value={totals.seen} />
              <Tile label="No-shows" tone="danger" value={totals.noShow} />
            </Card>
          ) : null}

          {sessions.length === 0 ? (
            <EmptyState
              actionLabel="New session"
              message={isToday ? "No sessions today." : "No sessions on this day."}
              onAction={() => setNewSessionOpen(true)}
            />
          ) : (
            <View className="flex-row flex-wrap gap-4">
              {sessions.map((session) => {
                const doctor = doctorById.get(session.doctorId);
                return (
                  <SessionCard
                    key={session.id}
                    checkInOpensMinutes={checkInOpensMinutes}
                    doctorName={doctor?.name ?? "Doctor"}
                    now={now}
                    cancellation={cancellationsQuery.data?.get(session.id)}
                    progress={progressById.get(session.id)}
                    series={seriesQuery.data?.get(session.id)}
                    session={session}
                    specialty={doctor?.specialty}
                    state={sessionRunState(session, now)}
                  />
                );
              })}
            </View>
          )}
          {!isToday && dateYmd < todayYmd ? (
            <Text tone="muted" variant="caption">
              Past days show final counts. No-shows are recorded automatically after each session if that&apos;s turned on in Settings.
            </Text>
          ) : null}
        </>
      )}

      <NewSessionDialog
        key={dateYmd}
        initialDateYmd={dateYmd < todayYmd ? todayYmd : dateYmd}
        onCreated={setBanner}
        onOpenChange={setNewSessionOpen}
        open={newSessionOpen}
      />
    </AdminScreen>
  );
}
