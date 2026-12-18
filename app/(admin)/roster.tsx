import { useEffect, useRef, useState } from "react";
import { RefreshControl, View } from "react-native";
import { format, parseISO } from "date-fns";
import { router } from "expo-router";
import { UserPlus } from "lucide-react-native";

import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AdminScreen } from "@/components/admin/admin-screen";
import { AdminStatusChip } from "@/components/admin/admin-status-chip";
import { InviteStaffDialog } from "@/components/admin/invite-staff-dialog";
import { StatusBanner } from "@/components/admin/status-banner";
import { Button } from "@/components/ui/button";
import { ConfirmSheet } from "@/components/ui/confirm-sheet";
import { ErrorState } from "@/components/ui/error-state";
import { RefreshErrorNotice } from "@/components/ui/refresh-error-notice";
import { CardSkeleton } from "@/components/ui/skeleton";
import { Table, type TableColumn } from "@/components/ui/table";
import { Text } from "@/components/ui/text";
import { copyText } from "@/lib/copy-text";
import { useInvites, useRevokeDoctorInvite } from "@/lib/queries/invites";
import { useRosterStaff } from "@/lib/queries/admin-console";
import { queryKeys } from "@/lib/query/keys";
import { useRefreshOnFocus } from "@/lib/query/use-refresh-on-focus";
import { effectiveInviteStatus, type Invite } from "@/lib/services/invites";
import type { RosterStaffRow } from "@/lib/services/admin-console";
import { accountStatus, roleLabels } from "@/lib/user-roles";

type StaffRow = RosterStaffRow;

