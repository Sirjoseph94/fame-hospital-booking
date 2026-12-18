import { Pressable, View } from "react-native";

import { focusRing } from "@/components/ui/focus-ring";
import { Text } from "@/components/ui/text";
import { selectionHaptic } from "@/lib/haptics";

export interface SwitchRowProps {
  label: string;
  /** What turning it on does, in plain words. */
  description?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
}

/** A labelled on/off setting. The whole row is the switch. */
export function SwitchRow({ label, description, value, onValueChange, disabled = false }: SwitchRowProps) {
  return (
    <Pressable
      accessibilityHint={description}
      accessibilityLabel={label}
      accessibilityRole="switch"
      aria-checked={value}
      aria-disabled={disabled}
      className={[
        "min-h-icon flex-row items-center gap-4 rounded-control py-2",
        disabled ? "opacity-50" : "web:hover:opacity-90",
        focusRing,
      ].join(" ")}
      disabled={disabled}
      onPress={() => {
        selectionHaptic();
        onValueChange(!value);
      }}
    >
      <View className="min-w-0 flex-1 gap-0.5">
        <Text bold variant="body">
          {label}
        </Text>
        {description ? (
          <Text tone="muted" variant="caption">
            {description}
          </Text>
        ) : null}
      </View>
      <View
        aria-hidden
        className={[
          "h-8 w-14 justify-center rounded-full p-1",
          value ? "items-end bg-primary" : "items-start bg-line-strong",
        ].join(" ")}
        importantForAccessibility="no-hide-descendants"
      >
        <View className="h-6 w-6 rounded-full bg-surface" />
      </View>
      <Text aria-hidden className="w-8" importantForAccessibility="no" tone={value ? "primary" : "muted"} variant="caption" bold>
        {value ? "On" : "Off"}
      </Text>
    </Pressable>
  );
}
