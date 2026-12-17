import { useState } from "react";
import { Pressable, View } from "react-native";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Keyboard, X } from "lucide-react-native";

import { canScanQr, QrScanner } from "@/components/patient/qr-scanner";
import { Button } from "@/components/ui/button";
import { focusRing } from "@/components/ui/focus-ring";
import { Text } from "@/components/ui/text";
import { useSubmitCheckIn } from "@/lib/hooks/use-submit-check-in";
import { colors } from "@/lib/theme-colors";

/** Full-screen camera for the reception QR poster. Typing the code is always one tap away. */
export default function ScanCheckInScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { submit, pending } = useSubmitCheckIn(id);
  const [message, setMessage] = useState<string | null>(null);
  const [scannerKey, setScannerKey] = useState(0);
  const [failed, setFailed] = useState(false);

  if (!canScanQr) {
    return <Redirect href={{ pathname: "/visit/[id]/code", params: { id } }} />;
  }

  const typeInstead = () => router.replace({ pathname: "/visit/[id]/code", params: { id } });

  return (
    <View className="flex-1 bg-ink" style={{ paddingBottom: Math.max(insets.bottom, 16) }}>
      <StatusBar style="light" />
      <View className="w-full max-w-patient flex-1 gap-4 self-center px-4 pt-2">
        <Pressable
          accessibilityLabel="Close the camera"
          accessibilityRole="button"
          className={`min-h-icon flex-row items-center gap-2 self-start rounded-full px-3 active:opacity-70 ${focusRing}`}
          onPress={() => router.back()}
        >
          <X color={colors.surface} size={24} />
          <Text bold tone="inverse" variant="body">
            Close
          </Text>
        </Pressable>
        <Text accessibilityRole="header" tone="inverse" variant="sheet-title">
          Point your camera at the QR poster at reception
        </Text>
        <View className="min-h-select flex-1">
          <QrScanner
            key={scannerKey}
            onCode={(code) => {
              setMessage(null);
              void submit(code).then((failure) => {
                if (failure) {
                  setMessage(failure);
                  setFailed(true);
                }
              });
            }}
            onInvalid={() => setMessage("That isn't the hospital's check-in code. Scan the poster at reception.")}
          />
        </View>
        <Text accessibilityLiveRegion="polite" tone="inverse" variant="body-lg">
          {pending ? "Checking you in…" : (message ?? "The code is read automatically.")}
        </Text>
        {failed ? (
          <Button
            label="Scan again"
            onPress={() => {
              setFailed(false);
              setMessage(null);
              setScannerKey((key) => key + 1);
            }}
            variant="secondary"
          />
        ) : null}
        <Button icon={Keyboard} label="Type the code instead" onPress={typeInstead} variant="secondary" />
      </View>
    </View>
  );
}
