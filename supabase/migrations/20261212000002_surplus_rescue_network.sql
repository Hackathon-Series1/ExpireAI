-- ExpireSmart Surplus Rescue Network (listings + requests)

CREATE TABLE IF NOT EXISTS public.surplus_listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  batch_id uuid NOT NULL REFERENCES public.batches(id) ON DELETE CASCADE,
  product_name text NOT NULL,
  product_category text NOT NULL DEFAULT 'Other',
  business_name text NOT NULL DEFAULT 'A business',
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  unit text NOT NULL DEFAULT 'pcs',
  expiry_date date NOT NULL,
  notes text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'fulfilled', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.surplus_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  listing_id uuid NOT NULL REFERENCES public.surplus_listings(id) ON DELETE CASCADE,
  requester_name text NOT NULL,
  org_name text,
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  message text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_surplus_listings_user ON public.surplus_listings(user_id);
CREATE INDEX IF NOT EXISTS idx_surplus_listings_status ON public.surplus_listings(status);
CREATE INDEX IF NOT EXISTS idx_surplus_requests_listing ON public.surplus_requests(listing_id);
CREATE INDEX IF NOT EXISTS idx_surplus_requests_user ON public.surplus_requests(user_id);

ALTER TABLE public.surplus_listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.surplus_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY "surplus_listings_select_all" ON public.surplus_listings FOR SELECT TO authenticated USING (true);
CREATE POLICY "surplus_listings_insert_own" ON public.surplus_listings FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "surplus_listings_update_own" ON public.surplus_listings FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "surplus_listings_delete_own" ON public.surplus_listings FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "surplus_requests_select_involved" ON public.surplus_requests FOR SELECT TO authenticated
USING (
  auth.uid() = user_id
  OR EXISTS (
    SELECT 1 FROM public.surplus_listings l
    WHERE l.id = listing_id AND l.user_id = auth.uid()
  )
);
CREATE POLICY "surplus_requests_insert_own" ON public.surplus_requests FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "surplus_requests_update_listing_owner" ON public.surplus_requests FOR UPDATE TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.surplus_listings l
    WHERE l.id = listing_id AND l.user_id = auth.uid()
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.surplus_listings l
    WHERE l.id = listing_id AND l.user_id = auth.uid()
  )
);
CREATE POLICY "surplus_requests_delete_own" ON public.surplus_requests FOR DELETE TO authenticated USING (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.surplus_listings, public.surplus_requests TO authenticated;
GRANT ALL ON public.surplus_listings, public.surplus_requests TO service_role;
