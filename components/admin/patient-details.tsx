import { useState } from "react";
import { View } from "react-native";
import { format, parseISO } from "date-fns";

import { AdminStatusChip, type AdminStatus } from "@/components/admin/admin-status-chip";
import { Button } from "@/components/ui/button";
import { ConfirmSheet } from "@/components/ui/confirm-sheet";
import { ErrorState } from "@/components/ui/error-state";
import { CardSkeleton } from "@/components/ui/skeleton";
import { Text } from "@/components/ui/text";
import { patientVisitStats } from "@/lib/admin-patients";
import { useDoctorRoster } from "@/lib/queries/doctors";
import { usePatientRecord, useSetPatientActive } from "@/lib/queries/patients";
import { useManagedUser } from "@/lib/queries/users";
import { formatSessionWhen } from "@/lib/session-groups";
import { visitStage } from "@/lib/visit-status-label";
import type { VisitStage } from "@/types/scheduling";

export type PatientMessage = (message: string, tone?: "success" | "error") => void;

const chipByStage: Record<VisitStage, AdminStatus> = {
  booked: "booked",
  waiting: "checked-in",
  "with-doctor": "with-doctor",
  seen: "seen",
  "no-show": "no-show",
  cancelled: "cancelled",
};

const PAST_VISITS_SHOWN = 20;

function Detail({ label, value }: { label: string; value?: string }) {
  if (!value) {
    return null;
  }
  return (
    <View className="gap-0.5">
      <Text tone="muted" variant="admin-header">
        {label}
      </Text>
      <Text selectable variant="body-compact">
        {value}
      </Text>
    </View>
  );
}

function StatTile({ label, value, alert = false }: { label: string; value: string; alert?: boolean }) {
  return (
    <View
      accessibilityLabel={`${label}: ${value}`}
      className={`min-w-col-xs flex-1 gap-0.5 rounded-control px-3 py-2 ${alert ? "bg-admin-chip-no-show-bg" : "bg-paper"}`}
    >
      <Text bold tone={alert ? "danger" : "ink"} variant="body-lg">
        {value}
      </Text>
      <Text tone="muted" variant="caption">
        {label}
      </Text>
    </View>
  );
}

function SectionTitle({ children }: { children: string }) {
  return (
    <Text accessibilityRole="header" bold className="pt-2" variant="body-lg">
      {children}
    </Text>
  );
}

