import { Pressable } from "react-native";
import { ChevronLeft } from "lucide-react-native";

import { focusRing } from "@/components/ui/focus-ring";
import { Text } from "@/components/ui/text";
import { colors } from "@/lib/theme-colors";

interface BackButtonProps {
  onPress: () => void;
  /** Visible text next to the chevron; also the accessibility label. */
  label?: string;
  /** Icon-only (48pt target) for compact headers. */
  iconOnly?: boolean;
}

export function BackButton({ onPress, label = "Back", iconOnly = false }: BackButtonProps) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      className={[
        "min-h-icon flex-row items-center self-start rounded-full active:bg-primary-tint",
        iconOnly ? "w-icon justify-center" : "gap-1 pr-3",
        focusRing,
      ].join(" ")}
      hitSlop={4}
      onPress={onPress}
    >
      <ChevronLeft color={iconOnly ? colors.ink : colors.primary} size={28} />
      {iconOnly ? null : (
        <Text bold tone="primary" variant="body-lg">
          {label}
        </Text>
      )}
    </Pressable>
  );
}
