import {
  formatSessionRange,
  nextUpcomingSession,
  runningSessions,
  sessionName,
  sessionRunState,
  waitingInRunningSessions,
} from "@/lib/admin-sessions";
import { birthYear, matchesReceptionSearch, receptionNote, receptionOrder } from "@/lib/reception";
import { hospitalWallClock } from "@/lib/time-zone";
import type { Appointment } from "@/types/scheduling";

const visit = (id: string, extra: Partial<Appointment> = {}): Appointment => ({
  id,
  accountHolderId: "u",
  beneficiaryId: "b",
  doctorId: "d",
  sessionId: "s",
  type: "in-clinic",
  status: "upcoming",
  dbStatus: "confirmed",
  source: "patient",
  ...extra,
});

const session = (id: string, start: string, end: string, extra: { status?: "scheduled" | "cancelled"; waiting?: number } = {}) => ({
  id,
  status: extra.status ?? ("scheduled" as const),
  startsAt: `2026-12-18T${start}:00Z`,
  endsAt: `2026-12-18T${end}:00Z`,
  waiting: extra.waiting ?? 0,
});

describe("hospitalWallClock", () => {
  // Tests run with TZ=UTC, so the device clock is UTC.
  it("shifts the device clock to the hospital's wall-clock time", () => {
    const now = new Date("2026-12-18T10:00:00Z");
    expect(hospitalWallClock("Africa/Lagos", now).toISOString()).toBe("2026-12-18T11:00:00.000Z");
    expect(hospitalWallClock("America/New_York", now).toISOString()).toBe("2026-12-18T05:00:00.000Z");
  });

  it("keeps the device clock for an unknown zone", () => {
    const now = new Date("2026-12-18T10:00:00Z");
    expect(hospitalWallClock("Not/AZone", now)).toBe(now);
  });
});

describe("session run state", () => {
  const now = new Date("2026-12-18T10:00:00Z");

  it("is running between start and end, unless cancelled", () => {
    expect(sessionRunState(session("a", "08:00", "12:00"), now)).toBe("running");
    expect(sessionRunState(session("b", "10:00", "12:00"), now)).toBe("running");
    expect(sessionRunState(session("c", "08:00", "10:00"), now)).toBe("ended");
    expect(sessionRunState(session("d", "13:00", "16:00"), now)).toBe("upcoming");
    expect(sessionRunState(session("e", "08:00", "12:00", { status: "cancelled" }), now)).toBe("cancelled");
  });

  it("counts people waiting in running sessions only", () => {
    const rows = [
      session("late", "09:00", "12:00", { waiting: 2 }),
      session("early", "08:00", "11:00", { waiting: 3 }),
      session("done", "06:00", "09:00", { waiting: 5 }),
      session("off", "08:00", "12:00", { status: "cancelled", waiting: 4 }),
      session("next", "13:00", "15:00", { waiting: 1 }),
    ];
    expect(runningSessions(rows, now).map((row) => row.id)).toEqual(["early", "late"]);
    expect(waitingInRunningSessions(rows, now)).toBe(5);
    expect(nextUpcomingSession(rows, now)?.id).toBe("next");
  });

  it("names a session after the doctor and its times", () => {
    const morning = { startsAt: "2026-12-18T08:00:00Z", endsAt: "2026-12-18T12:00:00Z" };
    expect(formatSessionRange(morning)).toBe("08:00–12:00");
    expect(sessionName("Dr. Ama Osei", morning)).toBe("Dr. Ama Osei · 08:00–12:00");
  });
});

describe("receptionOrder", () => {
  it("sorts with doctor, waiting, not arrived, seen, no-show and drops cancelled", () => {
    const order = receptionOrder([
      visit("booked-1"),
      visit("missed", { status: "missed", dbStatus: "no_show", finishedAt: "2026-12-18T09:30:00Z" }),
      visit("waiting-2", { checkedInAt: "2026-12-18T08:10:00Z", queueNumber: 2 }),
      visit("seen", { status: "completed", dbStatus: "completed", finishedAt: "2026-12-18T09:00:00Z" }),
      visit("called", { checkedInAt: "2026-12-18T07:50:00Z", queueNumber: 1, calledAt: "2026-12-18T09:05:00Z" }),
      visit("booked-2"),
      visit("waiting-3", { checkedInAt: "2026-12-18T08:20:00Z", queueNumber: 3 }),
      visit("gone", { status: "cancelled", dbStatus: "cancelled" }),
    ]);
    expect(order.map((row) => row.id)).toEqual([
      "called",
      "waiting-2",
      "waiting-3",
      "booked-1",
      "booked-2",
      "seen",
      "missed",
    ]);
  });
});

describe("reception search and note", () => {
  it("matches by name or year of birth", () => {
    const row = { beneficiaryName: "Grace Mensah", birthYear: "2018" };
    expect(matchesReceptionSearch(row, "")).toBe(true);
    expect(matchesReceptionSearch(row, "grace")).toBe(true);
    expect(matchesReceptionSearch(row, "201")).toBe(true);
    expect(matchesReceptionSearch(row, "1984")).toBe(false);
    expect(matchesReceptionSearch({ beneficiaryName: "Kofi" }, "1984")).toBe(false);
  });

  it("builds the note line from what's known", () => {
    expect(birthYear("2018-04-02")).toBe("2018");
    expect(birthYear(undefined)).toBeUndefined();
    expect(receptionNote({ birthYear: "2018", relationship: "child", accountHolderName: "Sara Mensah" })).toBe(
      "Born 2018 · booked by Sara Mensah",
    );
    expect(receptionNote({ relationship: "self", accountHolderName: "Kofi" })).toBe("");
    expect(
      receptionNote({ birthYear: "1950", relationship: "self", accountHolderName: "Ama", accessNeeds: "Wheelchair" }),
    ).toBe("Born 1950 · Wheelchair");
  });
});