/** One patient account: contact, visit tiles, family members, visits and access. Side panel and /patient/[id]. */
export function PatientDetails({ patientId, onMessage }: { patientId: string; onMessage: PatientMessage }) {
  const recordQuery = usePatientRecord(patientId);
  const accountQuery = useManagedUser(patientId);
  const rosterQuery = useDoctorRoster();
  const setActive = useSetPatientActive();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const patient = recordQuery.data;
  if (recordQuery.isError && !patient) {
    return (
      <ErrorState
        bare
        message={recordQuery.error instanceof Error ? recordQuery.error.message : "Could not load the patient."}
        onRetry={() => void recordQuery.refetch()}
      />
    );
  }
  if (!patient) {
    return <CardSkeleton lines={5} />;
  }

  const doctorName = (doctorId: string) => rosterQuery.data?.find((doctor) => doctor.id === doctorId)?.name ?? "Doctor";
  const beneficiaryName = (beneficiaryId: string) =>
    patient.beneficiaries.find((row) => row.id === beneficiaryId)?.displayName ?? patient.fullName;
  const self = patient.beneficiaries.find((row) => row.relationship === "self");
  const family = patient.beneficiaries.filter((row) => row.relationship !== "self");
  const stats = patientVisitStats(patient.appointments);
  const pastVisits = patient.appointments.filter((visit) => visit.status === "completed" || visit.status === "missed");

  const setAccountActive = async (isActive: boolean) => {
    setConfirmError(null);
    try {
      await setActive.mutateAsync({ patientId: patient.id, isActive });
      setConfirmOpen(false);
      onMessage(
        isActive
          ? `${patient.fullName}'s account is active again.`
          : `${patient.fullName}'s account is deactivated. Existing bookings are kept.`,
      );
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not update the account. Try again.";
      if (isActive) onMessage(message, "error");
      else setConfirmError(message);
    }
  };

  return (
    <View className="gap-4">
      <View className="flex-row flex-wrap gap-2">
        <AdminStatusChip status={patient.isActive ? "active" : "deactivated"} />
      </View>

      <View className="gap-3">
        <Detail label="Date of birth" value={self ? format(parseISO(self.dob), "d MMM yyyy") : undefined} />
        <Detail label="Phone" value={patient.phone} />
        <Detail label="Email" value={accountQuery.data?.email} />
        <Detail label="Address" value={patient.address} />
        <Detail label="Emergency contact" value={patient.emergencyContact} />
        <Detail label="Joined" value={patient.createdAt ? format(parseISO(patient.createdAt), "d MMM yyyy") : undefined} />
      </View>

      <View className="flex-row flex-wrap gap-2">
        <StatTile label="Visits" value={String(stats.seen)} />
        <StatTile alert={stats.noShows > 0} label="No-shows" value={String(stats.noShows)} />
        <StatTile label="Last visit" value={stats.lastVisitAt ? format(parseISO(stats.lastVisitAt), "d MMM yyyy") : "None"} />
      </View>

      <View className="gap-2">
        <SectionTitle>Family members</SectionTitle>
        {family.length === 0 ? (
          <Text tone="muted" variant="body-compact">
            None added.
          </Text>
        ) : (
          family.map((person) => (
            <Text key={person.id} selectable variant="body-compact">
              {person.displayName}
              <Text tone="muted" variant="body-compact">
                {" "}
                · {person.relationship} · born {format(parseISO(person.dob), "d MMM yyyy")}
                {person.hospitalFileId ? ` · file ${person.hospitalFileId}` : ""}
                {person.archived ? " · removed" : ""}
              </Text>
            </Text>
          ))
        )}
      </View>

      <View className="gap-2">
        <SectionTitle>Previous visits and no-shows</SectionTitle>
        {pastVisits.length === 0 ? (
          <Text tone="muted" variant="body-compact">
            No previous visits.
          </Text>
        ) : (
          pastVisits.slice(0, PAST_VISITS_SHOWN).map((visit) => (
            <View key={visit.id} className="flex-row items-start justify-between gap-3 border-t border-divider pt-2">
              <View className="min-w-0 flex-1 gap-0.5">
                <Text selectable variant="body-compact">
                  {beneficiaryName(visit.beneficiaryId)} · {doctorName(visit.doctorId)}
                </Text>
                {visit.startsAt && visit.endsAt ? (
                  <Text tone="muted" variant="caption">
                    {formatSessionWhen({ startsAt: visit.startsAt, endsAt: visit.endsAt })}
                  </Text>
                ) : null}
              </View>
              <AdminStatusChip status={chipByStage[visitStage(visit)]} />
            </View>
          ))
        )}
        {pastVisits.length > PAST_VISITS_SHOWN ? (
          <Text tone="muted" variant="caption">
            Showing the latest {PAST_VISITS_SHOWN} of {pastVisits.length}.
          </Text>
        ) : null}
      </View>

      <View className="gap-2">
        <SectionTitle>Access</SectionTitle>
        {patient.isActive ? (
          <>
            <Button
              className="self-start"
              label="Deactivate account"
              onPress={() => {
                setConfirmError(null);
                setConfirmOpen(true);
              }}
              size="compact"
              variant="danger-outline"
            />
            <Text tone="muted" variant="caption">
              Stops them signing in and booking; visits and history are kept.
            </Text>
          </>
        ) : (
          <Button
            className="self-start"
            label="Reactivate account"
            loading={setActive.isPending}
            loadingLabel="Reactivating…"
            onPress={() => void setAccountActive(true)}
            size="compact"
            variant="secondary"
          />
        )}
      </View>

      <ConfirmSheet
        busy={setActive.isPending}
        busyLabel="Deactivating…"
        cancelLabel="Keep account active"
        confirmLabel="Deactivate account"
        consequences={["They can't sign in or book until reactivated.", "Existing bookings and history are kept."]}
        destructive
        error={confirmError}
        message={patient.fullName}
        onConfirm={() => void setAccountActive(false)}
        onOpenChange={setConfirmOpen}
        open={confirmOpen}
        title={`Deactivate ${patient.fullName}?`}
      />
    </View>
  );
}
