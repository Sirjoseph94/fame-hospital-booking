import { Pressable, Text, View } from "react-native";

export interface Choice<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

/** Single-choice chips (role pickers, filters). */
export function ChoiceChips<T extends string>({
  choices,
  value,
  onChange,
  accessibilityLabel,
}: {
  choices: Choice<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Names the group for screen readers, e.g. "Role". */
  accessibilityLabel: string;
}) {
  return (
    <View accessibilityLabel={accessibilityLabel} accessibilityRole="radiogroup" className="flex-row flex-wrap gap-2">
      {choices.map((choice) => {
        const selected = choice.value === value;
        return (
          <Pressable
            key={choice.value}
            accessibilityLabel={`${accessibilityLabel}: ${choice.label}`}
            accessibilityRole="radio"
            accessibilityState={{ selected, checked: selected, disabled: choice.disabled }}
            className={[
              "min-h-11 justify-center rounded-full px-4 py-2 web:hover:opacity-90",
              selected ? "bg-primary" : "border border-ink-muted bg-surface",
              choice.disabled ? "opacity-50" : "",
            ].join(" ")}
            disabled={choice.disabled}
            onPress={() => onChange(choice.value)}
          >
            <Text className={`text-sm font-semibold ${selected ? "text-surface" : "text-ink-muted"}`}>
              {choice.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
