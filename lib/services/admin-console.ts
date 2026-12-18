import { localIso } from "@/lib/services/scheduling/mappers";
import { supabase } from "@/lib/supabase";
import type { BeneficiaryRelationship, Role } from "@/types/scheduling";

// Admin console reads (migrations 20261218000000 / 20261218000100). Every
// RPC checks the caller is an active admin (staff_session_queue also allows
// the session's doctor) and raises 42501 otherwise.

export class AdminConsoleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AdminConsoleError";
  }
}

type Row = Record<string, unknown>;

const str = (row: Row, key: string): string | undefined =>
  typeof row[key] === "string" && row[key] !== "" ? (row[key] as string) : undefined;
const num = (row: Row, key: string): number | undefined =>
  row[key] === null || row[key] === undefined || Number.isNaN(Number(row[key])) ? undefined : Number(row[key]);
const count = (row: Row, key: string): number => num(row, key) ?? 0;

async function rpcRows(fn: string, args: Record<string, unknown>, fallback: string): Promise<Row[]> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    throw new AdminConsoleError(
      error.code === "42501" ? "Only administrators can see this." : error.message || fallback,
    );
  }
  return (data ?? []) as Row[];
}

// -------------------------------------------------------------------------
// Appointments
// -------------------------------------------------------------------------

export type AdminPeriod = "today" | "upcoming" | "past";
export type AdminAppointmentStatus = "booked" | "checked_in" | "seen" | "no_show" | "cancelled" | "waitlist";

export interface AdminAppointment {
  /** "waitlist" rows are people waiting for a place in a full session. */
  kind: "appointment" | "waitlist";
  id: string;
  status: AdminAppointmentStatus;
  sessionId?: string;
  /** "yyyy-MM-dd" (hospital date). */
  sessionDate: string;
  startsAt?: string;
  endsAt?: string;
  room?: string;
  sessionCancelled: boolean;
  doctorId: string;
  doctorName: string;
  specialty?: string;
  beneficiaryId: string;
  patientName: string;
  relationship?: BeneficiaryRelationship;
  yearOfBirth?: number;
  accountHolderId: string;
  /** Set for family members: who booked for them. */
  holderName?: string;
  checkedInAt?: string;
  calledAt?: string;
  queueNumber?: number;
  waitlistPosition?: number;
  createdAt: string;
}

export interface AppointmentCounts {
  total: number;
  booked: number;
  checkedIn: number;
  seen: number;
  noShow: number;
  cancelled: number;
  waitlist: number;
}

export function mapAdminAppointment(row: Row): AdminAppointment {
  const date = str(row, "session_date") ?? "";
  const start = str(row, "start_time");
  const end = str(row, "end_time");
  return {
    kind: row.kind === "waitlist" ? "waitlist" : "appointment",
    id: String(row.id),
    status: (str(row, "status") ?? "booked") as AdminAppointmentStatus,
    sessionId: str(row, "session_id"),
    sessionDate: date,
    startsAt: date && start ? localIso(date, start) : undefined,
    endsAt: date && end ? localIso(date, end) : undefined,
    room: str(row, "room"),
    sessionCancelled: row.session_status === "cancelled",
    doctorId: String(row.doctor_id ?? ""),
    doctorName: str(row, "doctor_name") ?? "Doctor",
    specialty: str(row, "specialty"),
    beneficiaryId: String(row.beneficiary_id ?? ""),
    patientName: str(row, "patient_name") ?? "Patient",
    relationship: str(row, "relationship") as BeneficiaryRelationship | undefined,
    yearOfBirth: num(row, "year_of_birth"),
    accountHolderId: String(row.account_holder_id ?? ""),
    holderName: str(row, "holder_name"),
    checkedInAt: str(row, "checked_in_at"),
    calledAt: str(row, "called_at"),
    queueNumber: num(row, "queue_number"),
    waitlistPosition: num(row, "waitlist_position"),
    createdAt: String(row.created_at ?? ""),
  };
}

// -------------------------------------------------------------------------
// Patients, roster, cancellations, series
// -------------------------------------------------------------------------

export interface PatientDirectoryRow {
  id: string;
  fullName: string;
  phone?: string;
  email?: string;
  isActive: boolean;
  createdAt?: string;
  dob?: string;
  visitCount: number;
  noShowCount: number;
  upcomingCount: number;
  lastVisitDate?: string;
}

export interface RosterStaffRow {
  id: string;
  fullName: string;
  email: string;
  role: Exclude<Role, "patient">;
  isActive: boolean;
  phone?: string;
  specialty?: string;
  department?: string;
  isAcceptingBookings: boolean;
  sessionsThisWeek: number;
  lastSignInAt?: string;
  emailConfirmed: boolean;
}