function errorText(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

/** Admin: doctors and admins, their schedules, and pending staff invite codes. */
export default function AdminRosterScreen() {
  const staffQuery = useRosterStaff();
  const invitesQuery = useInvites();
  const revokeInvite = useRevokeDoctorInvite();
  useRefreshOnFocus([queryKeys.doctors.all, queryKeys.allInvites]);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<Invite | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [banner, setBanner] = useState<{ message: string; tone: "success" | "error" } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (copiedTimerRef.current) {
        clearTimeout(copiedTimerRef.current);
      }
    },
    [],
  );

  const staff: StaffRow[] = [...(staffQuery.data ?? [])].sort(
    (left, right) => right.role.localeCompare(left.role) || left.fullName.localeCompare(right.fullName),
  );
  const invites = invitesQuery.data ?? [];
  const pending = invites.filter((invite) => effectiveInviteStatus(invite) === "pending");
  const history = invites.filter((invite) => effectiveInviteStatus(invite) !== "pending");

  const queries = [staffQuery, invitesQuery];
  const blockingError = queries.find((query) => query.isError && !query.data)?.error;
  const refreshError = queries.find((query) => query.isError && query.data)?.error;

  const refresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all(queries.map((query) => query.refetch()));
    } finally {
      setRefreshing(false);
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

  const revoke = async () => {
    if (!revokeTarget) return;
    setRevokeError(null);
    try {
      await revokeInvite.mutateAsync(revokeTarget.id);
      setBanner({ message: `The invite code for ${revokeTarget.email} was revoked.`, tone: "success" });
      setRevokeTarget(null);
    } catch (cause) {
      setRevokeError(errorText(cause, "Could not revoke the invite. Try again."));
    }
  };

  const staffColumns: TableColumn<StaffRow>[] = [
    {
      key: "name",
      header: "Name",
      width: "lg",
      grow: true,
      render: (row) => (
        <View className="gap-0.5">
          <Text bold numberOfLines={1} variant="body">
            {row.fullName}
          </Text>
          <Text numberOfLines={1} selectable tone="muted" variant="caption">
            {row.email}
          </Text>
        </View>
      ),
    },
    { key: "role", header: "Role", width: "sm", render: (row) => <AdminStatusChip status={row.role} /> },
    {
      key: "specialty",
      header: "Specialty · department",
      width: "lg",
      render: (row) => (
        <Text tone={row.role === "doctor" ? "ink" : "muted"} variant="body-compact">
          {row.role === "doctor" ? [row.specialty, row.department].filter(Boolean).join(" · ") || "—" : "—"}
        </Text>
      ),
    },
    {
      key: "status",
      header: "Status",
      width: "md",
      render: (row) => (
        <View className="gap-1">
          <AdminStatusChip status={accountStatus(row)} />
          {row.role === "doctor" && row.isActive && !row.isAcceptingBookings ? (
            <Text tone="muted" variant="caption">
              Not taking bookings
            </Text>
          ) : null}
        </View>
      ),
    },
    {
      key: "week",
      header: "Sessions this week",
      width: "md",
      align: "end",
      render: (row) => (
        <Text tone={row.role === "doctor" ? "ink" : "muted"} variant="body-compact">
          {row.role === "doctor" ? row.sessionsThisWeek : "—"}
        </Text>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      width: "xl",
      align: "end",
      render: (row) => (
        <View className="flex-row flex-wrap justify-end gap-2">
          {row.role === "doctor" ? (
            <Button
              accessibilityLabel={`Details and schedule for ${row.fullName}`}
              accessibilityRole="link"
              label="Schedule"
              onPress={() => router.push({ pathname: "/doctor/[id]/schedule", params: { id: row.id } })}
              size="compact"
              variant="secondary"
            />
          ) : null}
          <Button
            accessibilityLabel={`Account and access for ${row.fullName}`}
            accessibilityRole="link"
            label="Account"
            onPress={() => router.push({ pathname: "/users/[id]", params: { id: row.id } })}
            size="compact"
            variant="ghost"
          />
        </View>
      ),
    },
  ];

  const inviteColumns: TableColumn<Invite>[] = [
    {
      key: "email",
      header: "Email",
      width: "lg",
      grow: true,
      render: (invite) => (
        <Text bold selectable variant="body-compact">
          {invite.email}
        </Text>
      ),
    },
    {
      key: "as",
      header: "Invited as",
      width: "lg",
      render: (invite) => (
        <View className="gap-1">
          <AdminStatusChip status={invite.role} />
          {invite.specialty ? (
            <Text tone="muted" variant="caption">
              {invite.specialty}
            </Text>
          ) : null}
        </View>
      ),
    },
    {
      key: "sent",
      header: "Sent",
      width: "md",
      render: (invite) => (
        <View className="gap-0.5">
          <Text variant="body-compact">{format(parseISO(invite.createdAt), "d MMM yyyy")}</Text>
          <Text tone="muted" variant="caption">
            Expires {format(parseISO(invite.expiresAt), "d MMM")}
          </Text>
        </View>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      width: "xl",
      align: "end",
      render: (invite) => (
        <View className="flex-row flex-wrap justify-end gap-2">
          <Button
            accessibilityLabel={`Copy invite code for ${invite.email}`}
            label={copiedInviteId === invite.id ? "Copied" : "Copy code"}
            onPress={() => void copyCode(invite)}
            size="compact"
            variant="secondary"
          />
          <Button
            accessibilityLabel={`Revoke invite code for ${invite.email}`}
            label="Revoke"
            onPress={() => {
              setRevokeError(null);
              setRevokeTarget(invite);
            }}
            size="compact"
            variant="danger-outline"
          />
        </View>
      ),
    },
  ];

  const historyColumns: TableColumn<Invite>[] = [
    inviteColumns[0]!,
    inviteColumns[1]!,
    inviteColumns[2]!,
    {
      key: "status",
      header: "Status",
      width: "md",
      render: (invite) => (
        <Text tone="muted" variant="body-compact">
          {{ accepted: "Accepted", revoked: "Revoked", expired: "Expired", pending: "Pending" }[effectiveInviteStatus(invite)]}
        </Text>
      ),
    },
  ];

  return (
    <AdminScreen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
      <AdminPageHeader
        actions={<Button icon={UserPlus} label="Invite staff" onPress={() => setInviteOpen(true)} size="compact" />}
        subtitle="Doctors and admins"
        title="Roster"
      />
      <StatusBanner message={banner?.message} onDismiss={() => setBanner(null)} tone={banner?.tone} />

      {queries.some((query) => query.isPending) ? (
        <View className="gap-4">
          <CardSkeleton lines={5} />
          <CardSkeleton lines={3} />
        </View>
      ) : blockingError ? (
        <ErrorState
          message={errorText(blockingError, "Could not load the roster.")}
          onRetry={() => queries.forEach((query) => query.isError && void query.refetch())}
        />
      ) : (
        <>
          <RefreshErrorNotice message={refreshError ? errorText(refreshError, "Could not refresh the roster.") : null} />
          <Table
            accessibilityLabel="Staff"
            columns={staffColumns}
            empty={
              <Text tone="muted" variant="body">
                No doctors or admins yet. Invite staff to get started.
              </Text>
            }
            rowKey={(row) => row.id}
            rows={staff}
          />

          <View className="gap-3">
            <Text accessibilityRole="header" variant="admin-section">
              Pending invites
            </Text>
            <Table
              accessibilityLabel="Pending invites"
              columns={inviteColumns}
              empty={
                <Text tone="muted" variant="body">
                  No pending invite codes. Email invites appear under Users as &quot;Invite pending&quot;.
                </Text>
              }
              rowKey={(invite) => invite.id}
              rows={pending}
            />
            <Text tone="muted" variant="caption">
              Invite codes can&apos;t be resent; copy the code and share it again. Resend email invites from the person&apos;s account in Users.
            </Text>
          </View>

          {history.length > 0 ? (
            <View className="gap-3">
              <Button
                accessibilityState={{ expanded: showHistory }}
                aria-expanded={showHistory}
                className="self-start"
                label={`${showHistory ? "Hide" : "Show"} invite history (${history.length})`}
                onPress={() => setShowHistory((value) => !value)}
                size="compact"
                variant="ghost"
              />
              {showHistory ? (
                <Table accessibilityLabel="Invite history" columns={historyColumns} rowKey={(invite) => invite.id} rows={history} />
              ) : null}
            </View>
          ) : null}
        </>
      )}

      <InviteStaffDialog onInvited={(message) => setBanner({ message, tone: "success" })} onOpenChange={setInviteOpen} open={inviteOpen} />
      <ConfirmSheet
        busy={revokeInvite.isPending}
        busyLabel="Revoking…"
        cancelLabel="Keep invite"
        confirmLabel="Revoke invite"
        destructive
        error={revokeError}
        message={revokeTarget ? `The ${roleLabels[revokeTarget.role].toLowerCase()} invite code for ${revokeTarget.email} stops working immediately.` : ""}
        onConfirm={() => void revoke()}
        onOpenChange={(open) => {
          if (!open) setRevokeTarget(null);
        }}
        open={revokeTarget !== null}
        title="Revoke invite code?"
      />
    </AdminScreen>
  );
}
