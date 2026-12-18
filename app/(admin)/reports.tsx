import { useMemo, useState } from "react";
import { RefreshControl, View } from "react-native";
import { format, parseISO, subDays } from "date-fns";

import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AdminScreen } from "@/components/admin/admin-screen";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { RefreshErrorNotice } from "@/components/ui/refresh-error-notice";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { CardSkeleton } from "@/components/ui/skeleton";
import { Table, type TableColumn } from "@/components/ui/table";
import { Text } from "@/components/ui/text";
import { useHospitalClock } from "@/lib/hooks/use-hospital-clock";
import { useVisitReport } from "@/lib/queries/visit-flow";
import type { VisitReport } from "@/lib/services/reports";

type RangeValue = "7" | "30" | "90";
type DoctorRow = VisitReport["doctors"][number];

/** No-show rates above this are shown in red. */
const HIGH_NO_SHOW_PERCENT = 10;

function percent(value: number | null): string {
  return value === null ? "–" : `${Math.round(value)}%`;
}

function minutes(value: number | null): string {
  if (value === null) return "–";
  const total = Math.round(value);
  if (total < 60) return `${total} min`;
  return `${Math.floor(total / 60)} h ${total % 60} min`;
}

function StatTile({ label, value, hint, alert = false }: { label: string; value: string; hint?: string; alert?: boolean }) {
  return (
    <Card className="min-w-col-lg flex-1 gap-1 p-5">
      <Text tone="muted" variant="admin-header">
        {label}
      </Text>
      <Text accessibilityLabel={`${label}: ${value}${hint ? `, ${hint}` : ""}`} tone={alert ? "danger" : "ink"} variant="admin-title">
        {value}
      </Text>
      {hint ? (
        <Text tone="muted" variant="caption">
          {hint}
        </Text>
      ) : null}
    </Card>
  );
}

/** Daily seen vs no-shows as horizontal bars (busiest day = full width). */
function DayBars({ days }: { days: VisitReport["days"] }) {
  const max = Math.max(1, ...days.map((day) => day.seen + day.noShow));
  const shown = days.filter((day) => day.booked > 0).slice(-14);
  if (shown.length === 0) {
    return (
      <Text tone="muted" variant="body-compact">
        No visits in this period.
      </Text>
    );
  }
  return (
    <View className="gap-2">
      {shown.map((day) => (
        <View
          key={day.dateYmd}
          accessibilityLabel={`${format(parseISO(day.dateYmd), "EEEE d MMMM")}: ${day.seen} seen, ${day.noShow} no-shows, ${day.booked} booked`}
          className="flex-row items-center gap-3"
        >
          <Text className="w-col-xs" tone="muted" variant="caption">
            {format(parseISO(day.dateYmd), "EEE d")}
          </Text>
          <View className="h-3 min-w-0 flex-1 flex-row overflow-hidden rounded-full bg-divider">
            {day.seen > 0 ? <View className="h-full bg-primary" style={{ width: `${(day.seen / max) * 100}%` }} /> : null}
            {day.noShow > 0 ? <View className="h-full bg-danger" style={{ width: `${(day.noShow / max) * 100}%` }} /> : null}
          </View>
          <Text className="w-col-xs text-right" tone="muted" variant="caption">
            {day.seen}/{day.booked}
          </Text>
        </View>
      ))}
      <Text tone="muted" variant="caption">
        Green: seen. Red: no-shows. Right: seen of booked.
      </Text>
    </View>
  );
}

