import { View } from "react-native";
import { CircleAlert } from "lucide-react-native";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Text } from "@/components/ui/text";
import { colors } from "@/lib/theme-colors";

export interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  /** A second way out, e.g. "Choose another session". */
  secondaryLabel?: string;
  onSecondary?: () => void;
  /** Without the card, for use inside another surface. */
  bare?: boolean;
}

export function ErrorState({
  title = "Something went wrong",
  message,
  onRetry,
  retryLabel = "Try again",
  secondaryLabel,
  onSecondary,
  bare = false,
}: ErrorStateProps) {
  const body = (
    <View className="gap-4">
      <View accessibilityLiveRegion="assertive" className="gap-1">
        <View className="flex-row items-center gap-2">
          <CircleAlert color={colors.danger} size={22} />
          <Text accessibilityRole="header" bold className="min-w-0 flex-1" variant="body-lg">
            {title}
          </Text>
        </View>
        <Text selectable variant="body">
          {message}
        </Text>
      </View>
      {onRetry || (onSecondary && secondaryLabel) ? (
        <View className="gap-3">
          {onRetry ? <Button label={retryLabel} onPress={onRetry} /> : null}
          {onSecondary && secondaryLabel ? (
            <Button label={secondaryLabel} onPress={onSecondary} variant="secondary" />
          ) : null}
        </View>
      ) : null}
    </View>
  );
  return bare ? body : <Card>{body}</Card>;
}
