import { View } from "react-native";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Text } from "@/components/ui/text";

interface EmptyStateProps {
  message: string;
  title?: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({ message, title, actionLabel, onAction }: EmptyStateProps) {
  return (
    <Card className="gap-3">
      <View className="gap-1">
        {title ? (
          <Text accessibilityRole="header" bold variant="body-lg">
            {title}
          </Text>
        ) : null}
        <Text tone="muted" variant="body">
          {message}
        </Text>
      </View>
      {actionLabel && onAction ? <Button label={actionLabel} onPress={onAction} variant="secondary" /> : null}
    </Card>
  );
}
