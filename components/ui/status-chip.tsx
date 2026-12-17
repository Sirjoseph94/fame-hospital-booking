import type { ComponentType } from "react";
import { View } from "react-native";
import { Ban, CalendarCheck, Check, Clock, DoorOpen, ListOrdered, UserX, Users } from "lucide-react-native";

import { Text, type TextTone } from "@/components/ui/text";
import { colors } from "@/lib/theme-colors";

export type QueueStatus =
  | "booked"
  | "waiting"
  | "with-doctor"
  | "seen"
  | "no-show"
  | "cancelled"
  | "full"
  | "waitlisted";

interface StatusStyle {
  label: string;
  icon: ComponentType<{ color?: string; size?: number }>;
  container: string;
  tone: TextTone;
  iconColor: string;
}

const styles: Record<QueueStatus, StatusStyle> = {
  booked: {
    label: "Booked",
    icon: CalendarCheck,
    container: "border border-primary bg-surface",
    tone: "primary",
    iconColor: colors.primary,
  },
  waiting: {
    label: "Waiting",
    icon: Clock,
    container: "bg-primary-tint",
    tone: "primary",
    iconColor: colors.primary,
  },
  "with-doctor": {
    label: "With doctor",
    icon: DoorOpen,
    container: "bg-primary",
    tone: "inverse",
    iconColor: colors.surface,
  },
  seen: {
    label: "Seen",
    icon: Check,
    container: "border border-line-strong bg-surface",
    tone: "muted",
    iconColor: colors["ink-muted"],
  },
  "no-show": {
    label: "No-show",
    icon: UserX,
    container: "border border-danger bg-surface",
    tone: "danger",
    iconColor: colors.danger,
  },
  cancelled: {
    label: "Cancelled",
    icon: Ban,
    container: "bg-divider",
    tone: "muted",
    iconColor: colors["ink-muted"],
  },
  full: {
    label: "Full",
    icon: Users,
    container: "bg-prep-bg",
    tone: "prep",
    iconColor: colors["prep-icon"],
  },
  waitlisted: {
    label: "Waitlisted",
    icon: ListOrdered,
    container: "bg-prep-bg",
    tone: "prep",
    iconColor: colors["prep-icon"],
  },
};

interface StatusChipProps {
  status: QueueStatus;
  /** Replaces the default word (e.g. "On waitlist: 2nd"). */
  label?: string;
  /** Adds a count after the label, e.g. "Waiting 4". */
  count?: number;
}

/** Status shown with an icon and a word, never by colour alone. */
export function StatusChip({ status, label, count }: StatusChipProps) {
  const style = styles[status];
  const Icon = style.icon;
  const text = `${label ?? style.label}${count === undefined ? "" : ` ${count}`}`;
  return (
    <View
      accessibilityLabel={text}
      className={`flex-row items-center gap-1.5 self-start rounded-full px-3 py-1 ${style.container}`}
    >
      <Icon color={style.iconColor} size={16} />
      <Text bold tone={style.tone} variant="caption">
        {text}
      </Text>
    </View>
  );
}
