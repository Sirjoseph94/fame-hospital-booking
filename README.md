# FAME Hospital Booking

Cross-platform hospital scheduling for **iOS, Android, and web**. The app is an **Expo SDK 58** (React Native 0.88) project with **Expo Router**, strict TypeScript, NativeWind v4, **Supabase Auth**, and **live Supabase-backed scheduling** (`lib/services/scheduling/` talks to Postgres via the anon client—not mock data).

Requires Node 22.13+, 24.3+ or 26+ (odd-numbered Node releases are not supported by SDK 58).

## What’s implemented

- Supabase sign-in and patient registration
- Persisted session (SecureStore on native, `localStorage` on web)
- Role-guarded route groups: Patient, Doctor, Admin
- Clinic sessions, first come, first served: doctors (or admins) create sessions with a patient limit, one-off or weekly; patients book a place instantly, for themselves or a family member, and can change session or cancel
- On the day: patients check in by scanning the reception QR poster in the app (or typing its code); arrival order sets the queue. Patients see their place in line live and get "you're next" / "it's your turn" notifications
- Doctors: agenda as a live queue per session (call next, mark seen, no-show, back to queue, book a follow-up), patient summary with previous visits and no-shows; sessions with room and patient limit; cancel with a reason patients see
- Patients: doctor search by name/specialty/department and "first available", visit detail with check-in, queue status and add-to-calendar, waitlists for full sessions (booked automatically when a place frees up), reminders the evening before and on the day, family members (with access needs for reception), recent updates, account deletion
- Admins: an admin console with a dark sidebar on tablet and desktop (a top bar with a **Menu** drawer on phones). Sections: **Today** (the admin home: the day's totals and a card per session with its status, repeat rule, how full it is, live waiting / with doctor / seen / no-show counts, who was notified of cancellations, and **New session**, one-off or weekly), **Reception** (one tab per running session, the arrival queue with year of birth and access needs, **Mark arrived**; the nav badge shows how many are waiting), Appointments (Today / Upcoming / Past, status counts, search, waitlist entries, change session or cancel), Patients (directory with visit and no-show counts, side panel with family members, previous visits and access), Roster (doctors and admins, sessions this week, pending invite codes), **Users** (every account with role and status, filter counts, invite staff by email or code, change role, deactivate / reactivate, resend or revoke invites), Reports (attendance, no-show rate, waiting times, places filled, by doctor and by day), Activity (check-ins, bookings, sessions, staff, accounts, settings and automatic events, failed messages), and Settings (hospital contact details, booking window, check-in opening and closing, evening-before and on-the-day reminders, automatic no-shows, waitlist, time zone, printable check-in poster)
- Public About page with the admin-managed hospital details; Privacy Policy, Terms and account deletion pages use them too
- Offline banner; tapping a notification opens the related visit
- Scheduling schema: `clinic_sessions`, capacity-checked booking RPCs, check-in/queue RPCs, `session_waitlist`, `hospital_info`, beneficiaries; reminders and automatic no-shows run from pg_cron (`run_visit_housekeeping`, see RUNBOOK §6b)

Pilot deployment steps, migration order, and smoke tests live in **[docs/RUNBOOK.md](docs/RUNBOOK.md)**. The original rollout plan, [DEPLOYMENT_PLAN.md](DEPLOYMENT_PLAN.md), is kept for history (it predates clinic sessions).

## Prerequisites

- Node.js 22.13+, 24.3+, or 26+ and npm (odd-numbered Node releases are not supported by SDK 58)
- A Supabase project (URL + anon key)
- Database access for migrations (see RUNBOOK §2)

## Environment

Copy `.env.example` to `.env` and set:

```text
EXPO_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your-anon-public-key
EXPO_PUBLIC_SCHEDULING_LATENCY_MS=0
```

Restart the dev server after changing env vars. Never commit `.env`.

## Database setup

There is no `supabase/schema.sql`. Schema lives in `supabase/migrations/` and runs in filename order. Recommended:

```bash
cp .env.migrate.example .env.migrate   # then set SUPABASE_DB_URL
npm run db:status                      # what's applied and what's pending
npm run db:push                        # apply pending migrations
```

`npm run db:plan` previews a push without applying it. If you can't run the script, paste each pending migration into the Supabase SQL Editor in filename order. See [docs/RUNBOOK.md](docs/RUNBOOK.md) §2, including §2a if the database was created by pasting SQL.

Test the chain locally with `bash supabase/tests/run.sh` (needs Docker).

Optional commented seed templates: `supabase/seed_pilot.sql`.

Transactional notifications (opt-in email, SMS, native push) require the Edge Function and webhook described in [docs/RUNBOOK.md](docs/RUNBOOK.md) §12.

**Roles:** Sign-up creates a **patient** profile. Promote the first **admin** in Supabase (RUNBOOK §3). After that, admins onboard users in the app from **Admin → Users → Invite staff** (email invites or invite codes); the same dialog is on **Admin → Roster**. Admins land on **Today** after signing in. SQL promotion is break-glass only.

## Run locally

```bash
npm install
npm run web
```

Native:

```bash
npm run ios
npm run android
```

## Quality checks

```bash
npm run typecheck
npm run lint
npm test
```

## Web production export

```bash
npm run export:web
```

See [docs/RUNBOOK.md](docs/RUNBOOK.md) §10–11 for hosting, Supabase Auth URLs, and launch smoke tests.

## Project layout (high level)

| Path | Purpose |
|------|---------|
| `app/(auth)/` | Sign-in, sign-up |
| `app/(patient)/` | Home, book flow, visits, profile |
| `app/(doctor)/` | Agenda (sessions and their bookings), schedule (create/cancel sessions), profile |
| `app/(admin)/` | Admin console: Today (`/dashboard`, home; `/capacity` redirects here), Reception, Appointments, Patients, Roster, Users, Reports, Activity, Settings, plus session, patient, doctor schedule and user detail screens |
| `app/dev/ui.tsx` | Dev-only design system gallery (`/dev/ui`), including an Admin section |
| `components/ui/` | Shared components (Text, Button, Sheet, Table, SegmentedControl, SwitchRow, SidePanel, …) |
| `components/admin/` | Admin-only components (sidebar / drawer shell, page header, status chips, filter pills, status banner, invite staff dialog, user details) |
| `lib/theme-colors.js`, `lib/theme-fonts.js`, `tailwind.config.js` | Design tokens for NativeWind. `admin-*` colours and type sizes are used only by admin screens |
| `lib/services/` | Supabase services (`auth`, `scheduling`, …) |
| `lib/supabase.ts` | Supabase client |
| `supabase/` | Schema, migrations, optional seed |

Original product build sequence (historical, pre-sessions): `PLAN.md`.

## Deployment

CI (GitHub Actions) checks every PR. EAS Workflows (`.eas/workflows/`) handle PR previews, production Android OTA updates or builds, the website on Expo Hosting, and manual Play submission. **iOS builds are paused**; the iOS config in `app.json` is unused by those workflows. Builds read EAS environment variables, not `.env`. Setup and one-time steps: [docs/RUNBOOK.md](docs/RUNBOOK.md) §13.
