import type { ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { insetFocusRing } from "@/components/ui/focus-ring";
import { Text } from "@/components/ui/text";

/** Column widths from the `col-*` tokens in tailwind.config.js. */
export type TableColumnWidth = "xs" | "sm" | "md" | "lg" | "xl";

export interface TableColumn<Row> {
  key: string;
  header: string;
  /** Fixed width, or the minimum width when `grow` is set. Defaults to `md`. */
  width?: TableColumnWidth;
  /** Takes the spare room on wide screens. */
  grow?: boolean;
  align?: "start" | "end";
  render: (row: Row) => ReactNode;
}

export interface TableProps<Row> {
  columns: readonly TableColumn<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  /** Names the table for screen readers, e.g. "Users". */
  accessibilityLabel: string;
  /** Makes each row one pressable target (don't put other buttons in it). */
  onRowPress?: (row: Row) => void;
  rowRole?: "button" | "link";
  /** What a screen reader says for a pressable row. */
  rowAccessibilityLabel?: (row: Row) => string;
  selectedKey?: string | null;
  /** Shown in place of the rows when there are none. */
  empty?: ReactNode;
}

const fixedWidth: Record<TableColumnWidth, string> = {
  xs: "w-col-xs",
  sm: "w-col-sm",
  md: "w-col-md",
  lg: "w-col-lg",
  xl: "w-col-xl",
};

const minWidth: Record<TableColumnWidth, string> = {
  xs: "min-w-col-xs",
  sm: "min-w-col-sm",
  md: "min-w-col-md",
  lg: "min-w-col-lg",
  xl: "min-w-col-xl",
};

function cellClass<Row>(column: TableColumn<Row>): string {
  const width = column.width ?? "md";
  return [
    "justify-center px-3",
    column.grow ? `flex-1 ${minWidth[width]}` : fixedWidth[width],
    column.align === "end" ? "items-end" : "items-start",
  ].join(" ");
}

/**
 * Data table in a white card: an uppercase header row, rows split by divider
 * lines, and horizontal scrolling inside the card when the columns don't fit.
 */
export function Table<Row>({
  columns,
  rows,
  rowKey,
  accessibilityLabel,
  onRowPress,
  rowRole = "button",
  rowAccessibilityLabel,
  selectedKey,
  empty,
}: TableProps<Row>) {
  // Pressable rows are buttons, which can't also be ARIA table rows.
  const semanticTable = !onRowPress;

  return (
    <View className="overflow-hidden rounded-card border border-line bg-surface">
      <ScrollView horizontal contentContainerClassName="grow" showsHorizontalScrollIndicator>
        <View accessibilityLabel={accessibilityLabel} className="flex-1" role={semanticTable ? "table" : undefined}>
          <View className="flex-row border-b border-line-strong py-3" role={semanticTable ? "row" : undefined}>
            {columns.map((column) => (
              <View key={column.key} className={cellClass(column)} role={semanticTable ? "columnheader" : undefined}>
                <Text tone="muted" variant="admin-header">
                  {column.header}
                </Text>
              </View>
            ))}
          </View>

          {rows.length === 0 && empty ? <View className="p-4">{empty}</View> : null}

          {rows.map((row, index) => {
            const key = rowKey(row);
            const selected = selectedKey === key;
            const rowClass = [
              "min-h-icon flex-row py-3",
              index > 0 ? "border-t border-divider" : "",
              selected ? "bg-primary-tint" : "",
            ].join(" ");
            const cells = columns.map((column) => (
              <View key={column.key} className={cellClass(column)} role={semanticTable ? "cell" : undefined}>
                {column.render(row)}
              </View>
            ));
            if (!onRowPress) {
              return (
                <View key={key} className={rowClass} role="row">
                  {cells}
                </View>
              );
            }
            return (
              <Pressable
                key={key}
                accessibilityLabel={rowAccessibilityLabel?.(row)}
                accessibilityRole={rowRole}
                accessibilityState={{ selected }}
                className={`${rowClass} web:hover:bg-paper active:bg-primary-tint ${insetFocusRing}`}
                onPress={() => onRowPress(row)}
              >
                {cells}
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}
