import { useState } from "react";
import { RefreshControl, View } from "react-native";
import { format, parseISO } from "date-fns";
import { router, useLocalSearchParams } from "expo-router";

import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AdminScreen } from "@/components/admin/admin-screen";
import { AdminStatusChip, type AdminStatus } from "@/components/admin/admin-status-chip";
import { FilterPills } from "@/components/admin/filter-pills";
import { StatusBanner } from "@/components/admin/status-banner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { FormTextInput } from "@/components/ui/form-text-input";
import { RefreshErrorNotice } from "@/components/ui/refresh-error-notice";
import { CardSkeleton } from "@/components/ui/skeleton";
import { Table, type TableColumn } from "@/components/ui/table";
import { Text } from "@/components/ui/text";
import { nextUpcomingSession, runningSessions, sessionName } from "@/lib/admin-sessions";
import { useHospitalClock } from "@/lib/hooks/use-hospital-clock";
import { useReceptionQueue } from "@/lib/queries/admin-console";
import { useDoctorRoster } from "@/lib/queries/doctors";
import { useHospitalSettings } from "@/lib/queries/hospital-settings";
import { useCheckIn, useSessionProgress } from "@/lib/queries/visit-flow";
import { queryKeys } from "@/lib/query/keys";
import { useRefreshOnFocus } from "@/lib/query/use-refresh-on-focus";
import { matchesReceptionSearch, receptionNote } from "@/lib/reception";
import type { QueueState, ReceptionQueueEntry } from "@/lib/services/admin-console";
import { SchedulingError } from "@/lib/services/scheduling";
import { formatRoom } from "@/lib/session-groups";
import { hospitalWallClock } from "@/lib/time-zone";
type ReceptionRow = ReceptionQueueEntry;

const chipByState: Record<QueueState, { status: AdminStatus; label?: string }> = {
  not_arrived: { status: "booked", label: "Not arrived" },
  waiting: { status: "waiting" },
  with_doctor: { status: "with-doctor" },
  seen: { status: "seen" },
  no_show: { status: "no-show" },
};

function errorText(cause: unknown, fallback: string): string {
  return cause instanceof SchedulingError ? cause.message : fallback;
}

