import { useState } from "react";
import { RefreshControl, View } from "react-native";
import { format, isSameDay, parseISO, subDays } from "date-fns";

import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AdminScreen } from "@/components/admin/admin-screen";
import { AdminStatusChip, type AdminStatus } from "@/components/admin/admin-status-chip";
import { FailedMessagesCard } from "@/components/admin/failed-messages-card";
import { FilterPills } from "@/components/admin/filter-pills";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { RefreshErrorNotice } from "@/components/ui/refresh-error-notice";
import { CardSkeleton } from "@/components/ui/skeleton";
import { Table, type TableColumn } from "@/components/ui/table";
import { Text } from "@/components/ui/text";
import { activityCategoryLabels, describeActivity } from "@/lib/activity";
import { useHospitalClock } from "@/lib/hooks/use-hospital-clock";
import { useActivity } from "@/lib/queries/admin-console";
import { useFailedDeliveries } from "@/lib/queries/deliveries";
import { useHospitalSettings } from "@/lib/queries/hospital-settings";
import { queryKeys } from "@/lib/query/keys";
import { useRefreshOnFocus } from "@/lib/query/use-refresh-on-focus";
import { ACTIVITY_CATEGORIES, type ActivityCategory, type ActivityEntry } from "@/lib/services/admin-console";
import { hospitalWallClock } from "@/lib/time-zone";

type CategoryFilter = ActivityCategory | "all";

const categoryChip: Record<ActivityCategory, AdminStatus> = {
  check_in: "waiting",
  booking: "booked",
  session: "seen",
  staff: "admin",
  accounts: "patient",
  settings: "cancelled",
  automatic: "on-waitlist",
};

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : "Could not load the activity log.";
}

/** Admin: everything that happened (check-ins, bookings, sessions, staff, accounts, settings, automatic), newest first. */
export default function AdminActivityScreen() {
  const [filter, setFilter] = useState<CategoryFilter>("all");
  const activityQuery = useActivity(filter === "all" ? null : filter);
  const failedQuery = useFailedDeliveries();
  const timeZone = useHospitalSettings().data?.timeZone;
  const { now } = useHospitalClock();
  const [refreshing, setRefreshing] = useState(false);
  useRefreshOnFocus([queryKeys.auditLog, queryKeys.failedDeliveries]);

  const entries = activityQuery.data?.pages.flatMap((page) => page.rows) ?? [];

  /** A logged instant on the hospital's clock. */
  const local = (iso: string) => (timeZone ? hospitalWallClock(timeZone, parseISO(iso)) : parseISO(iso));

  const refresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([activityQuery.refetch(), failedQuery.refetch()]);
    } finally {
      setRefreshing(false);
    }
  };

  const columns: TableColumn<ActivityEntry>[] = [
    {
      key: "when",
      header: "When",
      width: "sm",
      render: (entry) => {
        const at = local(entry.createdAt);
        const dayLabel = isSameDay(at, now) ? "Today" : isSameDay(at, subDays(now, 1)) ? "Yesterday" : format(at, "d MMM yyyy");
        return (
          <View className="gap-0.5">
            <Text bold variant="body-compact">
              {format(at, "HH:mm")}
            </Text>
            <Text tone="muted" variant="caption">
              {dayLabel}
            </Text>
          </View>
        );
      },
    },
    {
      key: "category",
      header: "Category",
      width: "md",
      render: (entry) => <AdminStatusChip label={activityCategoryLabels[entry.category]} status={categoryChip[entry.category]} />,
    },
    {
      key: "what",
      header: "What happened",
      width: "xl",
      grow: true,
      render: (entry) => (
        <Text selectable variant="body-compact">
          {describeActivity(entry)}
        </Text>
      ),
    },
  ];

  return (
    <AdminScreen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
      <AdminPageHeader subtitle="Everything that happened, newest first" title="Activity" />
      <FailedMessagesCard />

      <FilterPills
        accessibilityLabel="Show"
        onChange={setFilter}
        pills={[
          { value: "all", label: "All" },
          ...ACTIVITY_CATEGORIES.map((category) => ({ value: category, label: activityCategoryLabels[category] })),
        ]}
        value={filter}
      />

      {activityQuery.isPending ? (
        <CardSkeleton lines={6} />
      ) : activityQuery.isError && !activityQuery.data ? (
        <ErrorState message={errorText(activityQuery.error)} onRetry={() => void activityQuery.refetch()} />
      ) : (
        <>
          <RefreshErrorNotice message={activityQuery.isError ? errorText(activityQuery.error) : null} />
          <Table
            accessibilityLabel="Activity"
            columns={columns}
            empty={
              <Text tone="muted" variant="body">
                {filter === "all" ? "Nothing has happened yet." : "Nothing in this category yet."}
              </Text>
            }
            rowKey={(entry) => entry.id}
            rows={entries}
          />
          {activityQuery.hasNextPage ? (
            <Button
              className="self-start"
              label="Load more"
              loading={activityQuery.isFetchingNextPage}
              loadingLabel="Loading…"
              onPress={() => void activityQuery.fetchNextPage()}
              size="compact"
              variant="secondary"
            />
          ) : null}
        </>
      )}
    </AdminScreen>
  );
}
