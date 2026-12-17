import { View } from "react-native";
import { format, parseISO } from "date-fns";

import { Text } from "@/components/ui/text";

interface DateBlockProps {
  /** ISO string or Date. */
  date: string | Date;
  /** Highlighted (e.g. today or the next visit). */
  emphasis?: boolean;
}

/** Calendar-style block: weekday, day number, month. */
export function DateBlock({ date, emphasis = false }: DateBlockProps) {
  const value = typeof date === "string" ? parseISO(date) : date;
  return (
    <View
      accessibilityLabel={format(value, "EEEE d MMMM")}
      className={[
        "min-w-select items-center rounded-control px-2 py-2",
        emphasis ? "bg-primary" : "bg-primary-tint",
      ].join(" ")}
    >
      <Text bold tone={emphasis ? "inverse" : "primary"} variant="overline">
        {format(value, "EEE")}
      </Text>
      <Text bold tone={emphasis ? "inverse" : "ink"} variant="title">
        {format(value, "d")}
      </Text>
      <Text tone={emphasis ? "inverse" : "muted"} variant="caption">
        {format(value, "MMM")}
      </Text>
    </View>
  );
}
