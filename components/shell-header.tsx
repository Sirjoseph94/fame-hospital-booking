import { Pressable, View } from "react-native";
import { Info, LogOut } from "lucide-react-native";
import { router } from "expo-router";

import { TimeZoneNotice } from "@/components/time-zone-notice";
import { BackButton } from "@/components/ui/back-button";
import { focusRing } from "@/components/ui/focus-ring";
import { Text } from "@/components/ui/text";
import { useSignOut } from "@/lib/hooks/use-sign-out";
import { useSessionStore } from "@/lib/stores/session";
import { colors } from "@/lib/theme-colors";

interface ShellHeaderProps {
  title: string;
  /** Shows a back chevron. */
  onBack?: () => void;
  /** Small line above the title (e.g. the hospital name). Defaults to nothing. */
  overline?: string;
  /** Line under the title. Defaults to the signed-in person's name. */
  subtitle?: string | null;
  /** Patient screens use the large title; staff screens a compact one. */
  size?: "large" | "compact";
}

export function ShellHeader({ title, onBack, overline, subtitle, size = "compact" }: ShellHeaderProps) {
  const displayName = useSessionStore((state) => state.session?.displayName ?? "");
  const shownSubtitle = subtitle === undefined ? displayName : subtitle;
  const signOut = useSignOut();

  return (
    <View className="bg-paper">
      <View
        className={[
          "w-full flex-row items-center gap-2 px-4 py-3",
          size === "large" ? "max-w-patient self-center" : "",
        ].join(" ")}
      >
        {onBack ? <BackButton iconOnly label="Back" onPress={onBack} /> : null}
        <View className="min-w-0 flex-1">
          {overline ? (
            <Text tone="muted" variant="overline">
              {overline}
            </Text>
          ) : null}
          <Text accessibilityRole="header" variant={size === "large" ? "title" : "sheet-title"}>
            {title}
          </Text>
          {shownSubtitle ? (
            <Text numberOfLines={1} tone="muted" variant="body">
              {shownSubtitle}
            </Text>
          ) : null}
        </View>
        <Pressable
          accessibilityLabel="About the hospital"
          accessibilityRole="button"
          className={`h-icon w-icon items-center justify-center rounded-full active:bg-primary-tint ${focusRing}`}
          onPress={() => router.push("/about")}
        >
          <Info color={colors.ink} size={24} />
        </Pressable>
        <Pressable
          accessibilityLabel="Sign out"
          accessibilityRole="button"
          className={`h-icon w-icon items-center justify-center rounded-full active:bg-primary-tint ${focusRing}`}
          onPress={() => void signOut()}
        >
          <LogOut color={colors.ink} size={24} />
        </Pressable>
      </View>
      <TimeZoneNotice />
    </View>
  );
}
