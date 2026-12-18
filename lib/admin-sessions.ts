import { format, parseISO } from "date-fns";

import type { ClinicSessionStatus } from "@/types/scheduling";

export type SessionRunState = "running" | "upcoming" | "ended" | "cancelled";

interface SessionTimes {
  status: ClinicSessionStatus;
  startsAt: string;
  endsAt: string;
}

/**
 * Where a session is relative to `hospitalNow` (from hospitalWallClock):
 * running means scheduled and between its start and end.
 */
export function sessionRunState(session: SessionTimes, hospitalNow: Date): SessionRunState {
  if (session.status === "cancelled") {
    return "cancelled";
  }
  const now = hospitalNow.getTime();
  if (now < parseISO(session.startsAt).getTime()) {
    return "upcoming";
  }
  return now < parseISO(session.endsAt).getTime() ? "running" : "ended";
}

/** Today's running sessions, in start order. */
export function runningSessions<T extends SessionTimes>(sessions: readonly T[], hospitalNow: Date): T[] {
  return sessions
    .filter((session) => sessionRunState(session, hospitalNow) === "running")
    .sort((left, right) => left.startsAt.localeCompare(right.startsAt));
}

/** The next session that hasn't started yet, if any. */
export function nextUpcomingSession<T extends SessionTimes>(sessions: readonly T[], hospitalNow: Date): T | undefined {
  return sessions
    .filter((session) => sessionRunState(session, hospitalNow) === "upcoming")
    .sort((left, right) => left.startsAt.localeCompare(right.startsAt))[0];
}

/** People checked in and waiting across every running session (Reception badge). */
export function waitingInRunningSessions(
  sessions: readonly (SessionTimes & { waiting: number })[],
  hospitalNow: Date,
): number {
  return runningSessions(sessions, hospitalNow).reduce((sum, session) => sum + session.waiting, 0);
}

/** "08:00–12:00". */
export function formatSessionRange(session: Pick<SessionTimes, "startsAt" | "endsAt">): string {
  return `${format(parseISO(session.startsAt), "HH:mm")}–${format(parseISO(session.endsAt), "HH:mm")}`;
}

/** Admin name for a session: "Dr. Ama Osei · 08:00–12:00" (specialty goes underneath). */
export function sessionName(doctorName: string, session: Pick<SessionTimes, "startsAt" | "endsAt">): string {
  return `${doctorName} · ${formatSessionRange(session)}`;
}
