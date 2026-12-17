import { View } from "react-native";
import { CircleAlert } from "lucide-react-native";

import { Text } from "@/components/ui/text";
import { colors } from "@/lib/theme-colors";

interface FieldErrorProps {
  message?: string;
}

export function FieldError({ message }: FieldErrorProps) {
  if (!message) {
    return null;
  }

  return (
    <View accessibilityLiveRegion="polite" className="flex-row items-start gap-1.5">
      <CircleAlert color={colors.danger} size={18} />
      <Text className="min-w-0 flex-1" tone="danger" variant="caption">
        {message}
      </Text>
    </View>
  );
}
