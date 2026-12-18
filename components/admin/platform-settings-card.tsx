import { useState, type ReactNode } from "react";
import { View } from "react-native";

import { StatusBanner } from "@/components/admin/status-banner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CardSkeleton } from "@/components/ui/skeleton";
import { FormTextInput } from "@/components/ui/form-text-input";
import { SwitchRow } from "@/components/ui/switch-row";
import { Text } from "@/components/ui/text";
import { useHospitalSettings, useUpdateSettings } from "@/lib/queries/hospital-settings";
import {
  SETTING_LIMITS,
  validateSettings,
  type EditableSettings,
  type HospitalSettings,
} from "@/lib/services/hospital-settings";

type NumberKey = keyof typeof SETTING_LIMITS;
type ToggleKey = "reminderEveningEnabled" | "reminderMorningEnabled" | "autoNoShow" | "waitlistEnabled";
/** Numbers are edited as text so a field can be cleared while typing. */
type Draft = Record<NumberKey, string> & Record<ToggleKey, boolean>;

function toDraft(settings: HospitalSettings): Draft {
  return {
    bookingWindowDays: String(settings.bookingWindowDays),
    checkInOpensMinutes: String(settings.checkInOpensMinutes),
    checkInClosesMinutes: String(settings.checkInClosesMinutes),
    reminderEveningHour: String(settings.reminderEveningHour),
    reminderMorningHour: String(settings.reminderMorningHour),
    noShowAfterMinutes: String(settings.noShowAfterMinutes),
    reminderEveningEnabled: settings.reminderEveningEnabled,
    reminderMorningEnabled: settings.reminderMorningEnabled,
    autoNoShow: settings.autoNoShow,
    waitlistEnabled: settings.waitlistEnabled,
  };
}

function fromDraft(draft: Draft): EditableSettings {
  const num = (value: string) => (value.trim() === "" ? Number.NaN : Number(value));
  return {
    bookingWindowDays: num(draft.bookingWindowDays),
    checkInOpensMinutes: num(draft.checkInOpensMinutes),
    checkInClosesMinutes: num(draft.checkInClosesMinutes),
    reminderEveningHour: num(draft.reminderEveningHour),
    reminderMorningHour: num(draft.reminderMorningHour),
    noShowAfterMinutes: num(draft.noShowAfterMinutes),
    remindersEnabled: draft.reminderEveningEnabled || draft.reminderMorningEnabled,
    reminderEveningEnabled: draft.reminderEveningEnabled,
    reminderMorningEnabled: draft.reminderMorningEnabled,
    autoNoShow: draft.autoNoShow,
    waitlistEnabled: draft.waitlistEnabled,
  };
}

/** "18" → "18:00". */
function hourLabel(value: string): string {
  const hour = Number(value);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return "";
  return `${String(hour).padStart(2, "0")}:00`;
}

function NumberRow({
  label,
  help,
  unit,
  value,
  onChange,
  limits,
  disabled,
}: {
  label: string;
  help: string;
  unit: string;
  value: string;
  onChange: (value: string) => void;
  limits: { min: number; max: number };
  disabled?: boolean;
}) {
  return (
    <View className={`gap-1 ${disabled ? "opacity-50" : ""}`}>
      <Text bold variant="body">
        {label}
      </Text>
      <View className="flex-row items-center gap-3">
        <FormTextInput
          accessibilityHint={`From ${limits.min} to ${limits.max}`}
          accessibilityLabel={label}
          className="w-col-xs text-center"
          editable={!disabled}
          kind="number"
          maxLength={3}
          onChangeText={(text) => onChange(text.replace(/[^\d]/g, ""))}
          value={value}
        />
        <Text className="min-w-0 flex-1" tone="muted" variant="body-compact">
          {unit}
        </Text>
      </View>
      <Text tone="muted" variant="caption">
        {help}
      </Text>
    </View>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-3 border-t border-divider pt-4">
      <Text accessibilityRole="header" tone="muted" variant="admin-header">
        {title}
      </Text>
      {children}
    </View>
  );
}

