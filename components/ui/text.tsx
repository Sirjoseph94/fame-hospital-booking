import { Text as NativeText, type TextProps as NativeTextProps } from "react-native";

export type TextVariant =
  | "display"
  | "title"
  | "sheet-title"
  | "body-lg"
  | "body"
  | "body-compact"
  | "caption"
  | "overline"
  | "admin-title"
  | "admin-section"
  | "admin-header";

export type TextTone =
  | "ink"
  | "muted"
  | "primary"
  | "danger"
  | "prep"
  | "inverse"
  | "sidebar"
  | "sidebar-muted";

export interface TextProps extends NativeTextProps {
  variant?: TextVariant;
  tone?: TextTone;
  bold?: boolean;
}

const variantClass: Record<TextVariant, string> = {
  display: "text-display",
  title: "text-title",
  "sheet-title": "text-sheet-title",
  "body-lg": "text-body-lg",
  body: "text-body",
  "body-compact": "text-body-compact",
  caption: "text-caption",
  overline: "text-overline uppercase",
  "admin-title": "text-admin-title",
  "admin-section": "text-admin-section",
  "admin-header": "text-admin-header uppercase",
};

const toneClass: Record<TextTone, string> = {
  ink: "text-ink",
  muted: "text-ink-muted",
  primary: "text-primary",
  danger: "text-danger",
  prep: "text-prep-ink",
  inverse: "text-surface",
  sidebar: "text-admin-sidebar-ink",
  "sidebar-muted": "text-admin-sidebar-muted",
};

const boldByDefault: ReadonlySet<TextVariant> = new Set([
  "display",
  "title",
  "sheet-title",
  "overline",
  "admin-title",
  "admin-section",
  "admin-header",
]);

/**
 * App text: Atkinson Hyperlegible, the type scale and colour tokens.
 * Headings and overlines are bold by default; pass `bold` for emphasis.
 */
export function Text({ variant = "body", tone = "ink", bold, className, ...props }: TextProps) {
  const isBold = bold ?? boldByDefault.has(variant);
  return (
    <NativeText
      className={[
        isBold ? "font-bold" : "font-sans",
        variantClass[variant],
        toneClass[tone],
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...props}
    />
  );
}
