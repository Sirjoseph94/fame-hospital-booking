import { useEffect, useMemo } from "react";
import { View } from "react-native";
import { Redirect, router, useLocalSearchParams } from "expo-router";

import { CheckInHub, todaysVisits } from "@/components/patient/check-in-hub";
import { PageScrollView } from "@/components/ui/page-scroll-view";
import { goBack } from "@/components/legal/legal-page";
import { BackButton } from "@/components/ui/back-button";
import { Card } from "@/components/ui/card";
import { CardSkeleton } from "@/components/ui/skeleton";
import { Text } from "@/components/ui/text";
import { usePatientAppointments } from "@/lib/queries/appointments";
import { checkInCodeFromScan } from "@/lib/services/scheduling";
import { usePendingCheckIn } from "@/lib/stores/pending-check-in";
import { useSessionStore } from "@/lib/stores/session";

/** Signed out: remember the scanned code, then sign in. */
function SignInFirst({ code }: { code: string | null }) {
  const setPending = usePendingCheckIn((state) => state.setCode);
  useEffect(() => {
    setPending(code);
    router.replace("/sign-in");
  }, [code, setPending]);
  return null;
}

/**
 * Opened by scanning the reception poster with the phone's camera
 * (fame-hospital://check-in?code=ABC123). Picks today's visit and opens its
 * check-in; with several visits today, asks which one.
 */
export default function CheckInLinkScreen() {
  const params = useLocalSearchParams<{ code?: string }>();
  const code = typeof params.code === "string" ? checkInCodeFromScan(params.code) : null;
  const authReady = useSessionStore((state) => state.authReady);
  const hasHydrated = useSessionStore((state) => state.hasHydrated);
  const session = useSessionStore((state) => state.session);
  const userId = session?.role === "patient" ? session.userId : undefined;
  const appointmentsQuery = usePatientAppointments(userId);
  const todays = useMemo(() => todaysVisits(appointmentsQuery.data), [appointmentsQuery.data]);

  if (!authReady || !hasHydrated) {
    return (
      <View className="flex-1 bg-paper px-4 pt-6">
        <View className="w-full max-w-patient self-center">
          <CardSkeleton lines={3} />
        </View>
      </View>
    );
  }
  if (!session) {
    return <SignInFirst code={code} />;
  }

  if (session.role === "patient" && todays.length === 1 && todays[0]!.checkedInAt === undefined) {
    return <Redirect href={{ pathname: "/visit/[id]", params: { id: todays[0]!.id, ...(code ? { code } : {}) } }} />;
  }

  return (
    <PageScrollView className="flex-1 bg-paper" contentContainerClassName="w-full max-w-patient gap-5 self-center px-4 pb-10 pt-2">
      <BackButton label="Back" onPress={goBack} />
      <Text accessibilityRole="header" variant="title">
        Check in
      </Text>
      {session.role !== "patient" ? (
        <Card>
          <Text variant="body-lg">Check-in is for patients. Staff can mark arrivals from the clinic queue.</Text>
        </Card>
      ) : (
        <CheckInHub code={code} />
      )}
    </PageScrollView>
  );
}
