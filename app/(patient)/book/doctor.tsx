import { useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { router } from "expo-router";
import { Search, X, Zap } from "lucide-react-native";

import { BookingStep } from "@/components/patient/booking-flow-shell";
import { returnToSummary, useChangeMode } from "@/components/patient/booking-step-header";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { EmptyState } from "@/components/ui/empty-state";
import { focusRing } from "@/components/ui/focus-ring";
import { FormTextInput } from "@/components/ui/form-text-input";
import { RefreshErrorNotice } from "@/components/ui/refresh-error-notice";
import { SchedulingStatePanel } from "@/components/ui/scheduling-state-panel";
import { SelectCard } from "@/components/ui/select-card";
import { SessionListSkeleton } from "@/components/ui/skeleton";
import { Text } from "@/components/ui/text";
import { doctorFilterOptions, firstAvailableDoctor, searchDoctors } from "@/lib/doctor-search";
import { firstName, useBookingPatient } from "@/lib/hooks/use-booking-patient";
import { useDoctors } from "@/lib/queries/doctors";
import { useHospitalSettings } from "@/lib/queries/hospital-settings";
import { SchedulingError } from "@/lib/services/scheduling";
import { formatSessionWhen, placesLeftLabel } from "@/lib/session-groups";
import { useBookingStore } from "@/lib/stores/booking";
import { colors } from "@/lib/theme-colors";

const FIRST_AVAILABLE = "first-available";

function doctorsErrorMessage(cause: unknown): string {
  return cause instanceof SchedulingError ? cause.message : "We couldn't load the list of doctors.";
}

/** Booking step 2: find care by name, specialty or department, or take the first open place. */
export default function BookDoctorScreen() {
  const changing = useChangeMode();
  const patient = useBookingPatient();
  const draftDoctorId = useBookingStore((state) => state.doctorId);
  const setDoctor = useBookingStore((state) => state.setDoctor);
  const setSession = useBookingStore((state) => state.setSession);
  const skipIntake = useBookingStore((state) => state.skipIntake);
  const doctorsQuery = useDoctors();
  const waitlistEnabled = useHospitalSettings().data?.waitlistEnabled ?? false;
  const doctorRows = doctorsQuery.data;
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const selectedId = picked ?? draftDoctorId;

  const accepting = useMemo(() => (doctorRows ?? []).filter((doctor) => doctor.isAcceptingBookings), [doctorRows]);
  const options = useMemo(() => doctorFilterOptions(accepting), [accepting]);
  const doctors = useMemo(() => searchDoctors(accepting, query, filter), [accepting, filter, query]);
  const firstAvailable = useMemo(() => firstAvailableDoctor(accepting), [accepting]);
  const searching = query.trim().length > 0 || filter !== null;

  const initialLoading = doctorRows === undefined && doctorsQuery.isPending;
  const blockingError = doctorsQuery.isError && doctorRows === undefined ? doctorsQuery.error : null;

  const title = patient.isSelf || !patient.name ? "Who would you like to see?" : `Who should ${firstName(patient.name)} see?`;

  const continueBooking = () => {
    if (selectedId === FIRST_AVAILABLE) {
      if (!firstAvailable?.nextSession) return;
      setDoctor(firstAvailable.id, firstAvailable.name);
      // Straight to the earliest open place; it's re-checked when booking.
      setSession({
        id: firstAvailable.nextSession.sessionId,
        startsAt: firstAvailable.nextSession.startsAt,
        endsAt: firstAvailable.nextSession.endsAt,
      });
      if (changing) {
        returnToSummary();
      } else {
        router.push(skipIntake ? "/book/confirmation" : "/book/intake");
      }
      return;
    }
    const doctor = accepting.find((row) => row.id === selectedId);
    if (!doctor) return;
    if (changing && doctor.id === draftDoctorId) {
      returnToSummary();
      return;
    }
    setDoctor(doctor.id, doctor.name);
    router.push(changing ? { pathname: "/book/session", params: { change: "1" } } : "/book/session");
  };

  return (
    <BookingStep
      footer={
        <Button
          disabled={!selectedId || (selectedId !== FIRST_AVAILABLE && !accepting.some((row) => row.id === selectedId))}
          disabledHint="Choose a doctor"
          label="Continue"
          onPress={continueBooking}
        />
      }
      subtitle="Search by name, specialty or department."
      title={title}
    >
      <View className="justify-center">
        <FormTextInput
          accessibilityLabel="Search doctors by name, specialty or department"
          autoCapitalize="none"
          autoCorrect={false}
          className="pl-12 pr-14"
          onChangeText={setQuery}
          placeholder="For example: cardiology, Dr Lind"
          returnKeyType="search"
          value={query}
        />
        <View className="absolute left-4" pointerEvents="none">
          <Search color={colors["ink-muted"]} size={20} />
        </View>
        {query ? (
          <Pressable
            accessibilityLabel="Clear search"
            accessibilityRole="button"
            className={`absolute right-1 h-icon w-icon items-center justify-center rounded-full active:bg-primary-tint ${focusRing}`}
            onPress={() => setQuery("")}
          >
            <X color={colors.ink} size={20} />
          </Pressable>
        ) : null}
      </View>

      {initialLoading ? (
        <SessionListSkeleton count={4} />
      ) : blockingError ? (
        <SchedulingStatePanel message={doctorsErrorMessage(blockingError)} onRetry={() => void doctorsQuery.refetch()} />
      ) : (
        <>
          <RefreshErrorNotice message={doctorsQuery.isError ? doctorsErrorMessage(doctorsQuery.error) : null} />

          {firstAvailable?.nextSession && !searching ? (
            <SelectCard
              accessibilityHint="Books the earliest open place with any doctor"
              accessibilityLabel={`First available: ${firstAvailable.name}, ${formatSessionWhen(firstAvailable.nextSession)}, ${placesLeftLabel(firstAvailable.nextSession.placesLeft)}`}
              description={`${firstAvailable.name} · ${formatSessionWhen(firstAvailable.nextSession)}`}
              leading={
                <View
                  aria-hidden
                  className="h-12 w-12 items-center justify-center rounded-full bg-primary"
                  importantForAccessibility="no"
                >
                  <Zap color={colors.surface} size={22} />
                </View>
              }
              meta={
                <Text bold tone="primary" variant="caption">
                  {placesLeftLabel(firstAvailable.nextSession.placesLeft)}
                </Text>
              }
              onPress={() => setPicked(FIRST_AVAILABLE)}
              selected={selectedId === FIRST_AVAILABLE}
              title="First available"
            />
          ) : null}

          {options.length > 1 ? (
            <View className="gap-2">
              <Text tone="muted" variant="overline">
                Departments
              </Text>
              <ScrollView
                horizontal
                accessibilityLabel="Filter by specialty or department"
                accessibilityRole="radiogroup"
                contentContainerClassName="gap-2"
                keyboardShouldPersistTaps="handled"
                showsHorizontalScrollIndicator={false}
              >
                {[null, ...options].map((option) => (
                  <Chip
                    key={option ?? "all"}
                    label={option ?? "All"}
                    onPress={() => setFilter(option)}
                    selected={filter === option}
                  />
                ))}
              </ScrollView>
            </View>
          ) : null}

          <View className="gap-2">
            <Text accessibilityLiveRegion="polite" tone="muted" variant="overline">
              {searching ? `${doctors.length} ${doctors.length === 1 ? "doctor" : "doctors"} found` : "Doctors"}
            </Text>
            {doctors.length === 0 ? (
              <EmptyState
                message={
                  searching
                    ? "No doctors match. Try another name, or clear the filter."
                    : "No doctors are taking bookings right now. Please check back later."
                }
              />
            ) : (
              <View accessibilityLabel="Doctors" accessibilityRole="radiogroup" className="gap-3">
                {doctors.map((doctor) => (
                  <SelectCard
                    key={doctor.id}
                    description={[
                      doctor.specialty,
                      doctor.department,
                      doctor.yearsExperience
                        ? `${doctor.yearsExperience} ${doctor.yearsExperience === 1 ? "year" : "years"}' experience`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    meta={
                      <View className="gap-1 pt-1">
                        {doctor.bio ? (
                          <Text numberOfLines={3} variant="caption">
                            {doctor.bio}
                          </Text>
                        ) : null}
                        {doctor.nextSession ? (
                          <Text tone="primary" variant="caption">
                            Next: {formatSessionWhen(doctor.nextSession)} · {placesLeftLabel(doctor.nextSession.placesLeft)}
                          </Text>
                        ) : (
                          <Text tone="muted" variant="caption">
                            {waitlistEnabled ? "No places open now. Full sessions have a waitlist." : "No places open now."}
                          </Text>
                        )}
                      </View>
                    }
                    onPress={() => setPicked(doctor.id)}
                    selected={selectedId === doctor.id}
                    title={doctor.name}
                  />
                ))}
              </View>
            )}
          </View>
        </>
      )}
    </BookingStep>
  );
}
