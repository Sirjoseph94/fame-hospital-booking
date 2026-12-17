import { useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";

import { BookingStep } from "@/components/patient/booking-flow-shell";
import { returnToSummary, useChangeMode } from "@/components/patient/booking-step-header";
import { Button } from "@/components/ui/button";
import { FormTextInput } from "@/components/ui/form-text-input";
import { Text } from "@/components/ui/text";
import { useBookingStore } from "@/lib/stores/booking";

/** Booking step 4 (optional): a reason and notes for the doctor. */
export default function BookIntakeScreen() {
  const changing = useChangeMode();
  const setIntake = useBookingStore((state) => state.setIntake);
  const savedReason = useBookingStore((state) => state.reason);
  const savedNotes = useBookingStore((state) => state.notes);
  const [reason, setReason] = useState(savedReason);
  const [notes, setNotes] = useState(savedNotes);
  const empty = !reason.trim() && !notes.trim();

  const save = () => {
    setIntake(reason, notes);
    if (changing) {
      returnToSummary();
    } else {
      router.push("/book/confirmation");
    }
  };

  return (
    <BookingStep
      footer={<Button label={changing ? "Save" : empty ? "Skip" : "Continue"} onPress={save} />}
      subtitle="Optional. The doctor sees this before the visit."
      title="Anything the doctor should know?"
    >
      <View className="gap-2">
        <Text bold variant="body-lg">
          Reason for the visit
        </Text>
        <FormTextInput
          accessibilityLabel="Reason for the visit"
          autoCapitalize="sentences"
          maxLength={200}
          onChangeText={setReason}
          placeholder="For example: cough for two weeks"
          value={reason}
        />
      </View>
      <View className="gap-2">
        <Text bold variant="body-lg">
          Notes for the doctor
        </Text>
        <FormTextInput
          accessibilityLabel="Notes for the doctor"
          autoCapitalize="sentences"
          kind="multiline"
          maxLength={500}
          onChangeText={setNotes}
          value={notes}
        />
        <Text tone="muted" variant="caption">
          Up to 500 characters.
        </Text>
      </View>
    </BookingStep>
  );
}
