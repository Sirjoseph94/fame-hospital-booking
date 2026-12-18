import { Platform, Pressable, View } from "react-native";

import { focusRing } from "@/components/ui/focus-ring";
import { Text } from "@/components/ui/text";
import { selectionHaptic } from "@/lib/haptics";
import { webAria } from "@/lib/web-aria";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Names the group for screen readers, e.g. "Role". */
  accessibilityLabel: string;
  /** Greys out every option (e.g. you can't change your own role). */
  disabled?: boolean;
}

/**
 * One choice from a few equal options, 48 tall. Native screen readers hear a
 * radio group; on web each segment is a toggle button with aria-pressed.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
  disabled = false,
}: SegmentedControlProps<T>) {
  const isWeb = Platform.OS === "web";
  return (
    <View
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={isWeb ? undefined : "radiogroup"}
      className="min-h-icon flex-row gap-1 rounded-control border border-line-strong bg-paper p-1"
      role={isWeb ? "group" : undefined}
    >
      {options.map((option) => {
        const selected = option.value === value;
        const optionDisabled = disabled || option.disabled === true;
        return (
          <Pressable
            key={option.value}
            accessibilityLabel={option.label}
            accessibilityRole={isWeb ? "button" : "radio"}
            accessibilityState={{ checked: selected, disabled: optionDisabled }}
            className={[
              "min-h-target flex-1 items-center justify-center rounded-control px-3",
              selected ? "bg-surface border border-line-strong" : "web:hover:bg-divider",
              optionDisabled ? "opacity-50" : "",
              focusRing,
            ].join(" ")}
            disabled={optionDisabled}
            onPress={() => {
              if (selected) return;
              selectionHaptic();
              onChange(option.value);
            }}
            {...webAria({ "aria-pressed": selected })}
          >
            <Text bold={selected} tone={selected ? "ink" : "muted"} variant="body-compact">
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
