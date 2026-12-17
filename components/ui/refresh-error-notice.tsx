import { View } from "react-native";
import { RefreshCw } from "lucide-react-native";

import { Text } from "@/components/ui/text";
import { colors } from "@/lib/theme-colors";

interface RefreshErrorNoticeProps {
  message: string | null | undefined;
  /** Extra classes for spacing in the parent layout. */
  className?: string;
}

/**
 * Small, non-blocking error shown above cached data when a background or
 * pull-to-refresh fetch fails (the cached data stays on screen).
 */
export function RefreshErrorNotice({ message, className }: RefreshErrorNoticeProps) {
  if (!message) {
    return null;
  }
  return (
    <View
      accessibilityLiveRegion="polite"
      className={["flex-row items-start gap-2 rounded-control bg-prep-bg px-3 py-2", className].filter(Boolean).join(" ")}
    >
      <RefreshCw color={colors["prep-icon"]} size={18} />
      <Text className="min-w-0 flex-1" tone="prep" variant="caption">
        {message} Showing what we had saved.
      </Text>
    </View>
  );
}
