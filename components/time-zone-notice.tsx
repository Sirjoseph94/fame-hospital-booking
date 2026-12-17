import { View } from "react-native";
import { Globe } from "lucide-react-native";

import { Text } from "@/components/ui/text";
import { useHospitalSettings } from "@/lib/queries/hospital-settings";
import { colors } from "@/lib/theme-colors";
import { deviceClockDiffers } from "@/lib/time-zone";

/** Warns when this device's clock zone differs from the hospital's. */
export function TimeZoneNotice() {
  const { data: settings } = useHospitalSettings();
  if (!settings || !deviceClockDiffers(settings.timeZone)) {
    return null;
  }
  return (
    <View className="mx-4 mb-2 flex-row items-start gap-2 rounded-control bg-prep-bg px-3 py-2">
      <Globe color={colors["prep-icon"]} size={18} />
      <Text className="min-w-0 flex-1" tone="prep" variant="caption">
        Your device is set to a different time zone from the hospital ({settings.timeZone}). Session times are the
        hospital&apos;s local times; set your device to that zone to see them correctly.
      </Text>
    </View>
  );
}
