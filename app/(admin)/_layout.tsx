import { Stack } from "expo-router";

import { AdminShell } from "@/components/admin/admin-shell";
import { RoleGuard } from "@/components/role-guard";
import { colors } from "@/lib/theme-colors";

export const unstable_settings = {
  anchor: "dashboard",
};

/**
 * Admin: every section is a stack screen inside the admin shell (dark
 * sidebar on wide screens, top bar and menu drawer on phones). Detail screens
 * (a session, patient, doctor or user) open on the same stack.
 */
export default function AdminLayout() {
  return (
    <RoleGuard role="admin">
      <AdminShell>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.paper } }}>
          <Stack.Screen name="dashboard" options={{ title: "Today" }} />
          <Stack.Screen name="reception" options={{ title: "Reception" }} />
          <Stack.Screen name="appointments" options={{ title: "Appointments" }} />
          <Stack.Screen name="patients" options={{ title: "Patients" }} />
          <Stack.Screen name="roster" options={{ title: "Roster" }} />
          <Stack.Screen name="users" options={{ title: "Users" }} />
          <Stack.Screen name="reports" options={{ title: "Reports" }} />
          <Stack.Screen name="activity" options={{ title: "Activity" }} />
          <Stack.Screen name="settings" options={{ title: "Settings" }} />
          <Stack.Screen name="capacity" />
          <Stack.Screen name="doctor" />
          <Stack.Screen name="patient" />
          <Stack.Screen name="session" />
        </Stack>
      </AdminShell>
    </RoleGuard>
  );
}