/** Admin: booking window, check-in window, reminders, automatic no-shows and the waitlist. */
export function PlatformSettingsCard() {
  const settingsQuery = useHospitalSettings();
  const update = useUpdateSettings();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const saved = settingsQuery.data;
  if (!saved) {
    return settingsQuery.isError ? (
      <Card className="gap-2 p-5">
        <Text accessibilityRole="header" variant="admin-section">
          Booking and check-in
        </Text>
        <Text tone="danger" variant="body-compact">
          Could not load the settings. Pull to refresh.
        </Text>
      </Card>
    ) : (
      <CardSkeleton lines={6} />
    );
  }

  const value = draft ?? toDraft(saved);
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(toDraft(saved));
  const set = <K extends keyof Draft>(key: K, next: Draft[K]) => {
    setMessage(null);
    setError(null);
    setDraft({ ...value, [key]: next });
  };

  const save = async () => {
    const settings = fromDraft(value);
    const invalid = validateSettings(settings);
    if (invalid) {
      setError(invalid);
      return;
    }
    setError(null);
    try {
      await update.mutateAsync(settings);
      setDraft(null);
      setMessage("Settings saved.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the settings.");
    }
  };

  return (
    <Card className="gap-4 p-5">
      <View className="gap-1">
        <Text accessibilityRole="header" variant="admin-section">
          Booking and check-in
        </Text>
        <Text tone="muted" variant="caption">
          Times are in the hospital time zone ({saved.timeZone}).
        </Text>
      </View>

      <Section title="Booking">
        <NumberRow
          help="Patients can book sessions up to this far ahead. Doctors can still book follow-ups further out."
          label="Booking window"
          limits={SETTING_LIMITS.bookingWindowDays}
          onChange={(text) => set("bookingWindowDays", text)}
          unit="days ahead"
          value={value.bookingWindowDays}
        />
        <SwitchRow
          description="When a session is full, patients can join its waitlist and are booked automatically if a place frees up."
          label="Waitlist"
          onValueChange={(next) => set("waitlistEnabled", next)}
          value={value.waitlistEnabled}
        />
      </Section>

      <Section title="Check-in">
        <NumberRow
          help="How early patients can check in (poster or reception) before a session starts."
          label="Check-in opens"
          limits={SETTING_LIMITS.checkInOpensMinutes}
          onChange={(text) => set("checkInOpensMinutes", text)}
          unit="minutes before the start"
          value={value.checkInOpensMinutes}
        />
        <NumberRow
          help="Nobody can check in after this, patients or staff. 0 keeps check-in open until the session ends."
          label="Check-in closes"
          limits={SETTING_LIMITS.checkInClosesMinutes}
          onChange={(text) => set("checkInClosesMinutes", text)}
          unit="minutes before the end"
          value={value.checkInClosesMinutes}
        />
      </Section>

      <Section title="Reminders and no-shows">
        <SwitchRow
          description="Sent by the channels each patient has turned on (push, SMS, email)."
          label="Evening-before reminder"
          onValueChange={(next) => set("reminderEveningEnabled", next)}
          value={value.reminderEveningEnabled}
        />
        <NumberRow
          disabled={!value.reminderEveningEnabled}
          help="Reminders for tomorrow's visits go out from this hour, for three hours (12–21)."
          label="Evening reminder time"
          limits={SETTING_LIMITS.reminderEveningHour}
          onChange={(text) => set("reminderEveningHour", text)}
          unit={hourLabel(value.reminderEveningHour) || "hour (24-hour clock)"}
          value={value.reminderEveningHour}
        />
        <SwitchRow
          description="A reminder on the day of the visit, before the session starts."
          label="On-the-day reminder"
          onValueChange={(next) => set("reminderMorningEnabled", next)}
          value={value.reminderMorningEnabled}
        />
        <NumberRow
          disabled={!value.reminderMorningEnabled}
          help="Same-day reminders go out from this hour until the session starts (5–11)."
          label="On-the-day reminder time"
          limits={SETTING_LIMITS.reminderMorningHour}
          onChange={(text) => set("reminderMorningHour", text)}
          unit={hourLabel(value.reminderMorningHour) || "hour (24-hour clock)"}
          value={value.reminderMorningHour}
        />
        <SwitchRow
          description="Booked patients who never check in are recorded as no-shows after their session, and told they missed it."
          label="Automatic no-shows"
          onValueChange={(next) => set("autoNoShow", next)}
          value={value.autoNoShow}
        />
        <NumberRow
          disabled={!value.autoNoShow}
          help="Wait this long after a session ends before recording no-shows."
          label="No-shows recorded after"
          limits={SETTING_LIMITS.noShowAfterMinutes}
          onChange={(text) => set("noShowAfterMinutes", text)}
          unit="minutes after the end"
          value={value.noShowAfterMinutes}
        />
      </Section>

      {error ? <StatusBanner message={error} tone="error" /> : null}
      {message && !dirty ? <StatusBanner message={message} onDismiss={() => setMessage(null)} /> : null}
      {dirty ? (
        <View accessibilityLiveRegion="polite" className="flex-row flex-wrap items-center gap-3 rounded-control bg-paper p-3">
          <Text bold className="min-w-0 flex-1" variant="body-compact">
            Unsaved changes
          </Text>
          <Button
            disabled={update.isPending}
            label="Discard"
            onPress={() => {
              setDraft(null);
              setError(null);
            }}
            size="compact"
            variant="secondary"
          />
          <Button
            accessibilityLabel="Save booking and check-in settings"
            label="Save changes"
            loading={update.isPending}
            loadingLabel="Saving…"
            onPress={() => void save()}
            size="compact"
          />
        </View>
      ) : null}
    </Card>
  );
}
