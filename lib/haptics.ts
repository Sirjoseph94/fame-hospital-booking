import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

/** Light tick when the user picks an option. No-op on web. */
export function selectionHaptic(): void {
  if (Platform.OS === "web") {
    return;
  }
  void Haptics.selectionAsync().catch(() => {
    // Haptics are a nicety; devices without an engine just skip it.
  });
}
