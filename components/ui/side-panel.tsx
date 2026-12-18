import type { PropsWithChildren, ReactNode } from "react";
import { Pressable, View } from "react-native";
import { X } from "lucide-react-native";

import { focusRing } from "@/components/ui/focus-ring";
import { Text } from "@/components/ui/text";
import { useBreakpoint } from "@/lib/platform";
import { colors } from "@/lib/theme-colors";

export interface SidePanelProps extends PropsWithChildren {
  title: string;
  onClose: () => void;
  /** Close button label, e.g. "Close user details". */
  closeLabel?: string;
}

/**
 * Details for the selected row: a fixed-width column beside the list on
 * desktop widths, full width below it on tablets and phones (beside the
 * admin sidebar there isn't room for both).
 */
export function SidePanel({ title, onClose, closeLabel = "Close", children }: SidePanelProps) {
  const wide = useBreakpoint() === "desktop";
  return (
    <View
      accessibilityLabel={title}
      className={[
        "gap-4 rounded-card border border-line bg-surface p-5",
        wide ? "w-side-panel shrink-0" : "w-full",
      ].join(" ")}
      role="region"
    >
      <View className="flex-row items-start gap-2">
        <Text accessibilityRole="header" className="min-w-0 flex-1 pt-2" variant="admin-section">
          {title}
        </Text>
        <Pressable
          accessibilityLabel={closeLabel}
          accessibilityRole="button"
          className={`h-icon w-icon items-center justify-center rounded-control web:hover:bg-divider ${focusRing}`}
          hitSlop={4}
          onPress={onClose}
        >
          <X color={colors.ink} size={22} />
        </Pressable>
      </View>
      {children}
    </View>
  );
}

/** A list with an optional side panel: side by side on desktop widths, stacked below. */
export function SidePanelLayout({ main, panel }: { main: ReactNode; panel?: ReactNode }) {
  const wide = useBreakpoint() === "desktop";
  return (
    <View className={wide ? "flex-row items-start gap-6" : "gap-6"}>
      <View className={wide ? "min-w-0 flex-1 gap-4" : "gap-4"}>{main}</View>
      {panel ?? null}
    </View>
  );
}
