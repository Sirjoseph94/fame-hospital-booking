import { Pressable, View } from "react-native";
import { ChevronRight, MapPin } from "lucide-react-native";

import { Card } from "@/components/ui/card";
import { DateBlock } from "@/components/ui/date-block";
import { focusRing } from "@/components/ui/focus-ring";
import { StatusChip, type QueueStatus } from "@/components/ui/status-chip";
import { Text } from "@/components/ui/text";
import { formatRoom, formatSessionTimes, formatSessionWhen } from "@/lib/session-groups";
import { visitStage, visitStatusLabel, type VisitProgress } from "@/lib/visit-status-label";
import { colors } from "@/lib/theme-colors";
import type { AppointmentDbStatus, AppointmentStatus, VisitStage } from "@/types/scheduling";

interface VisitCardProps {
  beneficiaryName: string;
  doctorName: string;
  /** Session window. */
  startsAt: string;
  endsAt: string;
  status: AppointmentStatus;
  dbStatus?: AppointmentDbStatus;
  room?: string;
  proxyTag?: string;
  /** The whole clinic session was cancelled (with an optional reason). */
  sessionCancelled?: { reason?: string };
  /** Check-in / queue state on the day. */
  progress?: VisitProgress;
  onPress?: () => void;
}

const chipByStage: Record<VisitStage, QueueStatus> = {
  booked: "booked",
  waiting: "waiting",
  "with-doctor": "with-doctor",
  seen: "seen",
  "no-show": "no-show",
  cancelled: "cancelled",
};

export function VisitCard({
  beneficiaryName,
  doctorName,
  startsAt,
  endsAt,
  status,
  dbStatus,
  room,
  proxyTag,
  sessionCancelled,
  progress,
  onPress,
}: VisitCardProps) {
  const when = formatSessionWhen({ startsAt, endsAt });
  const label = visitStatusLabel(status, dbStatus, "patient", startsAt, new Date(), progress);
  const stage = visitStage({ status, checkedInAt: progress?.checkedInAt, calledAt: progress?.calledAt });
  const summary = `${label} visit for ${beneficiaryName} with ${doctorName}, ${when}${room ? `, ${formatRoom(room)}` : ""}`;

  const body = (
    <Card className="gap-3">
      <View className="flex-row gap-4">
        <DateBlock date={startsAt} emphasis={status === "upcoming"} />
        <View className="min-w-0 flex-1 gap-1">
          <Text bold selectable variant="body-lg">
            {doctorName}
          </Text>
          <Text selectable variant="body">
            {formatSessionTimes({ startsAt, endsAt })}
          </Text>
          {room ? (
            <View className="flex-row items-center gap-1">
              <MapPin color={colors["ink-muted"]} size={16} />
              <Text selectable tone="muted" variant="caption">
                {formatRoom(room)}
              </Text>
            </View>
          ) : null}
          <Text selectable tone="muted" variant="caption">
            {proxyTag ?? `For ${beneficiaryName}`}
          </Text>
          <View className="pt-1">
            <StatusChip label={label} status={chipByStage[stage]} />
          </View>
        </View>
        {onPress ? (
          <View aria-hidden className="justify-center" importantForAccessibility="no">
            <ChevronRight color={colors["ink-muted"]} size={22} />
          </View>
        ) : null}
      </View>

      {status === "cancelled" && sessionCancelled ? (
        <Text selectable variant="body">
          The doctor&apos;s clinic was cancelled
          {sessionCancelled.reason ? `: ${sessionCancelled.reason}` : "."} Please book another session.
        </Text>
      ) : null}
    </Card>
  );

  if (!onPress) {
    return <View accessibilityLabel={summary}>{body}</View>;
  }

  return (
    <Pressable
      accessibilityHint="Opens the visit"
      accessibilityLabel={summary}
      accessibilityRole="button"
      className={`rounded-card active:opacity-90 ${focusRing}`}
      onPress={onPress}
    >
      {body}
    </Pressable>
  );
}
