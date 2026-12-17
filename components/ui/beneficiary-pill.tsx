import { InitialsBadge, SelectCard } from "@/components/ui/select-card";
import type { BeneficiaryRelationship } from "@/types/scheduling";

interface BeneficiaryPillProps {
  displayName: string;
  relationship: BeneficiaryRelationship;
  selected?: boolean;
  onPress?: () => void;
  /** Extra line, e.g. date of birth. */
  detail?: string;
}

export function relationshipLabel(relationship: BeneficiaryRelationship): string {
  if (relationship === "self") {
    return "You";
  }
  return relationship.charAt(0).toUpperCase() + relationship.slice(1);
}

/** A person the account books for (self or a family member), as a choice. */
export function BeneficiaryPill({ displayName, relationship, selected = false, onPress, detail }: BeneficiaryPillProps) {
  return (
    <SelectCard
      description={[relationshipLabel(relationship), detail].filter(Boolean).join(" · ")}
      leading={<InitialsBadge name={displayName} />}
      onPress={onPress}
      selected={selected}
      title={displayName}
    />
  );
}