export interface SessionCancellation {
  sessionId: string;
  cancelReason?: string;
  cancelledBookings: number;
  /** Account holders who should hear about it. */
  patientsToNotify: number;
  patientsNotified: number;
  patientsPending: number;
  patientsNotReached: number;
}

/** Repeat rule of a session made as part of a weekly series. */
export interface SessionSeries {
  /** 0 = Sunday … 6 = Saturday. */
  weekdays: number[];
  weeks: number;
}

// -------------------------------------------------------------------------
// Reception queue
// -------------------------------------------------------------------------

export type QueueState = "with_doctor" | "waiting" | "not_arrived" | "seen" | "no_show";

export interface ReceptionQueueEntry {
  appointmentId: string;
  queueState: QueueState;
  queueNumber?: number;
  checkedInAt?: string;
  calledAt?: string;
  finishedAt?: string;
  /** Someone other than the account holder checked them in. */
  checkedInByStaff: boolean;
  beneficiaryId: string;
  patientName: string;
  dob?: string;
  yearOfBirth?: number;
  relationship: BeneficiaryRelationship;
  accountHolderId: string;
  holderName?: string;
  accessNeeds?: string;
}

export function mapQueueEntry(row: Row): ReceptionQueueEntry {
  return {
    appointmentId: String(row.appointment_id),
    queueState: (str(row, "queue_state") ?? "not_arrived") as QueueState,
    queueNumber: num(row, "queue_number"),
    checkedInAt: str(row, "checked_in_at"),
    calledAt: str(row, "called_at"),
    finishedAt: str(row, "finished_at"),
    checkedInByStaff: row.checked_in_by_staff === true,
    beneficiaryId: String(row.beneficiary_id ?? ""),
    patientName: str(row, "patient_name") ?? "Patient",
    dob: str(row, "dob"),
    yearOfBirth: num(row, "year_of_birth"),
    relationship: (str(row, "relationship") ?? "self") as BeneficiaryRelationship,
    accountHolderId: String(row.account_holder_id ?? ""),
    holderName: str(row, "holder_name"),
    accessNeeds: str(row, "access_needs"),
  };
}

// -------------------------------------------------------------------------
// Activity
// -------------------------------------------------------------------------

export const ACTIVITY_CATEGORIES = ["check_in", "booking", "session", "staff", "accounts", "settings", "automatic"] as const;
export type ActivityCategory = (typeof ACTIVITY_CATEGORIES)[number];

export interface ActivityEntry {
  id: string;
  createdAt: string;
  category: ActivityCategory;
  action: string;
  /** Null when the system did it (housekeeping, waitlist). */
  actorName?: string;
  actorRole?: Role;
  targetType: string;
  targetName?: string;
  patientName?: string;
  doctorName?: string;
  metadata: Record<string, unknown>;
}

export function mapActivity(row: Row): ActivityEntry {
  const category = str(row, "category");
  return {
    id: String(row.id),
    createdAt: String(row.created_at ?? ""),
    category: (ACTIVITY_CATEGORIES as readonly string[]).includes(category ?? "")
      ? (category as ActivityCategory)
      : "staff",
    action: str(row, "action") ?? "",
    actorName: str(row, "actor_name"),
    actorRole: str(row, "actor_role") as Role | undefined,
    targetType: str(row, "target_type") ?? "",
    targetName: str(row, "target_name"),
    patientName: str(row, "patient_name"),
    doctorName: str(row, "doctor_name"),
    metadata: (row.metadata && typeof row.metadata === "object" ? row.metadata : {}) as Record<string, unknown>,
  };
}

export interface Page<T> {
  rows: T[];
  hasMore: boolean;
}

