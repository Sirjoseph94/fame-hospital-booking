import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { router } from "expo-router";
import { format, parseISO } from "date-fns";
import { UserPlus } from "lucide-react-native";

import { AddUserSheet } from "@/components/admin/add-user-sheet";
import { ChoiceChips } from "@/components/admin/choice-chips";
import { UserBadgeRow } from "@/components/admin/user-badge-row";
import { ShellHeader } from "@/components/shell-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { FormTextInput } from "@/components/ui/form-text-input";
import { RefreshErrorNotice } from "@/components/ui/refresh-error-notice";
import { SchedulingStatePanel } from "@/components/ui/scheduling-state-panel";
import { ScreenLoadingSkeleton, VisitListSkeleton } from "@/components/ui/skeleton";
import { confirmAsync, showAlert } from "@/lib/confirm";
import { copyText } from "@/lib/copy-text";
import { useAdminBack } from "@/lib/hooks/use-admin-back";
import { useInvites, useRevokeDoctorInvite } from "@/lib/queries/invites";
import { useUsers } from "@/lib/queries/users";
import { queryKeys } from "@/lib/query/keys";
import { useRefreshOnFocus } from "@/lib/query/use-refresh-on-focus";
import { effectiveInviteStatus, type Invite } from "@/lib/services/invites";
import { colors } from "@/lib/theme-colors";
import { roleLabels } from "@/lib/user-roles";
import type { Role } from "@/types/scheduling";

type RoleFilter = Role | "all";

const roleFilters: { value: RoleFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "patient", label: "Patients" },
  { value: "doctor", label: "Doctors" },
  { value: "admin", label: "Admins" },
];

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

