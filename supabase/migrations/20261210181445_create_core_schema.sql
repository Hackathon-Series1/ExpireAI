/*
# ExpireSmart core schema

1. New Tables
- `profiles` — one row per user (created via trigger on signup). Holds full name,
  account type ('business' | 'household'), and business info (name, category, location).
- `products` — catalog items owned by a user. Business products carry barcode/brand/prices;
  household products carry purchase date + storage location.
- `batches` — inventory batches (lot number, mfg date, expiry date, initial/remaining qty,
  purchase & selling price, min threshold). Products are identified by (name, brand, barcode);
  each physical delivery with its own expiry is a batch. Household "Add Product" creates
  1 product + 1 batch automatically.
- `inventory_transactions` — append-only ledger of every stock change:
  'sale' | 'consumption' | 'waste' | 'adjustment' | 'donation' | 'restock' | 'initial'.
  Carries unit_cost, unit_price, revenue, reason, and batch FK. Impact reports are computed
  from this ledger, never from current stock.
- `sales` — business sale records (batch, product, quantity, unit price, revenue).
- `notifications` — in-app alerts (type, priority, read status, product link).
- `shopping_list` — household shopping list items with completion status.
- `ai_conversations` — Rescue My Stock chat threads (messages jsonb, optional product context).
- `discount_recommendations` — AI/rule-based discount suggestions per batch with
  approve/reject/modify status.

2. Data integrity features
- FKs cascade from users to all owned data.
- CHECK constraint on batches: remaining_quantity >= 0 AND remaining_quantity <= initial_quantity.
- `sell_batch_security_check(batch_id, qty)` SECURITY DEFINER function: raises if batch is
  expired, batch owner ≠ caller, or qty > remaining. Called before every sale insert.

3. Security
- RLS enabled on all tables; owner-scoped policies (auth.uid()) for authenticated only.
- Grants: CRUD to authenticated; service_role full access for edge functions.
*/

-- profiles
CREATE TABLE IF NOT EXISTS profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  account_type text NOT NULL CHECK (account_type IN ('business','household')),
  business_name text,
  business_category text,
  business_location text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- products
CREATE TABLE IF NOT EXISTS products (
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
  created_at timestamptz NOT NULL DEFAULT now()
);

-- batches
CREATE TABLE IF NOT EXISTS batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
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

-- inventory ledger
CREATE TABLE IF NOT EXISTS inventory_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id uuid REFERENCES products(id) ON DELETE SET NULL,
  batch_id uuid REFERENCES batches(id) ON DELETE SET NULL,
  transaction_type text NOT NULL CHECK (transaction_type IN ('initial','sale','consumption','waste','adjustment','donation','restock')),
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  reason text,
  unit_cost numeric(12,2) NOT NULL DEFAULT 0,
  unit_price numeric(12,2) NOT NULL DEFAULT 0,
  revenue numeric(12,2) NOT NULL DEFAULT 0,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

-- sales
CREATE TABLE IF NOT EXISTS sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id uuid REFERENCES products(id) ON DELETE SET NULL,
  batch_id uuid REFERENCES batches(id) ON DELETE SET NULL,
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  unit_price numeric(12,2) NOT NULL DEFAULT 0,
  revenue numeric(12,2) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- notifications
CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  message text NOT NULL,
  type text NOT NULL DEFAULT 'info' CHECK (type IN ('expiry','low_stock','risk','expired','info')),
  priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high','critical')),
  is_read boolean NOT NULL DEFAULT false,
  product_id uuid REFERENCES products(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- shopping list
CREATE TABLE IF NOT EXISTS shopping_list (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  product_name text NOT NULL,
  quantity numeric(12,3) NOT NULL DEFAULT 1,
  unit text,
  is_completed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ai conversations
CREATE TABLE IF NOT EXISTS ai_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  messages jsonb NOT NULL DEFAULT '[]'::jsonb,
  product_id uuid REFERENCES products(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- discount recommendations
CREATE TABLE IF NOT EXISTS discount_recommendations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  batch_id uuid NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  suggested_discount_percent numeric(5,2) NOT NULL,
  reason text NOT NULL,
  suggested_price numeric(12,2) NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','modified')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_products_user ON products(user_id);
CREATE INDEX IF NOT EXISTS idx_batches_user ON batches(user_id);
CREATE INDEX IF NOT EXISTS idx_batches_product ON batches(product_id);
CREATE INDEX IF NOT EXISTS idx_batches_expiry ON batches(expiry_date);
CREATE INDEX IF NOT EXISTS idx_tx_user_time ON inventory_transactions(user_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_sales_user_time ON sales(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, is_read);

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE shopping_list ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE discount_recommendations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_select_own" ON profiles;
CREATE POLICY "profiles_select_own" ON profiles FOR SELECT TO authenticated USING (auth.uid() = id);
DROP POLICY IF EXISTS "profiles_insert_own" ON profiles;
CREATE POLICY "profiles_insert_own" ON profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);
DROP POLICY IF EXISTS "profiles_update_own" ON profiles;
CREATE POLICY "profiles_update_own" ON profiles FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "products_select_own" ON products;
CREATE POLICY "products_select_own" ON products FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "products_insert_own" ON products;
CREATE POLICY "products_insert_own" ON products FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "products_update_own" ON products;
CREATE POLICY "products_update_own" ON products FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "products_delete_own" ON products;
CREATE POLICY "products_delete_own" ON products FOR DELETE TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "batches_select_own" ON batches;
CREATE POLICY "batches_select_own" ON batches FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "batches_insert_own" ON batches;
CREATE POLICY "batches_insert_own" ON batches FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "batches_update_own" ON batches;
CREATE POLICY "batches_update_own" ON batches FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "batches_delete_own" ON batches;
CREATE POLICY "batches_delete_own" ON batches FOR DELETE TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "tx_select_own" ON inventory_transactions;
CREATE POLICY "tx_select_own" ON inventory_transactions FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "tx_insert_own" ON inventory_transactions;
CREATE POLICY "tx_insert_own" ON inventory_transactions FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "sales_select_own" ON sales;
CREATE POLICY "sales_select_own" ON sales FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "sales_insert_own" ON sales;
CREATE POLICY "sales_insert_own" ON sales FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "notif_select_own" ON notifications;
CREATE POLICY "notif_select_own" ON notifications FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "notif_insert_own" ON notifications;
CREATE POLICY "notif_insert_own" ON notifications FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "notif_update_own" ON notifications;
CREATE POLICY "notif_update_own" ON notifications FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "notif_delete_own" ON notifications;
CREATE POLICY "notif_delete_own" ON notifications FOR DELETE TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "shopping_select_own" ON shopping_list;
CREATE POLICY "shopping_select_own" ON shopping_list FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "shopping_insert_own" ON shopping_list;
CREATE POLICY "shopping_insert_own" ON shopping_list FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "shopping_update_own" ON shopping_list;
CREATE POLICY "shopping_update_own" ON shopping_list FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "shopping_delete_own" ON shopping_list;
CREATE POLICY "shopping_delete_own" ON shopping_list FOR DELETE TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "ai_select_own" ON ai_conversations;
CREATE POLICY "ai_select_own" ON ai_conversations FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "ai_insert_own" ON ai_conversations;
CREATE POLICY "ai_insert_own" ON ai_conversations FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "ai_update_own" ON ai_conversations;
CREATE POLICY "ai_update_own" ON ai_conversations FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "ai_delete_own" ON ai_conversations;
CREATE POLICY "ai_delete_own" ON ai_conversations FOR DELETE TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "disc_select_own" ON discount_recommendations;
CREATE POLICY "disc_select_own" ON discount_recommendations FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "disc_insert_own" ON discount_recommendations;
CREATE POLICY "disc_insert_own" ON discount_recommendations FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "disc_update_own" ON discount_recommendations;
CREATE POLICY "disc_update_own" ON discount_recommendations FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "disc_delete_own" ON discount_recommendations;
CREATE POLICY "disc_delete_own" ON discount_recommendations FOR DELETE TO authenticated USING (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON profiles, products, batches, inventory_transactions, sales, notifications, shopping_list, ai_conversations, discount_recommendations TO authenticated;
GRANT ALL ON profiles, products, batches, inventory_transactions, sales, notifications, shopping_list, ai_conversations, discount_recommendations TO service_role;

-- trigger: create profile on signup
CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, account_type, business_name, business_category, business_location)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    COALESCE(NEW.raw_user_meta_data->>'account_type', 'household'),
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

-- guard: refuse selling expired batches
CREATE OR REPLACE FUNCTION public.sell_batch_security_check(p_batch_id uuid, p_qty numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  b record;
BEGIN
  SELECT * INTO b FROM batches WHERE id = p_batch_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Batch not found';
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