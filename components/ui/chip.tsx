import { Pressable, View } from "react-native";
import { Check } from "lucide-react-native";

import { focusRing } from "@/components/ui/focus-ring";
import { Text } from "@/components/ui/text";
import { selectionHaptic } from "@/lib/haptics";
import { colors } from "@/lib/theme-colors";

export interface ChipProps {
  label: string;
  /** Second line, e.g. the day number under "Mon". */
  sublabel?: string;
  selected?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  /** `radio` inside a single-choice row, `button` for a toggle filter. */
  role?: "radio" | "button";
  accessibilityLabel?: string;
  size?: "regular" | "large";
}

/** Filter or day chip. Selected adds a check mark and bold text, not just colour. */
export function Chip({
  label,
  sublabel,
  selected = false,
  disabled = false,
  onPress,
  role = "radio",
  accessibilityLabel,
  size = "regular",
}: ChipProps) {
  const a11yLabel = accessibilityLabel ?? [label, sublabel].filter(Boolean).join(" ");
  return (
    <Pressable
      accessibilityLabel={a11yLabel}
      accessibilityRole={role}
      accessibilityState={role === "radio" ? { checked: selected, disabled } : { selected, disabled }}
      className={[
        "items-center justify-center rounded-control border-2 px-4",
        size === "large" ? "min-h-chip-lg py-1" : "min-h-chip",
        selected ? "border-primary bg-primary" : "border-line bg-surface",
        disabled ? "opacity-50" : selected ? "" : "active:bg-primary-tint",
        focusRing,
      ].join(" ")}
      disabled={disabled || !onPress}
      onPress={() => {
        selectionHaptic();
        onPress?.();
      }}
    >
      <View className="flex-row items-center gap-1.5">
        {selected && !sublabel ? <Check color={colors.surface} size={16} strokeWidth={3} /> : null}
        <Text bold={selected} tone={selected ? "inverse" : "ink"} variant="caption">
          {label}
        </Text>
      </View>
      {sublabel ? (
        <Text bold tone={selected ? "inverse" : "ink"} variant="body-lg">
          {sublabel}
        </Text>
      ) : null}
    </Pressable>
  );
}
