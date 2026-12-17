import { FunctionsHttpError } from "@supabase/supabase-js";

import { AccountError, accountsService } from "@/lib/services/accounts";
import { assertAdminOrThrow } from "@/lib/services/admin-guard";
import { getPasswordResetRedirectUrl } from "@/lib/services/auth";
import { supabase } from "@/lib/supabase";
import type { Role } from "@/types/scheduling";

export class UsersError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = "UsersError";
  }
}

export interface ManagedUser {
  id: string;
  fullName: string;
  email: string;
  role: Role;
  isActive: boolean;
  phone?: string;
  createdAt?: string;
  lastSignInAt?: string;
  /** False until an email invite has been accepted. */
  emailConfirmed: boolean;
  specialty?: string;
  department?: string;
}

export interface ListUsersInput {
  search?: string;
  role?: Role;
  includeInactive?: boolean;
  limit?: number;
  offset?: number;
}

export interface UsersPage {
  users: ManagedUser[];
  hasMore: boolean;
}

export interface InviteDoctorFields {
  specialty: string;
  department?: string;
  bio?: string;
  consultationFee?: number;
  yearsExperience?: number;
}

export interface InviteUserInput {
  email: string;
  fullName: string;
  role: Role;
  doctor?: InviteDoctorFields;
}

export interface SetUserRoleResult {
  role: Role;
  /** Upcoming visits still booked with a doctor who was just demoted. */
  upcomingVisits: number;
}

interface ManagedUserRow {
  id: string;
  full_name: string;
  email: string | null;
  role: Role;
  is_active: boolean;
  phone: string | null;
  created_at: string | null;
  last_sign_in_at: string | null;
  email_confirmed: boolean;
  specialty: string | null;
  department: string | null;
}

const DEFAULT_PAGE_SIZE = 50;

function assertAdmin(): Promise<string> {
  return assertAdminOrThrow((message) => new UsersError(message, "FORBIDDEN"));
}

export function mapManagedUser(row: ManagedUserRow): ManagedUser {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email ?? "",
    role: row.role,
    isActive: row.is_active,
    phone: row.phone ?? undefined,
    createdAt: row.created_at ?? undefined,
    lastSignInAt: row.last_sign_in_at ?? undefined,
    emailConfirmed: row.email_confirmed,
    specialty: row.specialty ?? undefined,
    department: row.department ?? undefined,
  };
}

const roleChangeMessages: Record<string, string> = {
  FORBIDDEN: "Only administrators can change roles.",
  CANNOT_CHANGE_OWN_ROLE: "You cannot change your own role.",
  LAST_ADMIN: "The last active administrator cannot be demoted.",
  SPECIALTY_REQUIRED: "Enter a specialty for the new doctor.",
  NOT_FOUND: "User not found.",
};

/** Message for a failed admin-users Edge Function call. */
export function inviteErrorMessage(status: number | undefined, code: string | undefined, message?: string): string {
  if (status === 409) {
    return code === "INVITE_PENDING"
      ? "This email has already been invited. Open them in Users to resend the invite."
      : code === "ALREADY_CONFIRMED"
        ? (message ?? "This person has already accepted their invite.")
        : "This email already has an account; change their role in Users instead.";
  }
  if (status === 401) return "Your session has expired. Sign in again, then retry.";
  if (status === 403) return "Only administrators can manage users.";
  if (status === 429) return "Too many invite emails were sent. Wait a few minutes, then try again.";
  return message || "The invite could not be sent. Try again.";
}

async function invokeAdminUsers<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("admin-users", { body });
  if (!error) {
    return data as T;
  }
  if (error instanceof FunctionsHttpError) {
    const response = error.context as Response;
    let payload: { error?: { code?: string; message?: string } } | null = null;
    try {
      payload = await response.json();
    } catch {
      // Not JSON (e.g. the gateway rejected the request).
    }
    throw new UsersError(
      inviteErrorMessage(response.status, payload?.error?.code, payload?.error?.message),
      payload?.error?.code,
    );
  }
  throw new UsersError("Could not reach the server. Check your connection and try again.");
}

export const usersService = {
  /** Admin: every account, newest first, one page at a time. */
  async listUsers({
    search,
    role,
    includeInactive = true,
    limit = DEFAULT_PAGE_SIZE,
    offset = 0,
  }: ListUsersInput = {}): Promise<UsersPage> {
    await assertAdmin();
    // One extra row tells us whether there is another page.
    const { data, error } = await supabase.rpc("admin_list_users", {
      p_search: search?.trim() || null,
      p_role: role ?? null,
      p_include_inactive: includeInactive,
      p_limit: limit + 1,
      p_offset: offset,
    });
    if (error) {
      throw new UsersError(error.message || "Could not load users.");
    }
    const rows = (data ?? []) as ManagedUserRow[];
    return {
      users: rows.slice(0, limit).map(mapManagedUser),
      hasMore: rows.length > limit,
    };
  },

  async getUser(userId: string): Promise<ManagedUser> {
    await assertAdmin();
    const { data, error } = await supabase.rpc("admin_get_user", { p_user_id: userId });
    if (error) {
      throw new UsersError(error.message || "Could not load this user.");
    }
    const row = ((data ?? []) as ManagedUserRow[])[0];
    if (!row) {
      throw new UsersError("User not found.", "NOT_FOUND");
    }
    return mapManagedUser(row);
  },

  /** Creates the account and emails a link to set a password (admin-users Edge Function). */
  async inviteUserByEmail(input: InviteUserInput): Promise<{ id: string }> {
    await assertAdmin();
    const result = await invokeAdminUsers<{ user: { id: string } }>({
      action: "invite",
      email: input.email.trim(),
      fullName: input.fullName.trim(),
      role: input.role,
      redirectTo: getPasswordResetRedirectUrl(),
      doctor: input.role === "doctor" ? input.doctor : undefined,
    });
    return { id: result.user.id };
  },

  /** Emails a fresh invite link to someone who hasn't accepted yet. */
  async resendInvite(userId: string): Promise<void> {
    await assertAdmin();
    await invokeAdminUsers({ action: "resend", userId, redirectTo: getPasswordResetRedirectUrl() });
  },

  async setUserRole(
    userId: string,
    role: Role,
    doctorFields?: { specialty?: string; department?: string },
  ): Promise<SetUserRoleResult> {
    await assertAdmin();
    const { data, error } = await supabase.rpc("admin_set_user_role", {
      p_user_id: userId,
      p_role: role,
      p_specialty: doctorFields?.specialty?.trim() || null,
      p_department: doctorFields?.department?.trim() || null,
    });
    if (error) {
      throw new UsersError(error.message || "Could not change the role.");
    }
    const result = (data ?? {}) as {
      success?: boolean;
      code?: string;
      message?: string;
      role?: Role;
      upcoming_visits?: number;
    };
    if (!result.success) {
      throw new UsersError(
        roleChangeMessages[result.code ?? ""] ?? result.message ?? "Could not change the role.",
        result.code,
      );
    }
    return { role: result.role ?? role, upcomingVisits: result.upcoming_visits ?? 0 };
  },

  async setUserActive(userId: string, isActive: boolean): Promise<void> {
    await assertAdmin();
    try {
      await accountsService.setProfileActive(userId, isActive);
    } catch (error) {
      if (error instanceof AccountError) {
        throw new UsersError(error.message);
      }
      throw error;
    }
  },
};
