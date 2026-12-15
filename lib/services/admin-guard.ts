import { supabase } from "@/lib/supabase";

/** Thrown when a signed-in user is not an admin. Map to your service error at the boundary. */
export class AdminForbiddenError extends Error {
  constructor(message = "Only administrators can perform this action.") {
    super(message);
    this.name = "AdminForbiddenError";
  }
}

/** Requires an active admin session; returns the admin user id. */
export async function assertAdminUserId(): Promise<string> {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new AdminForbiddenError("You must be signed in.");
  }

  const { data, error } = await supabase
    .from("profiles")
    .select("role, is_active")
    .eq("id", user.id)
    .maybeSingle();

  if (error) {
    throw new AdminForbiddenError(error.message);
  }
  if (data?.role !== "admin" || data.is_active === false) {
    throw new AdminForbiddenError();
  }

  return user.id;
}

/** Runs {@link assertAdminUserId} and remaps a forbidden result onto the caller's error type. */
export async function assertAdminOrThrow<E extends Error>(
  toError: (message: string) => E,
): Promise<string> {
  try {
    return await assertAdminUserId();
  } catch (error) {
    if (error instanceof AdminForbiddenError) {
      throw toError(error.message);
    }
    throw error;
  }
}
