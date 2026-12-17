import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { ChevronRight } from "lucide-react-native";

import { Card } from "@/components/ui/card";
import { focusRing } from "@/components/ui/focus-ring";
import { StatusChip } from "@/components/ui/status-chip";
import { Text } from "@/components/ui/text";
import { useMyWaitlist } from "@/lib/queries/visit-flow";
import { formatSessionWhen } from "@/lib/session-groups";
import { colors } from "@/lib/theme-colors";

interface WaitlistCardProps {
  userId: string;
  doctorName: (doctorId: string) => string;
  patientName: (beneficiaryId: string) => string;
}

export function waitlistPositionLabel(position: number): string {
  return position === 1 ? "Next in line for a place" : `Number ${position} on the waitlist`;
}

/** My Visits: sessions the patient is waiting for a place in. Each opens its waitlist detail. */
export function WaitlistCard({ userId, doctorName, patientName }: WaitlistCardProps) {
  const waitlistQuery = useMyWaitlist(userId);
  const entries = waitlistQuery.data ?? [];
  if (entries.length === 0) {
    return null;
  }

  return (
    <Card className="gap-1">
      <Text accessibilityRole="header" bold variant="body-lg">
        Waitlists
      </Text>
      <Text tone="muted" variant="body">
        If a place frees up, you&apos;re booked automatically and we&apos;ll let you know.
      </Text>
      {entries.map((entry) => {
        const when = formatSessionWhen(entry);
        const doctor = doctorName(entry.doctorId);
        const position = waitlistPositionLabel(entry.position);
        return (
          <Pressable
            key={entry.id}
            accessibilityHint="Opens the waitlist details"
            accessibilityLabel={`${patientName(entry.beneficiaryId)} with ${doctor}, ${when}. ${position}.`}
            accessibilityRole="button"
            className={`min-h-select flex-row items-center gap-3 border-t border-divider py-3 active:bg-primary-tint ${focusRing}`}
            onPress={() => router.push({ pathname: "/waitlist/[id]", params: { id: entry.id } })}
          >
            <View className="min-w-0 flex-1 gap-1">
              <Text bold variant="body">
                {patientName(entry.beneficiaryId)} · {doctor}
              </Text>
              <Text tone="muted" variant="body">
                {when}
              </Text>
              <StatusChip label={position} status="waitlisted" />
            </View>
            <ChevronRight color={colors["ink-muted"]} size={22} />
          </Pressable>
        );
      })}
    </Card>
  );
}
