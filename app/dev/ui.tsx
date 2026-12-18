import { useState, type PropsWithChildren } from "react";
import { ScrollView, View } from "react-native";
import { Stack } from "expo-router";
import { addDays, format, setHours, setMinutes } from "date-fns";
import { CalendarPlus, QrCode } from "lucide-react-native";

import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AdminStatusChip, type AdminStatus } from "@/components/admin/admin-status-chip";
import { FilterPills } from "@/components/admin/filter-pills";
import { StatusBanner } from "@/components/admin/status-banner";
import { BeneficiaryPill } from "@/components/ui/beneficiary-pill";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { ConfirmSheet } from "@/components/ui/confirm-sheet";
import { DateBlock } from "@/components/ui/date-block";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { FieldError } from "@/components/ui/field-error";
import { FormTextInput } from "@/components/ui/form-text-input";
import { PrepPanel } from "@/components/ui/prep-panel";
import { QueueTicket } from "@/components/ui/queue-ticket";
import { RefreshErrorNotice } from "@/components/ui/refresh-error-notice";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { SessionOption } from "@/components/ui/session-option";
import { Sheet } from "@/components/ui/sheet";
import { SidePanel } from "@/components/ui/side-panel";
import { CardSkeleton, Skeleton } from "@/components/ui/skeleton";
import { StatusChip, type QueueStatus } from "@/components/ui/status-chip";
import { StepHeader } from "@/components/ui/step-header";
import { SwitchRow } from "@/components/ui/switch-row";
import { Table, type TableColumn } from "@/components/ui/table";
import { Text } from "@/components/ui/text";
import { useToast } from "@/components/ui/toast";
import { colors } from "@/lib/theme-colors";
import type { ClinicSession } from "@/types/scheduling";

function at(dayOffset: number, hour: number): string {
  return setMinutes(setHours(addDays(new Date(), dayOffset), hour), 0).toISOString();
}

function demoSession(id: string, startHour: number, endHour: number, booked: number, capacity: number, room?: string): ClinicSession {
  return {
    id,
    doctorId: "demo",
    dateYmd: format(addDays(new Date(), 1), "yyyy-MM-dd"),
    startsAt: at(1, startHour),
    endsAt: at(1, endHour),
    capacity,
    bookedCount: booked,
    placesLeft: Math.max(capacity - booked, 0),
    status: "scheduled",
    isBookable: booked < capacity,
    inBookingWindow: true,
    waitlistCount: booked >= capacity ? 3 : 0,
    room,
  };
}

const sessions = [demoSession("morning", 9, 12, 8, 20, "4"), demoSession("afternoon", 13, 16, 12, 12, "Cardiology 2")];

const statuses: QueueStatus[] = ["waiting", "with-doctor", "seen", "no-show", "cancelled", "full", "waitlisted"];

const swatches = [
  "paper",
  "surface",
  "ink",
  "ink-muted",
  "line",
  "line-strong",
  "divider",
  "primary",
  "primary-dark",
  "primary-tint",
  "prep-bg",
  "prep-ink",
  "prep-icon",
  "danger",
  "focus",
] as const;

function Section({ title, children }: PropsWithChildren<{ title: string }>) {
  return (
    <View className="gap-3">
      <Text accessibilityRole="header" tone="muted" variant="overline">
        {title}
      </Text>
      {children}
    </View>
  );
}

const adminStatuses: AdminStatus[] = [
  "booked",
  "checked-in",
  "waiting",
  "with-doctor",
  "seen",
  "no-show",
  "cancelled",
  "on-waitlist",
  "running",
  "session-cancelled",
  "doctor",
  "admin",
  "patient",
  "active",
  "deactivated",
  "invite-pending",
];

const adminSwatches = [
  "admin-sidebar",
  "admin-sidebar-active",
  "admin-sidebar-ink",
  "admin-sidebar-muted",
  "admin-banner-success",
  "admin-banner-error",
  "admin-chip-no-show-bg",
  "admin-chip-no-show-ink",
  "admin-chip-waitlist-bg",
  "admin-chip-waitlist-ink",
] as const;

interface DemoQueueRow {
  id: string;
  queue: string;
  name: string;
  note: string;
  status: AdminStatus;
  arrived: string;
}

