import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { Check } from "lucide-react-native";

import { focusRing } from "@/components/ui/focus-ring";
import { Text } from "@/components/ui/text";
import { selectionHaptic } from "@/lib/haptics";
import { colors } from "@/lib/theme-colors";

export interface SelectCardProps {
  title: string;
  description?: string;
  /** Extra line under the description, e.g. places left. */
  meta?: ReactNode;
  /** Shown on the left, e.g. initials or a date block. */
  leading?: ReactNode;
  selected?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  /** Defaults to "title, description". */
  accessibilityLabel?: string;
  accessibilityHint?: string;
  className?: string;
}

/**
 * One choice in a single-choice list (radio). Selected: tinted fill, 2px
 * primary border and a check mark, so it never relies on colour alone.
 */
export function SelectCard({
  title,
  description,
  meta,
  leading,
  selected = false,
  disabled = false,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  className,
}: SelectCardProps) {
  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={accessibilityLabel ?? [title, description].filter(Boolean).join(", ")}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, disabled: disabled || !onPress }}
      className={[
        "min-h-select flex-row items-center gap-3 rounded-card border-2 px-4 py-3",
        selected ? "border-primary bg-primary-tint" : "border-line bg-surface",
        disabled ? "opacity-60" : "active:bg-primary-tint web:hover:border-line-strong",
        focusRing,
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      disabled={disabled || !onPress}
      onPress={() => {
        selectionHaptic();
        onPress?.();
      }}
    >
      {leading}
      <View className="min-w-0 flex-1 gap-0.5">
        <Text bold variant="body-lg">
          {title}
        </Text>
        {description ? (
          <Text tone="muted" variant="body">
            {description}
          </Text>
        ) : null}
        {meta}
      </View>
      <View
        aria-hidden
        className={[
          "h-7 w-7 items-center justify-center rounded-full border-2",
          selected ? "border-primary bg-primary" : "border-line-strong bg-surface",
        ].join(" ")}
        importantForAccessibility="no"
      >
        {selected ? <Check color={colors.surface} size={16} strokeWidth={3} /> : null}
      </View>
    </Pressable>
  );
}

/** Round initials badge for people in a SelectCard. */
export function InitialsBadge({ name }: { name: string }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
  return (
    <View
      aria-hidden
      className="h-12 w-12 items-center justify-center rounded-full border-2 border-primary-tint bg-surface"
      importantForAccessibility="no"
    >
      <Text bold tone="primary" variant="body">
        {initials || "?"}
      </Text>
    </View>
  );
}