/** Admin: every account (patients, doctors, admins), invites and pending invite codes. */
export default function AdminUsersScreen() {
  const onBack = useAdminBack();
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [showInactive, setShowInactive] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [userRefreshing, setUserRefreshing] = useState(false);
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Search after typing pauses.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(input), 300);
    return () => clearTimeout(timer);
  }, [input]);

  useEffect(
    () => () => {
      if (copiedTimerRef.current) {
        clearTimeout(copiedTimerRef.current);
      }
    },
    [],
  );

  const usersQuery = useUsers({
    search,
    role: roleFilter === "all" ? null : roleFilter,
    includeInactive: showInactive,
  });
  const invitesQuery = useInvites();
  const revokeInvite = useRevokeDoctorInvite();
  useRefreshOnFocus([queryKeys.users.all, queryKeys.allInvites]);

  const users = usersQuery.data?.pages.flatMap((page) => page.users);
  const pendingInvites = (invitesQuery.data ?? []).filter(
    (invite) => effectiveInviteStatus(invite) === "pending",
  );

  const refresh = async () => {
    setUserRefreshing(true);
    try {
      await Promise.all([usersQuery.refetch(), invitesQuery.refetch()]);
    } finally {
      setUserRefreshing(false);
    }
  };

  const revoke = async (invite: Invite) => {
    const confirmed = await confirmAsync({
      title: "Revoke invite code?",
      message: `The code for ${invite.email} will stop working immediately.`,
      confirmText: "Revoke",
      destructive: true,
    });
    if (!confirmed) {
      return;
    }
    try {
      await revokeInvite.mutateAsync(invite.id);
    } catch (cause) {
      showAlert("Could not revoke invite", errorMessage(cause, "Try again."));
    }
  };

  const copyCode = async (invite: Invite) => {
    if (await copyText(invite.code)) {
      setCopiedInviteId(invite.id);
      if (copiedTimerRef.current) {
        clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = setTimeout(() => setCopiedInviteId(null), 2000);
    }
  };

  return (
    <View className="flex-1 bg-surface-muted">
      <ShellHeader onBack={onBack} title="Users" />
      <View className="gap-3 px-4 pb-3">
        <View className="flex-row items-center gap-2">
          <View className="min-w-0 flex-1">
            <FormTextInput
              accessibilityLabel="Search users"
              autoCapitalize="none"
              autoCorrect={false}
              onChangeText={setInput}
              placeholder="Name, email or phone"
              value={input}
            />
          </View>
          <Pressable
            accessibilityLabel="Add user"
            accessibilityRole="button"
            className="min-h-12 flex-row items-center gap-2 rounded-xl bg-primary px-4 web:hover:opacity-90"
            onPress={() => setAddOpen(true)}
          >
            <UserPlus color={colors.surface} size={18} />
            <Text className="font-semibold text-surface">Add user</Text>
          </Pressable>
        </View>
        <View className="flex-row flex-wrap items-center gap-2">
          <ChoiceChips
            accessibilityLabel="Show"
            choices={roleFilters}
            value={roleFilter}
            onChange={setRoleFilter}
          />
          <Pressable
            accessibilityLabel="Include inactive accounts"
            accessibilityRole="switch"
            accessibilityState={{ checked: showInactive }}
            className={[
              "min-h-11 justify-center rounded-full px-4 py-2 web:hover:opacity-90",
              showInactive ? "border border-primary bg-surface" : "border border-ink-muted bg-surface",
            ].join(" ")}
            onPress={() => setShowInactive((value) => !value)}
          >
            <Text className={`text-sm font-semibold ${showInactive ? "text-primary" : "text-ink-muted"}`}>
              {showInactive ? "Including inactive" : "Active only"}
            </Text>
          </Pressable>
        </View>
      </View>

      {usersQuery.isPending ? (
        <ScreenLoadingSkeleton>
          <VisitListSkeleton count={4} />
        </ScreenLoadingSkeleton>
      ) : usersQuery.isError && !users ? (
        <View className="flex-1 justify-center px-4">
          <SchedulingStatePanel
            message={errorMessage(usersQuery.error, "Could not load users.")}
            onRetry={() => void usersQuery.refetch()}
          />
        </View>
      ) : (
        <ScrollView
          contentContainerClassName="gap-3 px-4 pb-8"
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={userRefreshing} onRefresh={() => void refresh()} />}
        >
          <RefreshErrorNotice
            message={
              usersQuery.isError
                ? errorMessage(usersQuery.error, "Could not refresh users.")
                : invitesQuery.isError
                  ? errorMessage(invitesQuery.error, "Could not load invite codes.")
                  : null
            }
          />
          {banner ? (
            <Text accessibilityLiveRegion="polite" className="text-sm text-available">
              {banner}
            </Text>
          ) : null}

          {pendingInvites.length > 0 ? (
            <View className="gap-2">
              <Text className="text-base font-semibold text-ink">
                Pending invite codes ({pendingInvites.length})
              </Text>
              {pendingInvites.map((invite) => (
                <Card key={invite.id} style={{ gap: 8 }}>
                  <View className="gap-1">
                    <Text className="text-sm font-semibold text-ink" selectable>
                      {invite.email}
                    </Text>
                    <Text className="text-xs text-ink-muted">
                      {roleLabels[invite.role]}
                      {invite.specialty ? ` · ${invite.specialty}` : ""} · expires{" "}
                      {format(parseISO(invite.expiresAt), "MMM d, yyyy")}
                    </Text>
                    <Text className="font-mono text-lg font-semibold tracking-widest text-ink" selectable>
                      {invite.code}
                    </Text>
                  </View>
                  <View className="flex-row gap-2">
                    <Pressable
                      accessibilityLabel={`Copy invite code for ${invite.email}`}
                      accessibilityRole="button"
                      className="min-h-11 flex-1 items-center justify-center rounded-xl border border-primary px-3 web:hover:opacity-90"
                      onPress={() => void copyCode(invite)}
                    >
                      <Text className="text-sm font-semibold text-primary">
                        {copiedInviteId === invite.id ? "Copied" : "Copy code"}
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityLabel={`Revoke invite code for ${invite.email}`}
                      accessibilityRole="button"
                      accessibilityState={{ disabled: revokeInvite.isPending }}
                      className="min-h-11 flex-1 items-center justify-center rounded-xl border border-ink-muted px-3 web:hover:opacity-90"
                      disabled={revokeInvite.isPending}
                      onPress={() => void revoke(invite)}
                    >
                      {revokeInvite.isPending && revokeInvite.variables === invite.id ? (
                        <ActivityIndicator />
                      ) : (
                        <Text className="text-sm font-semibold text-ink-muted">Revoke</Text>
                      )}
                    </Pressable>
                  </View>
                </Card>
              ))}
            </View>
          ) : null}

          <Text className="text-xs text-ink-muted">
            {search.trim() ? "Matching accounts" : "Newest accounts first"}
          </Text>
          {!users || users.length === 0 ? (
            <EmptyState
              message={
                search.trim() || roleFilter !== "all" || !showInactive
                  ? "No users match."
                  : "No users yet."
              }
            />
          ) : (
            users.map((user) => (
              <Pressable
                key={user.id}
                accessibilityLabel={`Open ${user.fullName}`}
                accessibilityRole="button"
                className="web:hover:opacity-95"
                onPress={() => router.push({ pathname: "/users/[id]", params: { id: user.id } })}
              >
                <Card style={{ gap: 6 }}>
                  <View className="gap-0.5">
                    <Text className="text-base font-semibold text-ink" numberOfLines={1}>
                      {user.fullName}
                    </Text>
                    <Text className="text-sm text-ink-muted" numberOfLines={1}>
                      {user.email}
                    </Text>
                  </View>
                  <UserBadgeRow user={user} />
                </Card>
              </Pressable>
            ))
          )}

          {usersQuery.hasNextPage ? (
            <Pressable
              accessibilityLabel="Load more users"
              accessibilityRole="button"
              accessibilityState={{ busy: usersQuery.isFetchingNextPage }}
              className="min-h-12 items-center justify-center rounded-xl border border-primary px-4 web:hover:opacity-90"
              disabled={usersQuery.isFetchingNextPage}
              onPress={() => void usersQuery.fetchNextPage()}
            >
              <Text className="font-semibold text-primary">
                {usersQuery.isFetchingNextPage ? "Loading…" : "Load more"}
              </Text>
            </Pressable>
          ) : null}
        </ScrollView>
      )}

      <AddUserSheet open={addOpen} onOpenChange={setAddOpen} onInvited={setBanner} />
    </View>
  );
}
