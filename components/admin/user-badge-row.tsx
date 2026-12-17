import { Text, View } from "react-native";

import { userBadges, type UserBadgeTone } from "@/lib/user-roles";
import type { Role } from "@/types/scheduling";

const toneClasses: Record<UserBadgeTone, { box: string; text: string }> = {
  primary: { box: "border-primary", text: "text-primary" },
  neutral: { box: "border-ink-muted", text: "text-ink-muted" },
  warning: { box: "border-warning", text: "text-warning" },
};

export function UserBadgeRow({
  user,
}: {
  user: { role: Role; isActive: boolean; emailConfirmed: boolean };
}) {
  return (
    <View className="flex-row flex-wrap gap-1.5">
      {userBadges(user).map((badge) => (
        <View
          key={badge.label}
          className={`rounded-full border px-2 py-0.5 ${toneClasses[badge.tone].box}`}
        >
          <Text className={`text-xs font-semibold ${toneClasses[badge.tone].text}`}>
            {badge.label}
          </Text>
        </View>
      ))}
    </View>
  );
}
