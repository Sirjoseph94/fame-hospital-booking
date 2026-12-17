import { useEffect, useMemo, useState } from "react";
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  Text,
  View,
} from "react-native";
import { zodResolver } from "@hookform/resolvers/zod";
import type { EmailOtpType } from "@supabase/supabase-js";
import * as Linking from "expo-linking";
import { useForm } from "react-hook-form";
import { Link, router } from "expo-router";
import { z } from "zod";

import { PageScrollView } from "@/components/ui/page-scroll-view";
import { Card } from "@/components/ui/card";
import { FormTextField } from "@/components/ui/form-text-field";
import { isInviteLink, parseAuthLink } from "@/lib/auth-link";
import { roleHomeRoutes } from "@/lib/role-routes";
import { authService } from "@/lib/services/auth";
import { supabase } from "@/lib/supabase";
import { useSessionStore } from "@/lib/stores/session";

const resetPasswordSchema = z
  .object({
    password: z.string().min(8, "Use at least eight characters."),
    confirmPassword: z.string().min(1, "Confirm your new password."),
  })
  .refine((values) => values.password === values.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

type ResetPasswordFields = z.infer<typeof resetPasswordSchema>;

function currentWebUrl(): string | null {
  return Platform.OS === "web" && typeof window !== "undefined" ? window.location.href : null;
}

/** Keeps the one-time tokens out of the address bar and browser history. */
function clearWebUrlTokens() {
  if (Platform.OS === "web" && typeof window !== "undefined") {
    window.history.replaceState(null, "", window.location.pathname);
  }
}

/**
 * Set a password from an emailed link: a password recovery ("Forgot
 * password") or an admin's invite. The link signs the user in; invited users
 * then go straight to their home screen, recoveries sign in again.
 */
export default function ResetPasswordScreen() {
  const setSession = useSessionStore((state) => state.setSession);
  const nativeUrl = Linking.useURL();
  const linkUrl = currentWebUrl() ?? nativeUrl;
  const link = useMemo(() => parseAuthLink(linkUrl), [linkUrl]);
  const hasLinkTokens = Boolean(
    (link.accessToken && link.refreshToken) || (link.tokenHash && link.type),
  );
  const [status, setStatus] = useState<{
    /** The link URL this result is for (tokens are verified once per URL). */
    url: string | null;
    ready: boolean;
    hasSession: boolean;
    error: string | null;
  }>({ url: null, ready: false, hasSession: false, error: null });
  // Latched: on web the tokens (and `type`) are cleared from the URL once used.
  const [isInvite, setIsInvite] = useState(false);
  if (!isInvite && isInviteLink(link)) {
    setIsInvite(true);
  }
  const linkError = link.errorDescription ?? status.error;
  const ready = link.errorDescription
    ? true
    : hasLinkTokens
      ? status.url === linkUrl
      : status.ready;
  const hasRecoverySession = !link.errorDescription && status.hasSession;
  const [submitError, setSubmitError] = useState<string | null>(null);
  const {
    control,
    handleSubmit,
    formState: { isSubmitting },
  } = useForm<ResetPasswordFields>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: "", confirmPassword: "" },
  });

  useEffect(() => {
    let mounted = true;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (mounted && (event === "PASSWORD_RECOVERY" || session)) {
        setStatus((current) => ({ ...current, ready: true, hasSession: Boolean(session) }));
      }
    });

    if (link.errorDescription) {
      // Nothing to verify; the link itself says what went wrong.
    } else if (hasLinkTokens) {
      const signIn =
        link.accessToken && link.refreshToken
          ? supabase.auth.setSession({
              access_token: link.accessToken,
              refresh_token: link.refreshToken,
            })
          : supabase.auth.verifyOtp({
              token_hash: link.tokenHash!,
              type: link.type as EmailOtpType,
            });
      void signIn.then(({ data, error }) => {
        clearWebUrlTokens();
        if (mounted) {
          setStatus({
            url: linkUrl,
            ready: true,
            hasSession: Boolean(data.session) && !error,
            error: error?.message ?? null,
          });
        }
      });
    } else {
      void supabase.auth.getSession().then(({ data: { session } }) => {
        if (mounted) {
          setStatus((current) => ({
            ...current,
            url: linkUrl,
            ready: true,
            hasSession: Boolean(session),
          }));
        }
      });
    }

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [hasLinkTokens, link, linkUrl]);

  const submit = async (values: ResetPasswordFields) => {
    setSubmitError(null);

    try {
      await authService.updatePassword(values.password);
      if (isInvite) {
        const session = await authService.getCurrentSession();
        setSession(session);
        AccessibilityInfo.announceForAccessibility("Password set. Welcome.");
        router.replace(session ? roleHomeRoutes[session.role] : "/sign-in");
        return;
      }
      await authService.signOut();
      setSession(null);
      AccessibilityInfo.announceForAccessibility(
        "Password updated. Sign in with your new password.",
      );
      router.replace("/sign-in");
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Could not update password. Try again.";
      setSubmitError(message);
      AccessibilityInfo.announceForAccessibility(message);
    }
  };

  return (
    <PageScrollView
      className="flex-1 bg-surface-muted"
      contentContainerClassName="min-h-full items-center justify-center px-4 py-10"
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
    >
      <View className="w-full max-w-md gap-5">
        <View className="gap-1">
          <Text className="text-3xl font-bold text-ink">
            {isInvite ? "Set your password" : "Choose new password"}
          </Text>
          <Text className="text-base text-ink-muted">
            {isInvite
              ? "You've been invited to the hospital app. Choose a password to finish setting up your account."
              : "Set a new password for your hospital account."}
          </Text>
        </View>

        <Card style={{ gap: 16 }}>
          {!ready ? (
            <Text accessibilityLiveRegion="polite" className="text-base text-ink-muted">
              {isInvite ? "Verifying invite link…" : "Verifying reset link…"}
            </Text>
          ) : !hasRecoverySession ? (
            <View className="gap-3">
              <Text accessibilityLiveRegion="polite" className="text-base text-ink">
                {isInvite
                  ? "This invite link is missing or expired. Ask the hospital administrator to send a new invite."
                  : "This reset link is missing or expired. Request a new one from the sign-in screen."}
              </Text>
              {linkError ? (
                <Text className="text-sm text-ink-muted" selectable>
                  {linkError}
                </Text>
              ) : null}
              {isInvite ? (
                <Link href="/sign-in" asChild>
                  <Pressable
                    accessibilityLabel="Go to sign in"
                    accessibilityRole="link"
                    className="min-h-12 items-center justify-center rounded-xl bg-primary px-5 web:hover:opacity-90"
                  >
                    <Text className="text-base font-semibold text-surface">Go to sign in</Text>
                  </Pressable>
                </Link>
              ) : (
                <Link href="/forgot-password" asChild>
                  <Pressable
                    accessibilityLabel="Request a new reset link"
                    accessibilityRole="link"
                    className="min-h-12 items-center justify-center rounded-xl bg-primary px-5 web:hover:opacity-90"
                  >
                    <Text className="text-base font-semibold text-surface">
                      Request reset link
                    </Text>
                  </Pressable>
                </Link>
              )}
            </View>
          ) : (
            <>
              <FormTextField
                control={control}
                label={isInvite ? "Password" : "New password"}
                name="password"
                autoComplete="new-password"
                kind="password"
              />

              <FormTextField
                control={control}
                label="Confirm password"
                name="confirmPassword"
                accessibilityLabel={isInvite ? "Confirm password" : "Confirm new password"}
                autoComplete="new-password"
                kind="password"
              />

              {submitError ? (
                <Text
                  accessibilityLiveRegion="assertive"
                  className="text-sm text-ink"
                >
                  {submitError}
                </Text>
              ) : null}

              <Pressable
                accessibilityLabel={isInvite ? "Save password and continue" : "Save new password"}
                accessibilityRole="button"
                accessibilityState={{ busy: isSubmitting, disabled: isSubmitting }}
                className="min-h-12 items-center justify-center rounded-xl bg-primary px-5 web:hover:opacity-90"
                disabled={isSubmitting}
                onPress={() => void handleSubmit(submit)()}
              >
                <Text className="text-base font-semibold text-surface">
                  {isSubmitting ? "Saving…" : isInvite ? "Save and continue" : "Save password"}
                </Text>
              </Pressable>
            </>
          )}
        </Card>
      </View>
    </PageScrollView>
  );
}
