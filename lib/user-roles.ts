import type { Role } from "@/types/scheduling";

export const roleLabels: Record<Role, string> = {
  patient: "Patient",
  doctor: "Doctor",
  admin: "Admin",
};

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