const demoQueue: DemoQueueRow[] = [
  { id: "1", queue: "3", name: "Marco Diaz", note: "Born 1984", status: "with-doctor", arrived: "08:12" },
  { id: "2", queue: "4", name: "Grace Mensah", note: "Born 2018 · booked by Sara Mensah", status: "waiting", arrived: "08:20" },
  { id: "3", queue: "—", name: "Kofi Boateng", note: "Born 1950", status: "booked", arrived: "—" },
];

const demoColumns: TableColumn<DemoQueueRow>[] = [
  { key: "queue", header: "Queue", width: "xs", render: (row) => <Text bold>{row.queue}</Text> },
  {
    key: "patient",
    header: "Patient",
    width: "lg",
    grow: true,
    render: (row) => (
      <View className="gap-0.5">
        <Text bold>{row.name}</Text>
        <Text tone="muted" variant="caption">
          {row.note}
        </Text>
      </View>
    ),
  },
  {
    key: "status",
    header: "Status",
    width: "md",
    render: (row) => <AdminStatusChip label={row.status === "booked" ? "Not arrived" : undefined} status={row.status} />,
  },
  { key: "arrived", header: "Arrived", width: "sm", render: (row) => <Text variant="body-compact">{row.arrived}</Text> },
];

/** Admin console building blocks (admin-only tokens). */
function AdminGallery() {
  const [filter, setFilter] = useState("all");
  const [role, setRole] = useState<"patient" | "doctor" | "admin">("doctor");
  const [waitlist, setWaitlist] = useState(true);
  const [selectedRow, setSelectedRow] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);

  return (
    <Section title="Admin">
      <View className="flex-row flex-wrap gap-2">
        {adminSwatches.map((name) => (
          <View key={name} className="w-24 gap-1">
            <View className="h-12 rounded-control border border-line" style={{ backgroundColor: colors[name] }} />
            <Text variant="caption">{name}</Text>
          </View>
        ))}
      </View>
      <View className="rounded-card bg-paper p-4">
        <AdminPageHeader
          actions={<Button label="Invite staff" size="compact" />}
          subtitle="Every account that can sign in"
          title="Users"
        />
      </View>
      <Text variant="admin-section">Section title 22/700</Text>
      <StatusBanner message="Grace Mensah marked as arrived at 08:20. Queue place 4." />
      <StatusBanner message="Could not mark Kofi Boateng as arrived. Try again." onDismiss={() => undefined} tone="error" />
      <FilterPills
        accessibilityLabel="Show"
        onChange={setFilter}
        pills={[
          { value: "all", label: "All", count: 128 },
          { value: "patient", label: "Patients", count: 112 },
          { value: "doctor", label: "Doctors", count: 11 },
          { value: "admin", label: "Admins", count: 3 },
          { value: "deactivated", label: "Deactivated", count: 2 },
        ]}
        value={filter}
      />
      <SegmentedControl
        accessibilityLabel="Role"
        onChange={setRole}
        options={[
          { value: "patient", label: "Patient" },
          { value: "doctor", label: "Doctor" },
          { value: "admin", label: "Admin" },
        ]}
        value={role}
      />
      <SegmentedControl
        accessibilityLabel="Role (your own account)"
        disabled
        onChange={setRole}
        options={[
          { value: "patient", label: "Patient" },
          { value: "doctor", label: "Doctor" },
          { value: "admin", label: "Admin" },
        ]}
        value="admin"
      />
      <Card>
        <SwitchRow
          description="Full sessions offer a waitlist; a freed place books the first person automatically."
          label="Waitlist"
          onValueChange={setWaitlist}
          value={waitlist}
        />
      </Card>
      <View className="flex-row flex-wrap gap-2">
        {adminStatuses.map((status) => (
          <AdminStatusChip key={status} status={status} />
        ))}
        <AdminStatusChip label="Starts 14:00" status="starts" />
      </View>
      <Table
        accessibilityLabel="Demo queue"
        columns={demoColumns}
        onRowPress={(row) => setSelectedRow(row.id)}
        rowAccessibilityLabel={(row) => `${row.name}, ${row.status}`}
        rowKey={(row) => row.id}
        rows={demoQueue}
        selectedKey={selectedRow}
      />
      <Table
        accessibilityLabel="Empty demo table"
        columns={demoColumns}
        empty={<Text tone="muted">Nobody matches “Ama”.</Text>}
        rowKey={(row) => row.id}
        rows={[]}
      />
      {panelOpen ? (
        <SidePanel closeLabel="Close user details" onClose={() => setPanelOpen(false)} title="Grace Owusu">
          <Text tone="muted" variant="body-compact">
            Side panel: beside the table on desktop widths, below it on smaller screens.
          </Text>
        </SidePanel>
      ) : (
        <Button label="Show side panel" onPress={() => setPanelOpen(true)} variant="secondary" />
      )}
      <Button label="Open a dialog with a footer" onPress={() => setDialogOpen(true)} variant="secondary" />
      <Sheet
        footer={
          <View className="flex-row justify-end gap-3">
            <Button label="Cancel" onPress={() => setDialogOpen(false)} size="compact" variant="secondary" />
            <Button label="Send invite" onPress={() => setDialogOpen(false)} size="compact" />
          </View>
        }
        onOpenChange={setDialogOpen}
        open={dialogOpen}
        title="Invite staff"
      >
        <Text>Dialogs reuse the sheet; on wide web it is a centred dialog. Actions sit in the footer.</Text>
      </Sheet>
    </Section>
  );
}

