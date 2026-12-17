import { useState } from "react";
import { ScrollView, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { QrCode } from "lucide-react-native";

import { canScanQr } from "@/components/patient/qr-scanner";
import { BackButton } from "@/components/ui/back-button";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field-error";
import { FormTextInput } from "@/components/ui/form-text-input";
import { StickyFooter } from "@/components/ui/sticky-footer";
import { Text } from "@/components/ui/text";
import { useSubmitCheckIn } from "@/lib/hooks/use-submit-check-in";
import { normalizeCheckInCode } from "@/lib/services/scheduling";

/** Check in by typing the 6-character code printed under the reception QR poster. */
export default function TypeCheckInCodeScreen() {
  const { id, code: posterCode } = useLocalSearchParams<{ id: string; code?: string }>();
  const fromPoster = typeof posterCode === "string" && posterCode.length > 0;
  const [code, setCode] = useState(fromPoster ? posterCode : "");
  const [error, setError] = useState<string | null>(null);
  const { submit, pending } = useSubmitCheckIn(id);

  const checkIn = async () => {
    const normalized = normalizeCheckInCode(code);
    if (normalized.length !== 6) {
      setError("The code has 6 letters and numbers. It's printed in large letters under the QR code at reception.");
      return;
    }
    setError(null);
    const failure = await submit(normalized);
    if (failure) {
      setError(failure);
    }
  };

  return (
    <View className="flex-1 bg-paper">
      <View className="w-full max-w-patient self-center px-2 py-2">
        <BackButton label="Back" onPress={() => router.back()} />
      </View>
      <ScrollView
        contentContainerClassName="w-full max-w-patient gap-5 self-center px-4 pb-8"
        keyboardShouldPersistTaps="handled"
      >
        <View className="gap-1">
          <Text accessibilityRole="header" variant="title">
            Type the check-in code
          </Text>
          <Text tone="muted" variant="body-lg">
            {fromPoster
              ? "This is the code from the poster you scanned. Tap Check in to join the queue."
              : "It's printed in large letters under the QR code at reception."}
          </Text>
        </View>
        <View className="gap-2">
          <Text bold variant="body-lg">
            Check-in code
          </Text>
          <FormTextInput
            accessibilityHint="6 letters and numbers"
            accessibilityLabel="Check-in code"
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect={false}
            autoFocus={!fromPoster}
            className="text-center font-bold text-title tracking-code"
            invalid={Boolean(error)}
            maxLength={7}
            onChangeText={(text) => {
              setCode(text.toUpperCase());
              if (error) setError(null);
            }}
            onSubmitEditing={() => void checkIn()}
            placeholder="ABC 123"
            returnKeyType="go"
            value={code}
          />
          <FieldError message={error ?? undefined} />
        </View>
        {canScanQr ? (
          <Button
            icon={QrCode}
            label="Scan the QR code instead"
            onPress={() => router.replace({ pathname: "/visit/[id]/scan", params: { id } })}
            variant="ghost"
          />
        ) : null}
        <Text tone="muted" variant="body">
          No signal or trouble checking in? Ask at the reception desk.
        </Text>
      </ScrollView>
      <StickyFooter>
        <Button label="Check in" loading={pending} loadingLabel="Checking you in…" onPress={() => void checkIn()} />
      </StickyFooter>
    </View>
  );
}
