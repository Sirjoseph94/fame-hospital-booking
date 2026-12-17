import { useBeneficiaries } from "@/lib/queries/beneficiaries";
import { useBookingStore } from "@/lib/stores/booking";
import { useSessionStore } from "@/lib/stores/session";

/** The person the current booking is for, for headings like "Who should Grace see?". */
export function useBookingPatient(): { name: string | null; isSelf: boolean } {
  const userId = useSessionStore((state) => state.session?.userId);
  const beneficiaryId = useBookingStore((state) => state.beneficiaryId);
  const { data } = useBeneficiaries(beneficiaryId ? userId : undefined);
  const person = data?.find((row) => row.id === beneficiaryId);
  return { name: person?.displayName ?? null, isSelf: person ? person.relationship === "self" : true };
}

/** "Grace" from "Grace Mensah". */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}
