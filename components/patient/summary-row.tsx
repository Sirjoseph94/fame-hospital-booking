import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { focusRing } from "@/components/ui/focus-ring";
import { Text } from "@/components/ui/text";

interface SummaryRowProps {
  label: string;
  value: string;
  detail?: ReactNode;
  /** Shows a "Change" button. */
  onChange?: () => void;
  changeLabel?: string;
  last?: boolean;
}

/** One answer on "Check and book", with a way to change it. */
export function SummaryRow({ label, value, detail, onChange, changeLabel = "Change", last = false }: SummaryRowProps) {
  return (
    <View className={["flex-row items-start gap-3 py-3", last ? "" : "border-b border-divider"].join(" ")}>
      <View className="min-w-0 flex-1 gap-0.5">
        <Text tone="muted" variant="overline">
          {label}
        </Text>
        <Text bold selectable variant="body-lg">
          {value}
        </Text>
        {detail}
      </View>
      {onChange ? (
        <Pressable
          accessibilityLabel={`${changeLabel} ${label.toLowerCase()}`}
          accessibilityRole="button"
          className={`min-h-icon justify-center rounded-control px-3 active:bg-primary-tint ${focusRing}`}
          onPress={onChange}
        >
          <Text bold tone="primary" variant="body">
            {changeLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
