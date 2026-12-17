import {
  createClient,
  type SupabaseClient,
} from "@supabase/supabase-js"; // version pinned in ./deno.json + deno.lock

/** Service-role client (untyped schema: rows are plain records). */
type Db = SupabaseClient;

type Role = "patient" | "doctor" | "admin";

interface DoctorFields {
  specialty: string;
  department: string | null;
  bio: string | null;
  consultationFee: number;
  yearsExperience: number;
}

interface InviteInput {
  email: string;
  fullName: string;
  role: Role;
  redirectTo: string;
  doctor: DoctorFields | null;
}

const corsHeaders = {
  // Called from the admin app (web included); every request carries the
  // admin's JWT, which the gateway verifies before this code runs.
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function errorResponse(status: number, code: string, message: string) {
  return jsonResponse({ error: { code, message } }, status);
}

function invalid(message: string): never {
  throw new HttpError(400, "INVALID_INPUT", message);
}

function optionalText(value: unknown, field: string, max: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") invalid(`${field} must be text.`);
  const trimmed = value.trim();
  if (trimmed.length > max) invalid(`${field} must be ${max} characters or fewer.`);
  return trimmed || null;
}

function redirectUrl(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.length > 500) {
    invalid("A redirect URL is required.");
  }
  try {
    new URL(value);
  } catch {
    invalid("The redirect URL is not valid.");
  }
  return value.trim();
}

function parseDoctorFields(value: unknown): DoctorFields {
  if (!value || typeof value !== "object") invalid("Doctor details are required.");
  const doctor = value as Record<string, unknown>;
  const specialty = optionalText(doctor.specialty, "Specialty", 80);
  if (!specialty || specialty.length < 2) invalid("Enter a specialty.");
  const fee = doctor.consultationFee ?? 0;
  if (typeof fee !== "number" || !Number.isFinite(fee) || fee < 0) {
    invalid("Fee must be zero or more.");
  }
  const years = doctor.yearsExperience ?? 0;
  if (typeof years !== "number" || !Number.isInteger(years) || years < 0) {
    invalid("Use a whole number of years.");
  }
  return {
    specialty,
    department: optionalText(doctor.department, "Department", 80),
    bio: optionalText(doctor.bio, "Bio", 2000),
    consultationFee: fee,
    yearsExperience: years,
  };
}

function parseInvite(body: Record<string, unknown>): InviteInput {
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!EMAIL_PATTERN.test(email) || email.length > 254) invalid("Enter a valid email address.");
  const fullName = optionalText(body.fullName, "Full name", 120);
  if (!fullName) invalid("Enter the person's full name.");
  const role = body.role;
  if (role !== "patient" && role !== "doctor" && role !== "admin") {
    invalid("Choose patient, doctor or admin.");
  }
  return {
    email,
    fullName,
    role,
    redirectTo: redirectUrl(body.redirectTo),
    doctor: role === "doctor" ? parseDoctorFields(body.doctor) : null,
  };
}

/** The signed-in caller, if they are an active admin. */
async function requireAdmin(req: Request, db: Db): Promise<string> {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) {
    throw new HttpError(401, "NOT_AUTHENTICATED", "Sign in again, then retry.");
  }

  const caller = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
  const { data, error } = await caller.auth.getUser(token);
  if (error || !data.user) {
    throw new HttpError(401, "NOT_AUTHENTICATED", "Sign in again, then retry.");
  }

  const { data: profile, error: profileError } = await db
    .from("profiles")
    .select("role, is_active")
    .eq("id", data.user.id)
    .maybeSingle();
  if (profileError) {
    throw new HttpError(500, "SERVER_ERROR", profileError.message);
  }
  if (profile?.role !== "admin" || profile.is_active !== true) {
    throw new HttpError(403, "FORBIDDEN", "Only administrators can manage users.");
  }
  return data.user.id;
}

async function audit(
  db: Db,
  actorId: string,
  action: string,
  targetId: string,
  metadata: Record<string, unknown>,
) {
  const { error } = await db.from("admin_audit_log").insert({
    actor_id: actorId,
    action,
    target_type: "profile",
    target_id: targetId,
    metadata,
  });
  if (error) {
    throw new Error(error.message);
  }
}

