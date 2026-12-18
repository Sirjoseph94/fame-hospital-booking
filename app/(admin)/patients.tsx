import { useEffect, useState } from "react";
import { RefreshControl, View } from "react-native";
import { router } from "expo-router";
import { format, parseISO } from "date-fns";

import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AdminScreen } from "@/components/admin/admin-screen";
import { AdminStatusChip } from "@/components/admin/admin-status-chip";
import { PatientDetails, type PatientMessage } from "@/components/admin/patient-details";
import { StatusBanner } from "@/components/admin/status-banner";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { FormTextInput } from "@/components/ui/form-text-input";
import { RefreshErrorNotice } from "@/components/ui/refresh-error-notice";
import { SidePanel, SidePanelLayout } from "@/components/ui/side-panel";
import { CardSkeleton } from "@/components/ui/skeleton";
import { Table, type TableColumn } from "@/components/ui/table";
import { Text } from "@/components/ui/text";
import { useBreakpoint } from "@/lib/platform";
import { usePatientDirectory } from "@/lib/queries/admin-console";
import type { PatientDirectoryRow } from "@/lib/services/admin-console";

function errorText(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

/** Admin: every patient account with visits and no-shows; search, and open a record. */
export default function AdminPatientsScreen() {
  const desktop = useBreakpoint() === "desktop";
  const [input, setInput] = useState("");
  const [term, setTerm] = useState("");
  const [selected, setSelected] = useState<PatientDirectoryRow | null>(null);
  const [banner, setBanner] = useState<{ message: string; tone: "success" | "error" } | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Search after typing pauses.
  useEffect(() => {
    const timer = setTimeout(() => setTerm(input), 300);
    return () => clearTimeout(timer);
  }, [input]);

  const searchQuery = usePatientDirectory(term);
  const patients = searchQuery.data?.pages.flatMap((page) => page.rows);
  const total = searchQuery.data?.pages[0]?.total;

  const showMessage: PatientMessage = (message, tone = "success") => setBanner({ message, tone });

  const select = (patient: PatientDirectoryRow) => {
    setBanner(null);
    // Phones and tablets open the record full screen.
    if (!desktop) {
      router.push({ pathname: "/patient/[id]", params: { id: patient.id } });
      return;
    }
    setSelected(selected?.id === patient.id ? null : patient);
  };

  const refresh = async () => {
    setRefreshing(true);
    try {
      await searchQuery.refetch();
    } finally {
      setRefreshing(false);
    }
  };

  const columns: TableColumn<PatientDirectoryRow>[] = [
    {
      key: "patient",
      header: "Patient",
      width: "lg",
      grow: true,
      render: (row) => (
        <View className="gap-0.5">
          <Text bold numberOfLines={1} tone="primary" variant="body">
            {row.fullName}
          </Text>
          <Text tone="muted" variant="caption">
            {row.dob ? `Born ${format(parseISO(row.dob), "d MMM yyyy")}` : "Date of birth not added"}
          </Text>
        </View>
      ),
    },
    {
      key: "phone",
      header: "Phone",
      width: "md",
      render: (row) => (
        <Text selectable tone={row.phone ? "ink" : "muted"} variant="body-compact">
          {row.phone ?? "No phone"}
        </Text>
      ),
    },
    {
      key: "visits",
      header: "Visits",
      width: "sm",
      align: "end",
      render: (row) => (
        <Text accessibilityLabel={`${row.visitCount} visits`} variant="body-compact">
          {row.visitCount}
        </Text>
      ),
    },
    {
      key: "no-shows",
      header: "No-shows",
      width: "sm",
      render: (row) =>
        row.noShowCount > 0 ? (
          <AdminStatusChip label={`${row.noShowCount} no-show${row.noShowCount === 1 ? "" : "s"}`} status="no-show" />
        ) : (
          <Text tone="muted" variant="body-compact">
            None
          </Text>
        ),
    },
    {
      key: "status",
      header: "Account",
      width: "md",
      render: (row) => <AdminStatusChip status={row.isActive ? "active" : "deactivated"} />,
    },
  ];

  return (
    <AdminScreen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
      <AdminPageHeader subtitle="Every patient account, newest first" title="Patients" />
      <StatusBanner message={banner?.message} onDismiss={() => setBanner(null)} tone={banner?.tone} />

      <SidePanelLayout
        main={
          <>
            <View className="gap-2">
              <FormTextInput
                accessibilityLabel="Search patients by name or phone"
                autoCapitalize="none"
                autoCorrect={false}
                onChangeText={setInput}
                placeholder="Name or phone"
                value={input}
              />
              <Text tone="muted" variant="caption">
                {total === undefined
                  ? "Searching…"
                  : term.trim()
                    ? `${total} matching`
                    : `${total} patient${total === 1 ? "" : "s"}`}
              </Text>
            </View>
            {searchQuery.isPending ? (
              <CardSkeleton lines={6} />
            ) : searchQuery.isError && !patients ? (
              <ErrorState message={errorText(searchQuery.error, "Could not search patients.")} onRetry={() => void searchQuery.refetch()} />
            ) : (
              <>
                <RefreshErrorNotice message={searchQuery.isError ? errorText(searchQuery.error, "Could not search patients.") : null} />
                <Table
                  accessibilityLabel="Patients"
                  columns={columns}
                  empty={
                    <Text tone="muted" variant="body">
                      {term.trim() ? "No patients match." : "No patients yet."}
                    </Text>
                  }
                  onRowPress={select}
                  rowAccessibilityLabel={(row) => `${row.fullName}${row.isActive ? "" : ", deactivated"}`}
                  rowKey={(row) => row.id}
                  rows={patients ?? []}
                  selectedKey={desktop ? selected?.id : null}
                />
                {searchQuery.hasNextPage ? (
                  <Button
                    className="self-start"
                    label="Load more"
                    loading={searchQuery.isFetchingNextPage}
                    loadingLabel="Loading…"
                    onPress={() => void searchQuery.fetchNextPage()}
                    size="compact"
                    variant="secondary"
                  />
                ) : null}
              </>
            )}
          </>
        }
        panel={
          desktop && selected ? (
            <SidePanel closeLabel="Close patient details" onClose={() => setSelected(null)} title={selected.fullName}>
              <PatientDetails key={selected.id} onMessage={showMessage} patientId={selected.id} />
            </SidePanel>
          ) : undefined
        }
      />
    </AdminScreen>
  );
}
