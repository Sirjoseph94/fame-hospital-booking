import { View } from "react-native";

import { Text } from "@/components/ui/text";

interface CapacityBarProps {
  booked: number;
  capacity: number;
  /** Shown under the bar, e.g. "8 of 20 places booked · 2 on the waitlist". */
  label: string;
  muted?: boolean;
}

/** How full a session is: booked share of its patient limit. */
export function CapacityBar({ booked, capacity, label, muted = false }: CapacityBarProps) {
  const percent = capacity > 0 ? Math.min(100, Math.round((booked / capacity) * 100)) : 0;
  return (
    <View accessibilityLabel={label} className="gap-2">
      <View aria-hidden className="h-2 flex-row overflow-hidden rounded-full bg-divider">
        {percent > 0 ? (
          <View
            className={`h-full rounded-full ${muted ? "bg-line-strong" : percent >= 100 ? "bg-prep-icon" : "bg-primary"}`}
            style={{ width: `${percent}%` }}
          />
        ) : null}
      </View>
      <Text tone="muted" variant="caption">
        {label}
      </Text>
    </View>
  );
}
