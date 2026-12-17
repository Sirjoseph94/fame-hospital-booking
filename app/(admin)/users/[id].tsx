import { useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { format, parseISO } from "date-fns";

import { ChoiceChips } from "@/components/admin/choice-chips";
import { UserBadgeRow } from "@/components/admin/user-badge-row";
import { BackButton } from "@/components/ui/back-button";
import { Card } from "@/components/ui/card";
import { FieldError } from "@/components/ui/field-error";
import { FormTextInput } from "@/components/ui/form-text-input";
import { SchedulingStatePanel } from "@/components/ui/scheduling-state-panel";
import { CardSkeleton, ScreenLoadingSkeleton } from "@/components/ui/skeleton";
import { confirmAsync } from "@/lib/confirm";
import {
  useManagedUser,
  useResendInvite,
  useSetUserActive,
  useSetUserRole,
} from "@/lib/queries/users";
import { useSessionStore } from "@/lib/stores/session";
import { colors } from "@/lib/theme-colors";
import { roleLabels } from "@/lib/user-roles";
import type { Role } from "@/types/scheduling";

const roleChoices: { value: Role; label: string }[] = [
  { value: "patient", label: roleLabels.patient },
  { value: "doctor", label: roleLabels.doctor },
  { value: "admin", label: roleLabels.admin },
];

function goBack() {
  if (router.canGoBack()) {
    router.back();
  } else {
    router.replace("/users");
  }
}

function Detail({ label, value }: { label: string; value?: string }) {
  if (!value) {
    return null;
  }
  return (
    <Text className="text-sm text-ink" selectable>
      <Text className="text-ink-muted">{label}: </Text>
      {value}
    </Text>
  );
}

function formatDate(value: string | undefined, pattern: string): string | undefined {
  return value ? format(parseISO(value), pattern) : undefined;
}

/** Admin: one account — role, status, invite and links to their records. */
export default function AdminUserScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const currentUserId = useSessionStore((state) => state.session?.userId);
  const userQuery = useManagedUser(id);
  const setRole = useSetUserRole();
  const setActive = useSetUserActive();
  const resendInvite = useResendInvite();
  const [userRefreshing, setUserRefreshing] = useState(false);
  const [nextRole, setNextRole] = useState<Role | null>(null);
  const [specialty, setSpecialty] = useState("");
  const [department, setDepartment] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const user = userQuery.data;
  const isSelf = user?.id === currentUserId;
  const selectedRole = nextRole ?? user?.role ?? "patient";
  const needsSpecialty = selectedRole === "doctor" && user?.role !== "doctor" && !user?.specialty;
  const busy = setRole.isPending || setActive.isPending || resendInvite.isPending;

  const refresh = async () => {
    setUserRefreshing(true);
    try {
      await userQuery.refetch();
    } finally {
      setUserRefreshing(false);
    }
  };

  const run = async (action: () => Promise<string | null>) => {
    setActionError(null);
    setMessage(null);
    try {
      setMessage(await action());
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "Something went wrong. Try again.");
    }
  };

  const changeRole = () =>
    run(async () => {
      if (!user || selectedRole === user.role) return null;
      if (needsSpecialty && specialty.trim().length < 2) {
        throw new Error("Enter a specialty for the new doctor.");
      }
      const confirmed = await confirmAsync({
        title: `Make ${user.fullName} ${selectedRole === "admin" ? "an admin" : `a ${selectedRole}`}?`,
        message:
          user.role === "doctor"
            ? "They stop taking bookings. Their past visits and sessions are kept."
            : selectedRole === "admin"
              ? "Admins can manage every account, schedule and setting."
              : undefined,
        confirmText: "Change role",
        destructive: user.role === "admin" || user.role === "doctor",
      });
      if (!confirmed) return null;
      const result = await setRole.mutateAsync({
        userId: user.id,
        role: selectedRole,
        specialty: needsSpecialty ? specialty : undefined,
        department: needsSpecialty ? department : undefined,
      });
      setNextRole(null);
      return result.upcomingVisits > 0
        ? `Role changed. ${result.upcomingVisits} upcoming visit${result.upcomingVisits === 1 ? " is" : "s are"} still booked with them; move or cancel them from Appointments.`
        : `Role changed to ${roleLabels[result.role].toLowerCase()}.`;
    });

  const toggleActive = () =>
    run(async () => {
      if (!user) return null;
      const deactivate = user.isActive;
      const confirmed = await confirmAsync({
        title: deactivate ? `Deactivate ${user.fullName}?` : `Reactivate ${user.fullName}?`,
        message: deactivate
          ? "They won't be able to sign in until reactivated. Their records are kept."
          : "They'll be able to sign in again.",
        confirmText: deactivate ? "Deactivate" : "Reactivate",
        destructive: deactivate,
      });
      if (!confirmed) return null;
      await setActive.mutateAsync({ userId: user.id, isActive: !deactivate });
      return deactivate ? "Account deactivated." : "Account reactivated.";
    });

  const resend = () =>
    run(async () => {
      if (!user) return null;
      await resendInvite.mutateAsync(user.id);
      return `A new invite link was emailed to ${user.email}.`;
    });

  return (
    <View className="flex-1 bg-surface-muted">
      <View className="flex-row items-center gap-2 px-2 py-3">
        <BackButton iconOnly label="Back to users" onPress={goBack} />
        <View className="min-w-0 flex-1">
          <Text className="text-lg font-bold text-ink" numberOfLines={1}>
            {user?.fullName ?? "User"}
          </Text>
          <Text className="text-sm text-ink-muted">User account</Text>
        </View>
      </View>

      {userQuery.isError && !user ? (
        <View className="flex-1 justify-center px-4">
          <SchedulingStatePanel
            message={userQuery.error instanceof Error ? userQuery.error.message : "Could not load this user."}
            onRetry={() => void userQuery.refetch()}
          />
        </View>
      ) : !user ? (
        <ScreenLoadingSkeleton>
          <View className="gap-4 px-4">
            <CardSkeleton lines={4} />
            <CardSkeleton lines={3} />
          </View>
        </ScreenLoadingSkeleton>
      ) : (
        <ScrollView
          contentContainerClassName="gap-4 px-4 pb-8"
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={userRefreshing} onRefresh={() => void refresh()} />}
        >
          <Card style={{ gap: 8 }}>
            <UserBadgeRow user={user} />
            <Detail label="Email" value={user.email} />
            <Detail label="Phone" value={user.phone} />
            <Detail label="Role" value={roleLabels[user.role]} />
            <Detail
              label="Status"
              value={
                (user.isActive ? "Active" : "Deactivated") +
                (user.emailConfirmed ? "" : " · invite not accepted yet")
              }
            />
            {user.role === "doctor" ? (
              <Detail
                label="Specialty"
                value={[user.specialty, user.department].filter(Boolean).join(" · ") || undefined}
              />
            ) : null}
            <Detail label="Joined" value={formatDate(user.createdAt, "MMM d, yyyy")} />
            <Detail
              label="Last sign-in"
              value={formatDate(user.lastSignInAt, "MMM d, yyyy · h:mm a") ?? "Never"}
            />
          </Card>

          {message ? (
            <Text accessibilityLiveRegion="polite" className="text-sm text-available">
              {message}
            </Text>
          ) : null}
          <FieldError message={actionError ?? undefined} />

          {!user.emailConfirmed ? (
            <Card style={{ gap: 8 }}>
              <Text className="text-base font-semibold text-ink">Invite pending</Text>
              <Text className="text-sm text-ink-muted">
                They haven&apos;t set a password from their invite email yet. Invite links expire;
                send a new one if theirs no longer works.
              </Text>
              <Pressable
                accessibilityLabel={`Resend invite email to ${user.email}`}
                accessibilityRole="button"
                accessibilityState={{ busy: resendInvite.isPending, disabled: busy }}
                className="min-h-12 items-center justify-center rounded-xl border border-primary px-4 web:hover:opacity-90"
                disabled={busy}
                onPress={() => void resend()}
              >
                {resendInvite.isPending ? (
                  <ActivityIndicator color={colors.primary} />
                ) : (
                  <Text className="text-base font-semibold text-primary">Resend invite</Text>
                )}
              </Pressable>
            </Card>
          ) : null}

          <Card style={{ gap: 10 }}>
            <Text className="text-base font-semibold text-ink">Role</Text>
            {isSelf ? (
              <Text className="text-sm text-ink-muted">
                You can&apos;t change your own role. Ask another admin.
              </Text>
            ) : (
              <>
                <ChoiceChips
                  accessibilityLabel="Role"
                  choices={roleChoices}
                  value={selectedRole}
                  onChange={setNextRole}
                />
                {needsSpecialty ? (
                  <>
                    <View className="gap-1">
                      <Text className="text-sm font-medium text-ink">Specialty</Text>
                      <FormTextInput
                        accessibilityLabel="Specialty for the new doctor"
                        onChangeText={setSpecialty}
                        value={specialty}
                      />
                    </View>
                    <View className="gap-1">
                      <Text className="text-sm font-medium text-ink">Department (optional)</Text>
                      <FormTextInput
                        accessibilityLabel="Department for the new doctor"
                        onChangeText={setDepartment}
                        placeholder="Outpatients"
                        value={department}
                      />
                    </View>
                  </>
                ) : null}
                <Pressable
                  accessibilityLabel="Change role"
                  accessibilityRole="button"
                  accessibilityState={{ busy: setRole.isPending, disabled: busy || selectedRole === user.role }}
                  className={[
                    "min-h-12 items-center justify-center rounded-xl px-4 web:hover:opacity-90",
                    selectedRole === user.role ? "bg-ink-muted opacity-60" : "bg-primary",
                  ].join(" ")}
                  disabled={busy || selectedRole === user.role}
                  onPress={() => void changeRole()}
                >
                  {setRole.isPending ? (
                    <ActivityIndicator color="white" />
                  ) : (
                    <Text className="text-base font-semibold text-surface">Change role</Text>
                  )}
                </Pressable>
              </>
            )}
          </Card>

          <Card style={{ gap: 10 }}>
            <Text className="text-base font-semibold text-ink">Account</Text>
            {user.role === "patient" ? (
              <Pressable
                accessibilityLabel={`Open patient record for ${user.fullName}`}
                accessibilityRole="link"
                className="min-h-12 items-center justify-center rounded-xl border border-primary px-4 web:hover:opacity-90"
                onPress={() => router.push({ pathname: "/patient/[id]", params: { id: user.id } })}
              >
                <Text className="text-base font-semibold text-primary">Patient record</Text>
              </Pressable>
            ) : null}
            {user.role === "doctor" ? (
              <Pressable
                accessibilityLabel={`Open schedule for ${user.fullName}`}
                accessibilityRole="link"
                className="min-h-12 items-center justify-center rounded-xl border border-primary px-4 web:hover:opacity-90"
                onPress={() => router.push({ pathname: "/doctor/[id]/schedule", params: { id: user.id } })}
              >
                <Text className="text-base font-semibold text-primary">Details & schedule</Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityLabel={user.isActive ? "Deactivate account" : "Reactivate account"}
              accessibilityRole="button"
              accessibilityState={{ busy: setActive.isPending, disabled: busy || isSelf }}
              className={[
                "min-h-12 items-center justify-center rounded-xl border border-ink-muted px-4 web:hover:opacity-90",
                isSelf ? "opacity-50" : "",
              ].join(" ")}
              disabled={busy || isSelf}
              onPress={() => void toggleActive()}
            >
              {setActive.isPending ? (
                <ActivityIndicator color={colors.ink} />
              ) : (
                <Text className="text-base font-semibold text-ink">
                  {user.isActive ? "Deactivate account" : "Reactivate account"}
                </Text>
              )}
            </Pressable>
            {isSelf ? (
              <Text className="text-xs text-ink-muted">You can&apos;t deactivate your own account.</Text>
            ) : null}
          </Card>
        </ScrollView>
      )}
    </View>
  );
}
