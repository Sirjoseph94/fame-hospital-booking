import type { PropsWithChildren } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import { View } from "react-native";

interface CardProps extends PropsWithChildren {
  style?: StyleProp<ViewStyle>;
  className?: string;
}

/** White surface with a hairline border. No shadow; never nest cards. */
export function Card({ children, style, className }: CardProps) {
  return (
    <View
      className={["rounded-card border border-line bg-surface p-4", className].filter(Boolean).join(" ")}
      style={style}
    >
      {children}
    </View>
  );
}
