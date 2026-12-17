import { View } from "react-native";
import { CalendarClock, MapPin } from "lucide-react-native";

import { SelectCard } from "@/components/ui/select-card";
import { StatusChip } from "@/components/ui/status-chip";
import { Text } from "@/components/ui/text";
import { formatSessionTimes, placesLeftLabel } from "@/lib/session-groups";
import { colors } from "@/lib/theme-colors";
import type { ClinicSession } from "@/types/scheduling";

interface SessionOptionProps {
  session: ClinicSession;
  selected?: boolean;
  /** Shown instead of the places count, e.g. "Your current session". */
  note?: string;
  disabled?: boolean;
  onPress?: () => void;
  /** Doctor's name, when the list mixes doctors. */
  doctorName?: string;
}

/** A clinic session as a choice: time window, room and places left (or Full). */
export function SessionOption({ session, selected = false, note, disabled = false, onPress, doctorName }: SessionOptionProps) {
  const times = formatSessionTimes(session);
  const places = placesLeftLabel(session.placesLeft);
  const full = !session.isBookable;
  const room = session.room ? (/^\d/.test(session.room) ? `Room ${session.room}` : session.room) : null;

  return (
    <SelectCard
      accessibilityLabel={[times, doctorName, room, full ? "Full" : places, note].filter(Boolean).join(", ")}
      description={doctorName}
      disabled={disabled}
      meta={
        <View className="gap-1.5 pt-1">
          <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1">
            {room ? (
              <View className="flex-row items-center gap-1">
                <MapPin color={colors["ink-muted"]} size={16} />
                <Text tone="muted" variant="caption">
                  {room}
                </Text>
              </View>
            ) : null}
            {!full ? (
              <View className="flex-row items-center gap-1">
                <CalendarClock color={colors.primary} size={16} />
                <Text bold tone="primary" variant="caption">
                  {places}
                </Text>
              </View>
            ) : null}
          </View>
          {full ? <StatusChip status="full" /> : null}
          {note ? (
            <Text tone="muted" variant="caption">
              {note}
            </Text>
          ) : null}
        </View>
      }
      onPress={onPress}
      selected={selected}
      title={times}
    />
  );
}
