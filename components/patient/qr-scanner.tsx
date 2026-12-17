import { useEffect, useRef } from "react";
import { AppState, Linking, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";

import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { checkInCodeFromScan } from "@/lib/services/scheduling";

export interface QrScannerProps {
  /** Called once with a valid check-in code. */
  onCode: (code: string) => void;
  /** Called when something that isn't a check-in code was scanned. */
  onInvalid?: () => void;
}

/** True where an in-app scanner exists (iOS/Android). */
export const canScanQr = true;

/** Camera view that reads the reception check-in QR code. Fills its parent. */
export function QrScanner({ onCode, onInvalid }: QrScannerProps) {
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  // Coming back from Settings: pick up a newly granted permission.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void getPermission();
    });
    return () => subscription.remove();
  }, [getPermission]);
  // The camera fires many events per second; act on the first good one.
  const handled = useRef(false);
  const lastInvalid = useRef(0);

  if (!permission) {
    return <View className="flex-1 rounded-panel bg-primary-dark" />;
  }

  if (!permission.granted) {
    return (
      <View className="flex-1 items-center justify-center gap-4 rounded-panel bg-primary-dark px-5">
        <Text className="text-center" tone="inverse" variant="body-lg">
          Allow camera access to scan the code at reception.
        </Text>
        <Button
          label={permission.canAskAgain ? "Allow camera" : "Open Settings"}
          onPress={() => {
            if (permission.canAskAgain) {
              void requestPermission();
            } else {
              void Linking.openSettings();
            }
          }}
          variant="secondary"
        />
      </View>
    );
  }

  return (
    <View className="flex-1 overflow-hidden rounded-panel bg-ink">
      <CameraView
        barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
        facing="back"
        style={{ flex: 1 }}
        onBarcodeScanned={({ data }) => {
          if (handled.current) return;
          const code = checkInCodeFromScan(data);
          if (code) {
            handled.current = true;
            onCode(code);
          } else if (Date.now() - lastInvalid.current > 3000) {
            lastInvalid.current = Date.now();
            onInvalid?.();
          }
        }}
      />
      <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
        <View className="h-56 w-56 rounded-sheet border-4 border-surface" />
      </View>
    </View>
  );
}
