import { router, useLocalSearchParams, usePathname } from "expo-router";

import { StepHeader } from "@/components/ui/step-header";
import { useBookingStore } from "@/lib/stores/booking";

const standardSteps = ["who", "doctor", "session", "intake", "confirmation"] as const;
const returningSteps = ["session", "confirmation"] as const;

type BookingSegment = (typeof standardSteps)[number];

function currentSegment(pathname: string): BookingSegment | null {
  const match = standardSteps.find((segment) => pathname.includes(`/book/${segment}`));
  return match ?? null;
}

/** Leaves the booking flow (nothing is reserved until the last step). */
export function exitBookingFlow() {
  useBookingStore.getState().resetBookingDraft();
  router.replace("/");
}

/** Back to "Check and book" after changing one answer from there. */
export function returnToSummary() {
  router.dismissTo("/book/confirmation");
}

/** True when a step was opened from a "Change" button on the summary. */
export function useChangeMode(): boolean {
  const { change } = useLocalSearchParams<{ change?: string }>();
  return change === "1";
}

export function goBackInBooking() {
  if (router.canGoBack()) {
    router.back();
  } else {
    exitBookingFlow();
  }
}

/** "Step N of M" for the booking flow; returning patients have two steps. */
export function BookingStepHeader() {
  const pathname = usePathname();
  const skipIntake = useBookingStore((state) => state.skipIntake);
  const segment = currentSegment(pathname);
  if (!segment) {
    return null;
  }
  const steps: readonly BookingSegment[] = skipIntake ? returningSteps : standardSteps;
  const index = steps.indexOf(segment);
  // Changing an earlier answer from the summary (e.g. "who" in a returning
  // booking) still shows where the patient is in the full flow.
  const position = index >= 0 ? index + 1 : standardSteps.indexOf(segment) + 1;
  const total = index >= 0 ? steps.length : standardSteps.length;

  return (
    <StepHeader
      onBack={goBackInBooking}
      onCancel={exitBookingFlow}
      cancelLabel="Cancel"
      step={position}
      total={total}
    />
  );
}
