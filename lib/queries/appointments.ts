import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import type { DoctorAgendaVisit } from "@/lib/doctor-agenda-helpers";
import { invalidateScheduling, queryKeys } from "@/lib/query/keys";
import { QUEUE_REFRESH_MS } from "@/lib/queries/visit-flow";
import {
  schedulingService,
  type BookSessionInput,
} from "@/lib/services/scheduling";
import type { Appointment } from "@/types/scheduling";

/** A patient's (account holder's) appointments. */
export function usePatientAppointments(userId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.appointments.patient(userId ?? ""),
    queryFn: () => schedulingService.listAppointments(userId!),
    enabled: Boolean(userId),
  });
}

/** A doctor's visits in an inclusive date range, with patient context. */
export function useDoctorAgenda(
  doctorId: string | undefined,
  fromYmd: string,
  toYmd: string,
  options: { live?: boolean } = {},
) {
  return useQuery({
    queryKey: queryKeys.appointments.doctorRange(doctorId ?? "", fromYmd, toYmd),
    enabled: Boolean(doctorId),
    // Arrivals come in from patients' phones: poll while today is on screen.
    refetchInterval: options.live ? QUEUE_REFRESH_MS : false,
    queryFn: async (): Promise<DoctorAgendaVisit[]> => {
      const appointments = await schedulingService.listDoctorAppointments(
        doctorId!,
        { fromYmd, toYmd },
      );
      const contextById =
        await schedulingService.enrichDoctorAgendaVisits(appointments);
      return appointments.flatMap((appointment) => {
        const context = contextById.get(appointment.id);
        if (!appointment.startsAt || !appointment.endsAt || !context) {
          return [];
        }
        return [
          {
            ...appointment,
            startsAt: appointment.startsAt,
            endsAt: appointment.endsAt,
            beneficiaryName: context.beneficiaryName,
            accountHolderName: context.accountHolderName,
            relationship: context.relationship,
            proxyTag: context.proxyTag,
          },
        ];
      });
    },
  });
}

/** Doctor: one booked patient's details, loaded when the card is expanded. */
export function usePatientSummary(appointment: Appointment, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.appointments.patientSummary(appointment.id),
    queryFn: () => schedulingService.getPatientSummary(appointment),
    enabled,
    staleTime: 5 * 60_000,
  });
}

// --------------------------------------------------------------- mutations
// Every booking change moves session places and doctors' next open session
// too, so they invalidate the whole scheduling cache — on success *and*
// failure, since a "session full" error also means what's on screen is stale.

export function useBookSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: BookSessionInput) => schedulingService.bookSession(input),
    onSettled: () => invalidateScheduling(queryClient),
  });
}

export function useMoveBooking() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { appointmentId: string; newSessionId: string }) =>
      schedulingService.moveBooking(input.appointmentId, input.newSessionId),
    onSettled: () => invalidateScheduling(queryClient),
  });
}

export function useCancelAppointment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (appointmentId: string) =>
      schedulingService.cancelAppointment(appointmentId),
    onSettled: () => invalidateScheduling(queryClient),
  });
}
