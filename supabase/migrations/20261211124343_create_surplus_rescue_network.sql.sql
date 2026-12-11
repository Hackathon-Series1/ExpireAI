/*
# Surplus Rescue Network (listings + requests)

1. New Tables
- `surplus_listings` — a business offers eligible surplus stock for donation.
  - `id` (uuid, pk), `user_id` (owner, defaults to auth.uid()),
    `product_id` (fk products, cascade), `batch_id` (fk batches, cascade),
    `quantity` (numeric > 0), `unit` (text), `expiry_date` (date, not null),
    `notes` (text), `status` ('open' | 'fulfilled' | 'closed', default 'open'),
    `created_at`, `updated_at`.
- `surplus_requests` — a signed-in user (household/community side) requests part of a listing.
  - `id` (uuid, pk), `user_id` (requester, defaults to auth.uid()),
    `listing_id` (fk surplus_listings, cascade), `requester_name` (text),
    `org_name` (text, optional), `quantity` (numeric > 0),
    `message` (text), `status` ('pending' | 'approved' | 'rejected', default 'pending'),
    `created_at`, `updated_at`.

2. Security
- RLS enabled on both tables.
- `surplus_listings`: SELECT open to all authenticated users (the network is shared
  inside the app); INSERT/UPDATE/DELETE restricted to the owner via auth.uid().
- `surplus_requests`: SELECT visible to the requester OR the listing owner
  (owner needs to see incoming requests); INSERT restricted to the requester
  (they cannot forge someone else's request); UPDATE restricted to the listing
  owner only (approve/reject happens on the business side).
- Grants: authenticated CRUD on both tables; service_role full access.

3. Notes
- Donations themselves are still recorded in the existing `inventory_transactions`
  ledger (type 'donation') when a request is approved, so impact reports stay accurate.
*/

CREATE TABLE IF NOT EXISTS surplus_listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  batch_id uuid NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  unit text NOT NULL DEFAULT 'pcs',
  expiry_date date NOT NULL,
  notes text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','fulfilled','closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS surplus_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  listing_id uuid NOT NULL REFERENCES surplus_listings(id) ON DELETE CASCADE,
  requester_name text NOT NULL,
  org_name text,
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  message text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_surplus_listings_user ON surplus_listings(user_id);
CREATE INDEX IF NOT EXISTS idx_surplus_listings_status ON surplus_listings(status);
CREATE INDEX IF NOT EXISTS idx_surplus_requests_listing ON surplus_requests(listing_id);
CREATE INDEX IF NOT EXISTS idx_surplus_requests_user ON surplus_requests(user_id);

ALTER TABLE surplus_listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE surplus_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "surplus_listings_select_all" ON surplus_listings;
CREATE POLICY "surplus_listings_select_all" ON surplus_listings FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "surplus_listings_insert_own" ON surplus_listings;
CREATE POLICY "surplus_listings_insert_own" ON surplus_listings FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "surplus_listings_update_own" ON surplus_listings;
CREATE POLICY "surplus_listings_update_own" ON surplus_listings FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "surplus_listings_delete_own" ON surplus_listings;
CREATE POLICY "surplus_listings_delete_own" ON surplus_listings FOR DELETE TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "surplus_requests_select_involved" ON surplus_requests;
CREATE POLICY "surplus_requests_select_involved" ON surplus_requests FOR SELECT TO authenticated
USING (
  auth.uid() = user_id
  OR EXISTS (
    SELECT 1 FROM surplus_listings l
    WHERE l.id = listing_id AND l.user_id = auth.uid()
  )
);

DROP POLICY IF EXISTS "surplus_requests_insert_own" ON surplus_requests;
CREATE POLICY "surplus_requests_insert_own" ON surplus_requests FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "surplus_requests_update_listing_owner" ON surplus_requests;
CREATE POLICY "surplus_requests_update_listing_owner" ON surplus_requests FOR UPDATE TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM surplus_listings l
    WHERE l.id = listing_id AND l.user_id = auth.uid()
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM surplus_listings l
    WHERE l.id = listing_id AND l.user_id = auth.uid()
  )
);

DROP POLICY IF EXISTS "surplus_requests_delete_own" ON surplus_requests;
CREATE POLICY "surplus_requests_delete_own" ON surplus_requests FOR DELETE TO authenticated USING (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON surplus_listings, surplus_requests TO authenticated;
GRANT ALL ON surplus_listings, surplus_requests TO service_role;
