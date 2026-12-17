import { Stack } from "expo-router";

import { BookingFlowShell } from "@/components/patient/booking-flow-shell";
import { colors } from "@/lib/theme-colors";

export default function BookLayout() {
  return (
    <BookingFlowShell>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.paper } }} />
    </BookingFlowShell>
  );
}
