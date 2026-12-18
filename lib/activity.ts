import { format, parseISO } from "date-fns";

import type { ActivityCategory, ActivityEntry } from "@/lib/services/admin-console";
import { describeAuditEntry } from "@/lib/services/audit";

export const activityCategoryLabels: Record<ActivityCategory, string> = {
  check_in: "Check-in",
  booking: "Booking",
  session: "Session",
  staff: "Staff",
  accounts: "Accounts",
  settings: "Settings",
  automatic: "Automatic",
};

const text = (meta: Record<string, unknown>, key: string): string | undefined =>
  typeof meta[key] === "string" && meta[key] !== "" ? (meta[key] as string) : undefined;
const number = (meta: Record<string, unknown>, key: string): number | undefined =>
  typeof meta[key] === "number" ? (meta[key] as number) : undefined;

/** "2026-12-22" → "Tue 22 Dec". */
function day(value: string | undefined): string | undefined {
  return value ? format(parseISO(`${value}T12:00:00`), "EEE d MMM") : undefined;
}

/** "08:30:00" → "08:30". */
function time(value: string | undefined): string | undefined {
  return value ? value.slice(0, 5) : undefined;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/**
 * One sentence naming who did what, e.g. "Grace Owusu marked Marco Diaz as
 * arrived at reception · Dr. Ama Osei, place 7". System entries (reminders,
 * automatic no-shows, waitlist places) have no actor.
 */
export function describeActivity(entry: ActivityEntry): string {
  const meta = entry.metadata;
  const actor = entry.actorName ?? "Someone";
  const patient = entry.patientName ?? "a patient";
  const doctor = entry.doctorName ?? "the doctor";
  const visitDay = day(text(meta, "session_date"));
  const visitAt = [visitDay, time(text(meta, "start_time"))].filter(Boolean).join(" ");
  const place = number(meta, "queue_number");
  const where = [entry.doctorName, place !== undefined ? `place ${place}` : null].filter(Boolean).join(", ");
  const suffix = where ? ` · ${where}` : "";

  switch (entry.action) {
    case "checked_in":
      return meta.by_staff === true
        ? `${actor} marked ${patient} as arrived at reception${suffix}`
        : `${patient} checked in with the poster${suffix}`;
    case "patient_called":
      return `${actor} called ${patient} in${suffix}`;
    case "call_undone":
      return `${actor} put ${patient} back in the queue${suffix}`;
    case "visit_seen":
      return meta.automatic === true
        ? `${patient} was marked as seen when the session closed · ${doctor}`
        : `${actor} marked ${patient} as seen · ${doctor}`;
    case "visit_no_show":
      return meta.automatic === true
        ? `${patient} was recorded as a no-show automatically · ${doctor}${visitDay ? `, ${visitDay}` : ""}`
        : `${actor} recorded ${patient} as a no-show · ${doctor}`;
    case "booking_created":
      return `${actor} booked ${patient} with ${doctor}${visitAt ? ` for ${visitAt}` : ""}`;
    case "follow_up_booked":
      return `${actor} booked a follow-up for ${patient} with ${doctor}${visitAt ? ` on ${visitAt}` : ""}`;
    case "booking_moved": {
      const from = day(text(meta, "from_date"));
      return `${actor} moved ${patient}'s booking with ${doctor}${from ? ` from ${from}` : ""}${visitAt ? ` to ${visitAt}` : ""}`;
    }
    case "booking_cancelled":
      return `${actor} cancelled ${patient}'s booking with ${doctor}${visitAt ? ` on ${visitAt}` : ""}`;
    case "waitlist_booked":
      return `${patient} got a place from the waitlist · ${doctor}${visitAt ? `, ${visitAt}` : ""}`;
    case "reminders_sent": {
      const sent = number(meta, "count") ?? 0;
      const kind = text(meta, "kind") === "evening" ? "evening-before" : "on-the-day";
      const forDay = day(text(meta, "visit_date"));
      return `Sent ${plural(sent, `${kind} reminder`)}${forDay ? ` for ${forDay}` : ""}`;
    }
    case "sessions_created": {
      const created = number(meta, "created") ?? 1;
      const first = day(text(meta, "first_date"));
      const last = day(text(meta, "last_date"));
      const range = first && last && first !== last ? `${first} – ${last}` : first;
      const hours = [time(text(meta, "start_time")), time(text(meta, "end_time"))].filter(Boolean).join("–");
      return `${actor} created ${plural(created, "session")} for ${doctor}${range ? `, ${range}` : ""}${hours ? `, ${hours}` : ""}`;
    }
    case "session_cancelled": {
      const bookings = number(meta, "bookings_cancelled") ?? 0;
      const reason = text(meta, "reason");
      return `${actor} cancelled ${doctor}'s session${visitAt ? ` on ${visitAt}` : ""} (${plural(bookings, "booking")} cancelled)${reason ? `: “${reason}”` : ""}`;
    }
    case "session_updated":
      return `${actor} changed ${doctor}'s session${visitAt ? ` on ${visitAt}` : ""} (room ${text(meta, "room") ?? "none"}, ${number(meta, "capacity") ?? "?"} places)`;
    case "session_removed":
      return `${actor} removed ${doctor}'s empty session${visitAt ? ` on ${visitAt}` : ""}`;
    default: {
      const line = describeAuditEntry({
        id: entry.id,
        action: entry.action,
        targetType: entry.targetType,
        targetId: null,
        metadata: meta,
        createdAt: entry.createdAt,
        actorName: actor,
        targetName: entry.targetName,
      });
      return `${actor} ${line.charAt(0).toLowerCase()}${line.slice(1)}`;
    }
  }
}
