-- ExpireSmart Core Schema, Freshness, Reminders, Discounts, and Security

-- 1. profiles
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  account_type text NOT NULL CHECK (account_type IN ('business', 'household')),
  business_name text,
  business_category text,
  business_location text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. products
CREATE TABLE IF NOT EXISTS public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  barcode text,
  category text NOT NULL DEFAULT 'Other',
  brand text,
  unit text NOT NULL DEFAULT 'pcs',
  storage_location text,
  purchase_date date,
  min_threshold numeric(12,3) NOT NULL DEFAULT 0,
  is_medicine boolean NOT NULL DEFAULT false,
  opened_at date,
  open_shelf_life_days integer CHECK (open_shelf_life_days IS NULL OR open_shelf_life_days > 0),
  open_shelf_life_source text CHECK (open_shelf_life_source IS NULL OR open_shelf_life_source IN ('manufacturer', 'user')),
  storage_instructions text,
  reminder_days integer CHECK (reminder_days IS NULL OR reminder_days >= 0),
  reminders_enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. batches
CREATE TABLE IF NOT EXISTS public.batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  batch_number text,
  manufacturing_date date,
  expiry_date date NOT NULL,
  initial_quantity numeric(12,3) NOT NULL CHECK (initial_quantity > 0),
  remaining_quantity numeric(12,3) NOT NULL CHECK (remaining_quantity >= 0 AND remaining_quantity <= initial_quantity),
  purchase_price numeric(12,2) NOT NULL DEFAULT 0,
  selling_price numeric(12,2) NOT NULL DEFAULT 0,
  min_threshold numeric(12,3) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4. inventory_transactions (append-only ledger)
CREATE TABLE IF NOT EXISTS public.inventory_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  batch_id uuid REFERENCES public.batches(id) ON DELETE SET NULL,
  transaction_type text NOT NULL CHECK (transaction_type IN ('initial', 'sale', 'consumption', 'waste', 'adjustment', 'donation', 'restock')),
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  reason text,
  unit_cost numeric(12,2) NOT NULL DEFAULT 0,
  unit_price numeric(12,2) NOT NULL DEFAULT 0,
  revenue numeric(12,2) NOT NULL DEFAULT 0,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

-- 5. sales (append-only business sales)
CREATE TABLE IF NOT EXISTS public.sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  batch_id uuid REFERENCES public.batches(id) ON DELETE SET NULL,
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  unit_price numeric(12,2) NOT NULL DEFAULT 0,
  revenue numeric(12,2) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 6. notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  message text NOT NULL,
  type text NOT NULL DEFAULT 'info' CHECK (type IN ('expiry', 'low_stock', 'risk', 'expired', 'info')),
  priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'critical')),
  is_read boolean NOT NULL DEFAULT false,
  product_id uuid REFERENCES public.products(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 7. shopping_list
CREATE TABLE IF NOT EXISTS public.shopping_list (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  product_name text NOT NULL,
  quantity numeric(12,3) NOT NULL DEFAULT 1,
  unit text,
  is_completed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 8. ai_conversations
CREATE TABLE IF NOT EXISTS public.ai_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  messages jsonb NOT NULL DEFAULT '[]'::jsonb,
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 9. discount_recommendations
CREATE TABLE IF NOT EXISTS public.discount_recommendations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  batch_id uuid NOT NULL REFERENCES public.batches(id) ON DELETE CASCADE,
  suggested_discount_percent numeric(5,2) NOT NULL,
  reason text NOT NULL,
  suggested_price numeric(12,2) NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'modified')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, batch_id)
);

-- 10. reminder_defaults
CREATE TABLE IF NOT EXISTS public.reminder_defaults (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  default_days integer NOT NULL DEFAULT 3 CHECK (default_days >= 0),
  category_days jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id)
);

-- 11. reminder_events
CREATE TABLE IF NOT EXISTS public.reminder_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  deadline_kind text NOT NULL CHECK (deadline_kind IN ('expiry', 'opened')),
  due_date date NOT NULL,
  status text NOT NULL DEFAULT 'shown' CHECK (status IN ('shown', 'dismissed', 'snoozed', 'resolved')),
  snooze_until timestamptz,
  shown_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, product_id, deadline_kind, due_date)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_products_user ON public.products(user_id);