/** Steps after the auth user exists. The sign-up trigger has created a patient profile. */
async function setUpAccount(db: Db, userId: string, input: InviteInput, actorId: string) {
  if (input.role !== "patient") {
    const { error } = await db.from("profiles").update({ role: input.role }).eq("id", userId);
    if (error) throw new Error(error.message);
  }

  if (input.doctor) {
    const { error } = await db.from("doctors").insert({
      id: userId,
      specialty: input.doctor.specialty,
      department: input.doctor.department ?? "Outpatients",
      bio: input.doctor.bio,
      consultation_fee: input.doctor.consultationFee,
      years_experience: input.doctor.yearsExperience,
      is_active: true,
    });
    if (error) throw new Error(error.message);
  }

  await audit(db, actorId, "user_invited", userId, {
    email: input.email,
    role: input.role,
    method: "email",
    ...(input.doctor ? { specialty: input.doctor.specialty } : {}),
  });
}

async function invite(db: Db, actorId: string, body: Record<string, unknown>) {
  const input = parseInvite(body);

  const { data: existing, error: lookupError } = await db.rpc("admin_find_auth_user", {
    p_email: input.email,
  });
  if (lookupError) {
    throw new HttpError(500, "SERVER_ERROR", lookupError.message);
  }
  const found = (existing as { id: string; email_confirmed: boolean }[] | null)?.[0];
  if (found) {
    throw found.email_confirmed
      ? new HttpError(409, "EMAIL_EXISTS", "This email already has an account; change their role in Users instead.")
      : new HttpError(409, "INVITE_PENDING", "This email has already been invited. Open them in Users to resend the invite.");
  }

  const { data, error } = await db.auth.admin.inviteUserByEmail(input.email, {
    data: { full_name: input.fullName },
    redirectTo: input.redirectTo,
  });
  if (error || !data.user) {
    if (error?.status === 422 || /already/i.test(error?.message ?? "")) {
      throw new HttpError(409, "EMAIL_EXISTS", "This email already has an account; change their role in Users instead.");
    }
    if (error?.status === 429) {
      throw new HttpError(429, "RATE_LIMITED", "Too many invite emails were sent. Wait a few minutes, then try again.");
    }
    throw new HttpError(502, "INVITE_FAILED", error?.message ?? "The invite email could not be sent.");
  }

  const userId = data.user.id;
  try {
    await setUpAccount(db, userId, input, actorId);
  } catch (cause) {
    // Remove the half-created account so the admin can simply retry.
    await db.auth.admin.deleteUser(userId);
    const message = cause instanceof Error ? cause.message : "unknown error";
    throw new HttpError(500, "SETUP_FAILED", `The account could not be set up (${message}). Nothing was saved; try again.`);
  }

  return { user: { id: userId, email: input.email, role: input.role } };
}

async function resend(db: Db, actorId: string, body: Record<string, unknown>) {
  const userId = typeof body.userId === "string" ? body.userId : "";
  if (!UUID_PATTERN.test(userId)) invalid("A user id is required.");
  const redirectTo = redirectUrl(body.redirectTo);

  const { data, error } = await db.auth.admin.getUserById(userId);
  if (error || !data.user) {
    throw new HttpError(404, "NOT_FOUND", "User not found.");
  }
  if (data.user.email_confirmed_at || !data.user.email) {
    throw new HttpError(
      409,
      "ALREADY_CONFIRMED",
      "This person has already accepted their invite. They can use \"Forgot password\" on the sign-in screen.",
    );
  }

  // Inviting an existing, unconfirmed user sends them a fresh invite link.
  const { error: inviteError } = await db.auth.admin.inviteUserByEmail(data.user.email, { redirectTo });
  if (inviteError) {
    if (inviteError.status === 429) {
      throw new HttpError(429, "RATE_LIMITED", "Too many invite emails were sent. Wait a few minutes, then try again.");
    }
    throw new HttpError(502, "INVITE_FAILED", inviteError.message);
  }

  await audit(db, actorId, "user_invite_resent", userId, { email: data.user.email });
  return { ok: true };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return errorResponse(405, "METHOD_NOT_ALLOWED", "Use POST.");
  }

  const db = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  try {
    const actorId = await requireAdmin(req, db);

    let body: Record<string, unknown>;
    try {
      const parsed = await req.json();
      if (!parsed || typeof parsed !== "object") throw new Error("not an object");
      body = parsed as Record<string, unknown>;
    } catch {
      return errorResponse(400, "INVALID_INPUT", "Send a JSON body.");
    }

    switch (body.action) {
      case "invite":
        return jsonResponse(await invite(db, actorId, body));
      case "resend":
        return jsonResponse(await resend(db, actorId, body));
      default:
        return errorResponse(400, "INVALID_INPUT", "Unknown action.");
    }
  } catch (cause) {
    if (cause instanceof HttpError) {
      return errorResponse(cause.status, cause.code, cause.message);
    }
    const message = cause instanceof Error ? cause.message : "unknown_error";
    return errorResponse(500, "SERVER_ERROR", message);
  }
});
