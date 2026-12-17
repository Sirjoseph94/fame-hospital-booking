import { colors } from "@/lib/theme-colors";
import { fonts, typeScale } from "@/lib/theme-fonts";

/** Native stack header styling shared by every stack that shows a header. */
export const stackHeaderOptions = {
  headerShadowVisible: false,
  headerStyle: { backgroundColor: colors.paper },
  headerTintColor: colors.primary,
  headerTitleStyle: { fontFamily: fonts.bold, color: colors.ink },
  headerBackTitleStyle: { fontFamily: fonts.regular },
  contentStyle: { backgroundColor: colors.paper },
} as const;

/** Bottom tab bar styling shared by the role tab layouts. */
export const tabBarOptions = {
  tabBarActiveTintColor: colors.primary,
  tabBarInactiveTintColor: colors["ink-muted"],
  tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.line },
  tabBarLabelStyle: { fontFamily: fonts.bold, fontSize: typeScale.caption[0] },
} as const;