CREATE INDEX IF NOT EXISTS idx_batches_user ON public.batches(user_id);
CREATE INDEX IF NOT EXISTS idx_batches_product ON public.batches(product_id);
CREATE INDEX IF NOT EXISTS idx_batches_expiry ON public.batches(expiry_date);
CREATE INDEX IF NOT EXISTS idx_tx_user_time ON public.inventory_transactions(user_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_sales_user_time ON public.sales(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_notif_user ON public.notifications(user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_reminder_events_user ON public.reminder_events(user_id, status);

-- Enable Row Level Security
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shopping_list ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.discount_recommendations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reminder_defaults ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reminder_events ENABLE ROW LEVEL SECURITY;

-- RLS Policies
CREATE POLICY "profiles_select_own" ON public.profiles FOR SELECT TO authenticated USING (auth.uid() = id);
CREATE POLICY "profiles_insert_own" ON public.profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);
CREATE POLICY "profiles_update_own" ON public.profiles FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

CREATE POLICY "products_select_own" ON public.products FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "products_insert_own" ON public.products FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "products_update_own" ON public.products FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "products_delete_own" ON public.products FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "batches_select_own" ON public.batches FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "batches_insert_own" ON public.batches FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "batches_update_own" ON public.batches FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "batches_delete_own" ON public.batches FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "tx_select_own" ON public.inventory_transactions FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "tx_insert_own" ON public.inventory_transactions FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

CREATE POLICY "sales_select_own" ON public.sales FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "sales_insert_own" ON public.sales FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

CREATE POLICY "notif_select_own" ON public.notifications FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "notif_insert_own" ON public.notifications FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "notif_update_own" ON public.notifications FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "notif_delete_own" ON public.notifications FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "shopping_select_own" ON public.shopping_list FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "shopping_insert_own" ON public.shopping_list FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "shopping_update_own" ON public.shopping_list FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "shopping_delete_own" ON public.shopping_list FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "ai_select_own" ON public.ai_conversations FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "ai_insert_own" ON public.ai_conversations FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "ai_update_own" ON public.ai_conversations FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "ai_delete_own" ON public.ai_conversations FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "disc_select_own" ON public.discount_recommendations FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "disc_insert_own" ON public.discount_recommendations FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "disc_update_own" ON public.discount_recommendations FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "disc_delete_own" ON public.discount_recommendations FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "reminder_defaults_select_own" ON public.reminder_defaults FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "reminder_defaults_insert_own" ON public.reminder_defaults FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "reminder_defaults_update_own" ON public.reminder_defaults FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "reminder_defaults_delete_own" ON public.reminder_defaults FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "reminder_events_select_own" ON public.reminder_events FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "reminder_events_insert_own" ON public.reminder_events FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "reminder_events_update_own" ON public.reminder_events FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "reminder_events_delete_own" ON public.reminder_events FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- Grants
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.profiles,
  public.products,
  public.batches,
  public.notifications,
  public.shopping_list,
  public.ai_conversations,
  public.discount_recommendations,
  public.reminder_defaults,
  public.reminder_events
TO authenticated;

GRANT SELECT, INSERT ON
  public.inventory_transactions,
  public.sales
TO authenticated;

GRANT ALL ON
  public.profiles,
  public.products,
  public.batches,
  public.inventory_transactions,
  public.sales,
  public.notifications,
  public.shopping_list,
  public.ai_conversations,
  public.discount_recommendations,
  public.reminder_defaults,
  public.reminder_events
TO service_role;

-- Trigger: auto-create profile on signup
CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, account_type, business_name, business_category, business_location)
  VALUES (
    NEW.id,
    COALESCE(NULLIF(NEW.raw_user_meta_data->>'full_name', ''), split_part(NEW.email, '@', 1)),
    COALESCE(NULLIF(NEW.raw_user_meta_data->>'account_type', ''), 'household'),
    NULLIF(NEW.raw_user_meta_data->>'business_name', ''),
    NULLIF(NEW.raw_user_meta_data->>'business_category', ''),
    NULLIF(NEW.raw_user_meta_data->>'business_location', '')
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- RPC guard: enforce ownership, non-expiry, and sufficient stock before selling a batch
CREATE OR REPLACE FUNCTION public.sell_batch_security_check(p_batch_id uuid, p_qty numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  b record;
BEGIN
  SELECT * INTO b FROM public.batches WHERE id = p_batch_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Batch not found';
  END IF;
  IF b.user_id <> auth.uid() THEN
    RAISE EXCEPTION 'Unauthorized batch access';
  END IF;
  IF b.expiry_date < CURRENT_DATE THEN
    RAISE EXCEPTION 'This batch expired on % and cannot be sold', b.expiry_date;
  END IF;
  IF b.remaining_quantity < p_qty THEN
    RAISE EXCEPTION 'Insufficient stock: only % remaining', b.remaining_quantity;
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.sell_batch_security_check(uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sell_batch_security_check(uuid, numeric) TO authenticated, service_role;
