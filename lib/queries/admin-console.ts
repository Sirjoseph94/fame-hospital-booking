import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";

import { QUEUE_REFRESH_MS } from "@/lib/queries/visit-flow";
import { queryKeys } from "@/lib/query/keys";
import {
  adminConsoleService,
  type ActivityCategory,
  type AdminAppointmentStatus,
  type AdminPeriod,
} from "@/lib/services/admin-console";

const APPOINTMENTS_PAGE_SIZE = 50;
const PATIENTS_PAGE_SIZE = 50;
const ACTIVITY_PAGE_SIZE = 50;

// Keys sit under the existing prefixes (appointments, patients, doctors,
// sessions, audit log), so booking, account and settings changes refresh them.

/** Admin Appointments: one period and status, searched server-side, paged. */
export function useAdminAppointmentList(period: AdminPeriod, status: AdminAppointmentStatus | null, search: string) {
  const term = search.trim().toLowerCase();
  return useInfiniteQuery({
    queryKey: [...queryKeys.appointments.all, "admin-console", period, status ?? "all", term],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const page = await adminConsoleService.listAppointments({
        period,
        status: status ?? undefined,
        search: term,
        limit: APPOINTMENTS_PAGE_SIZE,
        offset: pageParam,
      });
      return { rows: page.rows, nextOffset: page.hasMore ? pageParam + page.rows.length : undefined };
    },
    getNextPageParam: (lastPage) => lastPage.nextOffset,
    placeholderData: keepPreviousData,
  });
}

/** Status pill counts for the same period and search. */
export function useAdminAppointmentCounts(period: AdminPeriod, search: string) {
  const term = search.trim().toLowerCase();
  return useQuery({
    queryKey: [...queryKeys.appointments.all, "admin-counts", period, term],
    queryFn: () => adminConsoleService.appointmentCounts(period, term),
    placeholderData: keepPreviousData,
  });
}

/** Admin Patients: directory with visit and no-show counts, paged. */
export function usePatientDirectory(search: string) {
  const term = search.trim().toLowerCase();
  return useInfiniteQuery({
    queryKey: [...queryKeys.patients.all, "directory", term],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const page = await adminConsoleService.patientDirectory({ search: term, limit: PATIENTS_PAGE_SIZE, offset: pageParam });
      return { ...page, nextOffset: page.hasMore ? pageParam + page.rows.length : undefined };
    },
    getNextPageParam: (lastPage) => lastPage.nextOffset,
    placeholderData: keepPreviousData,
  });
}

/** Admin Roster: every doctor and admin with sign-in email and sessions this week. */
export function useRosterStaff() {
  return useQuery({
    queryKey: [...queryKeys.doctors.all, "roster-staff"],
    queryFn: () => adminConsoleService.rosterStaff(),
  });
}

/** Today: who was told about each cancelled session on a day. */
export function useSessionCancellations(dateYmd: string) {
  return useQuery({
    queryKey: [...queryKeys.sessions.day(dateYmd), "cancellations"],
    queryFn: () => adminConsoleService.sessionCancellations(dateYmd),
  });
}

/** Today: repeat rules of a day's sessions. */
export function useSessionSeries(dateYmd: string) {
  return useQuery({
    queryKey: [...queryKeys.sessions.day(dateYmd), "series"],
    queryFn: () => adminConsoleService.sessionSeries(dateYmd),
    staleTime: 5 * 60_000,
  });
}

/** Reception: a session's queue. Polls while `live`. */
export function useReceptionQueue(sessionId: string | undefined, options: { live?: boolean } = {}) {
  return useQuery({
    queryKey: [...queryKeys.appointments.all, "reception", sessionId ?? ""],
    queryFn: () => adminConsoleService.sessionQueue(sessionId!),
    enabled: Boolean(sessionId),
    refetchInterval: options.live ? QUEUE_REFRESH_MS : false,
  });
}

/** Admin Activity: newest first, optionally one category, paged. */
export function useActivity(category: ActivityCategory | null) {
  return useInfiniteQuery({
    queryKey: [...queryKeys.auditLog, "activity", category ?? "all"],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const page = await adminConsoleService.activity({
        category: category ?? undefined,
        limit: ACTIVITY_PAGE_SIZE,
        offset: pageParam,
      });
      return { rows: page.rows, nextOffset: page.hasMore ? pageParam + page.rows.length : undefined };
    },
    getNextPageParam: (lastPage) => lastPage.nextOffset,
  });
}
