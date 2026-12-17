import { ErrorState } from "@/components/ui/error-state";
import {
  schedulingErrorRepickLabel,
  schedulingErrorShowsRepick,
  schedulingErrorShowsRetry,
} from "@/lib/scheduling-error-ui";
import type { SchedulingErrorCode } from "@/lib/services/scheduling";

interface SchedulingStatePanelProps {
  message: string;
  code?: SchedulingErrorCode;
  onRetry?: () => void;
  onRepick?: () => void;
  compact?: boolean;
  title?: string;
}

/** ErrorState that offers retry / repick depending on the scheduling error code. */
export function SchedulingStatePanel({
  message,
  code,
  onRetry,
  onRepick,
  compact = false,
  title,
}: SchedulingStatePanelProps) {
  const showRetry = Boolean(onRetry) && (code === undefined || schedulingErrorShowsRetry(code));
  const showRepick = Boolean(onRepick) && (code === undefined || schedulingErrorShowsRepick(code));

  return (
    <ErrorState
      bare={compact}
      message={message}
      onRetry={showRetry ? onRetry : undefined}
      onSecondary={showRepick ? onRepick : undefined}
      secondaryLabel={code ? schedulingErrorRepickLabel(code) : "Choose another session"}
      title={title}
    />
  );
}
