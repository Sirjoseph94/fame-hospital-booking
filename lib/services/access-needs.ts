import { supabase } from "@/lib/supabase";

/** Longest access-needs note (beneficiaries_access_needs_length). */
export const ACCESS_NEEDS_MAX_LENGTH = 200;

export class AccessNeedsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AccessNeedsError";
  }
}

/**
 * What reception should know to help someone (wheelchair, interpreter…),
 * kept per person on beneficiaries.access_needs. The account holder reads and
 * writes their own people's notes (existing beneficiaries RLS).
 */
export const accessNeedsService = {
  /** beneficiary id → note, for one account's people. */
  async list(accountHolderId: string): Promise<Map<string, string>> {
    const { data, error } = await supabase
      .from("beneficiaries")
      .select("id, access_needs")
      .eq("account_holder_id", accountHolderId);
    if (error) {
      throw new AccessNeedsError(error.message || "Could not load access needs.");
    }
    return new Map(
      ((data ?? []) as { id: string; access_needs: string | null }[])
        .filter((row) => row.access_needs)
        .map((row) => [row.id, row.access_needs as string]),
    );
  },

  async set(beneficiaryId: string, accessNeeds: string): Promise<void> {
    const value = accessNeeds.trim();
    if (value.length > ACCESS_NEEDS_MAX_LENGTH) {
      throw new AccessNeedsError(`Keep access needs under ${ACCESS_NEEDS_MAX_LENGTH} characters.`);
    }
    const { error } = await supabase
      .from("beneficiaries")
      .update({ access_needs: value || null })
      .eq("id", beneficiaryId);
    if (error) {
      throw new AccessNeedsError(error.message || "Could not save access needs.");
    }
  },
};
