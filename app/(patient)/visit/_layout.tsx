import { Stack } from "expo-router";

import { colors } from "@/lib/theme-colors";

export default function PatientVisitLayout() {
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.paper } }}>
      <Stack.Screen name="[id]/index" />
      <Stack.Screen
        name="[id]/scan"
        options={{ presentation: "fullScreenModal", contentStyle: { backgroundColor: colors.ink } }}
      />
      <Stack.Screen name="[id]/code" />
    </Stack>
  );
}
