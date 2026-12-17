import { useRef } from "react";
import { Pressable, View } from "react-native";
import { Info, LogOut } from "lucide-react-native";
import { router } from "expo-router";

import { TimeZoneNotice } from "@/components/time-zone-notice";
import { BackButton } from "@/components/ui/back-button";
import { focusRing } from "@/components/ui/focus-ring";
import { Text } from "@/components/ui/text";
import { confirmAsync } from "@/lib/confirm";
import { authService } from "@/lib/services/auth";
import { notificationsService } from "@/lib/services/notifications";
import { useBookingStore } from "@/lib/stores/booking";
import { useSessionStore } from "@/lib/stores/session";
import { colors } from "@/lib/theme-colors";

interface ShellHeaderProps {
  title: string;
  /** Shows a back chevron (e.g. admin pages opened from "More" on phones). */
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
  const setSession = useSessionStore((state) => state.setSession);
  const shownSubtitle = subtitle === undefined ? displayName : subtitle;

  const signingOutRef = useRef(false);

  const handleSignOut = async () => {
    if (signingOutRef.current) {
      return;
    }
    const confirmed = await confirmAsync({
      title: "Sign out?",
      message: "You'll need your email and password to sign back in.",
      confirmText: "Sign out",
      cancelText: "Stay signed in",
    });
    if (!confirmed) {
      return;
    }
    signingOutRef.current = true;
    try {
      useBookingStore.getState().resetBookingDraft();
      try {
        await notificationsService.removeCachedPushTokenForCurrentUser();
      } catch {
        // Best-effort; never block sign-out on push token cleanup.
      }
    } finally {
      try {
        await authService.signOut();
      } finally {
        setSession(null);
        signingOutRef.current = false;
        router.replace("/sign-in");
      }
    }
  };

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
          onPress={() => void handleSignOut()}
        >
          <LogOut color={colors.ink} size={24} />
        </Pressable>
      </View>
      <TimeZoneNotice />
    </View>
  );
}
