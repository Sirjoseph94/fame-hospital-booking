import type { Appointment } from "@/types/scheduling";

export interface PatientVisitStats {
  /** Visits they were seen at. */
  seen: number;
  noShows: number;
  /** Start of the most recent visit they were seen at. */
  lastVisitAt?: string;
}

/** The Visits / No-shows / Last visit tiles for one account's bookings. */
export function patientVisitStats(appointments: readonly Pick<Appointment, "status" | "startsAt">[]): PatientVisitStats {
  let seen = 0;
  let noShows = 0;
  let lastVisitAt: string | undefined;
  for (const visit of appointments) {
    if (visit.status === "missed") {
      noShows += 1;
    } else if (visit.status === "completed") {
      seen += 1;
      if (visit.startsAt && (!lastVisitAt || visit.startsAt > lastVisitAt)) {
        lastVisitAt = visit.startsAt;
      }
    }
  }
  return { seen, noShows, lastVisitAt };
}
