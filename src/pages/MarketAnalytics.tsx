import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3, TrendingUp, AlertTriangle, Package, Layers, Clock,
  Sparkles, RefreshCw, Info, ArrowUpRight, ArrowDownRight, ShieldAlert,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { Card, StatCard, Badge, Button, Spinner, Alert, EmptyState } from '@/components/ui';
import { fetchMlMetrics, fetchProductForecast, type MlMetricsResponse, type ProductForecastResponse } from '@/lib/mlApi';

interface CatalogRef {
  record_id: string;
  category: string;
  product_name: string;
  unit: string;
  illustrative_shelf_life_days: number;
  storage_guidance: string | null;
  illustrative_average_daily_sales: number;
  illustrative_stock_quantity: number;
  illustrative_unit_price_inr: number;
  illustrative_days_until_expiry: number | null;
  applicable_account_types: string;
  data_type: string;
  source_note: string;
}

interface DemandFeatureRow {
  record_id: string;
  observation_date: string;
  day_of_week: number;
  catalog_record_id: string;
  product_name: string;
  category: string;
  unit: string;
  illustrative_shelf_life_days: number;
  opening_stock_synthetic: number;
  units_sold_synthetic: number;
  days_until_expiry_synthetic: number;
  stock_cover_days: number | null;
  is_near_expiry: boolean;
  is_expired: boolean;
  data_type: string;
  source_note: string;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function MarketAnalyticsPage() {
  const { session } = useAuth();
  const [catalog, setCatalog] = useState<CatalogRef[]>([]);
  const [demandRows, setDemandRows] = useState<DemandFeatureRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [dbError, setDbError] = useState('');

  // Filters
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [productFilter, setProductFilter] = useState<string>('ALL');
  const [dateRange, setDateRange] = useState<'all' | '30d' | '14d'>('all');

  // ML Forecast state
  const [selectedForecastId, setSelectedForecastId] = useState<string>('');
  const [metrics, setMetrics] = useState<MlMetricsResponse | null>(null);
  const [forecast, setForecast] = useState<ProductForecastResponse | null>(null);
  const [mlLoading, setMlLoading] = useState(false);
  const [mlError, setMlError] = useState('');

  useEffect(() => {
    (async () => {
      setLoading(true);
      setDbError('');
      const [catRes, f1Res, f2Res] = await Promise.all([
        supabase.from('product_catalog_reference').select('*').order('record_id', { ascending: true }),
        supabase.from('ml_demand_features_v').select('*').order('observation_date', { ascending: true }).range(0, 999),
        supabase.from('ml_demand_features_v').select('*').order('observation_date', { ascending: true }).range(1000, 1999),
      ]);
      if (catRes.error || f1Res.error || f2Res.error) {
        setDbError(catRes.error?.message || f1Res.error?.message || f2Res.error?.message || 'Could not load synthetic dataset.');
        setLoading(false);
        return;
      }
      const catList = (catRes.data ?? []) as CatalogRef[];
      const allDemand = [...(f1Res.data ?? []), ...(f2Res.data ?? [])] as DemandFeatureRow[];
      setCatalog(catList);
      setDemandRows(allDemand);
      if (catList.length > 0) setSelectedForecastId(catList[0].record_id);
      setLoading(false);
    })();
  }, []);

  const loadForecast = async (catalogId: string) => {
    if (!catalogId) return;
    setMlLoading(true);
    setMlError('');
    try {
      const [m, fc] = await Promise.all([
        metrics ? Promise.resolve(metrics) : fetchMlMetrics(session?.access_token),
        fetchProductForecast(catalogId, 7, session?.access_token),
      ]);
      setMetrics(m);
      setForecast(fc);
    } catch (err) {
      setForecast(null);
      setMlError(
        err instanceof Error
          ? `${err.message}. Start the Python FastAPI service (\`uvicorn api:app --port 8000\` in \`ml/\`) to view live ML forecasts.`
          : 'ML prediction API is unavailable.',
      );
    } finally {
      setMlLoading(false);
    }
  };

  useEffect(() => {
    if (selectedForecastId) void loadForecast(selectedForecastId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedForecastId]);

  const categories = useMemo(() => Array.from(new Set(catalog.map((c) => c.category))), [catalog]);

  const filteredCatalog = useMemo(() => {
    return catalog.filter((c) => {
      if (categoryFilter !== 'ALL' && c.category !== categoryFilter) return false;
      if (productFilter !== 'ALL' && c.record_id !== productFilter) return false;
      return true;
    });
  }, [catalog, categoryFilter, productFilter]);

  const filteredDemand = useMemo(() => {
    let rows = demandRows.filter((d) => {
      if (categoryFilter !== 'ALL' && d.category !== categoryFilter) return false;
      if (productFilter !== 'ALL' && d.catalog_record_id !== productFilter) return false;
      return true;
    });
    if (dateRange !== 'all' && rows.length > 0) {
      const dates = Array.from(new Set(rows.map((r) => r.observation_date))).sort();
      const keep = new Set(dates.slice(dateRange === '14d' ? -14 : -30));
      rows = rows.filter((r) => keep.has(r.observation_date));
    }
    return rows;
  }, [demandRows, categoryFilter, productFilter, dateRange]);

  // Overview metrics
  const overview = useMemo(() => {
    const totalSales = filteredDemand.reduce((s, r) => s + Number(r.units_sold_synthetic), 0);
    const uniqueDays = new Set(filteredDemand.map((r) => r.observation_date)).size || 1;
    const avgDailyDemand = totalSales / uniqueDays;
    const approaching = filteredCatalog.filter(
      (c) => c.illustrative_days_until_expiry !== null && c.illustrative_days_until_expiry <= 3,
    ).length;
    const avgCover =
      filteredCatalog.length > 0
        ? filteredCatalog.reduce(
            (s, c) => s + (c.illustrative_average_daily_sales > 0 ? c.illustrative_stock_quantity / c.illustrative_average_daily_sales : 0),
            0,
          ) / filteredCatalog.length
        : 0;
    return {
      catalogCount: filteredCatalog.length,
      obsCount: filteredDemand.length,
      categoryCount: new Set(filteredCatalog.map((c) => c.category)).size,
      avgDailyDemand: Math.round(avgDailyDemand * 10) / 10,
      approaching,
      avgCover: Math.round(avgCover * 10) / 10,
    };
  }, [filteredCatalog, filteredDemand]);

  // Daily demand trend
  const dailyTrend = useMemo(() => {
    const map: Record<string, number> = {};
    for (const r of filteredDemand) {
      map[r.observation_date] = (map[r.observation_date] ?? 0) + Number(r.units_sold_synthetic);
    }
    return Object.entries(map)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, total]) => ({ date, total: Math.round(total * 10) / 10 }));
  }, [filteredDemand]);

  // Demand by category & product
  const demandByCategory = useMemo(() => {
    const map: Record<string, number> = {};
    for (const r of filteredDemand) {
      map[r.category] = (map[r.category] ?? 0) + Number(r.units_sold_synthetic);
    }
    return Object.entries(map)
      .map(([name, total]) => ({ name, total: Math.round(total * 10) / 10 }))
      .sort((a, b) => b.total - a.total);
  }, [filteredDemand]);

  const demandByProduct = useMemo(() => {
    const map: Record<string, { name: string; total: number }> = {};
    for (const r of filteredDemand) {
      if (!map[r.catalog_record_id]) map[r.catalog_record_id] = { name: r.product_name, total: 0 };
      map[r.catalog_record_id].total += Number(r.units_sold_synthetic);
    }
    return Object.values(map)
      .map((x) => ({ name: x.name, total: Math.round(x.total * 10) / 10 }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 10);
  }, [filteredDemand]);

  // Weekday averages
  const weekdayAvg = useMemo(() => {
    const sums = Array(7).fill(0) as number[];
    const counts = Array(7).fill(0) as number[];
    for (const r of filteredDemand) {
      const dow = Number(r.day_of_week);
      if (dow >= 0 && dow < 7) {
        sums[dow] += Number(r.units_sold_synthetic);
        counts[dow] += 1;
      }
    }
    return WEEKDAYS.map((label, i) => ({
      label,
      avg: counts[i] > 0 ? Math.round((sums[i] / counts[i]) * 100) / 100 : 0,
    }));
  }, [filteredDemand]);

  // Expiry risk & Explainable recommendations
  const riskAnalysis = useMemo(() => {
    return filteredCatalog.map((c) => {
      const dailySales = Number(c.illustrative_average_daily_sales) || 0;
      const stock = Number(c.illustrative_stock_quantity) || 0;
      const daysLeft = c.illustrative_days_until_expiry ?? c.illustrative_shelf_life_days;
      const stockCover = dailySales > 0 ? Math.round((stock / dailySales) * 10) / 10 : 999;
      const excessUnits = Math.max(0, Math.round((stock - dailySales * Math.max(0, daysLeft)) * 10) / 10);

      let risk: 'LOW' | 'MEDIUM' | 'HIGH' = 'LOW';
      if (daysLeft <= 2 || excessUnits >= dailySales * 2) risk = 'HIGH';
      else if (daysLeft <= 5 || stockCover > daysLeft) risk = 'MEDIUM';

      const recommendations: { tag: string; tone: string; reason: string }[] = [];
      if (dailySales >= 4 && stockCover <= 2) {
        recommendations.push({
          tag: 'Replenishment priority',
          tone: 'bg-sky-50 text-sky-700 border-sky-200',
          reason: `High demand (${dailySales} ${c.unit}/day) with only ${stockCover}d stock cover (${stock} ${c.unit} on hand).`,
        });
      }
      if (stockCover > Math.max(1, daysLeft) && excessUnits > 0) {
        recommendations.push({
          tag: 'Potential overstock',
          tone: 'bg-amber-50 text-amber-700 border-amber-200',
          reason: `Stock cover (${stockCover}d) exceeds remaining shelf life (${daysLeft}d) by ~${excessUnits} ${c.unit}.`,
        });
      }
      if (daysLeft <= 3 && stock > 0) {
        recommendations.push({
          tag: 'Discounting priority',
          tone: 'bg-orange-50 text-orange-700 border-orange-200',
          reason: `Short remaining shelf life (${daysLeft}d) with ${stock} ${c.unit} in stock.`,
        });
      }
      if (daysLeft <= 3 && excessUnits > 0 && c.category !== 'Medicines') {
        recommendations.push({
          tag: 'Redistribution opportunity',
          tone: 'bg-emerald-50 text-emerald-700 border-emerald-200',
          reason: `Est. ${excessUnits} ${c.unit} surplus may not clear within ${daysLeft}d at ${dailySales}/day pace.`,
        });
      }

      return { catalog: c, dailySales, stock, daysLeft, stockCover, excessUnits, risk, recommendations };
    });
  }, [filteredCatalog]);

  if (loading) return <div className="flex justify-center py-20"><Spinner className="text-green-600" size={28} /></div>;
  if (dbError) return <Alert kind="error">{dbError}</Alert>;
  if (catalog.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={<BarChart3 size={22} />}
          title="Synthetic dataset not seeded yet"
          description="Run the synthetic catalog migration and seed SQL in Supabase to explore analytics and ML demand forecasts."
        />
      </Card>
    );
  }

  const maxCat = Math.max(1, ...demandByCategory.map((d) => d.total));
  const maxProd = Math.max(1, ...demandByProduct.map((d) => d.total));
  const maxDow = Math.max(1, ...weekdayAvg.map((d) => d.avg));
  const maxTrend = Math.max(1, ...dailyTrend.map((d) => d.total));

  return (
    <div className="max-w-6xl space-y-6">
      {/* Header & Synthetic Notice */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl font-bold text-gray-900">Market Analytics &amp; Demand Forecasting</h1>
            <Badge className="bg-amber-100 text-amber-800 border-amber-200">SYNTHETIC DEMONSTRATION DATA</Badge>
          </div>
          <p className="text-sm text-gray-500 mt-1">
            Powered by Supabase <code className="text-xs bg-gray-100 px-1.5 py-0.5 rounded">product_catalog_reference</code>,{' '}
            <code className="text-xs bg-gray-100 px-1.5 py-0.5 rounded">ml_demand_features_v</code>, and our Python ML forecasting API.
            Completely isolated from your private inventory.
          </p>
        </div>
      </div>

      {/* Filters */}
      <Card className="!p-4">
        <div className="grid sm:grid-cols-3 gap-3">
          <label className="block">
            <span className="block text-xs font-medium text-gray-500 mb-1">Category</span>
            <select
              className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm bg-white"
              value={categoryFilter}
              onChange={(e) => { setCategoryFilter(e.target.value); setProductFilter('ALL'); }}
            >
              <option value="ALL">All categories ({categories.length})</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="block text-xs font-medium text-gray-500 mb-1">Product</span>
            <select
              className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm bg-white"
              value={productFilter}
              onChange={(e) => setProductFilter(e.target.value)}
            >
              <option value="ALL">All products</option>
              {catalog
                .filter((c) => categoryFilter === 'ALL' || c.category === categoryFilter)
                .map((c) => <option key={c.record_id} value={c.record_id}>{c.product_name} ({c.record_id})</option>)}
            </select>
          </label>
          <label className="block">
            <span className="block text-xs font-medium text-gray-500 mb-1">Observation window</span>
            <select
              className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm bg-white"
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value as 'all' | '30d' | '14d')}
            >
              <option value="all">Full 60-day synthetic history</option>
              <option value="30d">Last 30 days</option>
              <option value="14d">Last 14 days</option>
            </select>
          </label>
        </div>
      </Card>

      {/* A. Overview Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <StatCard icon={<Package size={14} />} label="Catalog products" value={overview.catalogCount} />
        <StatCard icon={<BarChart3 size={14} />} label="Demand rows" value={overview.obsCount} />
        <StatCard icon={<Layers size={14} />} label="Categories" value={overview.categoryCount} />
        <StatCard icon={<TrendingUp size={14} />} label="Avg daily demand" value={overview.avgDailyDemand} />
        <StatCard icon={<AlertTriangle size={14} />} label="Near expiry (≤3d)" value={overview.approaching} tone="warning" />
        <StatCard icon={<Clock size={14} />} label="Avg stock cover" value={`${overview.avgCover}d`} />
      </div>

      {/* B. Demand Analytics */}
      <div className="grid lg:grid-cols-2 gap-6">
        <Card>
          <h2 className="font-semibold text-gray-900 mb-1">Daily Demand Trend (Synthetic)</h2>
          <p className="text-xs text-gray-400 mb-4">Total units sold per day across selected filter</p>
          <div className="h-44 flex items-end gap-[2px] border-b border-gray-100 pb-2">
            {dailyTrend.map((pt) => (
              <div
                key={pt.date}
                className="flex-1 bg-green-500/80 hover:bg-green-600 rounded-t transition-all min-w-[2px]"
                style={{ height: `${Math.max(4, (pt.total / maxTrend) * 100)}%` }}
                title={`${pt.date}: ${pt.total} units`}
              />
            ))}
          </div>
          <div className="flex justify-between text-[11px] text-gray-400 mt-2">
            <span>{dailyTrend[0]?.date ?? '—'}</span>
            <span>{dailyTrend[dailyTrend.length - 1]?.date ?? '—'}</span>
          </div>
        </Card>

        <Card>
          <h2 className="font-semibold text-gray-900 mb-1">Average Demand by Weekday</h2>
          <p className="text-xs text-gray-400 mb-4">Mean units sold per observation by day of week</p>
          <div className="grid grid-cols-7 gap-2 h-44 items-end border-b border-gray-100 pb-2">
            {weekdayAvg.map((w) => (
              <div key={w.label} className="flex flex-col items-center justify-end h-full">
                <span className="text-[10px] text-gray-500 mb-1">{w.avg}</span>
                <div
                  className="w-full max-w-[32px] bg-emerald-500 rounded-t"
                  style={{ height: `${Math.max(6, (w.avg / maxDow) * 80)}%` }}
                />
                <span className="text-[11px] font-medium text-gray-600 mt-1.5">{w.label}</span>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <h2 className="font-semibold text-gray-900 mb-3">Demand by Product Category</h2>
          <div className="space-y-2.5">
            {demandByCategory.map((c) => (
              <div key={c.name}>
                <div className="flex justify-between text-xs text-gray-700 mb-1">
                  <span>{c.name}</span>
                  <span className="font-medium">{c.total}</span>
                </div>
                <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
                  <div className="h-full bg-green-600 rounded-full" style={{ width: `${(c.total / maxCat) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <h2 className="font-semibold text-gray-900 mb-3">Top 10 Products by Synthetic Demand</h2>
          <div className="space-y-2.5">
            {demandByProduct.map((p) => (
              <div key={p.name}>
                <div className="flex justify-between text-xs text-gray-700 mb-1">
                  <span>{p.name}</span>
                  <span className="font-medium">{p.total}</span>
                </div>
                <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
                  <div className="h-full bg-sky-500 rounded-full" style={{ width: `${(p.total / maxProd) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* 6. Dedicated Demand Forecasting Experience */}
      <Card className="border-green-200">
        <div className="flex items-start justify-between flex-wrap gap-3 mb-4">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles size={18} className="text-green-600" />
              <h2 className="text-lg font-bold text-gray-900">ML Demand Forecasting (7-Day Prototype)</h2>
            </div>
            <p className="text-xs text-gray-500 mt-1">
              Predictions are experimental and trained on synthetic demonstration data. They should not be treated as verified real-world demand forecasts.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              className="rounded-xl border border-gray-200 px-3 py-2 text-sm bg-white"
              value={selectedForecastId}
              onChange={(e) => setSelectedForecastId(e.target.value)}
            >
              {catalog.map((c) => (
                <option key={c.record_id} value={c.record_id}>{c.product_name} ({c.category})</option>
              ))}
            </select>
            <Button variant="secondary" onClick={() => loadForecast(selectedForecastId)} disabled={mlLoading}>
              <RefreshCw size={14} className={mlLoading ? 'animate-spin' : ''} /> Refresh
            </Button>
          </div>
        </div>

        {mlLoading && <div className="py-10 flex justify-center"><Spinner className="text-green-600" size={24} /></div>}
        {mlError && <Alert kind="error">{mlError}</Alert>}

        {!mlLoading && !mlError && forecast && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl bg-gray-50 p-3 border border-gray-100">
                <div className="text-[11px] text-gray-500">Avg predicted demand</div>
                <div className="text-lg font-bold text-green-700">{forecast.average_predicted_demand} {forecast.unit}/day</div>
              </div>
              <div className="rounded-xl bg-gray-50 p-3 border border-gray-100">
                <div className="text-[11px] text-gray-500">Recent 7d synthetic avg</div>
                <div className="text-lg font-bold text-gray-900 flex items-center gap-1">
                  {forecast.historical_7d_average} {forecast.unit}/day
                  {forecast.average_predicted_demand >= forecast.historical_7d_average
                    ? <ArrowUpRight size={15} className="text-green-600" />
                    : <ArrowDownRight size={15} className="text-amber-600" />}
                </div>
              </div>
              <div className="rounded-xl bg-gray-50 p-3 border border-gray-100">
                <div className="text-[11px] text-gray-500">Model uncertainty (RMSE)</div>
                <div className="text-lg font-bold text-gray-900">±{forecast.uncertainty_rmse} {forecast.unit}</div>
              </div>
              <div className="rounded-xl bg-gray-50 p-3 border border-gray-100">
                <div className="text-[11px] text-gray-500">Selected algorithm</div>
                <div className="text-sm font-bold text-gray-900 truncate" title={forecast.model_used}>{forecast.model_used}</div>
              </div>
            </div>

            {/* Historical vs 7-day Forecast bars */}
            <div>
              <div className="flex items-center justify-between text-xs text-gray-500 mb-2">
                <span>Last 14 synthetic days (gray) vs. Next 7 predicted days (green)</span>
                <span>Uncertainty band: ±{forecast.uncertainty_rmse}</span>
              </div>
              <div className="h-44 flex items-end gap-1.5 border-b border-gray-100 pb-2">
                {(() => {
                  const combined = [
                    ...forecast.historical_recent.map((h) => ({ date: h.date, val: h.units_sold, kind: 'hist' as const, band: '' })),
                    ...forecast.forecast.map((f) => ({
                      date: f.date,
                      val: f.predicted_demand,
                      kind: 'pred' as const,
                      band: ` (${f.lower_bound}–${f.upper_bound})`,
                    })),
                  ];
                  const maxVal = Math.max(1, ...combined.map((x) => x.val));
                  return combined.map((pt) => (
                    <div key={pt.date} className="flex-1 flex flex-col items-center justify-end h-full">
                      <div
                        className={`w-full rounded-t transition-all ${pt.kind === 'hist' ? 'bg-gray-300' : 'bg-green-600'}`}
                        style={{ height: `${Math.max(5, (pt.val / maxVal) * 100)}%` }}
                        title={`${pt.date}: ${pt.val} ${forecast.unit}${pt.band}`}
                      />
                    </div>
                  ));
                })()}
              </div>
            </div>

            <div className="rounded-xl bg-green-50/70 border border-green-100 p-3 text-xs text-gray-700 flex items-start gap-2">
              <Info size={15} className="text-green-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-medium text-gray-900">{forecast.explanation}</p>
                {metrics && (
                  <p className="text-gray-500 mt-1">
                    Chronological test evaluation ({metrics.test_rows} rows): MAE {metrics.metrics.selected.mae}, RMSE {metrics.metrics.selected.rmse}, MAPE{' '}
                    {metrics.metrics.selected.mape_percent !== null ? `${metrics.metrics.selected.mape_percent}%` : 'N/A'} vs. 7-day rolling baseline (RMSE{' '}
                    {metrics.metrics.baseline_rolling_7d.rmse}).
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </Card>

      {/* C & D: Expiry Risk & Explainable Recommendations */}
      <Card>
        <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
          <div>
            <h2 className="font-semibold text-gray-900 flex items-center gap-2">
              <ShieldAlert size={16} className="text-amber-600" /> Expiry Risk &amp; Explainable Recommendations (Synthetic Catalog)
            </h2>
            <p className="text-xs text-gray-500">
              Transparent rule outputs comparing illustrative stock, daily sales pace, and days until expiry. Read-only recommendations — no private inventory is modified.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-gray-100 text-gray-500">
                <th className="py-2 pr-3 font-medium">Product</th>
                <th className="py-2 pr-3 font-medium">Stock</th>
                <th className="py-2 pr-3 font-medium">Avg Sales/d</th>
                <th className="py-2 pr-3 font-medium">Cover</th>
                <th className="py-2 pr-3 font-medium">Days Left</th>
                <th className="py-2 pr-3 font-medium">Risk</th>
                <th className="py-2 font-medium">Explainable Recommendations</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {riskAnalysis.map((r) => (
                <tr key={r.catalog.record_id} className="align-top">
                  <td className="py-2.5 pr-3">
                    <div className="font-semibold text-gray-900">{r.catalog.product_name}</div>
                    <div className="text-[11px] text-gray-400">{r.catalog.category} · {r.catalog.record_id}</div>
                  </td>
                  <td className="py-2.5 pr-3 whitespace-nowrap">{r.stock} {r.catalog.unit}</td>
                  <td className="py-2.5 pr-3 whitespace-nowrap">{r.dailySales}/d</td>
                  <td className="py-2.5 pr-3 whitespace-nowrap">{r.stockCover}d</td>
                  <td className="py-2.5 pr-3 whitespace-nowrap">{r.daysLeft}d</td>
                  <td className="py-2.5 pr-3">
                    <Badge
                      className={
                        r.risk === 'HIGH'
                          ? 'bg-red-100 text-red-700 border-red-200'
                          : r.risk === 'MEDIUM'
                            ? 'bg-amber-100 text-amber-700 border-amber-200'
                            : 'bg-green-50 text-green-700 border-green-200'
                      }
                    >
                      {r.risk}
                    </Badge>
                  </td>
                  <td className="py-2.5 space-y-1">
                    {r.recommendations.length === 0 ? (
                      <span className="text-gray-400">Balanced stock &amp; shelf life</span>
                    ) : (
                      r.recommendations.map((rec, idx) => (
                        <div key={idx} className="flex items-start gap-1.5">
                          <Badge className={`${rec.tone} shrink-0`}>{rec.tag}</Badge>
                          <span className="text-gray-600">{rec.reason}</span>
                        </div>
                      ))
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
