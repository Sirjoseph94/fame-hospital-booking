import { visitStage } from "@/lib/visit-status-label";
import type { Appointment, BeneficiaryRelationship, VisitStage } from "@/types/scheduling";

type ReceptionVisit = Pick<Appointment, "status" | "checkedInAt" | "calledAt" | "queueNumber" | "finishedAt">;

/** Reception order: with doctor, waiting, not arrived, seen, no-show. */
const stageRank: Record<VisitStage, number> = {
  "with-doctor": 0,
  waiting: 1,
  booked: 2,
  seen: 3,
  "no-show": 4,
  cancelled: 5,
};

/**
 * Live bookings in the order reception works through them. Waiting patients
 * keep arrival order (queue number); not-arrived keep booking order (the
 * order they come in); finished visits most recent first.
 */
export function receptionOrder<V extends ReceptionVisit>(visits: readonly V[]): V[] {
  return visits
    .map((visit, index) => ({ visit, index, stage: visitStage(visit) }))
    .filter((row) => row.stage !== "cancelled")
    .sort((left, right) => {
      const byStage = stageRank[left.stage] - stageRank[right.stage];
      if (byStage !== 0) return byStage;
      if (left.stage === "waiting") return (left.visit.queueNumber ?? 0) - (right.visit.queueNumber ?? 0);
      if (left.stage === "with-doctor") return (left.visit.calledAt ?? "").localeCompare(right.visit.calledAt ?? "");
      if (left.stage === "seen" || left.stage === "no-show") {
        return (right.visit.finishedAt ?? "").localeCompare(left.visit.finishedAt ?? "");
      }
      return left.index - right.index;
    })
    .map((row) => row.visit);
}

/** Year from a "yyyy-MM-dd" date of birth, if there is one. */
export function birthYear(dob: string | undefined): string | undefined {
  const match = dob ? /^(\d{4})-/.exec(dob) : null;
  return match ? match[1] : undefined;
}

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
