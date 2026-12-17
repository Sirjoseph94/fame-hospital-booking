import { View } from "react-native";
import { ListChecks } from "lucide-react-native";

import { Text } from "@/components/ui/text";
import { colors } from "@/lib/theme-colors";

interface PrepPanelProps {
  title?: string;
  items: readonly string[];
}

/** "Before you come" instructions. Renders nothing when there are none. */
export function PrepPanel({ title = "Before you come", items }: PrepPanelProps) {
  if (items.length === 0) {
    return null;
  }
  return (
    <View className="gap-2 rounded-card bg-prep-bg p-4">
      <View className="flex-row items-center gap-2">
        <ListChecks color={colors["prep-icon"]} size={22} />
        <Text accessibilityRole="header" bold tone="prep" variant="body-lg">
          {title}
        </Text>
      </View>
      {items.map((item) => (
        <View key={item} className="flex-row gap-2">
          <Text aria-hidden tone="prep" variant="body">
            •
          </Text>
          <Text className="min-w-0 flex-1" tone="prep" variant="body">
            {item}
          </Text>
        </View>
      ))}
    </View>
  );
}
