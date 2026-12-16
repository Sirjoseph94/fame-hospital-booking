import { assertAdminOrThrow } from "@/lib/services/admin-guard";
import { supabase } from "@/lib/supabase";
import { defaultInviteExpiryIso } from "@/lib/validation/invites";
import type { Role } from "@/types/scheduling";

/** Invite codes are for staff; patients sign up themselves. */
export type InviteRole = Exclude<Role, "patient">;

export type DoctorInviteStatus =
  | "pending"
  | "accepted"
  | "revoked"
  | "expired";

export class InviteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InviteError";
  }
}

export interface Invite {
  id: string;
  code: string;
  email: string;
  role: InviteRole;
  /** Doctor invites only. */
  specialty: string | null;
  department: string | null;
  bio: string | null;
  consultationFee: number;
  yearsExperience: number;
  status: DoctorInviteStatus;
  expiresAt: string;
  createdAt: string;
}

export type DoctorInvite = Invite;

export interface CreateInviteInput {
  email: string;
  role: InviteRole;
  /** Required for doctor invites. */
  specialty?: string;
  department?: string;
  bio?: string;
  consultationFee?: number;
  yearsExperience?: number;
  expiresAt?: string;
}

export type CreateDoctorInviteInput = Omit<CreateInviteInput, "role" | "specialty"> & {
  specialty: string;
};

export interface ClaimInviteResult {
  role: InviteRole;
  message: string;
}

interface InviteRow {
  id: string;
  code: string;
  email: string;
  role: InviteRole | null;
  specialty: string | null;
  department: string | null;
  bio: string | null;
  consultation_fee: number | null;
  years_experience: number | null;
  status: DoctorInviteStatus;
  expires_at: string;
  created_at: string;
}

const INVITE_SELECT =
  "id, code, email, role, specialty, department, bio, consultation_fee, years_experience, status, expires_at, created_at";
const INVITE_CODE_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const INVITE_CODE_LENGTH = 8;
const MAX_CODE_ATTEMPTS = 8;

function asInviteError(error: unknown): never {
  const message =
    error instanceof Error ? error.message : "Invite request failed.";
  throw new InviteError(message);
}

function mapInvite(row: InviteRow): Invite {
  return {
    id: row.id,
    code: row.code,
    email: row.email,
    role: row.role ?? "doctor",
    specialty: row.specialty,
    department: row.department,
    bio: row.bio,
    consultationFee: Number(row.consultation_fee ?? 0),
    yearsExperience: Number(row.years_experience ?? 0),
    status: row.status,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  };
}

/**
 * Status as an admin should see it: a pending invite past its expiry is
 * "expired" (the database only marks it when someone tries to claim it).
 */
export function effectiveInviteStatus(
  invite: Pick<Invite, "status" | "expiresAt">,
  now: Date = new Date(),
): DoctorInviteStatus {
  if (invite.status === "pending" && new Date(invite.expiresAt).getTime() <= now.getTime()) {
    return "expired";
  }
  return invite.status;
}

function generateInviteCode(): string {
  let code = "";
  for (let index = 0; index < INVITE_CODE_LENGTH; index += 1) {
    const charIndex = Math.floor(Math.random() * INVITE_CODE_CHARS.length);
    code += INVITE_CODE_CHARS[charIndex];
  }
  return code;
}

async function getCurrentUserId(): Promise<string> {
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    throw new InviteError("You must be signed in.");
  }
  return user.id;
}

function assertAdmin(): Promise<string> {
  return assertAdminOrThrow((message) => new InviteError(message));
}

function isUniqueViolation(error: { code?: string } | null): boolean {
  return error?.code === "23505";
}

export const invitesService = {
  async createInvite(input: CreateInviteInput): Promise<Invite> {
    const createdBy = await assertAdmin();
    const expiresAt = input.expiresAt ?? defaultInviteExpiryIso(7);
    const isDoctor = input.role === "doctor";
    if (isDoctor && !input.specialty?.trim()) {
      throw new InviteError("Enter a specialty for the doctor.");
    }

    for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt += 1) {
      const code = generateInviteCode();
      const { data, error } = await supabase
        .from("doctor_invites")
        .insert({
          code,
          email: input.email.trim(),
          role: input.role,
          specialty: isDoctor ? input.specialty?.trim() : null,
          department: isDoctor ? input.department?.trim() || null : null,
          bio: isDoctor ? input.bio?.trim() || null : null,
          consultation_fee: isDoctor ? input.consultationFee ?? 0 : 0,
          years_experience: isDoctor ? input.yearsExperience ?? 0 : 0,
          status: "pending",
          expires_at: expiresAt,
          created_by: createdBy,
        })
        .select(INVITE_SELECT)
        .single();

      if (!error && data) {
        return mapInvite(data as InviteRow);
      }
      if (!isUniqueViolation(error)) {
        asInviteError(error);
      }
    }

    throw new InviteError("Could not generate a unique invite code. Try again.");
  },

  createDoctorInvite(input: CreateDoctorInviteInput): Promise<Invite> {
    return invitesService.createInvite({ ...input, role: "doctor" });
  },

  /** Recent invites of every status and role (or one role), newest first. */
  async listInvites(role?: InviteRole): Promise<Invite[]> {
    await assertAdmin();

    let query = supabase.from("doctor_invites").select(INVITE_SELECT);
    if (role) {
      query = query.eq("role", role);
    }
    const { data, error } = await query
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) {
      asInviteError(error);
    }

    return (data ?? []).map((row) => mapInvite(row as InviteRow));
  },

  listDoctorInvites(): Promise<Invite[]> {
    return invitesService.listInvites("doctor");
  },

  async revokeDoctorInvite(inviteId: string): Promise<void> {
    await assertAdmin();

    const { data, error } = await supabase
      .from("doctor_invites")
      .update({ status: "revoked" })
      .eq("id", inviteId)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();

    if (error) {
      asInviteError(error);
    }
    if (!data) {
      throw new InviteError("Invite was not found or is no longer pending.");
    }
  },

  /** Any staff invite code (doctor or admin); returns the role granted. */
  async claimInvite(code: string): Promise<ClaimInviteResult> {
    await getCurrentUserId();

    const { data, error } = await supabase.rpc("claim_user_invite", {
      p_code: code.trim(),
    });

    if (error) {
      asInviteError(error);
    }

    const payload = data as
      | { success?: boolean; message?: string; role?: InviteRole }
      | null;
    if (!payload?.success || !payload.role) {
      throw new InviteError(payload?.message ?? "Could not activate staff access.");
    }

    return {
      role: payload.role,
      message: payload.message ?? "Staff access activated.",
    };
  },
};
