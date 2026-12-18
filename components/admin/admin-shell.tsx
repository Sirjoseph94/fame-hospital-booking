import { useState, type PropsWithChildren } from "react";
import { Modal, Pressable, ScrollView, View } from "react-native";
import { usePathname } from "expo-router";
import { Menu, X } from "lucide-react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";

import { AdminBrand, AdminNavFooter, AdminNavList } from "@/components/admin/admin-nav";
import { TimeZoneNotice } from "@/components/time-zone-notice";
import { focusRing } from "@/components/ui/focus-ring";
import { Text } from "@/components/ui/text";
import { useHospitalInfo } from "@/lib/queries/hospital-info";
import { useBreakpoint } from "@/lib/platform";
import { colors } from "@/lib/theme-colors";

/** Fixed dark sidebar for tablet and desktop widths. */
function AdminSidebar() {
  return (
    <View className="w-sidebar bg-admin-sidebar py-6">
      <ScrollView contentContainerClassName="grow justify-between gap-8 px-3">
        <View className="gap-6">
          <AdminBrand />
          <AdminNavList />
        </View>
        <AdminNavFooter />
      </ScrollView>
    </View>
  );
}

function DrawerPanel({ onClose }: { onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View
      accessibilityViewIsModal
      aria-modal
      className="h-full w-sidebar bg-admin-sidebar"
      role="dialog"
      style={{ paddingTop: insets.top + 12, paddingBottom: insets.bottom + 16, paddingLeft: insets.left }}
    >
      <ScrollView contentContainerClassName="grow justify-between gap-8 px-3">
        <View className="gap-6">
          <View className="flex-row items-start justify-between gap-2">
            <View className="min-w-0 flex-1">
              <AdminBrand />
            </View>
            <Pressable
              accessibilityLabel="Close menu"
              accessibilityRole="button"
              className={`h-icon w-icon items-center justify-center rounded-control web:hover:bg-admin-sidebar-active ${focusRing}`}
              onPress={onClose}
            >
              <X color={colors["admin-sidebar-ink"]} size={24} />
            </Pressable>
          </View>
          <AdminNavList onNavigate={onClose} />
        </View>
        <AdminNavFooter />
      </ScrollView>
    </View>
  );
}

/** Phone top bar: hospital name and a labelled Menu button that opens the nav drawer. */
function AdminTopBar() {
  const { data: hospital } = useHospitalInfo();
  const pathname = usePathname();
  // The drawer belongs to the page it was opened on, so any navigation
  // (including back) closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const close = () => setOpenOn(null);

  return (
    <>
      <View className="min-h-icon flex-row items-center gap-3 bg-admin-sidebar px-4 py-2">
        <View className="min-w-0 flex-1">
          <Text bold numberOfLines={1} tone="sidebar" variant="body">
            {hospital?.name}
          </Text>
          <Text tone="sidebar-muted" variant="caption">
            Admin
          </Text>
        </View>
        <Pressable
          accessibilityLabel="Menu"
          accessibilityRole="button"
          aria-expanded={open}
          className={`min-h-icon flex-row items-center gap-2 rounded-control px-3 active:bg-admin-sidebar-active ${focusRing}`}
          onPress={() => setOpenOn(pathname)}
        >
          <Menu color={colors["admin-sidebar-ink"]} size={22} />
          <Text bold tone="sidebar" variant="body-compact">
            Menu
          </Text>
        </Pressable>
      </View>
      <Modal
        animationType="fade"
        navigationBarTranslucent
        onRequestClose={close}
        statusBarTranslucent
        transparent
        visible={open}
      >
        <SafeAreaProvider>
          <View className="flex-1 flex-row">
            <DrawerPanel onClose={close} />
            <Pressable
              accessibilityLabel="Close menu"
              accessibilityRole="button"
              className="flex-1 bg-ink/50 web:cursor-default"
              onPress={close}
            />
          </View>
        </SafeAreaProvider>
      </Modal>
    </>
  );
}

/**
 * Admin chrome around every admin screen: the dark sidebar on wide screens,
 * a top bar with a menu drawer on phones.
 */
export function AdminShell({ children }: PropsWithChildren) {
  const wide = useBreakpoint() !== "phone";
  if (wide) {
    return (
      <View className="min-h-0 flex-1 flex-row bg-paper">
        <AdminSidebar />
        <View className="min-w-0 flex-1">
          <TimeZoneNotice />
          <View className="min-h-0 flex-1">{children}</View>
        </View>
      </View>
    );
  }
  return (
    <View className="min-h-0 flex-1 bg-paper">
      <AdminTopBar />
      <View className="min-h-0 flex-1">
        <TimeZoneNotice />
        <View className="min-h-0 flex-1">{children}</View>
      </View>
    </View>
  );
}
