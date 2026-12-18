import { Pressable, View } from "react-native";
import { CircleAlert, CircleCheck } from "lucide-react-native";

import { focusRing } from "@/components/ui/focus-ring";
import { Text } from "@/components/ui/text";
import { colors } from "@/lib/theme-colors";

export interface StatusBannerProps {
  message: string | null | undefined;
  tone?: "success" | "error";
  /** Adds a Dismiss button. */
  onDismiss?: () => void;
}

/**
 * Inline feedback at the top of the content ("Invite sent."), announced
 * politely to screen readers. Not a modal: the page stays usable.
 */
export function StatusBanner({ message, tone = "success", onDismiss }: StatusBannerProps) {
  if (!message) {
    return null;
  }
  const success = tone === "success";
  const Icon = success ? CircleCheck : CircleAlert;
  return (
    <View
      accessibilityLiveRegion="polite"
      className={[
        "flex-row items-center gap-3 rounded-control px-4 py-3",
        success ? "bg-admin-banner-success" : "bg-admin-banner-error",
      ].join(" ")}
      role="status"
    >
      <Icon color={success ? colors["primary-dark"] : colors.danger} size={20} />
      <Text bold className="min-w-0 flex-1" selectable tone={success ? "ink" : "danger"} variant="body-compact">
        {message}
      </Text>
      {onDismiss ? (
        <Pressable
          accessibilityLabel="Dismiss message"
          accessibilityRole="button"
          className={`min-h-target justify-center rounded-control px-3 web:hover:bg-surface ${focusRing}`}
          onPress={onDismiss}
        >
          <Text bold tone="primary" variant="caption">
            Dismiss
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
