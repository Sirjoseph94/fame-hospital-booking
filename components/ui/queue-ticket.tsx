import { useEffect, useRef } from "react";
import { AccessibilityInfo, View } from "react-native";

import { Text } from "@/components/ui/text";

export type QueueTicketState =
  | { kind: "finding" }
  | { kind: "waiting"; peopleAhead: number; nowServing?: number }
  | { kind: "next" }
  | { kind: "called"; room?: string };

interface QueueTicketProps {
  /** The patient's arrival number; may be missing for a moment after check-in. */
  queueNumber?: number;
  state: QueueTicketState;
  /** Small print, e.g. "Updates every 20 seconds". */
  footnote?: string;
}

function headline(state: QueueTicketState): string {
  switch (state.kind) {
    case "finding":
      return "Finding your place in line…";
    case "waiting":
      return state.peopleAhead === 1 ? "1 person before you" : `${state.peopleAhead} people before you`;
    case "next":
      return "You're next";
    case "called":
      return state.room ? `It's your turn: go to ${state.room}` : "It's your turn";
  }
}

/**
 * The patient's ticket on the day: their number, how many people are ahead,
 * and when it's their turn. Changes are announced to screen readers.
 */
export function QueueTicket({ queueNumber, state, footnote }: QueueTicketProps) {
  const text = headline(state);
  const called = state.kind === "called";
  const previous = useRef<string | null>(null);

  useEffect(() => {
    if (previous.current !== null && previous.current !== text) {
      AccessibilityInfo.announceForAccessibility(text);
    }
    previous.current = text;
  }, [text]);

  return (
    <View
      accessibilityLiveRegion={called ? "assertive" : "polite"}
      className={["gap-3 rounded-panel p-5", called ? "bg-primary-dark" : "bg-primary"].join(" ")}
    >
      <View className="gap-0.5">
        <Text tone="inverse" variant="overline">
          Your number
        </Text>
        <Text
          accessibilityLabel={`Your number is ${queueNumber ?? "being assigned"}`}
          bold
          className="text-ticket"
          tone="inverse"
        >
          {queueNumber ?? "–"}
        </Text>
      </View>
      <Text bold tone="inverse" variant={called ? "title" : "body-lg"}>
        {text}
      </Text>
      {state.kind === "waiting" && state.nowServing ? (
        <Text tone="inverse" variant="body">
          Now seeing number {state.nowServing}
        </Text>
      ) : null}
      {footnote ? (
        <Text tone="inverse" variant="caption">
          {footnote}
        </Text>
      ) : null}
    </View>
  );
}
