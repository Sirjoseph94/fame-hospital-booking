import type { ReactElement, ReactNode } from "react";
import type { RefreshControlProps } from "react-native";

import { PageScrollView } from "@/components/ui/page-scroll-view";

interface AdminScreenProps {
  children: ReactNode;
  refreshControl?: ReactElement<RefreshControlProps>;
}

/** Scrolling admin content: paper ground, max width ~1240, 28–32 px padding on wide screens. */
export function AdminScreen({ children, refreshControl }: AdminScreenProps) {
  return (
    <PageScrollView
      className="flex-1 bg-paper"
      contentContainerClassName="w-full max-w-admin gap-6 self-center px-4 pb-10 pt-5 md:px-8 md:pt-7"
      refreshControl={refreshControl}
    >
      {children}
    </PageScrollView>
  );
}
