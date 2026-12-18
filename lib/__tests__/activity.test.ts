import { describeActivity } from "@/lib/activity";
import type { ActivityEntry } from "@/lib/services/admin-console";

jest.mock("@/lib/supabase", () => ({ supabase: {} }));

const entry = (action: string, extra: Partial<ActivityEntry> = {}): ActivityEntry => ({
  id: "1",
  createdAt: "2026-12-18T08:20:00Z",
  category: "check_in",
  action,
  actorName: "Grace Owusu",
  targetType: "appointment",
  patientName: "Marco Diaz",
  doctorName: "Dr. Ama Osei",
  metadata: {},
  ...extra,
});

describe("describeActivity", () => {
  it("names who marked an arrival, or the poster", () => {
    expect(describeActivity(entry("checked_in", { metadata: { by_staff: true, queue_number: 7 } }))).toBe(
      "Grace Owusu marked Marco Diaz as arrived at reception · Dr. Ama Osei, place 7",
    );
    expect(describeActivity(entry("checked_in", { actorName: "Marco Diaz", metadata: { by_staff: false, queue_number: 3 } }))).toBe(
      "Marco Diaz checked in with the poster · Dr. Ama Osei, place 3",
    );
  });

  it("describes automatic entries without an actor", () => {
    expect(
      describeActivity(entry("reminders_sent", { actorName: undefined, metadata: { kind: "evening", count: 12, visit_date: "2026-12-19" } })),
    ).toBe("Sent 12 evening-before reminders for Sat 19 Dec");
    expect(describeActivity(entry("visit_no_show", { actorName: undefined, metadata: { automatic: true, session_date: "2026-12-18" } }))).toBe(
      "Marco Diaz was recorded as a no-show automatically · Dr. Ama Osei, Fri 18 Dec",
    );
  });

  it("describes sessions and bookings", () => {
    expect(
      describeActivity(
        entry("sessions_created", { metadata: { created: 4, first_date: "2026-12-22", last_date: "2027-01-12", start_time: "10:00:00", end_time: "13:00:00" } }),
      ),
    ).toBe("Grace Owusu created 4 sessions for Dr. Ama Osei, Tue 22 Dec – Tue 12 Jan, 10:00–13:00");
    expect(describeActivity(entry("booking_cancelled", { metadata: { session_date: "2026-12-22", start_time: "10:00:00" } }))).toBe(
      "Grace Owusu cancelled Marco Diaz's booking with Dr. Ama Osei on Tue 22 Dec 10:00",
    );
  });

  it("falls back to the admin change descriptions", () => {
    expect(describeActivity(entry("profile_deactivated", { category: "accounts", targetName: "Kofi Boateng" }))).toBe(
      "Grace Owusu deactivated Kofi Boateng",
    );
  });
});
