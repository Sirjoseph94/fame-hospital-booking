import type { ReactNode } from "react";
import { View } from "react-native";

import { BackButton } from "@/components/ui/back-button";
import { Text } from "@/components/ui/text";

interface AdminPageHeaderProps {
  title: string;
  /** Line under the title, e.g. "Every account that can sign in". */
  subtitle?: string;
  /** Small line above the title, e.g. the date. */
  overline?: string;
  /** Buttons on the right; they wrap under the title on narrow screens. */
  actions?: ReactNode;
  /** Nested screens (a session, a user) show a back button. */
  onBack?: () => void;
  backLabel?: string;
  /**
   * Adds the admin content width and padding, for screens whose header sits
   * above their own scroll view rather than inside AdminScreen.
   */
  inset?: boolean;
}

/**
 * Admin page title (34/700) with optional subtitle and actions. The sidebar
 * or top bar holds the hospital name and sign-out, so this doesn't.
 */
export function AdminPageHeader({
  title,
  subtitle,
  overline,
  actions,
  onBack,
  backLabel = "Back",
  inset = false,
}: AdminPageHeaderProps) {
  return (
    <View className={inset ? "w-full max-w-admin gap-2 self-center px-4 pb-3 pt-5 md:px-8 md:pt-7" : "gap-2"}>
      {onBack ? <BackButton label={backLabel} onPress={onBack} /> : null}
      <View className="flex-row flex-wrap items-end justify-between gap-4">
        <View className="min-w-0 shrink grow gap-1">
          {overline ? (
            <Text tone="muted" variant="caption">
              {overline}
            </Text>
          ) : null}
          <Text accessibilityRole="header" variant="admin-title">
            {title}
          </Text>
          {subtitle ? (
            <Text tone="muted" variant="body-compact">
              {subtitle}
            </Text>
          ) : null}
        </View>
        {actions ? <View className="flex-row flex-wrap items-center gap-2">{actions}</View> : null}
      </View>
    </View>
  );
}
