import { useState } from "react";
import { RefreshControl, ScrollView, View } from "react-native";

import { CheckInHub } from "@/components/patient/check-in-hub";
import { ShellHeader } from "@/components/shell-header";
import { queryKeys } from "@/lib/query/keys";
import { useRefreshOnFocus } from "@/lib/query/use-refresh-on-focus";
import { usePatientAppointments } from "@/lib/queries/appointments";
import { useNow } from "@/lib/hooks/use-now";
import { useSessionStore } from "@/lib/stores/session";

/** Check in tab: today's visits and their check-in state. */
export default function CheckInTabScreen() {
  const userId = useSessionStore((state) => state.session?.userId);
  const appointmentsQuery = usePatientAppointments(userId);
  const [refreshing, setRefreshing] = useState(false);
  useRefreshOnFocus([queryKeys.appointments.patient(userId ?? "")]);
  // Re-render every 30 s so "Check-in opens at…" flips to the check-in actions on time.
  useNow(30_000);

  return (
    <View className="flex-1 bg-paper">
      <ShellHeader size="large" subtitle={null} title="Check in" />
      <ScrollView
        contentContainerClassName="w-full max-w-patient gap-5 self-center px-4 pb-8 pt-2"
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={
          <RefreshControl
            onRefresh={() => {
              setRefreshing(true);
              void appointmentsQuery.refetch().finally(() => setRefreshing(false));
            }}
            refreshing={refreshing}
          />
        }
      >
        <CheckInHub />
      </ScrollView>
    </View>
  );
}
