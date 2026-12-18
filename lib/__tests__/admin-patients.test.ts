import { patientVisitStats } from "@/lib/admin-patients";

describe("patientVisitStats", () => {
  it("counts seen visits and no-shows and finds the last visit", () => {
    expect(
      patientVisitStats([
        { status: "completed", startsAt: "2026-10-01T09:00:00Z" },
        { status: "missed", startsAt: "2026-11-01T09:00:00Z" },
        { status: "completed", startsAt: "2026-12-01T09:00:00Z" },
        { status: "cancelled", startsAt: "2026-12-10T09:00:00Z" },
        { status: "upcoming", startsAt: "2026-12-20T09:00:00Z" },
      ]),
    ).toEqual({ seen: 2, noShows: 1, lastVisitAt: "2026-12-01T09:00:00Z" });
  });

  it("has no last visit when they were never seen", () => {
    expect(patientVisitStats([{ status: "upcoming", startsAt: "2026-12-20T09:00:00Z" }])).toEqual({ seen: 0, noShows: 0 });
  });
});