/** Reception: today's running sessions, the arrival queue and "Mark arrived". */
export default function AdminReceptionScreen() {
  const params = useLocalSearchParams<{ session?: string }>();
  const { now, todayYmd } = useHospitalClock();
  const timeZone = useHospitalSettings().data?.timeZone;
  const progressQuery = useSessionProgress(todayYmd, { live: true });
  const rosterQuery = useDoctorRoster();
  const checkIn = useCheckIn();
  const [search, setSearch] = useState("");
  const [banner, setBanner] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const running = runningSessions(progressQuery.data ?? [], now);
  const selected = running.find((session) => session.sessionId === params.session) ?? running[0];
  const queueQuery = useReceptionQueue(selected?.sessionId, { live: true });
  useRefreshOnFocus([queryKeys.sessionProgress(todayYmd), queryKeys.appointments.all]);

  const queue = queueQuery.data;
  const doctorById = new Map((rosterQuery.data ?? []).map((doctor) => [doctor.id, doctor]));
  const doctorName = (doctorId: string) => doctorById.get(doctorId)?.name ?? "Doctor";

  // Already in reception order: with doctor, waiting (arrival), not arrived, seen, no-show.
  const allRows: ReceptionRow[] = queue ?? [];
  const rows = allRows.filter((row) =>
    matchesReceptionSearch({ beneficiaryName: row.patientName, birthYear: row.yearOfBirth?.toString() }, search),
  );

  /** A real instant (e.g. an arrival) as hospital wall-clock "HH:mm". */
  const hospitalTime = (date: Date) => format(timeZone ? hospitalWallClock(timeZone, date) : date, "HH:mm");

  const selectSession = (sessionId: string) => {
    setBanner(null);
    setSearch("");
    router.setParams({ session: sessionId });
  };

  const markArrived = async (row: ReceptionRow) => {
    setBanner(null);
    try {
      const result = await checkIn.mutateAsync({ appointmentId: row.appointmentId });
      setBanner({
        tone: "success",
        message: result.already
          ? `${row.patientName} was already marked as arrived. Queue place ${result.queueNumber}.`
          : `${row.patientName} marked as arrived at ${hospitalTime(new Date())}. Queue place ${result.queueNumber}.`,
      });
    } catch (cause) {
      setBanner({ tone: "error", message: errorText(cause, `Could not mark ${row.patientName} as arrived. Try again.`) });
    }
  };

  const refresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([progressQuery.refetch(), queueQuery.refetch()]);
    } finally {
      setRefreshing(false);
    }
  };

  const columns: TableColumn<ReceptionRow>[] = [
    {
      key: "queue",
      header: "Queue",
      width: "xs",
      render: (row) => (
        <Text bold variant="body">
          {row.checkedInAt && row.queueNumber ? row.queueNumber : "—"}
        </Text>
      ),
    },
    {
      key: "patient",
      header: "Patient",
      width: "lg",
      grow: true,
      render: (row) => {
        const note = receptionNote({
          birthYear: row.yearOfBirth?.toString(),
          relationship: row.relationship,
          accountHolderName: row.holderName ?? "their family",
          accessNeeds: row.accessNeeds,
        });
        return (
          <View className="gap-0.5">
            <Text bold selectable variant="body">
              {row.patientName}
            </Text>
            {note ? (
              <Text selectable tone="muted" variant="caption">
                {note}
              </Text>
            ) : null}
          </View>
        );
      },
    },
    {
      key: "status",
      header: "Status",
      width: "md",
      render: (row) => <AdminStatusChip {...chipByState[row.queueState]} />,
    },
    {
      key: "arrived",
      header: "Arrived",
      width: "sm",
      render: (row) =>
        row.checkedInAt ? (
          <View className="gap-0.5">
            <Text variant="body-compact">{hospitalTime(parseISO(row.checkedInAt))}</Text>
            <Text tone="muted" variant="caption">
              {row.checkedInByStaff ? "Reception" : "Poster"}
            </Text>
          </View>
        ) : (
          <Text tone="muted" variant="body-compact">
            —
          </Text>
        ),
    },
    {
      key: "action",
      header: "Action",
      width: "md",
      align: "end",
      render: (row) =>
        row.queueState === "not_arrived" ? (
          <Button
            accessibilityLabel={`Mark ${row.patientName} arrived`}
            label="Mark arrived"
            loading={checkIn.isPending && checkIn.variables?.appointmentId === row.appointmentId}
            loadingLabel="Marking…"
            disabled={checkIn.isPending}
            onPress={() => void markArrived(row)}
            size="compact"
          />
        ) : null,
    },
  ];

  const nextSession = nextUpcomingSession(progressQuery.data ?? [], now);
  const doctor = selected ? doctorById.get(selected.doctorId) : undefined;

  return (
    <AdminScreen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
      <AdminPageHeader overline={format(now, "EEEE d MMMM")} subtitle="Mark arrivals for today's running sessions" title="Reception" />
      <StatusBanner message={banner?.message} onDismiss={() => setBanner(null)} tone={banner?.tone} />

      {progressQuery.isPending ? (
        <View accessibilityLabel="Loading reception" className="gap-4">
          <CardSkeleton lines={2} />
          <CardSkeleton lines={5} />
        </View>
      ) : progressQuery.isError && !progressQuery.data ? (
        <ErrorState
          message={errorText(progressQuery.error, "Could not load today's sessions.")}
          onRetry={() => void progressQuery.refetch()}
        />
      ) : !selected ? (
        <EmptyState
          actionLabel="See today's sessions"
          message={
            nextSession
              ? `The next session today is ${sessionName(doctorName(nextSession.doctorId), nextSession)}. Its queue opens here when it starts.`
              : "There are no more sessions today."
          }
          onAction={() => router.navigate("/dashboard")}
          title="No session is running right now"
        />
      ) : (
        <>
          <RefreshErrorNotice
            message={
              progressQuery.isError
                ? errorText(progressQuery.error, "Could not refresh today's sessions.")
                : queueQuery.isError && queue
                  ? errorText(queueQuery.error, "Could not refresh the queue.")
                  : null
            }
          />
          <FilterPills
            accessibilityLabel="Running sessions"
            onChange={selectSession}
            pills={running.map((session) => ({
              value: session.sessionId,
              label: sessionName(doctorName(session.doctorId), session),
            }))}
            value={selected.sessionId}
          />

          <Card className="gap-1 p-5">
            <Text accessibilityRole="header" variant="admin-section">
              {sessionName(doctorName(selected.doctorId), selected)}
            </Text>
            <Text tone="muted" variant="body-compact">
              {[
                doctor?.specialty,
                selected.room ? formatRoom(selected.room) : null,
                `${selected.booked} of ${selected.capacity} places booked`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          </Card>

          <FormTextInput
            accessibilityLabel="Search by name or year of birth"
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setSearch}
            placeholder="Search by name or year of birth"
            value={search}
          />

          {queueQuery.isError && !queue ? (
            <ErrorState
              message={errorText(queueQuery.error, "Could not load this session's queue.")}
              onRetry={() => void queueQuery.refetch()}
            />
          ) : !queue ? (
            <CardSkeleton lines={5} />
          ) : (
            <Table
              accessibilityLabel={`Queue for ${sessionName(doctorName(selected.doctorId), selected)}`}
              columns={columns}
              empty={
                <Text tone="muted" variant="body">
                  {allRows.length === 0 ? "No bookings in this session yet." : `Nobody matches “${search.trim()}”.`}
                </Text>
              }
              rowKey={(row) => row.appointmentId}
              rows={rows}
            />
          )}

          <Text tone="muted" variant="caption">
            Queue order is arrival order. Patients who check in with the poster appear automatically.
          </Text>
        </>
      )}
    </AdminScreen>
  );
}
