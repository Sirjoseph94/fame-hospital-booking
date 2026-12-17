import { Pressable, View } from "react-native";
import { ChevronLeft } from "lucide-react-native";

import { focusRing } from "@/components/ui/focus-ring";
import { Text } from "@/components/ui/text";
import { colors } from "@/lib/theme-colors";

export interface StepHeaderProps {
  step: number;
  total: number;
  onBack?: () => void;
  onCancel?: () => void;
  backLabel?: string;
  cancelLabel?: string;
}

/** Back · "Step N of M" · Cancel, with a progress bar underneath. */
export function StepHeader({
  step,
  total,
  onBack,
  onCancel,
  backLabel = "Back",
  cancelLabel = "Cancel",
}: StepHeaderProps) {
  const percent = Math.min(100, Math.max(0, (step / total) * 100));
  return (
    <View className="gap-2 bg-paper px-2 pb-3 pt-1">
      <View className="min-h-icon flex-row items-center justify-between gap-2">
        {onBack ? (
          <Pressable
            accessibilityLabel={backLabel}
            accessibilityRole="button"
            className={`h-icon w-icon items-center justify-center rounded-full active:bg-primary-tint ${focusRing}`}
            hitSlop={4}
            onPress={onBack}
          >
            <ChevronLeft color={colors.ink} size={28} />
          </Pressable>
        ) : (
          <View className="w-icon" />
        )}
        <Text accessibilityRole="header" bold className="min-w-0 flex-1 text-center" tone="muted" variant="caption">
          Step {step} of {total}
        </Text>
        {onCancel ? (
          <Pressable
            accessibilityLabel={cancelLabel}
            accessibilityRole="button"
            className={`min-h-icon justify-center rounded-control px-3 active:bg-primary-tint ${focusRing}`}
            onPress={onCancel}
          >
            <Text bold tone="primary" variant="body">
              {cancelLabel}
            </Text>
          </Pressable>
        ) : (
          <View className="w-icon" />
        )}
      </View>
      <View
        accessibilityLabel={`Step ${step} of ${total}`}
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 0, max: total, now: step }}
        className="mx-2 h-1.5 overflow-hidden rounded-full bg-divider"
      >
        <View className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
      </View>
    </View>
  );
}
