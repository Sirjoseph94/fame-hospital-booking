import "../global.css";

import { Stack, type ErrorBoundaryProps } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { View } from "react-native";
import { QueryClientProvider } from "@tanstack/react-query";
import { ObserveRoot, useObserve } from "expo-observe";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import {
  SafeAreaInsetsContext,
  SafeAreaProvider,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { useEffect, type PropsWithChildren } from "react";

import {
  AtkinsonHyperlegible_400Regular,
  AtkinsonHyperlegible_700Bold,
  useFonts,
} from "@expo-google-fonts/atkinson-hyperlegible";

import { AuthBootstrap } from "@/components/auth-bootstrap";
import { OfflineBanner } from "@/components/offline-banner";
import { ErrorState } from "@/components/ui/error-state";
import { ToastProvider } from "@/components/ui/toast";
import { queryClient } from "@/lib/query/client";
import { useSessionStore } from "@/lib/stores/session";

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <View className="flex-1 justify-center bg-paper px-6">
      <View className="w-full max-w-patient self-center">
        <ErrorState
          message={__DEV__ ? error.message : "The app hit a problem it couldn't recover from. Try again; your bookings are safe."}
          onRetry={() => void retry()}
        />
      </View>
    </View>
  );
}

/**
 * Keeps every screen clear of the status bar / notch and of the side insets
 * in landscape, once, here. Descendants see those insets as 0 so nothing
 * (e.g. a native stack header on Android) adds them again; the bottom inset
 * is left for the tab bar, sheets and full-page scroll views.
 */
function SafeAreaFrame({ children }: PropsWithChildren) {
  const insets = useSafeAreaInsets();
  return (
    <View
      className="flex-1 bg-paper"
      style={{ paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }}
    >
      <SafeAreaInsetsContext.Provider value={{ ...insets, top: 0, left: 0, right: 0 }}>
        {children}
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

/**
 * EAS Observe: tells Observe the app is usable (time to interactive) once the
 * stored sign-in has been checked, which is what holds up the first screen.
 */
function ObserveInteractive() {
  const authReady = useSessionStore((state) => state.authReady);
  const { markInteractive } = useObserve();

  useEffect(() => {
    if (authReady) {
      markInteractive();
    }
  }, [authReady, markInteractive]);

  return null;
}

function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    AtkinsonHyperlegible_400Regular,
    AtkinsonHyperlegible_700Bold,
  });
  // A failed font load falls back to the system font rather than a blank app.
  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <QueryClientProvider client={queryClient}>
      <GestureHandlerRootView className="flex-1">
        <SafeAreaProvider>
          <AuthBootstrap>
            <ObserveInteractive />
            <StatusBar style="dark" />
            <ToastProvider>
              <SafeAreaFrame>
                <OfflineBanner />
                <Stack screenOptions={{ headerShown: false }}>
                  <Stack.Screen name="(auth)" />
                  <Stack.Screen name="(patient)" />
                  <Stack.Screen name="(doctor)" />
                  <Stack.Screen name="(admin)" />
                  <Stack.Screen name="privacy" />
                  <Stack.Screen name="terms" />
                  <Stack.Screen name="delete-account" />
                  <Stack.Screen name="about" />
                  <Stack.Screen name="check-in" />
                  <Stack.Screen name="dev" />
                </Stack>
              </SafeAreaFrame>
            </ToastProvider>
          </AuthBootstrap>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </QueryClientProvider>
  );
}

// Measures time to first render for EAS Observe.
export default ObserveRoot.wrap(RootLayout);
