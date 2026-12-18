import type { PropsWithChildren, ReactNode } from "react";

export interface SheetProps extends PropsWithChildren {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  accessibilityLabel?: string;
  /** Actions pinned under the scrolling content (e.g. Cancel / Send). */
  footer?: ReactNode;
}
