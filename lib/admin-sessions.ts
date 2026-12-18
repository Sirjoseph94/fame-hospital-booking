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

export interface DayTotals {
  booked: number;
  waiting: number;
  withDoctor: number;
  seen: number;
  noShow: number;
}

/** Today's totals row, over sessions that aren't cancelled. */
export function dayTotals(
  rows: readonly (DayTotals & { status: ClinicSessionStatus })[],
): DayTotals {
  return rows
    .filter((row) => row.status !== "cancelled")
    .reduce<DayTotals>(
      (total, row) => ({
        booked: total.booked + row.booked,
        waiting: total.waiting + row.waiting,
        withDoctor: total.withDoctor + row.withDoctor,
        seen: total.seen + row.seen,
        noShow: total.noShow + row.noShow,
      }),
      { booked: 0, waiting: 0, withDoctor: 0, seen: 0, noShow: 0 },
    );
}

/** "X of Y places booked · full · N on the waitlist". */
export function capacityLine(booked: number, capacity: number, waitlistCount: number): string {
  return [
    `${booked} of ${capacity} places booked`,
    capacity > 0 && booked >= capacity ? "full" : null,
    waitlistCount > 0 ? `${waitlistCount} on the waitlist` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Weekly on Mon, Wed for 4 weeks" (weekdays Monday-first). */
export function repeatRule(series: { weekdays: readonly number[]; weeks: number }): string {
  const days = [...series.weekdays]
    .sort((left, right) => ((left + 6) % 7) - ((right + 6) % 7))
    .map((weekday) => WEEKDAY_SHORT[weekday])
    .filter(Boolean);
  return `Weekly on ${days.join(", ")} for ${series.weeks} week${series.weeks === 1 ? "" : "s"}`;
}

/** "08:00–12:00". */
export function formatSessionRange(session: Pick<SessionTimes, "startsAt" | "endsAt">): string {
  return `${format(parseISO(session.startsAt), "HH:mm")}–${format(parseISO(session.endsAt), "HH:mm")}`;
}

/** Admin name for a session: "Dr. Ama Osei · 08:00–12:00" (specialty goes underneath). */
export function sessionName(doctorName: string, session: Pick<SessionTimes, "startsAt" | "endsAt">): string {
  return `${doctorName} · ${formatSessionRange(session)}`;
}
