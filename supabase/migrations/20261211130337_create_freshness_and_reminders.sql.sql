/*
# Freshness After Opening + Customizable Smart Reminders

1. Modified Tables
- `products` — add post-opening tracking and per-product reminder settings:
  - `opened_at` (date, nullable) — when the user marked the product opened.
  - `open_shelf_life_days` (integer, nullable) — recommended duration after opening
    (manufacturer label or user entered).
  - `open_shelf_life_source` (text, nullable) — 'manufacturer' | 'user'.
  - `storage_instructions` (text, nullable) — free-text storage guidance.
  - `reminder_days` (integer, nullable) — per-product reminder window (days before
    the effective deadline). Null = use category default, else account default.
  - `reminders_enabled` (boolean, default true) — per-product reminder on/off.
  All added conditionally (IF NOT EXISTS) with no data loss.

2. New Tables
- `reminder_defaults` — one row per user: category-scoped default reminder windows.
  - `id` (uuid, pk), `user_id` (unique, defaults to auth.uid()),
    `default_days` (integer, default 3) — account-wide fallback,
    `category_days` (jsonb, default '{}') — optional overrides keyed by category
    (e.g. {"Dairy": 2, "Medicines": 14}).
- `reminder_events` — tracks shown reminder popups so the same reminder is not
  re-shown after dismissal/snooze within a session policy:
  - `id` (uuid, pk), `user_id` (defaults to auth.uid()),
    `product_id` (fk products, cascade), `deadline_kind` ('expiry' | 'opened'),
    `due_date` (date) — the effective deadline when the reminder became due,
    `status` ('shown' | 'dismissed' | 'snoozed' | 'resolved'),
    `snooze_until` (timestamptz, nullable),
    `shown_at` (timestamptz), unique on (user_id, product_id, deadline_kind, due_date).

3. Security
- RLS enabled on both new tables, owner-scoped (auth.uid()) for authenticated.
- New products columns inherit existing products RLS/grants (no change needed).
- Grants: authenticated CRUD on both new tables; service_role full access.

4. Notes
- Effective deadline logic lives in the app: min(printed expiry, post-opening use-by).
- Dismissing a popup writes a reminder_events row; it never deletes product data.
- Snoozing sets snooze_until; the popup re-shows only after that time in a later check.
*/

DO $$ BEGIN
  ALTER TABLE products ADD COLUMN IF NOT EXISTS opened_at date;
  ALTER TABLE products ADD COLUMN IF NOT EXISTS open_shelf_life_days integer;
  ALTER TABLE products ADD COLUMN IF NOT EXISTS open_shelf_life_source text;
  ALTER TABLE products ADD COLUMN IF NOT EXISTS storage_instructions text;
  ALTER TABLE products ADD COLUMN IF NOT EXISTS reminder_days integer;
  ALTER TABLE products ADD COLUMN IF NOT EXISTS reminders_enabled boolean NOT NULL DEFAULT true;
EXCEPTION WHEN OTHERS THEN RAISE;
END $$;

CREATE TABLE IF NOT EXISTS reminder_defaults (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  default_days integer NOT NULL DEFAULT 3,
  category_days jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id)
);

CREATE TABLE IF NOT EXISTS reminder_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  deadline_kind text NOT NULL CHECK (deadline_kind IN ('expiry','opened')),
  due_date date NOT NULL,
  status text NOT NULL DEFAULT 'shown' CHECK (status IN ('shown','dismissed','snoozed','resolved')),
  snooze_until timestamptz,
  shown_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, product_id, deadline_kind, due_date)
);

CREATE INDEX IF NOT EXISTS idx_reminder_events_user ON reminder_events(user_id, status);

ALTER TABLE reminder_defaults ENABLE ROW LEVEL SECURITY;
ALTER TABLE reminder_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "reminder_defaults_select_own" ON reminder_defaults;
CREATE POLICY "reminder_defaults_select_own" ON reminder_defaults FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "reminder_defaults_insert_own" ON reminder_defaults;
CREATE POLICY "reminder_defaults_insert_own" ON reminder_defaults FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "reminder_defaults_update_own" ON reminder_defaults;
CREATE POLICY "reminder_defaults_update_own" ON reminder_defaults FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "reminder_defaults_delete_own" ON reminder_defaults;
CREATE POLICY "reminder_defaults_delete_own" ON reminder_defaults FOR DELETE TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "reminder_events_select_own" ON reminder_events;
CREATE POLICY "reminder_events_select_own" ON reminder_events FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "reminder_events_insert_own" ON reminder_events;
CREATE POLICY "reminder_events_insert_own" ON reminder_events FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "reminder_events_update_own" ON reminder_events;
CREATE POLICY "reminder_events_update_own" ON reminder_events FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "reminder_events_delete_own" ON reminder_events;
CREATE POLICY "reminder_events_delete_own" ON reminder_events FOR DELETE TO authenticated USING (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON reminder_defaults, reminder_events TO authenticated;
GRANT ALL ON reminder_defaults, reminder_events TO service_role;
