export interface MlMetricsResponse {
  selected_model: string;
  trained_at_utc: string;
  data_source: string;
  split_strategy: string;
  train_rows: number;
  test_rows: number;
  train_date_range: [string, string];
  test_date_range: [string, string];
  metrics: {
    selected: {
      mae: number;
      rmse: number;
      mape_percent: number | null;
      mape_nonzero_count: number;
      total_eval_rows: number;
    };
    baseline_rolling_7d: {
      mae: number;
      rmse: number;
      mape_percent: number | null;
      mape_nonzero_count: number;
      total_eval_rows: number;
    };
  };
  disclaimer: string;
}

export interface ProductForecastResponse {
  catalog_record_id: string;
  product_name: string;
  category: string;
  unit: string;
  horizon_days: number;
  average_predicted_demand: number;
  historical_7d_average: number;
  uncertainty_rmse: number;
  model_used: string;
  explanation: string;
  historical_recent: { date: string; units_sold: number }[];
  forecast: {
    date: string;
    predicted_demand: number;
    lower_bound: number;
    upper_bound: number;
  }[];
  disclaimer: string;
}

function getLocalDevMlBase(): string | null {
  if (!import.meta.env.DEV) return null;
  const configured = (import.meta.env.VITE_ML_API_URL as string | undefined)?.trim();
  return configured ? configured.replace(/\/$/, '') : 'http://127.0.0.1:8000';
}

async function callEdgeMlProxy<T>(accessToken: string, payload: Record<string, unknown>): Promise<T> {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
  const res = await fetch(`${supabaseUrl}/functions/v1/rescue-assistant`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: anonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ mlProxy: payload }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(json?.error || json?.detail || `ML proxy request failed (${res.status})`);
  }
  return json as T;
}

export async function fetchMlMetrics(accessToken?: string): Promise<MlMetricsResponse> {
  const localBase = getLocalDevMlBase();
  if (localBase) {
    const res = await fetch(`${localBase}/metrics`);
    if (res.ok) return res.json();
  }
  if (!accessToken) {
    throw new Error('Authentication required to load ML metrics.');
  }
  return callEdgeMlProxy<MlMetricsResponse>(accessToken, { action: 'metrics' });
}

export async function fetchProductForecast(
  catalogId: string,
  horizonDays = 7,
  accessToken?: string,
): Promise<ProductForecastResponse> {
  const localBase = getLocalDevMlBase();
  if (localBase) {
    const res = await fetch(`${localBase}/forecast/product/${encodeURIComponent(catalogId)}?horizon_days=${horizonDays}`);
    if (res.ok) return res.json();
  }
  if (!accessToken) {
    throw new Error('Authentication required to load ML forecasts.');
  }
  return callEdgeMlProxy<ProductForecastResponse>(accessToken, {
    action: 'forecast_product',
    catalogId,
    horizonDays,
  });
}
