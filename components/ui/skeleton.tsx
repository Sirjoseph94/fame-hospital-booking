import type { PropsWithChildren } from "react";
import { View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";

interface SkeletonProps {
  className?: string;
  accessibilityLabel?: string;
}

export function Skeleton({
  className = "h-4 rounded-control bg-divider",
  accessibilityLabel = "Loading",
}: SkeletonProps) {
  const reduceMotion = useReducedMotion();
  return (
    <View
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="progressbar"
      className={`${reduceMotion ? "" : "animate-pulse"} ${className}`}
    />
  );
}

export function CardSkeleton({ lines = 3 }: { lines?: number }) {
  return (
    <View className="gap-3 rounded-card border border-line bg-surface p-4">
      <Skeleton className="h-6 w-40 rounded-control bg-divider" />
      {Array.from({ length: lines }).map((_, index) => (
        <Skeleton
          key={index}
          className={["h-4 rounded-control bg-divider", index === lines - 1 ? "w-48" : "w-full"].join(" ")}
        />
      ))}
    </View>
  );
}

export function VisitListSkeleton({ count = 3 }: { count?: number }) {
  return (
    <View className="gap-3">
      {Array.from({ length: count }).map((_, index) => (
        <CardSkeleton key={index} lines={4} />
      ))}
    </View>
  );
}

export function SessionListSkeleton({ count = 4 }: { count?: number }) {
  return (
    <View className="gap-3">
      {Array.from({ length: count }).map((_, index) => (
        <Skeleton key={index} className="h-24 w-full rounded-card bg-divider" />
      ))}
    </View>
  );
}

export function HomeScreenSkeleton() {
  return (
    <View className="gap-4 px-4 pt-2">
      <CardSkeleton lines={4} />
      <Skeleton className="h-button w-full rounded-field bg-divider" />
      <CardSkeleton lines={3} />
    </View>
  );
}

export function ScreenLoadingSkeleton({ children }: PropsWithChildren) {
  return <View className="flex-1 bg-paper pt-2">{children}</View>;
}
