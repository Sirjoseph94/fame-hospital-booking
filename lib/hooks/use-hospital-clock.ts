import { format } from "date-fns";

import { useNow } from "@/lib/hooks/use-now";
import { useHospitalSettings } from "@/lib/queries/hospital-settings";
import { hospitalWallClock } from "@/lib/time-zone";

export interface HospitalClock {
  /** Hospital wall-clock time on this device's clock (compare with session times). */
  now: Date;
  /** The hospital's "yyyy-MM-dd" today. */
  todayYmd: string;
}

/**
 * The hospital's time and date, refreshed every `intervalMs`. Until the
 * hospital's time zone loads, the device clock stands in.
 */
export function useHospitalClock(intervalMs = 30_000): HospitalClock {
  const nowMs = useNow(intervalMs);
  const { data: settings } = useHospitalSettings();
  const device = new Date(nowMs);
  const now = settings ? hospitalWallClock(settings.timeZone, device) : device;
  return { now, todayYmd: format(now, "yyyy-MM-dd") };
}
