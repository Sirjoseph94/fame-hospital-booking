import { useCallback, useRef } from "react";
import { router } from "expo-router";

import { confirmAsync } from "@/lib/confirm";
import { authService } from "@/lib/services/auth";
import { notificationsService } from "@/lib/services/notifications";
import { useBookingStore } from "@/lib/stores/booking";
import { useSessionStore } from "@/lib/stores/session";

/** Asks first, then signs out, clears local state and goes to sign-in. */
export function useSignOut(): () => Promise<void> {
  const setSession = useSessionStore((state) => state.setSession);
  const signingOutRef = useRef(false);

  return useCallback(async () => {
    if (signingOutRef.current) {
      return;
    }
    const confirmed = await confirmAsync({
      title: "Sign out?",
      message: "You'll need your email and password to sign back in.",
      confirmText: "Sign out",
      cancelText: "Stay signed in",
    });
    if (!confirmed) {
      return;
    }
    signingOutRef.current = true;
    try {
      useBookingStore.getState().resetBookingDraft();
      try {
        await notificationsService.removeCachedPushTokenForCurrentUser();
      } catch {
        // Best-effort; never block sign-out on push token cleanup.
      }
    } finally {
      try {
        await authService.signOut();
      } finally {
        setSession(null);
        signingOutRef.current = false;
        router.replace("/sign-in");
      }
    }
  }, [setSession]);
}
