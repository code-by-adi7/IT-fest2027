~# TECHFIESTA 26-27 — Leonida 3D Tech Fest Website

Presented by **Shree Devi College of Information Science**.  
A GTA 6 / Leonida-themed 3D scrolling web experience built with **Vite + TypeScript + Three.js + Web Audio API**.

---

## Running Locally

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
```

---

## Backend Integration Guide (Supabase)

The registration form in `src/main.ts` currently validates inputs on the client and stores demo registrations in `localStorage`.  
Follow the instructions below to connect the **Supabase** backend.

### 1. Supabase Table Schema (`registrations`)

Run the following SQL in the **Supabase SQL Editor**:

```sql
create table public.registrations (
  id uuid primary key default gen_random_uuid(),
  registration_code text not null unique,
  event_id text not null check (event_id in ('web-designing', 'leonida-launchpad', 'ctf')),
  team_name text not null,
  college_name text not null,
  participant_1 text not null,
  participant_2 text,
  email text not null,
  phone text not null,
  agreed_rules boolean not null default false,
  created_at timestamptz not null default now()
);

-- Prevent duplicate registrations per event by email or phone
create unique index unique_event_email on public.registrations (event_id, lower(email));
create unique index unique_event_phone on public.registrations (event_id, phone);
```

### 2. Row Level Security (RLS) Policies

Enable RLS on `public.registrations` and allow public inserts (so students can register without logging in) while keeping reads restricted to authenticated coordinators/admins:

```sql
alter table public.registrations enable row level security;

-- Allow anyone to submit a registration
create policy "Allow public registration insert"
on public.registrations
for insert
to anon
with check (agreed_rules = true);

-- Only authenticated admins/coordinators can view registrations
create policy "Allow authenticated read"
on public.registrations
for select
to authenticated
using (true);
```

### 3. Validation Rules to Enforce

- `event_id`: Must be one of `web-designing`, `leonida-launchpad`, or `ctf`.
- `participant_2`: **Required** when `event_id = 'leonida-launchpad'` (team size is strictly 2 participants).
- `email`: Valid email format (normalized to lowercase).
- `phone`: 10-digit mobile number.
- `agreed_rules`: Must be `true`.
- `registration_code`: Generate a unique code such as `TF26-XXXX` (either on the client or via a Postgres trigger / Edge Function).

### 4. Environment Variables

Create a `.env` file in the project root:

```env
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-public-key
```

### 5. Connecting `src/main.ts`

1. Install the Supabase client:
   ```bash
   npm install @supabase/supabase-js
   ```
2. Replace the `localStorage` block inside `regForm.addEventListener('submit', ...)` in `src/main.ts` with a Supabase `insert`:
   - On success: display `MISSION PASSED – Your team is registered. See you in Leonida. Your Registration ID: [ID]`
   - On Postgres unique violation (`error.code === '23505'`): display `This email or phone number is already registered for this event.`
   - On any other error: display `MISSION FAILED – Something went wrong. Please check your details and try again.`
