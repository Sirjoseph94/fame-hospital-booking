import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type PropsWithChildren } from "react";
import { AccessibilityInfo, Pressable, View } from "react-native";
import Animated, { FadeIn, FadeOut, ReduceMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { focusRing } from "@/components/ui/focus-ring";
import { Text } from "@/components/ui/text";

type ToastTone = "neutral" | "success" | "danger";

interface ToastMessage {
  id: number;
  text: string;
  tone: ToastTone;
}

interface ToastApi {
  show: (text: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

/** Long enough to read slowly; tapping dismisses sooner. */
const TOAST_MS = 6000;

const toneClass: Record<ToastTone, string> = {
  neutral: "bg-ink",
  success: "bg-primary-dark",
  danger: "bg-danger",
};

export function ToastProvider({ children }: PropsWithChildren) {
  const insets = useSafeAreaInsets();
  const [message, setMessage] = useState<ToastMessage | null>(null);
  const nextId = useRef(0);

  const show = useCallback((text: string, tone: ToastTone = "neutral") => {
    nextId.current += 1;
    setMessage({ id: nextId.current, text, tone });
    AccessibilityInfo.announceForAccessibility(text);
  }, []);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [message]);

  const api = useMemo(() => ({ show }), [show]);

  return (
    <ToastContext value={api}>
      {children}
      {message ? (
        <View
          className="absolute bottom-24 left-0 right-0 items-center px-4"
          pointerEvents="box-none"
          style={{ paddingBottom: insets.bottom }}
        >
          <View className="w-full max-w-patient">
            <Animated.View
              entering={FadeIn.reduceMotion(ReduceMotion.System)}
              exiting={FadeOut.reduceMotion(ReduceMotion.System)}
              key={message.id}
            >
              <Pressable
                accessibilityHint="Dismisses the message"
                accessibilityLiveRegion="polite"
                accessibilityRole="alert"
                className={`min-h-icon justify-center rounded-field px-4 py-3 ${toneClass[message.tone]} ${focusRing}`}
                onPress={() => setMessage(null)}
              >
                <Text tone="inverse" variant="body">
                  {message.text}
                </Text>
              </Pressable>
            </Animated.View>
          </View>
        </View>
      ) : null}
    </ToastContext>
  );
}

export function useToast(): ToastApi {
  const api = use(ToastContext);
  if (!api) {
    throw new Error("useToast must be used inside ToastProvider");
  }
  return api;
}
