import type { PropsWithChildren } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** Bottom action bar that stays put while the content scrolls. */
export function StickyFooter({ children }: PropsWithChildren) {
  const insets = useSafeAreaInsets();
  return (
    <View className="border-t border-line bg-paper px-4 pt-3" style={{ paddingBottom: Math.max(insets.bottom, 12) }}>
      <View className="w-full max-w-patient gap-3 self-center">{children}</View>
    </View>
  );
}
