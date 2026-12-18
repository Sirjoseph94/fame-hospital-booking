import { useEffect, useState } from "react";
import { RefreshControl, View } from "react-native";
import { format, parseISO } from "date-fns";

import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AdminScreen } from "@/components/admin/admin-screen";
import { AdminStatusChip, type AdminStatus } from "@/components/admin/admin-status-chip";
import { FilterPills } from "@/components/admin/filter-pills";
import { StatusBanner } from "@/components/admin/status-banner";
import { MoveSessionSheet } from "@/components/patient/move-session-sheet";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { FormTextInput } from "@/components/ui/form-text-input";
import { RefreshErrorNotice } from "@/components/ui/refresh-error-notice";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { CardSkeleton } from "@/components/ui/skeleton";
import { Table, type TableColumn } from "@/components/ui/table";
import { Text } from "@/components/ui/text";
import { formatSessionRange } from "@/lib/admin-sessions";
import { appointmentNote } from "@/lib/reception";
import { confirmAsync } from "@/lib/confirm";
import { useNow } from "@/lib/hooks/use-now";
import { useAdminAppointmentCounts, useAdminAppointmentList } from "@/lib/queries/admin-console";
import { useCancelAppointment } from "@/lib/queries/appointments";
import { queryKeys } from "@/lib/query/keys";
import { useRefreshOnFocus } from "@/lib/query/use-refresh-on-focus";
import type { AdminAppointment, AdminAppointmentStatus, AdminPeriod } from "@/lib/services/admin-console";
import { SchedulingError } from "@/lib/services/scheduling";

type StatusFilter = AdminAppointmentStatus | "all";

const statusPills: { value: StatusFilter; label: string; countKey: "total" | "booked" | "checkedIn" | "seen" | "noShow" | "cancelled" | "waitlist" }[] = [
  { value: "all", label: "All", countKey: "total" },
  { value: "booked", label: "Booked", countKey: "booked" },
  { value: "checked_in", label: "Checked in", countKey: "checkedIn" },
  { value: "seen", label: "Seen", countKey: "seen" },
  { value: "no_show", label: "No-show", countKey: "noShow" },
  { value: "cancelled", label: "Cancelled", countKey: "cancelled" },
  { value: "waitlist", label: "On waitlist", countKey: "waitlist" },
];

function chipFor(row: AdminAppointment): AdminStatus {
  switch (row.status) {
    case "checked_in":
      return row.calledAt ? "with-doctor" : "checked-in";
    case "no_show":
      return "no-show";
    case "waitlist":
      return "on-waitlist";
    default:
      return row.status;
  }
}

