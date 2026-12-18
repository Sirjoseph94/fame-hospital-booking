import { useEffect, useState } from "react";
import { RefreshControl, View } from "react-native";
import { router } from "expo-router";
import { format, parseISO } from "date-fns";
import { UserPlus } from "lucide-react-native";

import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AdminScreen } from "@/components/admin/admin-screen";
import { AdminStatusChip } from "@/components/admin/admin-status-chip";
import { FilterPills } from "@/components/admin/filter-pills";
import { InviteStaffDialog } from "@/components/admin/invite-staff-dialog";
import { StatusBanner } from "@/components/admin/status-banner";
import { InviteDetails, UserAccountDetails, type UserMessage } from "@/components/admin/user-details";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { FormTextInput } from "@/components/ui/form-text-input";
import { RefreshErrorNotice } from "@/components/ui/refresh-error-notice";
import { Sheet } from "@/components/ui/sheet";
import { SidePanel, SidePanelLayout } from "@/components/ui/side-panel";
import { CardSkeleton } from "@/components/ui/skeleton";
import { Table, type TableColumn } from "@/components/ui/table";
import { Text } from "@/components/ui/text";
import { useBreakpoint } from "@/lib/platform";
import { useInvites } from "@/lib/queries/invites";
import { useManagedUser, useUserDirectory, useUsers } from "@/lib/queries/users";
import { queryKeys } from "@/lib/query/keys";
import { useRefreshOnFocus } from "@/lib/query/use-refresh-on-focus";
import { effectiveInviteStatus, type Invite } from "@/lib/services/invites";
import type { ManagedUser } from "@/lib/services/users";
import { useSessionStore } from "@/lib/stores/session";
import { accountStatus, countUserFilters, type UserFilter } from "@/lib/user-roles";

type UserRow = { kind: "account"; key: string; user: ManagedUser } | { kind: "invite"; key: string; invite: Invite };

const filterLabels: { value: UserFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "patient", label: "Patients" },
  { value: "doctor", label: "Doctors" },
  { value: "admin", label: "Admins" },
  { value: "deactivated", label: "Deactivated" },
];

