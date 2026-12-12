-- Synthetic Reference Catalog & ML Daily Demand Tables (Isolated from user inventory)

-- 1. Reference product catalog (from Product_Catalog sheet)
CREATE TABLE IF NOT EXISTS public.product_catalog_reference (
  record_id text PRIMARY KEY,
  category text NOT NULL,
  product_name text NOT NULL,
  unit text NOT NULL,
  illustrative_shelf_life_days integer NOT NULL CHECK (illustrative_shelf_life_days > 0),
  storage_guidance text,
  illustrative_average_daily_sales numeric(12,3) NOT NULL DEFAULT 0 CHECK (illustrative_average_daily_sales >= 0),
  illustrative_stock_quantity numeric(12,3) NOT NULL DEFAULT 0 CHECK (illustrative_stock_quantity >= 0),
  illustrative_unit_price_inr numeric(12,2) NOT NULL DEFAULT 0 CHECK (illustrative_unit_price_inr >= 0),
  illustrative_days_until_expiry integer,
  applicable_account_types text NOT NULL,
  data_type text NOT NULL DEFAULT 'synthetic_demo',
  source_note text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Synthetic daily demand observations (from Daily_Demand sheet)
CREATE TABLE IF NOT EXISTS public.ml_daily_demand_synthetic (
  record_id text PRIMARY KEY,
  observation_date date NOT NULL,
  catalog_record_id text NOT NULL REFERENCES public.product_catalog_reference(record_id) ON DELETE CASCADE,
  product_name text NOT NULL,
  category text NOT NULL,
  units_sold_synthetic numeric(12,3) NOT NULL CHECK (units_sold_synthetic >= 0),
  opening_stock_synthetic numeric(12,3) NOT NULL CHECK (opening_stock_synthetic >= 0),
  days_until_expiry_synthetic integer NOT NULL,
  data_type text NOT NULL DEFAULT 'synthetic_demo',
  source_note text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Indexes for category lookups and time-series ML feature queries
CREATE INDEX IF NOT EXISTS idx_catalog_ref_category ON public.product_catalog_reference(category);
CREATE INDEX IF NOT EXISTS idx_ml_demand_catalog_date ON public.ml_daily_demand_synthetic(catalog_record_id, observation_date);
CREATE INDEX IF NOT EXISTS idx_ml_demand_date ON public.ml_daily_demand_synthetic(observation_date);

-- Enable RLS (read-only for authenticated users; service_role bypasses RLS for seeding)
ALTER TABLE public.product_catalog_reference ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ml_daily_demand_synthetic ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "catalog_ref_select_authenticated" ON public.product_catalog_reference;
CREATE POLICY "catalog_ref_select_authenticated"
  ON public.product_catalog_reference
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "ml_demand_select_authenticated" ON public.ml_daily_demand_synthetic;
CREATE POLICY "ml_demand_select_authenticated"
  ON public.ml_daily_demand_synthetic
  FOR SELECT
  TO authenticated
  USING (true);

-- Explicit privileges: revoke all writes from anon & authenticated; grant SELECT to authenticated
REVOKE ALL ON public.product_catalog_reference, public.ml_daily_demand_synthetic FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.product_catalog_reference, public.ml_daily_demand_synthetic TO authenticated;
GRANT ALL ON public.product_catalog_reference, public.ml_daily_demand_synthetic TO service_role;

-- 3. ML-ready feature view (security_invoker = true)
CREATE OR REPLACE VIEW public.ml_demand_features_v
WITH (security_invoker = true) AS
SELECT
  d.record_id,
  d.observation_date,
  EXTRACT(DOW FROM d.observation_date)::integer AS day_of_week,
  d.catalog_record_id,
  d.product_name,
  d.category,
  c.unit,
  c.illustrative_shelf_life_days,
  c.illustrative_unit_price_inr,
  c.illustrative_average_daily_sales,
  d.opening_stock_synthetic,
  d.units_sold_synthetic,
  d.days_until_expiry_synthetic,
  CASE
    WHEN d.units_sold_synthetic > 0 THEN ROUND((d.opening_stock_synthetic / d.units_sold_synthetic)::numeric, 2)
    ELSE NULL
  END AS stock_cover_days,
  (d.days_until_expiry_synthetic <= 3) AS is_near_expiry,
  (d.days_until_expiry_synthetic < 0) AS is_expired,
  d.data_type,
  d.source_note
FROM public.ml_daily_demand_synthetic d
JOIN public.product_catalog_reference c ON c.record_id = d.catalog_record_id;

REVOKE ALL ON public.ml_demand_features_v FROM PUBLIC, anon;
GRANT SELECT ON public.ml_demand_features_v TO authenticated, service_role;
