import { useState } from "react";
import { View } from "react-native";
import { zodResolver } from "@hookform/resolvers/zod";
import { format, getDay, parseISO } from "date-fns";
import { Controller, useForm, useWatch } from "react-hook-form";

import { FilterPills } from "@/components/admin/filter-pills";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { FieldError } from "@/components/ui/field-error";
import { FormTextInput } from "@/components/ui/form-text-input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Sheet } from "@/components/ui/sheet";
import { Text } from "@/components/ui/text";
import { TimePickerField } from "@/components/ui/time-picker-field";
import { useDoctorRoster } from "@/lib/queries/doctors";
import { useHospitalSettings } from "@/lib/queries/hospital-settings";
import { useCreateSessions } from "@/lib/queries/sessions";
import { scheduleMinimumDate } from "@/lib/scheduling-dates";
import { SchedulingError } from "@/lib/services/scheduling";
import { formatRoom } from "@/lib/session-groups";
import { selectionHaptic } from "@/lib/haptics";
import { clinicSessionFormSchema, type ClinicSessionFormFields } from "@/lib/validation/forms";

/** Monday-first, values are JS getDay() numbers. */
const WEEKDAYS = [
  { value: 1, short: "Mon", label: "Monday" },
  { value: 2, short: "Tue", label: "Tuesday" },
  { value: 3, short: "Wed", label: "Wednesday" },
  { value: 4, short: "Thu", label: "Thursday" },
  { value: 5, short: "Fri", label: "Friday" },
  { value: 6, short: "Sat", label: "Saturday" },
  { value: 0, short: "Sun", label: "Sunday" },
] as const;

function defaultValues(dateYmd: string): ClinicSessionFormFields {
  return {
    firstDate: dateYmd,
    startTime: "09:00",
    endTime: "13:00",
    capacity: "20",
    room: "",
    repeatWeekly: false,
    weekdays: [getDay(parseISO(dateYmd))],
    weeks: "4",
  };
}

function joinWords(words: string[]): string {
  return words.length <= 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

interface NewSessionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pre-filled date ("yyyy-MM-dd"), e.g. the day being viewed. */
  initialDateYmd: string;
  /** Success message for the page's status banner (the dialog closes itself). */
  onCreated: (message: string) => void;
}

/**
 * Admin: add a session for any doctor, one-off or weekly. Same path as the
 * doctor's own schedule (create_clinic_sessions); overlapping or past dates
 * are skipped and reported.
 */
