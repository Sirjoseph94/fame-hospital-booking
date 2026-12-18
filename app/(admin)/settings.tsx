import { useState } from "react";
import { RefreshControl, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";

import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AdminScreen } from "@/components/admin/admin-screen";
import { CheckInPosterCard } from "@/components/admin/check-in-poster-card";
import { HospitalInfoForm } from "@/components/admin/hospital-info-form";
import { PlatformSettingsCard } from "@/components/admin/platform-settings-card";
import { TimeZoneCard } from "@/components/admin/time-zone-card";
import { useBreakpoint } from "@/lib/platform";
import { queryKeys } from "@/lib/query/keys";

/** Admin: hospital details, booking rules, time zone and the check-in poster. */
export default function AdminSettingsScreen() {
  const queryClient = useQueryClient();
  const isWide = useBreakpoint() === "desktop";
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        queryClient.refetchQueries({ queryKey: queryKeys.hospitalInfo }),
        queryClient.refetchQueries({ queryKey: queryKeys.hospitalSettings }),
        queryClient.refetchQueries({ queryKey: queryKeys.checkInCode }),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <AdminScreen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
      <AdminPageHeader subtitle="Applies to the whole hospital" title="Settings" />
      <View className={isWide ? "flex-row items-start gap-6" : "gap-6"}>
        <View className={isWide ? "min-w-0 flex-1 gap-4" : "gap-4"}>
          <HospitalInfoForm />
          <PlatformSettingsCard />
          <TimeZoneCard />
        </View>
        <View className={isWide ? "w-side-panel shrink-0 gap-4" : "gap-4"}>
          <CheckInPosterCard />
        </View>
      </View>
    </AdminScreen>
  );
}
