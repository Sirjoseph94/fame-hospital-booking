import { View } from "react-native";

import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Text } from "@/components/ui/text";

export interface ConfirmSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** What happens if they go ahead, in plain words. */
  message: string;
  /** Optional list of specific consequences. */
  consequences?: readonly string[];
  confirmLabel: string;
  /** Shown on the confirm button while `busy`. */
  busyLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void;
}

/** Ask before an action that can't easily be undone. */
export function ConfirmSheet({
  open,
  onOpenChange,
  title,
  message,
  consequences,
  confirmLabel,
  busyLabel,
  cancelLabel = "Keep it",
  destructive = false,
  busy = false,
  error,
  onConfirm,
}: ConfirmSheetProps) {
  return (
    <Sheet onOpenChange={onOpenChange} open={open} title={title}>
      <Text variant="body-lg">{message}</Text>
      {consequences && consequences.length > 0 ? (
        <View className="gap-2">
          {consequences.map((line) => (
            <View key={line} className="flex-row gap-2">
              <Text aria-hidden tone="muted" variant="body">
                •
              </Text>
              <Text className="min-w-0 flex-1" variant="body">
                {line}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      {error ? (
        <Text accessibilityLiveRegion="assertive" selectable tone="danger" variant="body">
          {error}
        </Text>
      ) : null}
      <View className="gap-3 pt-2">
        <Button
          label={confirmLabel}
          loading={busy}
          loadingLabel={busyLabel}
          onPress={onConfirm}
          variant={destructive ? "danger" : "primary"}
        />
        <Button disabled={busy} label={cancelLabel} onPress={() => onOpenChange(false)} variant="secondary" />
      </View>
    </Sheet>
  );
}
