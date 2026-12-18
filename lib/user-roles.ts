import type { Role } from "@/types/scheduling";

export const roleLabels: Record<Role, string> = {
  patient: "Patient",
  doctor: "Doctor",
  admin: "Admin",
};

/** One line on what each role can do (Users panel, invite dialog). */
export const roleSummaries: Record<Role, string> = {
  patient: "Books visits for themselves and their family.",
  doctor: "Runs sessions, sees their queue and records visits.",
  admin: "Manages every account, schedule and setting.",
};

export type AccountStatus = "active" | "deactivated" | "invite-pending";

/** Deactivated wins over an unaccepted email invite. */
export function accountStatus(user: { isActive: boolean; emailConfirmed: boolean }): AccountStatus {
  if (!user.isActive) return "deactivated";
  return user.emailConfirmed ? "active" : "invite-pending";
}

export type UserFilter = "all" | "patient" | "doctor" | "admin" | "deactivated";

/**
 * Users filter pill counts: accounts by role, deactivated accounts, and
 * pending invite codes under All and their role.
 */
export function countUserFilters(
  users: readonly { role: Role; isActive: boolean }[],
  pendingInvites: readonly { role: Exclude<Role, "patient"> }[],
): Record<UserFilter, number> {
  const counts: Record<UserFilter, number> = { all: 0, patient: 0, doctor: 0, admin: 0, deactivated: 0 };
  for (const user of users) {
    counts.all += 1;
    counts[user.role] += 1;
    if (!user.isActive) counts.deactivated += 1;
  }
  for (const invite of pendingInvites) {
    counts.all += 1;
    counts[invite.role] += 1;
  }
  return counts;
}

export type UserBadgeTone = "primary" | "neutral" | "warning";

export interface UserBadge {
  label: string;
  tone: UserBadgeTone;
}

const roleTones: Record<Role, UserBadgeTone> = {
  patient: "neutral",
  doctor: "primary",
  admin: "primary",
};

/** Badges on a user row: role, then "Invite pending" / "Inactive" when they apply. */
export function userBadges(user: {
  role: Role;
  isActive: boolean;
  emailConfirmed: boolean;
}): UserBadge[] {
  const badges: UserBadge[] = [{ label: roleLabels[user.role], tone: roleTones[user.role] }];
  if (!user.emailConfirmed) {
    badges.push({ label: "Invite pending", tone: "warning" });
  }
  if (!user.isActive) {
    badges.push({ label: "Inactive", tone: "neutral" });
  }
  return badges;
}
