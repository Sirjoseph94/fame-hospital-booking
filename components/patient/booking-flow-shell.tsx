import type { PropsWithChildren, ReactNode } from "react";
import { ScrollView, View } from "react-native";

import { BookingStepHeader } from "@/components/patient/booking-step-header";
import { StickyFooter } from "@/components/ui/sticky-footer";
import { Text } from "@/components/ui/text";

/** Wraps the booking stack. */
export function BookingFlowShell({ children }: PropsWithChildren) {
  return <View className="flex-1 bg-paper">{children}</View>;
}

interface BookingStepProps extends PropsWithChildren {
  title: string;
  subtitle?: string;
  /** Sticky bottom actions (usually one primary Button). */
  footer?: ReactNode;
  /** Rendered outside the scroll view (sheets). */
  overlay?: ReactNode;
}

/** One question per screen: step header, a title, the choices, and a sticky action. */
export function BookingStep({ title, subtitle, footer, overlay, children }: BookingStepProps) {
  return (
    <View className="flex-1 bg-paper">
      <BookingStepHeader />
      <ScrollView
        className="flex-1"
        contentContainerClassName="w-full max-w-patient gap-5 self-center px-4 pb-8 pt-2"
        keyboardShouldPersistTaps="handled"
      >
        <View className="gap-1">
          <Text accessibilityRole="header" variant="title">
            {title}
          </Text>
          {subtitle ? (
            <Text tone="muted" variant="body-lg">
              {subtitle}
            </Text>
          ) : null}
        </View>
        {children}
      </ScrollView>
      {footer ? <StickyFooter>{footer}</StickyFooter> : null}
      {overlay}
    </View>
  );
}
