import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { format, parseISO } from "date-fns";

import { AdminStatusChip } from "@/components/admin/admin-status-chip";
import { Button } from "@/components/ui/button";
import { ConfirmSheet } from "@/components/ui/confirm-sheet";
import { FormTextInput } from "@/components/ui/form-text-input";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { Text } from "@/components/ui/text";
import { copyText } from "@/lib/copy-text";
import { useRevokeDoctorInvite } from "@/lib/queries/invites";
import { useResendInvite, useSetUserActive, useSetUserRole } from "@/lib/queries/users";
import type { Invite } from "@/lib/services/invites";
import type { ManagedUser } from "@/lib/services/users";
import { accountStatus, roleLabels, roleSummaries } from "@/lib/user-roles";
import type { Role } from "@/types/scheduling";

export type UserMessage = (message: string, tone?: "success" | "error") => void;

const roleOptions: SegmentedOption<Role>[] = [
  { value: "patient", label: roleLabels.patient },
  { value: "doctor", label: roleLabels.doctor },
  { value: "admin", label: roleLabels.admin },
];

function errorText(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

function formatDate(value: string | undefined, pattern: string): string | undefined {
  return value ? format(parseISO(value), pattern) : undefined;
}

function Detail({ label, value }: { label: string; value?: string }) {
  if (!value) {
    return null;
  }
  return (
    <View className="gap-0.5">
      <Text tone="muted" variant="admin-header">
        {label}
      </Text>
      <Text selectable variant="body-compact">
        {value}
      </Text>
    </View>
  );
}

function SectionTitle({ children }: { children: string }) {
  return (
    <Text accessibilityRole="header" bold className="pt-2" variant="body-lg">
      {children}
    </Text>
  );
}

function roleChangeTitle(user: ManagedUser, role: Role): string {
  return `Make ${user.fullName} ${role === "admin" ? "an admin" : `a ${roleLabels[role].toLowerCase()}`}?`;
}

function roleChangeMessage(user: ManagedUser, role: Role): string {
  if (user.role === "doctor") {
    return "They stop taking bookings. Their past visits and sessions are kept.";
  }
  return role === "admin" ? "Admins can manage every account, schedule and setting." : roleSummaries[role];
}

interface UserAccountDetailsProps {
  user: ManagedUser;
  /** The signed-in admin: they can't change their own role or deactivate themselves. */
  isSelf: boolean;
  onMessage: UserMessage;
}

/** One account: contact, dates, role and access. Shared by the Users side panel and /users/[id]. */
export function UserAccountDetails({ user, isSelf, onMessage }: UserAccountDetailsProps) {
  const setRole = useSetUserRole();
  const setActive = useSetUserActive();
  const resendInvite = useResendInvite();
  const [nextRole, setNextRole] = useState<Role | null>(null);
  const [specialty, setSpecialty] = useState("");
  const [department, setDepartment] = useState("");
  const [confirm, setConfirm] = useState<"role" | "deactivate" | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const selectedRole = nextRole ?? user.role;
  const roleChanged = selectedRole !== user.role;
  const needsSpecialty = selectedRole === "doctor" && user.role !== "doctor" && !user.specialty;
  const specialtyMissing = needsSpecialty && specialty.trim().length < 2;
  const status = accountStatus(user);
  const busy = setRole.isPending || setActive.isPending || resendInvite.isPending;

  const changeRole = async () => {
    setConfirmError(null);
    try {
      const result = await setRole.mutateAsync({
        userId: user.id,
        role: selectedRole,
        specialty: needsSpecialty ? specialty : undefined,
        department: needsSpecialty ? department : undefined,
      });
      setConfirm(null);
      setNextRole(null);
      onMessage(
        result.upcomingVisits > 0
          ? `${user.fullName} is now ${roleLabels[result.role].toLowerCase()}. ${result.upcomingVisits} upcoming visit${result.upcomingVisits === 1 ? " is" : "s are"} still booked with them; move or cancel them from Appointments.`
          : `${user.fullName} is now ${result.role === "admin" ? "an admin" : `a ${roleLabels[result.role].toLowerCase()}`}.`,
      );
    } catch (cause) {
      setConfirmError(errorText(cause, "Could not change the role. Try again."));
    }
  };

  const deactivate = async () => {
    setConfirmError(null);
    try {
      await setActive.mutateAsync({ userId: user.id, isActive: false });
      setConfirm(null);
      onMessage(`${user.fullName}'s account is deactivated. Their visits and history are kept.`);
    } catch (cause) {
      setConfirmError(errorText(cause, "Could not deactivate the account. Try again."));
    }
  };

  const reactivate = async () => {
    try {
      await setActive.mutateAsync({ userId: user.id, isActive: true });
      onMessage(`${user.fullName}'s account is active again. They can sign in.`);
    } catch (cause) {
      onMessage(errorText(cause, "Could not reactivate the account. Try again."), "error");
    }
  };

  const resend = async () => {
    try {
      await resendInvite.mutateAsync(user.id);
      onMessage(`A new invite link was emailed to ${user.email}.`);
    } catch (cause) {
      onMessage(errorText(cause, "Could not resend the invite. Try again."), "error");
    }
  };

  return (
    <View className="gap-4">
      <View className="flex-row flex-wrap gap-2">
        <AdminStatusChip status={user.role} />
        <AdminStatusChip status={status} />
      </View>

      <View className="gap-3">
        <Detail label="Email" value={user.email} />
        <Detail label="Phone" value={user.phone} />
        {user.role === "doctor" ? (
          <Detail label="Specialty" value={[user.specialty, user.department].filter(Boolean).join(" · ") || undefined} />
        ) : null}
        <Detail label="Joined" value={formatDate(user.createdAt, "d MMM yyyy")} />
        <Detail label="Last sign-in" value={formatDate(user.lastSignInAt, "d MMM yyyy, HH:mm") ?? "Never"} />
      </View>

      <View className="gap-2">
        <SectionTitle>Role</SectionTitle>
        <SegmentedControl
          accessibilityLabel="Role"
          disabled={isSelf || busy}
          onChange={setNextRole}
          options={roleOptions}
          value={selectedRole}
        />
        <Text tone="muted" variant="caption">
          {isSelf ? "You can't change your own role. Ask another admin." : roleSummaries[selectedRole]}
        </Text>
        {needsSpecialty && !isSelf ? (
          <View className="gap-3">
            <View className="gap-1">
              <Text bold variant="body">
                Specialty
              </Text>
              <FormTextInput
                accessibilityLabel="Specialty for the new doctor"
                onChangeText={setSpecialty}
                placeholder="Paediatrics"
                value={specialty}
              />
            </View>
            <View className="gap-1">
              <Text bold variant="body">
                Department (optional)
              </Text>
              <FormTextInput
                accessibilityLabel="Department for the new doctor"
                onChangeText={setDepartment}
                placeholder="Outpatients"
                value={department}
              />
            </View>
          </View>
        ) : null}
        {roleChanged && !isSelf ? (
          <View className="flex-row flex-wrap gap-2">
            <Button
              disabled={busy || specialtyMissing}
              disabledHint={specialtyMissing ? "Enter a specialty" : undefined}
              label="Change role"
              onPress={() => setConfirm("role")}
              size="compact"
            />
            <Button disabled={busy} label="Keep current role" onPress={() => setNextRole(null)} size="compact" variant="ghost" />
          </View>
        ) : null}
      </View>

      <View className="gap-2">
        <SectionTitle>Access</SectionTitle>
        {status === "invite-pending" ? (
          <View className="gap-2">
            <Text tone="muted" variant="caption">
              They haven&apos;t set a password from their invite email yet. Invite links expire; send a new one if theirs no
              longer works.
            </Text>
            <Button
              accessibilityLabel={`Resend invite email to ${user.email}`}
              className="self-start"
              disabled={busy}
              label="Resend invite"
              loading={resendInvite.isPending}
              loadingLabel="Sending…"
              onPress={() => void resend()}
              size="compact"
              variant="secondary"
            />
          </View>
        ) : null}
        {user.isActive ? (
          <>
            <Button
              className="self-start"
              disabled={busy || isSelf}
              label="Deactivate account"
              onPress={() => {
                setConfirmError(null);
                setConfirm("deactivate");
              }}
              size="compact"
              variant="danger-outline"
            />
            <Text tone="muted" variant="caption">
              {isSelf ? "You can't deactivate your own account." : "Stops them signing in; visits and history are kept."}
            </Text>
          </>
        ) : (
          <>
            <Button
              className="self-start"
              disabled={busy}
              label="Reactivate account"
              loading={setActive.isPending}
              loadingLabel="Reactivating…"
              onPress={() => void reactivate()}
              size="compact"
              variant="secondary"
            />
            <Text tone="muted" variant="caption">
              Lets them sign in again.
            </Text>
          </>
        )}
      </View>

      {user.role === "patient" || user.role === "doctor" ? (
        <View className="gap-2">
          <SectionTitle>Records</SectionTitle>
          {user.role === "patient" ? (
            <Button
              accessibilityLabel={`Open patient record for ${user.fullName}`}
              accessibilityRole="link"
              className="self-start"
              label="Patient record"
              onPress={() => router.push({ pathname: "/patient/[id]", params: { id: user.id } })}
              size="compact"
              variant="secondary"
            />
          ) : (
            <Button
              accessibilityLabel={`Open schedule for ${user.fullName}`}
              accessibilityRole="link"
              className="self-start"
              label="Details and schedule"
              onPress={() => router.push({ pathname: "/doctor/[id]/schedule", params: { id: user.id } })}
              size="compact"
              variant="secondary"
            />
          )}
        </View>
      ) : null}

      <ConfirmSheet
        busy={setRole.isPending}
        busyLabel="Changing role…"
        cancelLabel="Keep current role"
        confirmLabel="Change role"
        destructive={user.role === "admin" || user.role === "doctor"}
        error={confirm === "role" ? confirmError : null}
        message={roleChangeMessage(user, selectedRole)}
        onConfirm={() => void changeRole()}
        onOpenChange={(open) => setConfirm(open ? "role" : null)}
        open={confirm === "role"}
        title={roleChangeTitle(user, selectedRole)}
      />
      <ConfirmSheet
        busy={setActive.isPending}
        busyLabel="Deactivating…"
        cancelLabel="Keep account active"
        confirmLabel="Deactivate account"
        consequences={["They can't sign in until an admin reactivates them.", "Their visits and history are kept."]}
        destructive
        error={confirm === "deactivate" ? confirmError : null}
        message={`${user.fullName} (${user.email})`}
        onConfirm={() => void deactivate()}
        onOpenChange={(open) => setConfirm(open ? "deactivate" : null)}
        open={confirm === "deactivate"}
        title={`Deactivate ${user.fullName}?`}
      />
    </View>
  );
}

interface InviteDetailsProps {
  invite: Invite;
  onMessage: UserMessage;
  /** After the invite is revoked (it leaves the list). */
  onRevoked: () => void;
}

/** A pending invite code: who it's for, the code to copy, and Revoke. Codes can't be resent. */
export function InviteDetails({ invite, onMessage, onRevoked }: InviteDetailsProps) {
  const revokeInvite = useRevokeDoctorInvite();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (copiedTimerRef.current) {
        clearTimeout(copiedTimerRef.current);
      }
    },
    [],
  );

  const copyCode = async () => {
    if (await copyText(invite.code)) {
      setCopied(true);
      if (copiedTimerRef.current) {
        clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = setTimeout(() => setCopied(false), 2000);
    }
  };

  const revoke = async () => {
    setConfirmError(null);
    try {
      await revokeInvite.mutateAsync(invite.id);
      setConfirmOpen(false);
      onMessage(`The invite code for ${invite.email} was revoked.`);
      onRevoked();
    } catch (cause) {
      setConfirmError(errorText(cause, "Could not revoke the invite. Try again."));
    }
  };

  return (
    <View className="gap-4">
      <View className="flex-row flex-wrap gap-2">
        <AdminStatusChip status={invite.role} />
        <AdminStatusChip status="invite-pending" />
      </View>

      <View className="gap-3">
        <Detail label="Email" value={invite.email} />
        {invite.role === "doctor" ? (
          <Detail label="Specialty" value={[invite.specialty, invite.department].filter(Boolean).join(" · ") || undefined} />
        ) : null}
        <Detail label="Sent" value={formatDate(invite.createdAt, "d MMM yyyy")} />
        <Detail label="Expires" value={formatDate(invite.expiresAt, "d MMM yyyy, HH:mm")} />
      </View>

      <View className="gap-2">
        <SectionTitle>Invite code</SectionTitle>
        <Text
          accessibilityLabel={`Invite code ${invite.code.split("").join(" ")}`}
          bold
          className="tracking-code"
          selectable
          variant="sheet-title"
        >
          {invite.code}
        </Text>
        <Text tone="muted" variant="caption">
          They sign up with {invite.email}, then enter the code under Profile. Codes can&apos;t be resent; copy it and share
          it again if they lost it.
        </Text>
        <View className="flex-row flex-wrap gap-2">
          <Button
            accessibilityLabel={`Copy invite code for ${invite.email}`}
            label={copied ? "Copied" : "Copy code"}
            onPress={() => void copyCode()}
            size="compact"
            variant="secondary"
          />
          <Button
            accessibilityLabel={`Revoke invite code for ${invite.email}`}
            label="Revoke invite"
            onPress={() => {
              setConfirmError(null);
              setConfirmOpen(true);
            }}
            size="compact"
            variant="danger-outline"
          />
        </View>
      </View>

      <ConfirmSheet
        busy={revokeInvite.isPending}
        busyLabel="Revoking…"
        cancelLabel="Keep invite"
        confirmLabel="Revoke invite"
        destructive
        error={confirmError}
        message={`The code for ${invite.email} stops working immediately.`}
        onConfirm={() => void revoke()}
        onOpenChange={setConfirmOpen}
        open={confirmOpen}
        title="Revoke invite code?"
      />
    </View>
  );
}
