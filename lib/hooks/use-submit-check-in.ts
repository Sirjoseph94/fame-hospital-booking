import { router } from "expo-router";

import { useToast } from "@/components/ui/toast";
import { useCheckIn } from "@/lib/queries/visit-flow";
import { SchedulingError } from "@/lib/services/scheduling";

/** Checks a visit in with a poster code; on success returns to the visit and says the number. */
export function useSubmitCheckIn(appointmentId: string) {
  const checkIn = useCheckIn();
  const toast = useToast();

  const submit = async (code: string): Promise<string | null> => {
    try {
      const result = await checkIn.mutateAsync({ appointmentId, code });
      toast.show(`Checked in. Your number is ${result.queueNumber}.`, "success");
      router.dismissTo({ pathname: "/visit/[id]", params: { id: appointmentId } });
      return null;
    } catch (cause) {
      return cause instanceof SchedulingError ? cause.message : "We couldn't check you in. Try again.";
    }
  };

  return { submit, pending: checkIn.isPending };
}