export function NewSessionDialog({ open, onOpenChange, initialDateYmd, onCreated }: NewSessionDialogProps) {
  const rosterQuery = useDoctorRoster(open);
  const bookingWindowDays = useHospitalSettings().data?.bookingWindowDays;
  const createSessions = useCreateSessions();
  const [doctorId, setDoctorId] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    reset,
    formState: { isValid },
  } = useForm<ClinicSessionFormFields>({
    resolver: zodResolver(clinicSessionFormSchema),
    defaultValues: defaultValues(initialDateYmd),
    mode: "onChange",
  });
  const values = useWatch({ control });

  const doctors = (rosterQuery.data ?? []).filter((doctor) => doctor.accountActive);
  const doctor = doctors.find((row) => row.id === doctorId);

  const close = () => {
    onOpenChange(false);
    reset(defaultValues(initialDateYmd));
    setDoctorId(null);
    setSubmitError(null);
  };

  const weekdays = values.weekdays ?? [];
  const firstDate = values.firstDate ? parseISO(values.firstDate) : null;
  const repeatLine = values.repeatWeekly
    ? weekdays.length > 0
      ? `Every ${joinWords(WEEKDAYS.filter((day) => weekdays.includes(day.value)).map((day) => day.label))} for ${values.weeks} week${values.weeks === "1" ? "" : "s"}.`
      : "Choose at least one day."
    : "Happens once.";
  const summary =
    doctor && firstDate
      ? [
          `${doctor.name}${doctor.specialty ? ` (${doctor.specialty})` : ""}, ${values.repeatWeekly ? "from " : ""}${format(firstDate, "EEEE d MMMM")}, ${values.startTime}–${values.endTime}, ${values.capacity} places${values.room?.trim() ? `, ${formatRoom(values.room.trim())}` : ""}.`,
          repeatLine,
          bookingWindowDays ? `Opens for booking ${bookingWindowDays} days ahead.` : null,
        ]
          .filter(Boolean)
          .join(" ")
      : null;

  const submit = async (form: ClinicSessionFormFields) => {
    if (!doctor) return;
    setSubmitError(null);
    try {
      const result = await createSessions.mutateAsync({
        doctorId: doctor.id,
        firstDateYmd: form.firstDate,
        weeks: form.repeatWeekly ? Number.parseInt(form.weeks, 10) : 1,
        weekdays: form.repeatWeekly ? form.weekdays : [getDay(parseISO(form.firstDate))],
        startTime: form.startTime,
        endTime: form.endTime,
        capacity: Number.parseInt(form.capacity, 10),
        room: form.room,
      });
      const skipped =
        result.skipped > 0
          ? ` Skipped ${result.skipped} that overlapped an existing session or had already ended.`
          : "";
      if (result.created === 0) {
        setSubmitError(`No sessions added.${skipped}`);
        return;
      }
      onCreated(
        `${result.created === 1 ? "Added 1 session" : `Added ${result.created} sessions`} for ${doctor.name}.${skipped}`,
      );
      close();
    } catch (cause) {
      setSubmitError(cause instanceof SchedulingError ? cause.message : "Could not add the session. Try again.");
    }
  };

  return (
    <Sheet
      footer={
        <View className="flex-row flex-wrap justify-end gap-3">
          <Button disabled={createSessions.isPending} label="Cancel" onPress={close} size="compact" variant="secondary" />
          <Button
            disabled={!isValid || !doctor}
            disabledHint={!doctor ? "Choose a doctor" : undefined}
            label="Create session"
            loading={createSessions.isPending}
            loadingLabel="Creating…"
            onPress={() => void handleSubmit(submit)()}
            size="compact"
          />
        </View>
      }
      onOpenChange={(next) => (next ? onOpenChange(true) : close())}
      open={open}
      title="New session"
    >
      <View className="gap-2">
        <Text bold variant="body">
          Doctor
        </Text>
        {rosterQuery.isPending ? (
          <Text tone="muted" variant="caption">
            Loading doctors…
          </Text>
        ) : doctors.length === 0 ? (
          <Text tone="muted" variant="caption">
            No active doctors yet. Invite one from Users.
          </Text>
        ) : (
          <FilterPills
            accessibilityLabel="Doctor"
            onChange={setDoctorId}
            pills={doctors.map((row) => ({ value: row.id, label: row.name }))}
            value={doctorId ?? ""}
          />
        )}
        {doctor ? (
          <Text tone="muted" variant="caption">
            {[doctor.specialty, doctor.department].filter(Boolean).join(" · ")}
          </Text>
        ) : null}
      </View>

      <Controller
        control={control}
        name="room"
        render={({ field: { onBlur, onChange, value }, fieldState: { error } }) => (
          <View className="gap-1">
            <Text bold variant="body">
              Room (optional)
            </Text>
            <FormTextInput accessibilityLabel="Room" maxLength={40} onBlur={onBlur} onChangeText={onChange} placeholder="e.g. 4" value={value} />
            <FieldError message={error?.message} />
          </View>
        )}
      />

      <View className="flex-row flex-wrap gap-3">
        <View className="min-w-col-md flex-1">
          <Controller
            control={control}
            name="firstDate"
            render={({ field: { onBlur, onChange, value }, fieldState: { error } }) => (
              <DatePickerField
                error={error?.message}
                label={values.repeatWeekly ? "Starting from" : "Date"}
                minimumDate={scheduleMinimumDate()}
                onBlur={onBlur}
                onChange={onChange}
                value={value}
              />
            )}
          />
        </View>
        <View className="min-w-col-md flex-1">
          <Controller
            control={control}
            name="capacity"
            render={({ field: { onBlur, onChange, value }, fieldState: { error } }) => (
              <View className="gap-1">
                <Text bold variant="body">
                  Patient limit
                </Text>
                <FormTextInput
                  accessibilityLabel="Patient limit"
                  kind="number"
                  maxLength={3}
                  onBlur={onBlur}
                  onChangeText={onChange}
                  value={value}
                />
                <FieldError message={error?.message} />
              </View>
            )}
          />
        </View>
      </View>

      <View className="flex-row flex-wrap gap-3">
        <View className="min-w-col-md flex-1">
          <Controller
            control={control}
            name="startTime"
            render={({ field: { onBlur, onChange, value }, fieldState: { error } }) => (
              <TimePickerField error={error?.message} label="Starts" onBlur={onBlur} onChange={onChange} value={value} />
            )}
          />
        </View>
        <View className="min-w-col-md flex-1">
          <Controller
            control={control}
            name="endTime"
            render={({ field: { onBlur, onChange, value }, fieldState: { error } }) => (
              <TimePickerField error={error?.message} label="Ends" onBlur={onBlur} onChange={onChange} value={value} />
            )}
          />
        </View>
      </View>

      <Controller
        control={control}
        name="repeatWeekly"
        render={({ field: { onChange, value } }) => (
          <View className="gap-2">
            <Text bold variant="body">
              Repeats
            </Text>
            <SegmentedControl
              accessibilityLabel="Repeats"
              onChange={(next) => onChange(next === "weekly")}
              options={[
                { value: "once", label: "One-off" },
                { value: "weekly", label: "Weekly" },
              ]}
              value={value ? "weekly" : "once"}
            />
          </View>
        )}
      />

      {values.repeatWeekly ? (
        <>
          <Controller
            control={control}
            name="weekdays"
            render={({ field: { onChange, value }, fieldState: { error } }) => (
              <View className="gap-2">
                <Text bold variant="body">
                  On these days
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {WEEKDAYS.map((day) => {
                    const selected = value.includes(day.value);
                    return (
                      <Button
                        key={day.value}
                        accessibilityLabel={day.label}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: selected }}
                        aria-checked={selected}
                        label={day.short}
                        onPress={() => {
                          selectionHaptic();
                          onChange(selected ? value.filter((entry) => entry !== day.value) : [...value, day.value]);
                        }}
                        size="compact"
                        variant={selected ? "primary" : "secondary"}
                      />
                    );
                  })}
                </View>
                <FieldError message={error?.message} />
              </View>
            )}
          />
          <Controller
            control={control}
            name="weeks"
            render={({ field: { onBlur, onChange, value }, fieldState: { error } }) => (
              <View className="gap-1">
                <Text bold variant="body">
                  For how many weeks
                </Text>
                <FormTextInput
                  accessibilityLabel="Number of weeks"
                  kind="number"
                  maxLength={2}
                  onBlur={onBlur}
                  onChangeText={onChange}
                  value={value}
                />
                <FieldError message={error?.message} />
              </View>
            )}
          />
        </>
      ) : null}

      {summary ? (
        <View accessibilityLiveRegion="polite" className="rounded-control bg-paper p-4">
          <Text variant="body-compact">{summary}</Text>
        </View>
      ) : null}

      {submitError ? (
        <Text accessibilityLiveRegion="assertive" selectable tone="danger" variant="body">
          {submitError}
        </Text>
      ) : null}
    </Sheet>
  );
}
