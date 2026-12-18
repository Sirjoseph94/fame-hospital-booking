import { Text, View } from "react-native";

/** Visit, session, role and account states shown in admin tables. */
export type AdminStatus =
  | "booked"
  | "checked-in"
  | "waiting"
  | "with-doctor"
  | "seen"
  | "no-show"
  | "cancelled"
  | "on-waitlist"
  | "running"
  | "starts"
  | "session-cancelled"
  | "doctor"
  | "admin"
  | "patient"
  | "active"
  | "deactivated"
  | "invite-pending";

interface ChipStyle {
  label: string;
  className: string;
  textClassName: string;
}

const booked = { className: "bg-admin-chip-booked-bg", textClassName: "text-admin-chip-booked-ink" };
const waiting = { className: "bg-admin-chip-waiting-bg", textClassName: "text-admin-chip-waiting-ink" };
const withDoctor = { className: "bg-admin-chip-with-doctor-bg", textClassName: "text-admin-chip-with-doctor-ink" };
const seen = { className: "bg-admin-chip-seen-bg", textClassName: "text-admin-chip-seen-ink" };
const noShow = { className: "bg-admin-chip-no-show-bg", textClassName: "text-admin-chip-no-show-ink" };
// The cancelled fill matches the page, so it gets an outline to read as a chip.
const cancelled = {
  className: "border border-line-strong bg-admin-chip-cancelled-bg",
  textClassName: "text-admin-chip-cancelled-ink",
};
const waitlist = { className: "bg-admin-chip-waitlist-bg", textClassName: "text-admin-chip-waitlist-ink" };

const styles: Record<AdminStatus, ChipStyle> = {
  booked: { label: "Booked", ...booked },
  "checked-in": { label: "Checked in", ...waiting },
  waiting: { label: "Waiting", ...waiting },
  "with-doctor": { label: "With doctor", ...withDoctor },
  seen: { label: "Seen", ...seen },
  "no-show": { label: "No-show", ...noShow },
  cancelled: { label: "Cancelled", ...cancelled },
  "on-waitlist": { label: "On waitlist", ...waitlist },
  running: { label: "Running", ...withDoctor },
  starts: { label: "Not started", ...booked },
  "session-cancelled": { label: "Cancelled", ...cancelled },
  doctor: { label: "Doctor", className: "bg-admin-chip-doctor-bg", textClassName: "text-admin-chip-doctor-ink" },
  admin: { label: "Admin", className: "bg-admin-chip-admin-bg", textClassName: "text-admin-chip-admin-ink" },
  patient: { label: "Patient", className: "bg-admin-chip-patient-bg", textClassName: "text-admin-chip-patient-ink" },
  active: { label: "Active", ...seen },
  deactivated: { label: "Deactivated", ...cancelled },
  "invite-pending": { label: "Invite pending", ...waiting },
};

export interface AdminStatusChipProps {
  status: AdminStatus;
  /** Replaces the default word, e.g. "Starts 10:00" or "No-shows 2". */
  label?: string;
}

/** Admin-only status chip: fully rounded, 13/700, always a word as well as a colour. */
export function AdminStatusChip({ status, label }: AdminStatusChipProps) {
  const style = styles[status];
  const text = label ?? style.label;
  return (
    <View accessibilityLabel={text} className={`self-start rounded-full px-3 py-1 ${style.className}`}>
      <Text className={`font-bold text-admin-chip ${style.textClassName}`} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}