/** Dev-only gallery of the design system, for visual review at any text size. */
export default function UiGalleryScreen() {
  const toast = useToast();
  const [person, setPerson] = useState("sara");
  const [day, setDay] = useState(1);
  const [session, setSession] = useState("morning");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [code, setCode] = useState("");

  return (
    <>
      <Stack.Screen options={{ title: "Design system" }} />
      <ScrollView
        className="flex-1 bg-paper"
        contentContainerClassName="w-full max-w-patient gap-8 self-center px-4 py-6"
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
      >
        <Section title="Type">
          <Text variant="display">Good morning, Sara</Text>
          <Text variant="title">Who is the appointment for?</Text>
          <Text variant="sheet-title">Cancel Grace&apos;s place?</Text>
          <Text variant="body-lg">Body large: one decision per screen.</Text>
          <Text>Body: patients are seen in order of arrival during the session.</Text>
          <Text tone="muted" variant="caption">
            Caption: Updates every 20 seconds.
          </Text>
          <Text tone="primary" variant="overline">
            Overline
          </Text>
        </Section>

        <Section title="Colour">
          <View className="flex-row flex-wrap gap-2">
            {swatches.map((name) => (
              <View key={name} className="w-24 gap-1">
                <View className="h-12 rounded-control border border-line" style={{ backgroundColor: colors[name] }} />
                <Text variant="caption">{name}</Text>
              </View>
            ))}
          </View>
        </Section>

        <Section title="Step header">
          <View className="overflow-hidden rounded-card border border-line">
            <StepHeader onBack={() => toast.show("Back")} onCancel={() => toast.show("Cancel")} step={2} total={4} />
          </View>
        </Section>

        <Section title="Buttons">
          <Button icon={QrCode} label="Scan the QR code at reception" size="hero" />
          <Button label="Continue" />
          <Button disabled disabledHint="Choose a session" label="Continue" />
          <Button label="Booking…" loading loadingLabel="Booking your appointment…" />
          <Button icon={CalendarPlus} label="Add to my calendar" variant="secondary" />
          <Button label="Yes, cancel place" variant="danger" />
          <Button label="Type the code instead" variant="ghost" />
          <View className="flex-row flex-wrap gap-2">
            <Button label="Mark seen" size="compact" />
            <Button label="Back to queue" size="compact" variant="secondary" />
            <Button label="No-show" size="compact" variant="danger" />
          </View>
        </Section>

        <Section title="Select cards">
          <View accessibilityRole="radiogroup" className="gap-3">
            <BeneficiaryPill displayName="Sara Mensah" onPress={() => setPerson("sara")} relationship="self" selected={person === "sara"} />
            <BeneficiaryPill
              detail="Born 2018"
              displayName="Grace Mensah"
              onPress={() => setPerson("grace")}
              relationship="child"
              selected={person === "grace"}
            />
          </View>
        </Section>

        <Section title="Day chips and sessions">
          <ScrollView horizontal accessibilityRole="radiogroup" contentContainerClassName="gap-2" showsHorizontalScrollIndicator={false}>
            {[0, 1, 2, 3, 4].map((offset) => {
              const date = addDays(new Date(), offset);
              return (
                <Chip
                  key={offset}
                  accessibilityLabel={format(date, "EEEE d MMMM")}
                  label={format(date, "EEE")}
                  onPress={() => setDay(offset)}
                  selected={day === offset}
                  size="large"
                  sublabel={format(date, "d")}
                />
              );
            })}
          </ScrollView>
          <View className="flex-row flex-wrap gap-2">
            <Chip label="All departments" onPress={() => undefined} selected />
            <Chip label="Cardiology" onPress={() => undefined} />
          </View>
          <View accessibilityRole="radiogroup" className="gap-3">
            {sessions.map((row) => (
              <SessionOption
                key={row.id}
                doctorName="Dr. Ama Osei"
                note={row.isBookable ? undefined : "We'll book you automatically if a place frees up."}
                onPress={() => setSession(row.id)}
                selected={session === row.id}
                session={row}
              />
            ))}
          </View>
        </Section>

        <Section title="Date block and status">
          <View className="flex-row gap-3">
            <DateBlock date={at(0, 9)} emphasis />
            <DateBlock date={at(4, 9)} />
          </View>
          <View className="flex-row flex-wrap gap-2">
            {statuses.map((status) => (
              <StatusChip key={status} status={status} />
            ))}
            <StatusChip count={4} status="waiting" />
          </View>
        </Section>

        <Section title="Queue ticket">
          <QueueTicket footnote="Updates every 20 seconds." queueNumber={12} state={{ kind: "waiting", peopleAhead: 3, nowServing: 9 }} />
          <QueueTicket queueNumber={12} state={{ kind: "next" }} />
          <QueueTicket queueNumber={12} state={{ kind: "called", room: "Room 4" }} />
        </Section>

        <Section title="Preparation">
          <PrepPanel items={["No food or drink after midnight.", "Bring the letter from your GP."]} />
        </Section>

        <Section title="Card, field and notices">
          <Card className="gap-2">
            <Text bold variant="body-lg">
              Children&apos;s clinic
            </Text>
            <Text tone="muted">Dr. Ama Osei · Room 4</Text>
          </Card>
          <View className="gap-2">
            <Text bold variant="body-lg">
              Check-in code
            </Text>
            <FormTextInput
              accessibilityLabel="Check-in code"
              autoCapitalize="characters"
              className="text-center tracking-code"
              invalid={code.length > 0 && code.length !== 6}
              maxLength={6}
              onChangeText={(text) => setCode(text.toUpperCase())}
              placeholder="K7Q4XP"
              value={code}
            />
            <FieldError message={code.length > 0 && code.length !== 6 ? "The code has 6 letters and numbers." : undefined} />
          </View>
          <RefreshErrorNotice message="Couldn't refresh your visits." />
        </Section>

        <Section title="Empty, error, loading">
          <EmptyState actionLabel="Book Appointment" message="When you book a place it will show here." onAction={() => toast.show("Book")} title="No visits yet" />
          <ErrorState message="We couldn't load clinic sessions. Check your connection." onRetry={() => toast.show("Retrying")} />
          <CardSkeleton lines={3} />
          <Skeleton className="h-button w-full rounded-field bg-divider" />
        </Section>

        <Section title="Sheets and toast">
          <Button label="Open a sheet" onPress={() => setSheetOpen(true)} variant="secondary" />
          <Button label="Open a confirm sheet" onPress={() => setConfirmOpen(true)} variant="secondary" />
          <Button label="Show a toast" onPress={() => toast.show("Your appointment is booked.", "success")} variant="secondary" />
        </Section>

        <AdminGallery />
      </ScrollView>

      <Sheet onOpenChange={setSheetOpen} open={sheetOpen} title="Add a family member">
        <Text>Sheets hold short tasks. There is always a Close button.</Text>
        <Button label="Done" onPress={() => setSheetOpen(false)} />
      </Sheet>
      <ConfirmSheet
        cancelLabel="Keep my place"
        confirmLabel="Yes, cancel place"
        consequences={["Your place goes to the next person on the waitlist.", "You can book again if places are free."]}
        destructive
        message="Friday 19 December, 07:35–09:55 with Dr. Ama Osei."
        onConfirm={() => {
          setConfirmOpen(false);
          toast.show("Place cancelled.");
        }}
        onOpenChange={setConfirmOpen}
        open={confirmOpen}
        title="Cancel Grace's place?"
      />
    </>
  );
}