/** Admin: attendance, no-shows and waiting times over the last 7, 30 or 90 days. */
export default function AdminReportsScreen() {
  const { todayYmd } = useHospitalClock();
  const [range, setRange] = useState<RangeValue>("30");
  const [refreshing, setRefreshing] = useState(false);
  const { fromYmd, toYmd } = useMemo(() => {
    const today = parseISO(`${todayYmd}T12:00:00`);
    return { fromYmd: format(subDays(today, Number(range) - 1), "yyyy-MM-dd"), toYmd: todayYmd };
  }, [range, todayYmd]);
  const reportQuery = useVisitReport(fromYmd, toYmd);
  const report = reportQuery.data;

  const refresh = async () => {
    setRefreshing(true);
    try {
      await reportQuery.refetch();
    } finally {
      setRefreshing(false);
    }
  };


  const columns: TableColumn<DoctorRow>[] = [
    {
      key: "doctor",
      header: "Doctor",
      width: "lg",
      grow: true,
      render: (row) => (
        <View className="gap-0.5">
          <Text bold variant="body">
            {row.name}
          </Text>
          {row.specialty ? (
            <Text tone="muted" variant="caption">
              {row.specialty}
            </Text>
          ) : null}
        </View>
      ),
    },
    { key: "sessions", header: "Sessions", width: "sm", align: "end", render: (row) => <Text variant="body-compact">{row.sessions}</Text> },
    { key: "booked", header: "Booked", width: "sm", align: "end", render: (row) => <Text variant="body-compact">{row.booked}</Text> },
    { key: "seen", header: "Seen", width: "sm", align: "end", render: (row) => <Text variant="body-compact">{row.seen}</Text> },
    {
      key: "no-show",
      header: "No-show rate",
      width: "lg",
      render: (row) => {
        const doctorRate = row.noShowPct;
        const high = doctorRate !== null && doctorRate > HIGH_NO_SHOW_PERCENT;
        return (
          <View className="w-full flex-row items-center gap-2">
            <View aria-hidden className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-divider">
              {doctorRate ? (
                <View className={`h-full rounded-full ${high ? "bg-danger" : "bg-primary"}`} style={{ width: `${Math.min(doctorRate, 100)}%` }} />
              ) : null}
            </View>
            <Text bold={high} className="w-col-xs text-right" tone={high ? "danger" : "ink"} variant="body-compact">
              {percent(doctorRate)}
            </Text>
          </View>
        );
      },
    },
    { key: "wait", header: "Avg wait", width: "sm", align: "end", render: (row) => <Text variant="body-compact">{minutes(row.avgWaitMinutes)}</Text> },
  ];

  return (
    <AdminScreen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
      <AdminPageHeader
        subtitle={`${format(parseISO(fromYmd), "d MMM")} – ${format(parseISO(toYmd), "d MMM yyyy")}, by visit date`}
        title="Reports"
      />
      <View className="w-full max-w-patient">
        <SegmentedControl
          accessibilityLabel="Period"
          onChange={setRange}
          options={[
            { value: "7", label: "Last 7 days" },
            { value: "30", label: "Last 30 days" },
            { value: "90", label: "Last 90 days" },
          ]}
          value={range}
        />
      </View>

      {reportQuery.isPending ? (
        <View className="gap-4">
          <CardSkeleton lines={2} />
          <CardSkeleton lines={5} />
        </View>
      ) : reportQuery.isError && !report ? (
        <ErrorState
          message={reportQuery.error instanceof Error ? reportQuery.error.message : "Could not load the report."}
          onRetry={() => void reportQuery.refetch()}
        />
      ) : report ? (
        <>
          <RefreshErrorNotice message={reportQuery.isError ? "Could not refresh the report." : null} />
          {report.totals.booked + report.totals.cancelled === 0 ? (
            <EmptyState message="No bookings in this period yet." />
          ) : (
            <>
              <View className="flex-row flex-wrap gap-4">
                <StatTile
                  hint={`${report.totals.seen} of ${report.totals.booked} booked places seen`}
                  label="Attendance"
                  value={percent(report.totals.attendancePct)}
                />
                <StatTile
                  alert={report.totals.noShowPct !== null && report.totals.noShowPct > HIGH_NO_SHOW_PERCENT}
                  hint={`${report.totals.booked} booked, ${report.totals.noShow} no-shows`}
                  label="No-show rate"
                  value={percent(report.totals.noShowPct)}
                />
                <StatTile hint="check-in to being called in" label="Average wait" value={minutes(report.totals.avgWaitMinutes)} />
                <StatTile
                  hint={`${report.totals.booked} of ${report.totals.capacity} places in ${report.totals.sessions} session${report.totals.sessions === 1 ? "" : "s"}`}
                  label="Places filled"
                  value={percent(report.totals.placesFilledPct)}
                />
              </View>

              <View className="gap-3">
                <Text accessibilityRole="header" variant="admin-section">
                  By doctor
                </Text>
                <Table accessibilityLabel="By doctor" columns={columns} rowKey={(row) => row.doctorId} rows={report.doctors} />
              </View>

              <Card className="gap-3 p-5">
                <Text accessibilityRole="header" variant="admin-section">
                  By day
                </Text>
                <DayBars days={report.days} />
              </Card>

              <Text tone="muted" variant="caption">
                Waiting time runs from check-in to being called in, for patients who checked in. Attendance is seen out of
                booked places, including {report.totals.upcoming} not over yet; the no-show rate counts only visits that are
                over. Cancelled sessions are left out entirely, and individually cancelled bookings aren&apos;t counted as
                booked ({report.totals.cancelled} in this period). Average visit (called in to seen):{" "}
                {minutes(report.totals.avgVisitMinutes)}.
              </Text>
            </>
          )}
        </>
      ) : null}
    </AdminScreen>
  );
}
