# AccessOne AI — Supabase & API Setup

What to configure outside the code, and where to get each value.

---

## 1. Environment variables (`.env` in the project root)

| Variable | Used by | Where to get it |
|---|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` | App | Supabase Dashboard → your project → **Project Settings → API** (or **Connect**) → *Project URL* |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | App | Same page → *anon / publishable* key. **Never** put the `service_role` / secret key in the app. |
| `EXPO_PUBLIC_API_URL` | App | `http://<your-PC-LAN-IP>:8000/api/v1`. Find the IP with `ipconfig` → *IPv4 Address*. In development the app now auto-uses the PC that runs Metro, so this only matters for a deployed backend (set `EXPO_PUBLIC_API_URL_FORCE=1` to force it). |
| `GEMINI_API_KEY` | Backend only | https://aistudio.google.com/apikey → *Create API key*. Powers OCR and "Describe Surroundings". **No `EXPO_PUBLIC_` prefix**, so the key never ships inside the app. Without it, the backend falls back to YOLO + Windows OCR. |

Restart `npx expo start` after editing `.env`, because Expo inlines `EXPO_PUBLIC_*` values when it bundles the app.

---

## 2. Supabase database

All 11 tables from `supabase/migrations/` were verified as present in your project on 2026-11-27 (`profiles`, `user_preferences`, `emergency_contacts`, `sos_events`, `bridge_sessions`, `bridge_messages`, `vision_scans`, `hearing_sessions`, `hearing_transcripts`, `activity_logs`, `device_status`). **No schema changes are required.**

For a new Supabase project, run both files in order in **SQL Editor → New query**:
1. `supabase/migrations/20261114000000_accessone_foundation.sql`
2. `supabase/migrations/20261114000001_fix_auth_trigger.sql`

### 2·new. Disability onboarding migration (required since 2026-11-27)
The app no longer has a guest mode. After sign-in every user completes onboarding (disabilities,
guardian, optional NGO with office GPS location, terms + on-screen signature). Run
`supabase/migrations/20261127000000_disability_onboarding.sql` once in **SQL Editor**. It adds:
- `profiles.disabilities`, `disability_notes`, `phone`, `date_of_birth`, `onboarding_completed`
- tables `guardians`, `ngo_affiliations` (with `verification_status`), `consent_records` (append-only)
- RLS policies and the `complete_onboarding(payload)` function used by the app

To mark an NGO as verified after checking it (only an admin can do this):
```sql
update public.ngo_affiliations set verification_status = 'verified' where ngo_name = 'Enable India';
```
(Run it in the SQL Editor; only admins can change verification status, the app cannot.)

### 2a. Auth: email confirmation (recommended for testing)
Email confirmation is **ON** in your project. After signing up in the app, the user must click the link in the email before they can sign in. For faster testing:

**Authentication → Sign In / Providers → Email → turn OFF "Confirm email"** → Save.

(Turn it back on before a real release.)

### 2b. Add emergency contacts (the app has no "add contact" screen yet)
Sign up in the app first. Then run this in **SQL Editor**, replacing the email and contact details:

```sql
insert into public.emergency_contacts (user_id, name, phone, relationship, is_primary)
select id, 'Mark Jenkins', '+91 98765 43210', 'Spouse', true
from auth.users where email = 'you@example.com';

insert into public.emergency_contacts (user_id, name, phone, relationship, is_primary)
select id, 'Dr. Evans', '+91 91234 56789', 'Primary Physician', false
from auth.users where email = 'you@example.com';
```

Only **one** contact per user can have `is_primary = true` (enforced by a unique index).
The Safety screen and Home dashboard now load these contacts when you are signed in.

### 2c. Optional: check that data is being written
```sql
select * from public.sos_events      order by created_at desc limit 5;
select * from public.vision_scans    order by created_at desc limit 5;
select * from public.activity_logs   order by created_at desc limit 10;
select * from public.hearing_sessions order by started_at desc limit 5;
```

---

## 3. Backend (FastAPI) prerequisites

- Start it with `npm run server` (uses `.venv`, listens on port 8000).
- **Windows Firewall:** the phone must reach port 8000 on your PC. If Vision/Hearing say "service unreachable", run this once in an **Administrator** PowerShell:
  ```powershell
  New-NetFirewallRule -DisplayName "AccessOne API 8000" -Direction Inbound -Protocol TCP -LocalPort 8000 -Action Allow -Profile Private,Domain
  ```
- The phone and PC must be on the **same Wi-Fi network**.

---

## 4. Optional APIs (not wired up yet)

| Feature | Current behaviour | API to add | Where to get it |
|---|---|---|---|
| Real SOS SMS/calls to contacts | The SOS event is saved to `sos_events` with GPS, but no SMS is sent. | Twilio Programmable SMS, called from a **Supabase Edge Function** triggered on `sos_events` insert | https://console.twilio.com → Account SID, Auth Token, phone number. Store them as Edge Function secrets (`supabase secrets set TWILIO_...`), **never** in the app. |
| Sign-to-Voice accuracy | Heuristic geometric classifier. The installed MediaPipe 1.2.x removed the legacy `solutions` API, so the backend uses OpenCV skin detection. | MediaPipe *Tasks* Hand Landmarker model | https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker → download `hand_landmarker.task` |
| On-device OCR (offline) | Not available in Expo Go (native module). The app falls back to backend OCR automatically. | None. Needs a development build: `npx expo run:android` or `eas build --profile development` | — |