function errorText(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

/** Admin: every booking and waitlist entry by day range and status, with search; change session or cancel. */
export default function AdminAppointmentsScreen() {
  const [period, setPeriod] = useState<AdminPeriod>("today");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [moveTarget, setMoveTarget] = useState<AdminAppointment | null>(null);
  const [banner, setBanner] = useState<{ message: string; tone: "success" | "error" } | null>(null);
  const cancelMutation = useCancelAppointment();
  // Actions disappear once a visit's session has ended.
  const now = useNow(60_000);

  // Search after typing pauses.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(input), 300);
    return () => clearTimeout(timer);
  }, [input]);

  const listQuery = useAdminAppointmentList(period, status === "all" ? null : status, search);
  const countsQuery = useAdminAppointmentCounts(period, search);
  useRefreshOnFocus([queryKeys.appointments.all]);

  const rows = listQuery.data?.pages.flatMap((page) => page.rows) ?? [];
  const counts = countsQuery.data;

  const cancelBooking = async (row: AdminAppointment) => {
    const confirmed = await confirmAsync({
      title: "Cancel this booking?",
      message: `${row.patientName} with ${row.doctorName}, ${format(parseISO(row.sessionDate), "EEE d MMM")}. The patient will be notified.`,
      confirmText: "Cancel booking",
      cancelText: "Keep booking",
      destructive: true,
    });
    if (!confirmed) {
      return;
    }
    setBanner(null);
    try {
      await cancelMutation.mutateAsync(row.id);
      setBanner({ message: `Cancelled ${row.patientName}'s booking.`, tone: "success" });
    } catch (cause) {
      setBanner({
        message: cause instanceof SchedulingError ? cause.message : "Could not cancel the booking.",
        tone: "error",
      });
    }
  };

  const refresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([listQuery.refetch(), countsQuery.refetch()]);
    } finally {
      setRefreshing(false);
    }
  };

  const columns: TableColumn<AdminAppointment>[] = [
    {
      key: "patient",
      header: "Patient",
      width: "lg",
      grow: true,
      render: (row) => {
        const note = appointmentNote(row);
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
      key: "doctor",
      header: "Doctor",
      width: "lg",
      render: (row) => (
        <View className="gap-0.5">
          <Text selectable variant="body-compact">
            {row.doctorName}
          </Text>
          {row.specialty ? (
            <Text tone="muted" variant="caption">
              {row.specialty}
            </Text>
          ) : null}
        </View>
      ),
    },
    {
      key: "when",
      header: "When",
      width: "md",
      render: (row) => (
        <View className="gap-0.5">
          <Text variant="body-compact">{row.sessionDate ? format(parseISO(row.sessionDate), "EEE d MMM") : "—"}</Text>
          {row.startsAt && row.endsAt ? (
            <Text tone="muted" variant="caption">
              {formatSessionRange({ startsAt: row.startsAt, endsAt: row.endsAt })}
            </Text>
          ) : null}
        </View>
      ),
    },
    {
      key: "status",
      header: "Status",
      width: "md",
      render: (row) => <AdminStatusChip status={chipFor(row)} />,
    },
    {
      key: "actions",
      header: "Actions",
      width: "xl",
      align: "end",
      render: (row) =>
        row.kind === "appointment" &&
        (row.status === "booked" || row.status === "checked_in") &&
        row.endsAt &&
        new Date(row.endsAt).getTime() > now ? (
          <View className="flex-row flex-wrap justify-end gap-2">
            {/* Once checked in the visit is in the queue; the server refuses moves. */}
            {row.sessionId && row.status === "booked" ? (
              <Button
                accessibilityLabel={`Change session for ${row.patientName}`}
                label="Change session"
                onPress={() => setMoveTarget(row)}
                size="compact"
                variant="secondary"
              />
            ) : null}
            <Button
              accessibilityLabel={`Cancel booking for ${row.patientName}`}
              disabled={cancelMutation.isPending}
              label="Cancel"
              loading={cancelMutation.isPending && cancelMutation.variables === row.id}
              onPress={() => void cancelBooking(row)}
              size="compact"
              variant="danger-outline"
            />
          </View>
        ) : null,
    },
  ];

  return (
    <AdminScreen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
      <AdminPageHeader subtitle="Bookings and waitlists by visit date" title="Appointments" />
      <StatusBanner message={banner?.message} onDismiss={() => setBanner(null)} tone={banner?.tone} />

      <View className="gap-3">
        <View className="w-full max-w-patient">
          <SegmentedControl
            accessibilityLabel="When"
            onChange={(next) => {
              setPeriod(next);
              setStatus("all");
            }}
            options={[
              { value: "today", label: "Today" },
              { value: "upcoming", label: "Upcoming" },
              { value: "past", label: "Past" },
            ]}
            value={period}
          />
        </View>
        <FilterPills
          accessibilityLabel="Status"
          onChange={setStatus}
          pills={statusPills.map((pill) => ({ value: pill.value, label: pill.label, count: counts?.[pill.countKey] }))}
          value={status}
        />
        <FormTextInput
          accessibilityLabel="Search by patient or doctor"
          autoCapitalize="none"
          autoCorrect={false}
          onChangeText={setInput}
          placeholder="Search patient or doctor"
          value={input}
        />
      </View>

      {listQuery.isPending ? (
        <CardSkeleton lines={6} />
      ) : listQuery.isError && !listQuery.data ? (
        <ErrorState message={errorText(listQuery.error, "Could not load appointments.")} onRetry={() => void listQuery.refetch()} />
      ) : (
        <>
          <RefreshErrorNotice
            message={
              listQuery.isError
                ? errorText(listQuery.error, "Could not refresh appointments.")
                : countsQuery.isError
                  ? errorText(countsQuery.error, "Could not load the counts.")
                  : null
            }
          />
          <Table
            accessibilityLabel="Appointments"
            columns={columns}
            empty={
              <Text tone="muted" variant="body">
                {search.trim() ? `Nothing matches “${search.trim()}”.` : "No appointments match these filters."}
              </Text>
            }
            rowKey={(row) => `${row.kind}:${row.id}`}
            rows={rows}
          />
          {listQuery.hasNextPage ? (
            <Button
              className="self-start"
              label="Load more"
              loading={listQuery.isFetchingNextPage}
              loadingLabel="Loading…"
              onPress={() => void listQuery.fetchNextPage()}
              size="compact"
              variant="secondary"
            />
          ) : null}
        </>
      )}

      {moveTarget && moveTarget.sessionId ? (
        <MoveSessionSheet
          key={moveTarget.id}
          appointmentId={moveTarget.id}
          currentSessionId={moveTarget.sessionId}
          doctorId={moveTarget.doctorId}
          doctorName={moveTarget.doctorName}
          open
          onOpenChange={(open) => {
            if (!open) {
              setMoveTarget(null);
            }
          }}
          onMoved={() => setBanner({ message: `Moved ${moveTarget.patientName}'s booking.`, tone: "success" })}
        />
      ) : null}
    </AdminScreen>
  );
}