function errorText(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

/** Same fields admin_list_users searches: name, email, phone. */
function matchesUser(user: ManagedUser, term: string): boolean {
  const needle = term.trim().toLowerCase();
  if (!needle) return true;
  return [user.fullName, user.email, user.phone ?? ""].some((value) => value.toLowerCase().includes(needle));
}

/** The selected account, kept fresh while the panel is open. */
function AccountPanel({
  user,
  isSelf,
  onClose,
  onMessage,
}: {
  user: ManagedUser;
  isSelf: boolean;
  onClose: () => void;
  onMessage: UserMessage;
}) {
  const userQuery = useManagedUser(user.id);
  const current = userQuery.data ?? user;
  return (
    <SidePanel closeLabel="Close user details" onClose={onClose} title={isSelf ? `${current.fullName} (you)` : current.fullName}>
      <UserAccountDetails isSelf={isSelf} onMessage={onMessage} user={current} />
    </SidePanel>
  );
}

/** Admin: every account that can sign in, pending invite codes, and each account's role and access. */
export default function AdminUsersScreen() {
  const currentUserId = useSessionStore((state) => state.session?.userId);
  const desktop = useBreakpoint() === "desktop";
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<UserFilter>("all");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [banner, setBanner] = useState<{ message: string; tone: "success" | "error" } | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Search after typing pauses.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(input), 300);
    return () => clearTimeout(timer);
  }, [input]);

  const roleFilter = filter === "patient" || filter === "doctor" || filter === "admin" ? filter : null;
  const usersQuery = useUsers({ search, role: roleFilter, includeInactive: true });
  const directoryQuery = useUserDirectory();
  const invitesQuery = useInvites();
  useRefreshOnFocus([queryKeys.users.all, queryKeys.allInvites]);

  const pendingInvites = (invitesQuery.data ?? []).filter((invite) => effectiveInviteStatus(invite) === "pending");
  const counts =
    directoryQuery.data && invitesQuery.data ? countUserFilters(directoryQuery.data.users, pendingInvites) : undefined;

  const listQuery = filter === "deactivated" ? directoryQuery : usersQuery;
  const accounts: ManagedUser[] =
    filter === "deactivated"
      ? (directoryQuery.data?.users ?? []).filter((user) => !user.isActive && matchesUser(user, search))
      : (usersQuery.data?.pages.flatMap((page) => page.users) ?? []);
  const inviteRows: UserRow[] =
    filter === "deactivated" || filter === "patient"
      ? []
      : pendingInvites
          .filter((invite) => (filter === "all" || invite.role === filter) && invite.email.toLowerCase().includes(search.trim().toLowerCase()))
          .map((invite) => ({ kind: "invite", key: `invite:${invite.id}`, invite }));
  const rows: UserRow[] = [...inviteRows, ...accounts.map((user): UserRow => ({ kind: "account", key: user.id, user }))];
  const selected = rows.find((row) => row.key === selectedKey) ?? null;

  const showMessage: UserMessage = (message, tone = "success") => setBanner({ message, tone });

  const select = (row: UserRow) => {
    setBanner(null);
    // Phones and tablets open accounts full screen (also the deep link).
    if (!desktop && row.kind === "account") {
      router.push({ pathname: "/users/[id]", params: { id: row.user.id } });
      return;
    }
    setSelectedKey(row.key === selectedKey ? null : row.key);
  };

  const refresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([usersQuery.refetch(), directoryQuery.refetch(), invitesQuery.refetch()]);
    } finally {
      setRefreshing(false);
    }
  };

  const columns: TableColumn<UserRow>[] = [
    {
      key: "name",
      header: "Name",
      width: "lg",
      grow: true,
      render: (row) =>
        row.kind === "account" ? (
          <View className="gap-0.5">
            <Text bold numberOfLines={1} variant="body">
              {row.user.fullName}
              {row.user.id === currentUserId ? " (you)" : ""}
            </Text>
            <Text numberOfLines={1} tone="muted" variant="caption">
              {row.user.email || row.user.phone}
            </Text>
          </View>
        ) : (
          <View className="gap-0.5">
            <Text bold numberOfLines={1} variant="body">
              {row.invite.email}
            </Text>
            <Text numberOfLines={1} tone="muted" variant="caption">
              Invite code{row.invite.specialty ? ` · ${row.invite.specialty}` : ""}
            </Text>
          </View>
        ),
    },
    {
      key: "role",
      header: "Role",
      width: "sm",
      render: (row) => <AdminStatusChip status={row.kind === "account" ? row.user.role : row.invite.role} />,
    },
    {
      key: "status",
      header: "Status",
      width: "md",
      render: (row) => <AdminStatusChip status={row.kind === "account" ? accountStatus(row.user) : "invite-pending"} />,
    },
    {
      key: "last-sign-in",
      header: "Last sign-in",
      width: "md",
      render: (row) => (
        <Text tone="muted" variant="body-compact">
          {row.kind === "invite"
            ? `Code sent ${format(parseISO(row.invite.createdAt), "d MMM")}`
            : row.user.lastSignInAt
              ? format(parseISO(row.user.lastSignInAt), "d MMM yyyy")
              : "Never"}
        </Text>
      ),
    },
  ];

  const rowLabel = (row: UserRow) =>
    row.kind === "account"
      ? `${row.user.fullName}${row.user.id === currentUserId ? " (you)" : ""}, ${row.user.role}, ${accountStatus(row.user).replace("-", " ")}`
      : `Invite code for ${row.invite.email}, ${row.invite.role}, invite pending`;

  const invitePanelContent =
    selected?.kind === "invite" ? (
      <InviteDetails invite={selected.invite} onMessage={showMessage} onRevoked={() => setSelectedKey(null)} />
    ) : null;

  const panel = !desktop ? undefined : selected?.kind === "account" ? (
    <AccountPanel
      key={selected.key}
      isSelf={selected.user.id === currentUserId}
      onClose={() => setSelectedKey(null)}
      onMessage={showMessage}
      user={selected.user}
    />
  ) : selected?.kind === "invite" ? (
    <SidePanel closeLabel="Close invite details" onClose={() => setSelectedKey(null)} title={selected.invite.email}>
      {invitePanelContent}
    </SidePanel>
  ) : undefined;

  return (
    <AdminScreen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
      <AdminPageHeader
        actions={<Button icon={UserPlus} label="Invite staff" onPress={() => setInviteOpen(true)} size="compact" />}
        subtitle="Every account that can sign in"
        title="Users"
      />
      <StatusBanner message={banner?.message} onDismiss={() => setBanner(null)} tone={banner?.tone} />

      <SidePanelLayout
        main={
          <>
            <View className="gap-3">
              <FilterPills
                accessibilityLabel="Show"
                onChange={(next) => {
                  setFilter(next);
                  setSelectedKey(null);
                }}
                pills={filterLabels.map((pill) => ({ ...pill, count: counts?.[pill.value] }))}
                value={filter}
              />
              <FormTextInput
                accessibilityLabel="Search users by name, email or phone"
                autoCapitalize="none"
                autoCorrect={false}
                onChangeText={setInput}
                placeholder="Search name, email or phone"
                value={input}
              />
              {directoryQuery.data?.truncated ? (
                <Text tone="muted" variant="caption">
                  Counts and the Deactivated list cover the newest {directoryQuery.data.users.length} accounts.
                </Text>
              ) : null}
            </View>

            <RefreshErrorNotice
              message={
                listQuery.isError && listQuery.data
                  ? errorText(listQuery.error, "Could not refresh users.")
                  : invitesQuery.isError
                    ? errorText(invitesQuery.error, "Could not load invite codes.")
                    : null
              }
            />

            {listQuery.isPending ? (
              <CardSkeleton lines={6} />
            ) : listQuery.isError && !listQuery.data ? (
              <ErrorState message={errorText(listQuery.error, "Could not load users.")} onRetry={() => void listQuery.refetch()} />
            ) : (
              <Table
                accessibilityLabel="Users"
                columns={columns}
                empty={
                  <Text tone="muted" variant="body">
                    {search.trim() || filter !== "all" ? "No users match." : "No users yet."}
                  </Text>
                }
                onRowPress={select}
                rowAccessibilityLabel={rowLabel}
                rowKey={(row) => row.key}
                rows={rows}
                selectedKey={desktop ? selectedKey : null}
              />
            )}

            {filter !== "deactivated" && usersQuery.hasNextPage ? (
              <Button
                className="self-start"
                label="Load more"
                loading={usersQuery.isFetchingNextPage}
                loadingLabel="Loading…"
                onPress={() => void usersQuery.fetchNextPage()}
                size="compact"
                variant="secondary"
              />
            ) : null}
          </>
        }
        panel={panel}
      />

      {!desktop ? (
        <Sheet
          onOpenChange={(open) => {
            if (!open) setSelectedKey(null);
          }}
          open={selected?.kind === "invite"}
          title={selected?.kind === "invite" ? selected.invite.email : "Invite"}
        >
          {invitePanelContent}
        </Sheet>
      ) : null}

      <InviteStaffDialog onInvited={(message) => showMessage(message)} onOpenChange={setInviteOpen} open={inviteOpen} />
    </AdminScreen>
  );
}
