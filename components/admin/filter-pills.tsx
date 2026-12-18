import { Platform, Pressable, View } from "react-native";

import { focusRing } from "@/components/ui/focus-ring";
import { Text } from "@/components/ui/text";
import { selectionHaptic } from "@/lib/haptics";
import { webAria } from "@/lib/web-aria";

export interface FilterPill<T extends string> {
  value: T;
  label: string;
  /** Shown after the label, e.g. "Doctors 12". Omit while unknown. */
  count?: number;
  disabled?: boolean;
}

export interface FilterPillsProps<T extends string> {
  pills: readonly FilterPill<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Names the group for screen readers, e.g. "Show". */
  accessibilityLabel: string;
}

/**
 * One-of-many filter pills with optional counts; wraps onto more lines on
 * narrow screens. Selected is bold and filled, not just a different colour.
 */
export function FilterPills<T extends string>({ pills, value, onChange, accessibilityLabel }: FilterPillsProps<T>) {
  return (
    <View
      accessibilityLabel={accessibilityLabel}
      className="flex-row flex-wrap gap-2"
      role={Platform.OS === "web" ? "group" : undefined}
    >
      {pills.map((pill) => {
        const selected = pill.value === value;
        const label = pill.count === undefined ? pill.label : `${pill.label}, ${pill.count}`;
        return (
          <Pressable
            key={pill.value}
            accessibilityLabel={label}
            accessibilityRole="button"
            accessibilityState={{ selected, disabled: pill.disabled }}
            className={[
              "min-h-target flex-row items-center gap-2 rounded-full border px-4",
              selected ? "border-ink bg-ink" : "border-line-strong bg-surface web:hover:bg-divider",
              pill.disabled ? "opacity-50" : "",
              focusRing,
            ].join(" ")}
            disabled={pill.disabled}
            onPress={() => {
              if (selected) return;
              selectionHaptic();
              onChange(pill.value);
            }}
            {...webAria({ "aria-pressed": selected })}
          >
            <Text bold={selected} tone={selected ? "inverse" : "ink"} variant="caption">
              {pill.label}
            </Text>
            {pill.count === undefined ? null : (
              <Text bold tone={selected ? "inverse" : "muted"} variant="caption">
                {pill.count}
              </Text>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}
