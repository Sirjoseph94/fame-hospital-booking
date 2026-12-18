import type { ComponentType } from "react";
import { Pressable, View } from "react-native";
import { usePathname, useRouter, type Href } from "expo-router";
import {
  CalendarDays,
  CalendarRange,
  ChartColumn,
  ClipboardList,
  Contact,
  History,
  LogOut,
  Settings,
  UserCog,
  UsersRound,
} from "lucide-react-native";

import { focusRing } from "@/components/ui/focus-ring";
import { Text } from "@/components/ui/text";
import { useReceptionWaiting } from "@/lib/hooks/use-reception-waiting";
import { useSignOut } from "@/lib/hooks/use-sign-out";
import { useHospitalInfo } from "@/lib/queries/hospital-info";
import { useSessionStore } from "@/lib/stores/session";
import { colors } from "@/lib/theme-colors";
import { webAria } from "@/lib/web-aria";

interface NavItem {
  href: Href & string;
  label: string;
  Icon: ComponentType<{ color?: string; size?: number }>;
  /** Detail screens that belong to this section. */
  nested?: readonly string[];
}

const navItems: readonly NavItem[] = [
  { href: "/dashboard", label: "Today", Icon: CalendarDays },
  { href: "/reception", label: "Reception", Icon: ClipboardList, nested: ["/session/"] },
  { href: "/appointments", label: "Appointments", Icon: CalendarRange },
  { href: "/patients", label: "Patients", Icon: Contact, nested: ["/patient/"] },
  { href: "/roster", label: "Roster", Icon: UsersRound, nested: ["/doctor/"] },
  { href: "/users", label: "Users", Icon: UserCog },
  { href: "/reports", label: "Reports", Icon: ChartColumn },
  { href: "/activity", label: "Activity", Icon: History },
  { href: "/settings", label: "Settings", Icon: Settings },
];

export function isActiveAdminPath(pathname: string, item: Pick<NavItem, "href" | "nested">): boolean {
  if (pathname === item.href || pathname.startsWith(`${item.href}/`)) {
    return true;
  }
  return (item.nested ?? []).some((prefix) => pathname.startsWith(prefix));
}

/** Hospital name and "Admin" at the top of the sidebar and drawer. */
export function AdminBrand() {
  const { data: hospital } = useHospitalInfo();
  return (
    <View className="gap-0.5 px-3">
      <Text bold numberOfLines={2} tone="sidebar" variant="body-lg">
        {hospital?.name}
      </Text>
      <Text tone="sidebar-muted" variant="caption">
        Admin
      </Text>
    </View>
  );
}

/** The admin sections, in order, with the Reception waiting badge. */
export function AdminNavList({ onNavigate }: { onNavigate?: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const waiting = useReceptionWaiting();

  return (
    <View accessibilityLabel="Admin sections" className="gap-1" role="navigation">
      {navItems.map((item) => {
        const selected = isActiveAdminPath(pathname, item);
        const badge = item.href === "/reception" && waiting ? waiting : 0;
        const { Icon } = item;
        return (
          <Pressable
            key={item.href}
            accessibilityLabel={badge > 0 ? `${item.label}, ${badge} waiting` : item.label}
            accessibilityRole="link"
            accessibilityState={{ selected }}
            className={[
              "min-h-icon flex-row items-center gap-3 rounded-control px-3",
              selected ? "bg-admin-sidebar-active" : "web:hover:bg-admin-sidebar-active",
              focusRing,
            ].join(" ")}
            onPress={() => {
              onNavigate?.();
              if (!selected || pathname !== item.href) {
                router.navigate(item.href);
              }
            }}
            {...webAria(selected ? { "aria-current": "page" } : {})}
          >
            <Icon color={selected ? colors["admin-sidebar-ink"] : colors["admin-sidebar-muted"]} size={20} />
            <Text
              bold={selected}
              className="min-w-0 flex-1"
              tone={selected ? "sidebar" : "sidebar-muted"}
              variant="body-compact"
            >
              {item.label}
            </Text>
            {badge > 0 ? (
              <View className="min-w-6 items-center rounded-full bg-prep-bg px-2 py-0.5">
                <Text bold tone="prep" variant="caption">
                  {badge}
                </Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** Signed-in admin's name and Sign out, at the bottom of the sidebar and drawer. */
export function AdminNavFooter() {
  const displayName = useSessionStore((state) => state.session?.displayName ?? "");
  const signOut = useSignOut();
  return (
    <View className="gap-2 border-t border-admin-sidebar-active px-3 pt-4">
      {displayName ? (
        <View className="gap-0.5">
          <Text tone="sidebar-muted" variant="caption">
            Signed in as
          </Text>
          <Text bold numberOfLines={1} tone="sidebar" variant="body-compact">
            {displayName}
          </Text>
        </View>
      ) : null}
      <Pressable
        accessibilityLabel="Sign out"
        accessibilityRole="button"
        className={`min-h-icon flex-row items-center gap-3 self-start rounded-control px-3 web:hover:bg-admin-sidebar-active ${focusRing}`}
        onPress={() => void signOut()}
      >
        <LogOut color={colors["admin-sidebar-muted"]} size={20} />
        <Text bold tone="sidebar" variant="body-compact">
          Sign out
        </Text>
      </Pressable>
    </View>
  );
}