export const adminConsoleService = {
  /** One page of bookings and waitlist entries for a period, optionally one status. */
  async listAppointments(input: {
    period: AdminPeriod;
    status?: AdminAppointmentStatus;
    search?: string;
    limit: number;
    offset: number;
  }): Promise<Page<AdminAppointment>> {
    // One extra row tells us whether there is another page (max 200 per call).
    const rows = await rpcRows(
      "admin_appointments",
      {
        p_period: input.period,
        p_status: input.status ?? null,
        p_search: input.search?.trim() || null,
        p_limit: input.limit + 1,
        p_offset: input.offset,
      },
      "Could not load appointments.",
    );
    return { rows: rows.slice(0, input.limit).map(mapAdminAppointment), hasMore: rows.length > input.limit };
  },

  async appointmentCounts(period: AdminPeriod, search?: string): Promise<AppointmentCounts> {
    const rows = await rpcRows(
      "admin_appointment_counts",
      { p_period: period, p_search: search?.trim() || null },
      "Could not count appointments.",
    );
    const row = rows[0] ?? {};
    return {
      total: count(row, "total"),
      booked: count(row, "booked"),
      checkedIn: count(row, "checked_in"),
      seen: count(row, "seen"),
      noShow: count(row, "no_show"),
      cancelled: count(row, "cancelled"),
      waitlist: count(row, "waitlist"),
    };
  },

  async patientDirectory(input: { search?: string; limit: number; offset: number }): Promise<Page<PatientDirectoryRow> & { total: number }> {
    const rows = await rpcRows(
      "admin_patient_directory",
      { p_search: input.search?.trim() || null, p_limit: input.limit, p_offset: input.offset },
      "Could not load patients.",
    );
    const total = rows[0] ? count(rows[0], "total_count") : 0;
    return {
      rows: rows.map((row) => ({
        id: String(row.id),
        fullName: str(row, "full_name") ?? "Patient",
        phone: str(row, "phone"),
        email: str(row, "email"),
        isActive: row.is_active !== false,
        createdAt: str(row, "created_at"),
        dob: str(row, "dob"),
        visitCount: count(row, "visit_count"),
        noShowCount: count(row, "no_show_count"),
        upcomingCount: count(row, "upcoming_count"),
        lastVisitDate: str(row, "last_visit_date"),
      })),
      total,
      hasMore: input.offset + rows.length < total,
    };
  },

  async rosterStaff(): Promise<RosterStaffRow[]> {
    const rows = await rpcRows("admin_roster_staff", {}, "Could not load the roster.");
    return rows.map((row) => ({
      id: String(row.id),
      fullName: str(row, "full_name") ?? "Staff member",
      email: str(row, "email") ?? "",
      role: row.role === "admin" ? "admin" : "doctor",
      isActive: row.is_active !== false,
      phone: str(row, "phone"),
      specialty: str(row, "specialty"),
      department: str(row, "department"),
      isAcceptingBookings: row.is_accepting_bookings === true && row.doctor_is_active !== false,
      sessionsThisWeek: count(row, "sessions_this_week"),
      lastSignInAt: str(row, "last_sign_in_at"),
      emailConfirmed: row.email_confirmed !== false,
    }));
  },

  /** Cancelled sessions on a day and who was told. */
  async sessionCancellations(dateYmd: string): Promise<Map<string, SessionCancellation>> {
    const rows = await rpcRows("admin_session_cancellations", { p_date: dateYmd }, "Could not load cancellations.");
    return new Map(
      rows.map((row) => [
        String(row.session_id),
        {
          sessionId: String(row.session_id),
          cancelReason: str(row, "cancel_reason"),
          cancelledBookings: count(row, "cancelled_bookings"),
          patientsToNotify: count(row, "patients_to_notify"),
          patientsNotified: count(row, "patients_notified"),
          patientsPending: count(row, "patients_pending"),
          patientsNotReached: count(row, "patients_not_reached"),
        },
      ]),
    );
  },

  /** Repeat rules for a day's sessions that belong to a weekly series. */
  async sessionSeries(dateYmd: string): Promise<Map<string, SessionSeries>> {
    const { data, error } = await supabase
      .from("clinic_session_availability")
      .select("session_id, series_weekdays, series_weeks")
      .eq("session_date", dateYmd)
      .not("series_id", "is", null);
    if (error) {
      throw new AdminConsoleError(error.message || "Could not load session details.");
    }
    return new Map(
      ((data ?? []) as Row[]).map((row) => [
        String(row.session_id),
        {
          weekdays: Array.isArray(row.series_weekdays) ? (row.series_weekdays as unknown[]).map(Number) : [],
          weeks: count(row, "series_weeks"),
        },
      ]),
    );
  },

  /** Reception: one session's live bookings in queue order, with year of birth and access needs. */
  async sessionQueue(sessionId: string): Promise<ReceptionQueueEntry[]> {
    const rows = await rpcRows("staff_session_queue", { p_session_id: sessionId }, "Could not load the queue.");
    return rows.map(mapQueueEntry);
  },

  async activity(input: { category?: ActivityCategory; limit: number; offset: number }): Promise<Page<ActivityEntry>> {
    const rows = await rpcRows(
      "admin_activity",
      { p_category: input.category ?? null, p_limit: input.limit + 1, p_offset: input.offset },
      "Could not load the activity log.",
    );
    return { rows: rows.slice(0, input.limit).map(mapActivity), hasMore: rows.length > input.limit };
  },
};
