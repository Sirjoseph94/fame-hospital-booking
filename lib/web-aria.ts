import { Platform } from "react-native";

export interface WebAriaAttributes {
  "aria-pressed"?: boolean;
  "aria-current"?: "page" | "true" | "false";
}

/**
 * ARIA attributes react-native-web forwards to the DOM but React Native's
 * types don't declare. Spread onto a View or Pressable; empty on native,
 * where accessibilityState carries the same meaning.
 */
export function webAria(attributes: WebAriaAttributes): object {
  return Platform.OS === "web" ? attributes : {};
}
