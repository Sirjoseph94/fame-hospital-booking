import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { focusRing } from "@/components/ui/focus-ring";
import { Text } from "@/components/ui/text";
import { breakpoints } from "@/lib/platform";

import type { SheetProps } from "./sheet.types";

export type { SheetProps } from "./sheet.types";

/**
 * Run `next` (an Alert, or opening another sheet) once a sheet that was just
 * closed has finished animating away: iOS won't present over a sheet that is
 * still dismissing, and silently drops the second presentation.
 */
export function afterSheetCloses(next: () => void): void {
  setTimeout(next, Platform.OS === "ios" ? 500 : 0);
}

function SheetHeader({ title, onClose, showHandle }: { title: string; onClose: () => void; showHandle: boolean }) {
  return (
    <View className="px-5 pt-2">
      {showHandle ? <View className="mb-3 h-1.5 w-12 self-center rounded-full bg-line-strong" /> : null}
      <View className="flex-row items-start gap-2">
        <Text accessibilityRole="header" className="min-w-0 flex-1 pt-2" variant="sheet-title">
          {title}
        </Text>
        <Pressable
          accessibilityLabel="Close"
          accessibilityRole="button"
          className={`min-h-icon justify-center rounded-control px-3 active:bg-primary-tint ${focusRing}`}
          hitSlop={4}
          onPress={onClose}
        >
          <Text bold tone="primary" variant="body">
            Close
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

/**
 * Modal sheet for short tasks (forms, pickers, confirmations).
 *   iOS: the native page sheet (swipe down to close).
 *   Android: a bottom card over a dimmed backdrop (back button closes).
 *   Web: a bottom card on phones, a centred dialog on wide screens (Esc closes).
 * Content scrolls and stays above the keyboard; there is always a Close button.
 */
export function Sheet({ open, onOpenChange, title, accessibilityLabel, footer, children }: SheetProps) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const close = () => onOpenChange(false);

  if (Platform.OS === "ios") {
    return (
      <Modal
        allowSwipeDismissal
        animationType="slide"
        onRequestClose={close}
        presentationStyle="pageSheet"
        visible={open}
      >
        <View accessibilityLabel={accessibilityLabel ?? title} accessibilityViewIsModal className="flex-1 bg-surface">
          <SheetHeader showHandle onClose={close} title={title} />
          <KeyboardAvoidingView behavior="padding" className="flex-1">
            <ScrollView
              automaticallyAdjustKeyboardInsets
              contentContainerClassName="gap-4 px-5 pt-3"
              contentContainerStyle={{ paddingBottom: footer ? 24 : insets.bottom + 24 }}
              keyboardDismissMode="interactive"
              keyboardShouldPersistTaps="handled"
            >
              {children}
            </ScrollView>
            {footer ? (
              <View className="border-t border-line px-5 pt-3" style={{ paddingBottom: insets.bottom + 12 }}>
                {footer}
              </View>
            ) : null}
          </KeyboardAvoidingView>
        </View>
      </Modal>
    );
  }

  const centred = Platform.OS === "web" && width >= breakpoints.tablet;

  return (
    <Modal
      animationType={centred ? "fade" : "slide"}
      navigationBarTranslucent
      onRequestClose={close}
      statusBarTranslucent
      transparent
      visible={open}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "android" ? "padding" : undefined}
        className={centred ? "flex-1 items-center justify-center px-4" : "flex-1 justify-end"}
      >
        <Pressable
          accessibilityLabel="Close"
          accessibilityRole="button"
          className="absolute inset-0 bg-ink/50 web:cursor-default"
          onPress={close}
        />
        <View
          accessibilityLabel={accessibilityLabel ?? title}
          accessibilityViewIsModal
          aria-modal
          className={centred ? "w-full max-w-patient rounded-sheet bg-surface" : "w-full rounded-t-sheet bg-surface"}
          role="dialog"
          style={{ maxHeight: height * (centred ? 0.85 : 0.9), paddingBottom: centred ? 8 : insets.bottom }}
        >
          <SheetHeader onClose={close} showHandle={!centred} title={title} />
          <ScrollView contentContainerClassName="gap-4 px-5 pb-6 pt-3" keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
          {footer ? <View className="border-t border-line px-5 pb-3 pt-3">{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
