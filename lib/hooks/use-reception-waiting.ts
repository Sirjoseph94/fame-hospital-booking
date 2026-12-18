import { waitingInRunningSessions } from "@/lib/admin-sessions";
import { useHospitalClock } from "@/lib/hooks/use-hospital-clock";
import { useSessionProgress } from "@/lib/queries/visit-flow";

/**
 * Admin nav badge: people waiting across today's running sessions. Polls with
 * the other live queue screens; undefined until the first load.
 */
export function useReceptionWaiting(): number | undefined {
  const { now, todayYmd } = useHospitalClock();
  const progressQuery = useSessionProgress(todayYmd, { live: true });
  return progressQuery.data ? waitingInRunningSessions(progressQuery.data, now) : undefined;
}
