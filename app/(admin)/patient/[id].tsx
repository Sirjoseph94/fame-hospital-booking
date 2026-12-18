import { useState } from "react";
import { RefreshControl } from "react-native";
import { router, useLocalSearchParams } from "expo-router";

import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AdminScreen } from "@/components/admin/admin-screen";
import { PatientDetails } from "@/components/admin/patient-details";
import { StatusBanner } from "@/components/admin/status-banner";
import { Card } from "@/components/ui/card";
import { usePatientRecord } from "@/lib/queries/patients";

function goBack() {
  if (router.canGoBack()) {
    router.back();
  } else {
    router.replace("/patients");
  }
}

/** Admin: one patient's record full screen (phones, tablets and links); desktop shows it in the Patients side panel. */
export default function AdminPatientScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const recordQuery = usePatientRecord(id);
  const [refreshing, setRefreshing] = useState(false);
  const [banner, setBanner] = useState<{ message: string; tone: "success" | "error" } | null>(null);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await recordQuery.refetch();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <AdminScreen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
      <AdminPageHeader backLabel="Patients" onBack={goBack} subtitle="Patient record" title={recordQuery.data?.fullName ?? "Patient"} />
      <StatusBanner message={banner?.message} onDismiss={() => setBanner(null)} tone={banner?.tone} />
      {id ? (
        <Card className="p-5">
          <PatientDetails onMessage={(message, tone = "success") => setBanner({ message, tone })} patientId={id} />
        </Card>
      ) : null}
    </AdminScreen>
  );
}
