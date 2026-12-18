import { useEffect } from "react";
import { View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { format, isSameDay, parseISO } from "date-fns";
import { Keyboard, QrCode } from "lucide-react-native";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { QueueTicket, type QueueTicketState } from "@/components/ui/queue-ticket";
import { Text } from "@/components/ui/text";
import { checkInOpensAt, checkInWindow } from "@/lib/check-in";
import { useHospitalSettings } from "@/lib/queries/hospital-settings";
import { QUEUE_REFRESH_MS, useQueueStatus } from "@/lib/queries/visit-flow";
import { queryKeys } from "@/lib/query/keys";
import { formatRoom } from "@/lib/session-groups";
import type { Appointment } from "@/types/scheduling";

const DEFAULT_CHECK_IN_OPENS_MINUTES = 120;

interface QueueStatusCardProps {
  visit: Appointment & { startsAt: string; endsAt: string };
  room?: string;
  /** Home and list cards: one "Check in" button that opens the visit. */
  compact?: boolean;
  /** Compact only: open the visit to check in. */
  onCheckIn?: () => void;
  /** Full card: open the camera (omit where there's no scanner, e.g. web). */
  onScan?: () => void;
  /** Full card: type the code from the poster. */
  onTypeCode?: () => void;
}

/**
 * The visit on the day: when check-in opens, the check-in actions while it's
 * open, then the patient's live ticket and "it's your turn".
 */
export function QueueStatusCard({ visit, room, compact = false, onCheckIn, onScan, onTypeCode }: QueueStatusCardProps) {
  const queryClient = useQueryClient();
  const settingsQuery = useHospitalSettings();
  const opensMinutes = settingsQuery.data?.checkInOpensMinutes ?? DEFAULT_CHECK_IN_OPENS_MINUTES;
  const statusQuery = useQueueStatus(visit.id, {
    enabled: visit.status === "upcoming" && Boolean(visit.sessionId) && Boolean(visit.checkedInAt),
    live: false,
  });
  const status = statusQuery.data;
  // Prefer the live status: the visit list itself isn't polled.
  const dbStatus = status?.dbStatus ?? visit.dbStatus;
  const calledAt = status ? status.calledAt : visit.calledAt;
  const checkedInAt = status ? status.checkedInAt : visit.checkedInAt;
  const queueNumber = status?.queueNumber ?? visit.queueNumber;
  const waiting = dbStatus === "confirmed" && Boolean(checkedInAt) && !calledAt;
  const { refetch } = statusQuery;

  // Poll only while waiting in line.
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void refetch(), QUEUE_REFRESH_MS);
    return () => clearInterval(timer);
  }, [refetch, waiting]);

  // When the live status moves on (called, seen, put back in line), refresh
  // the visit list so every screen agrees.
  const changed =
    status !== undefined &&
    (status.dbStatus !== visit.dbStatus ||
      (status.calledAt ?? null) !== (visit.calledAt ?? null) ||
      (status.checkedInAt ?? null) !== (visit.checkedInAt ?? null));
  useEffect(() => {
    if (changed) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.appointments.all, refetchType: "active" });
    }
  }, [changed, queryClient]);

  if (visit.status !== "upcoming" || !visit.sessionId || visit.sessionCancelled || dbStatus !== "confirmed") {
    return null;
  }

  const roomText = room ? formatRoom(room) : undefined;

  if (calledAt || checkedInAt) {
    const position = status?.position;
    const state: QueueTicketState = calledAt
      ? { kind: "called", room: roomText }
      : position === 1
        ? { kind: "next" }
        : position
          ? { kind: "waiting", peopleAhead: position - 1, nowServing: status?.nowServing }
          : { kind: "finding" };
    const footnote = compact
      ? undefined
      : calledAt
        ? "The doctor is ready to see you."
        : `Updates every ${QUEUE_REFRESH_MS / 1000} seconds. We'll notify you when you're next and when it's your turn.${
            checkedInAt ? ` Checked in at ${format(parseISO(checkedInAt), "h:mm a")}.` : ""
          }`;
    return <QueueTicket footnote={footnote} queueNumber={queueNumber} state={state} />;
  }

  const checkInState = checkInWindow(
    visit.startsAt,
    visit.endsAt,
    opensMinutes,
    new Date(),
    settingsQuery.data?.checkInClosesMinutes ?? 0,
  );
  const today = isSameDay(parseISO(visit.startsAt), new Date());
  const opensAt = checkInOpensAt(visit.startsAt, opensMinutes);

  if (checkInState === "open") {
    if (compact) {
      return (
        <Card className="gap-3">
          <Text bold variant="body-lg">
            Check-in is open
          </Text>
          <Text tone="muted" variant="body">
            Arrived at the hospital? Check in to join the queue.
          </Text>
          {onCheckIn ? <Button icon={QrCode} label="Check in" onPress={onCheckIn} /> : null}
        </Card>
      );
    }
    return (
      <Card className="gap-3">
        <Text accessibilityRole="header" bold variant="body-lg">
          Check-in is open
        </Text>
        <Text variant="body">
          At reception, scan the QR code on the poster to join the queue. Patients are seen in order of arrival.
        </Text>
        {onScan ? <Button icon={QrCode} label="Scan the QR code at reception" onPress={onScan} size="hero" /> : null}
        {onTypeCode ? (
          <Button
            icon={Keyboard}
            label={onScan ? "Type the code instead" : "Type the check-in code"}
            onPress={onTypeCode}
            size="hero"
            variant={onScan ? "secondary" : "primary"}
          />
        ) : null}
        <Text tone="muted" variant="caption">
          Can&apos;t find the poster, or no signal? Ask at the reception desk.
        </Text>
      </Card>
    );
  }

  if (checkInState === "not-open" && (today || !compact)) {
    return (
      <View className="gap-1 rounded-card bg-primary-tint p-4">
        <Text bold tone="primary" variant="body-lg">
          Check-in opens at {format(opensAt, "h:mm a")}
          {today ? "" : ` on ${format(opensAt, "EEEE d MMMM")}`}
        </Text>
        <Text variant="body">Scan the QR code at reception when you arrive.</Text>
      </View>
    );
  }
  return null;
}
