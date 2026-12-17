import type { ComponentType } from "react";
import { ActivityIndicator, Pressable, View, type PressableProps } from "react-native";

import { focusRing } from "@/components/ui/focus-ring";
import { Text } from "@/components/ui/text";
import { colors } from "@/lib/theme-colors";

export type ButtonVariant = "primary" | "secondary" | "danger" | "danger-outline" | "ghost";
export type ButtonSize = "hero" | "regular" | "compact";

interface IconProps {
  color?: string;
  size?: number;
}

export interface ButtonProps extends Omit<PressableProps, "children" | "style"> {
  label: string;
  variant?: ButtonVariant;
  /** `hero` 68, `regular` 60 (secondary 56), `compact` 44 for staff screens. */
  size?: ButtonSize;
  /** Replaces the label while disabled, e.g. "Choose a session". */
  disabledHint?: string;
  /** Shows a spinner next to this text and blocks presses. */
  loadingLabel?: string;
  loading?: boolean;
  icon?: ComponentType<IconProps>;
  className?: string;
}

const containerByVariant: Record<ButtonVariant, string> = {
  primary: "bg-primary active:bg-primary-dark",
  secondary: "border-2 border-primary bg-surface active:bg-primary-tint",
  danger: "bg-danger active:opacity-80",
  "danger-outline": "border-2 border-danger bg-surface active:bg-divider",
  ghost: "bg-transparent active:bg-primary-tint",
};

const disabledContainerByVariant: Record<ButtonVariant, string> = {
  primary: "bg-line-strong",
  secondary: "border-2 border-line-strong bg-surface",
  danger: "bg-line-strong",
  "danger-outline": "border-2 border-line-strong bg-surface",
  ghost: "bg-transparent",
};

const textToneByVariant = {
  primary: "inverse",
  secondary: "primary",
  danger: "inverse",
  "danger-outline": "danger",
  ghost: "primary",
} as const;

const heightBySize: Record<ButtonSize, Record<ButtonVariant, string>> = {
  hero: { primary: "min-h-hero", secondary: "min-h-hero", danger: "min-h-hero", "danger-outline": "min-h-hero", ghost: "min-h-hero" },
  regular: {
    primary: "min-h-button",
    secondary: "min-h-secondary",
    danger: "min-h-button",
    "danger-outline": "min-h-secondary",
    ghost: "min-h-target",
  },
  compact: {
    primary: "min-h-compact-button",
    secondary: "min-h-compact-button",
    danger: "min-h-compact-button",
    "danger-outline": "min-h-compact-button",
    ghost: "min-h-target",
  },
};

export function Button({
  label,
  variant = "primary",
  size = "regular",
  disabledHint,
  loadingLabel,
  loading = false,
  icon: Icon,
  disabled,
  className,
  accessibilityLabel,
  ...props
}: ButtonProps) {
  const isDisabled = Boolean(disabled) || loading;
  const shownLabel = loading
    ? (loadingLabel ?? label)
    : disabled && disabledHint
      ? disabledHint
      : label;
  const tone = disabled && !loading ? "muted" : textToneByVariant[variant];
  const iconColor =
    disabled && !loading
      ? colors["ink-muted"]
      : variant === "primary" || variant === "danger"
        ? colors.surface
        : variant === "danger-outline"
          ? colors.danger
          : colors.primary;

  return (
    <Pressable
      accessibilityLabel={accessibilityLabel ?? shownLabel}
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      className={[
        "flex-row items-center justify-center gap-2 rounded-field px-5 py-3",
        heightBySize[size][variant],
        disabled && !loading ? disabledContainerByVariant[variant] : containerByVariant[variant],
        focusRing,
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      disabled={isDisabled}
      {...props}
    >
      {loading ? (
        <ActivityIndicator color={iconColor} />
      ) : Icon ? (
        <View aria-hidden importantForAccessibility="no">
          <Icon color={iconColor} size={size === "compact" ? 18 : 22} />
        </View>
      ) : null}
      <Text
        bold
        className="shrink text-center"
        tone={tone}
        variant={size === "compact" ? "body-compact" : "body-lg"}
      >
        {shownLabel}
      </Text>
    </Pressable>
  );
}
