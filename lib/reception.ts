import type { BeneficiaryRelationship } from "@/types/scheduling";

/** Name contains the search, or the year of birth starts with it. */
export function matchesReceptionSearch(
  row: { beneficiaryName: string; birthYear?: string },
  search: string,
): boolean {
  const term = search.trim().toLowerCase();
  if (!term) return true;
  if (/^\d+$/.test(term)) {
    return row.birthYear?.startsWith(term) ?? false;
  }
  return row.beneficiaryName.toLowerCase().includes(term);
}

export interface ReceptionNoteInput {
  birthYear?: string;
  relationship: BeneficiaryRelationship;
  accountHolderName: string;
  /** Reception access needs (wheelchair, interpreter…), shown last when recorded. */
  accessNeeds?: string;
}

/** "1st", "2nd", "3rd", "11th"… */
export function ordinal(value: number): string {
  const tens = value % 100;
  if (tens >= 11 && tens <= 13) return `${value}th`;
  return `${value}${["th", "st", "nd", "rd"][value % 10] ?? "th"}`;
}

/** Appointments note line: year of birth, who booked, waitlist place. */
export function appointmentNote(row: {
  yearOfBirth?: number;
  holderName?: string;
  waitlistPosition?: number;
}): string {
  return [
    row.yearOfBirth ? `Born ${row.yearOfBirth}` : null,
    row.holderName ? `booked by ${row.holderName}` : null,
    row.waitlistPosition ? `${ordinal(row.waitlistPosition)} on the waitlist` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The line under a patient's name: "Born 2018 · booked by Sara Mensah". */
export function receptionNote({ birthYear: year, relationship, accountHolderName, accessNeeds }: ReceptionNoteInput): string {
  return [
    year ? `Born ${year}` : null,
    relationship === "self" ? null : `booked by ${accountHolderName}`,
    accessNeeds?.trim() || null,
  ]
    .filter(Boolean)
    .join(" · ");
}
