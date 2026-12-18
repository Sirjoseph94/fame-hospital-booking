import { useState } from "react";
import { RefreshControl } from "react-native";
import { router, useLocalSearchParams } from "expo-router";

import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AdminScreen } from "@/components/admin/admin-screen";
import { StatusBanner } from "@/components/admin/status-banner";
import { UserAccountDetails } from "@/components/admin/user-details";
import { Card } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/error-state";
import { CardSkeleton } from "@/components/ui/skeleton";
import { useManagedUser } from "@/lib/queries/users";
import { useSessionStore } from "@/lib/stores/session";

function goBack() {
  if (router.canGoBack()) {
    router.back();
  } else {
    router.replace("/users");
  }
}

/** Admin: one account full screen (phones, tablets and deep links); desktop shows it in the Users side panel. */
export default function AdminUserScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const currentUserId = useSessionStore((state) => state.session?.userId);
  const userQuery = useManagedUser(id);
  const [refreshing, setRefreshing] = useState(false);
  const [banner, setBanner] = useState<{ message: string; tone: "success" | "error" } | null>(null);

  const user = userQuery.data;
  const isSelf = user?.id === currentUserId;

  const refresh = async () => {
    setRefreshing(true);
    try {
      await userQuery.refetch();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <AdminScreen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
      <AdminPageHeader
        backLabel="Users"
        onBack={goBack}
        subtitle="User account"
        title={user ? `${user.fullName}${isSelf ? " (you)" : ""}` : "User"}
      />
      <StatusBanner message={banner?.message} onDismiss={() => setBanner(null)} tone={banner?.tone} />
      {userQuery.isError && !user ? (
        <ErrorState
          message={userQuery.error instanceof Error ? userQuery.error.message : "Could not load this user."}
          onRetry={() => void userQuery.refetch()}
        />
      ) : !user ? (
        <CardSkeleton lines={6} />
      ) : (
        <Card className="p-5">
          <UserAccountDetails
            isSelf={isSelf}
            onMessage={(message, tone = "success") => setBanner({ message, tone })}
            user={user}
          />
        </Card>
      )}
    </AdminScreen>
  );
}
