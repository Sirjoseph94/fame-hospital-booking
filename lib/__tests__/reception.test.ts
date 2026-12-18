import {
  capacityLine,
  dayTotals,
  formatSessionRange,
  repeatRule,
  nextUpcomingSession,
  runningSessions,
  sessionName,
  sessionRunState,
  waitingInRunningSessions,
} from "@/lib/admin-sessions";
import { appointmentNote, matchesReceptionSearch, ordinal, receptionNote } from "@/lib/reception";
import { hospitalWallClock } from "@/lib/time-zone";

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

  it("totals today's sessions, leaving out cancelled ones", () => {
    const counts = { booked: 4, waiting: 1, withDoctor: 1, seen: 1, noShow: 1 };
    expect(
      dayTotals([
        { ...counts, status: "scheduled" },
        { ...counts, status: "scheduled" },
        { ...counts, status: "cancelled" },
      ]),
    ).toEqual({ booked: 8, waiting: 2, withDoctor: 2, seen: 2, noShow: 2 });
  });

  it("describes how full a session is", () => {
    expect(capacityLine(3, 12, 0)).toBe("3 of 12 places booked");
    expect(capacityLine(12, 12, 2)).toBe("12 of 12 places booked · full · 2 on the waitlist");
  });

  it("describes a weekly series, Monday first", () => {
    expect(repeatRule({ weekdays: [3, 0, 1], weeks: 4 })).toBe("Weekly on Mon, Wed, Sun for 4 weeks");
    expect(repeatRule({ weekdays: [2], weeks: 1 })).toBe("Weekly on Tue for 1 week");
  });

  it("names a session after the doctor and its times", () => {
    const morning = { startsAt: "2026-12-18T08:00:00Z", endsAt: "2026-12-18T12:00:00Z" };
    expect(formatSessionRange(morning)).toBe("08:00–12:00");
    expect(sessionName("Dr. Ama Osei", morning)).toBe("Dr. Ama Osei · 08:00–12:00");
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
    expect(receptionNote({ birthYear: "2018", relationship: "child", accountHolderName: "Sara Mensah" })).toBe(
      "Born 2018 · booked by Sara Mensah",
    );
    expect(receptionNote({ relationship: "self", accountHolderName: "Kofi" })).toBe("");
    expect(
      receptionNote({ birthYear: "1950", relationship: "self", accountHolderName: "Ama", accessNeeds: "Wheelchair" }),
    ).toBe("Born 1950 · Wheelchair");
  });
});

describe("appointment note", () => {
  it("orders waitlist places and joins what's known", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd"]);
    expect(appointmentNote({ yearOfBirth: 2018, holderName: "Sara Mensah", waitlistPosition: 2 })).toBe(
      "Born 2018 · booked by Sara Mensah · 2nd on the waitlist",
    );
    expect(appointmentNote({})).toBe("");
  });
});
