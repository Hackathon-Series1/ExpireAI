import { useMemo, useState } from 'react';
import { Recycle, Trash2, PiggyBank, TrendingDown, TrendingUp, CalendarDays, BarChart3, Download } from 'lucide-react';
import type { Inventory } from '@/lib/useInventory';
import { Card, Badge, Button, EmptyState, Spinner } from '@/components/ui';

type PeriodKind = 'week' | 'month' | 'custom';

interface ReportData {
  label: string;
  start: Date;
  end: Date;
  rescuedQty: number;
  wastedQty: number;
  rescuedByCategory: Record<string, number>;
  wastedByCategory: Record<string, number>;
  wastedCost: number;
  nearExpiryRevenue: number;
  estimatedSavedValue: number;
  prevWastedQty: number;
  prevRescuedQty: number;
  topWasted: { name: string; qty: number }[];
  topRescuedCats: { name: string; qty: number }[];
  count: number;
}

function daysAgo(n: number): Date {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
}

function startOfWeek(d: Date): Date {
  const x = new Date(d);
  const day = (x.getDay() + 6) % 7; // Monday = 0
  x.setDate(x.getDate() - day);
  x.setHours(0, 0, 0, 0);
  return x;
}

function startOfMonth(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), 1);
  x.setHours(0, 0, 0, 0);
  return x;
}

function buildReport(inv: Inventory, kind: PeriodKind, customStart?: string, customEnd?: string): ReportData {
  const now = new Date();
  let start: Date; let end: Date; let prevStart: Date; let prevEnd: Date; let label: string;
  if (kind === 'week') {
    start = startOfWeek(now);
    end = now;
    prevStart = startOfWeek(daysAgo(7));
    prevEnd = new Date(start.getTime() - 1);
    label = `Week of ${start.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${now.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  } else if (kind === 'month') {
    start = startOfMonth(now);
    end = now;
    prevStart = startOfMonth(new Date(now.getFullYear(), now.getMonth() - 1, 1));
    prevEnd = new Date(start.getTime() - 1);
    label = now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  } else {
    start = customStart ? new Date(customStart + 'T00:00:00') : daysAgo(30);
    end = customEnd ? new Date(customEnd + 'T23:59:59') : now;
    const span = end.getTime() - start.getTime();
    prevStart = new Date(start.getTime() - span);
    prevEnd = new Date(start.getTime() - 1);
    label = `${start.toLocaleDateString()} – ${end.toLocaleDateString()}`;
  }

  const inRange = (d: string, s: Date, e: Date) => { const t = new Date(d).getTime(); return t >= s.getTime() && t <= e.getTime(); };
  const txs = inv.transactions.filter((t) => t.transaction_type === 'consumption' || t.transaction_type === 'waste' || t.transaction_type === 'donation');
  const current = txs.filter((t) => inRange(t.occurred_at, start, end));
  const prev = txs.filter((t) => inRange(t.occurred_at, prevStart, prevEnd));

  const rescuedTypes = ['consumption', 'donation'];
  const catOf = (t: (typeof txs)[number]) => inv.products.find((p) => p.id === t.product_id)?.category ?? 'Other';
  const nameOf = (t: (typeof txs)[number]) => inv.products.find((p) => p.id === t.product_id)?.name ?? 'Unknown product';

  const rescued = current.filter((t) => rescuedTypes.includes(t.transaction_type));
  const wasted = current.filter((t) => t.transaction_type === 'waste');
  const prevRescued = prev.filter((t) => rescuedTypes.includes(t.transaction_type));
  const prevWasted = prev.filter((t) => t.transaction_type === 'waste');

  const rescuedByCategory: Record<string, number> = {};
  rescued.forEach((t) => { const c = catOf(t); rescuedByCategory[c] = (rescuedByCategory[c] ?? 0) + t.quantity; });
  const wastedByCategory: Record<string, number> = {};
  wasted.forEach((t) => { const c = catOf(t); wastedByCategory[c] = (wastedByCategory[c] ?? 0) + t.quantity; });

  const nearExpiryRevenue = inv.sales
    .filter((s) => inRange(s.created_at, start, end))
    .filter((s) => {
      const batch = inv.batches.find((b) => b.id === s.batch_id);
      if (!batch) return false;
      // near-expiry sale: sold within 7 days of the batch expiry
      const diff = (new Date(batch.expiry_date + 'T00:00:00').getTime() - new Date(s.created_at).getTime()) / 86400000;
      return diff >= -0.5 && diff <= 7;
    })
    .reduce((sum, s) => sum + Number(s.revenue), 0);

  const wastedCost = wasted.reduce((sum, t) => sum + t.quantity * Number(t.unit_cost), 0);
  const estimatedSavedValue = rescued
    .filter((t) => t.transaction_type === 'consumption' || t.transaction_type === 'donation')
    .reduce((sum, t) => sum + t.quantity * Number(t.unit_cost), 0);

  const wastedByName: Record<string, number> = {};
  wasted.forEach((t) => { const n = nameOf(t); wastedByName[n] = (wastedByName[n] ?? 0) + t.quantity; });
  const topWasted = Object.entries(wastedByName).map(([name, qty]) => ({ name, qty })).sort((a, b) => b.qty - a.qty).slice(0, 5);

  const topRescuedCats = Object.entries(rescuedByCategory).map(([name, qty]) => ({ name, qty })).sort((a, b) => b.qty - a.qty).slice(0, 5);

  return {
    label,
    start, end,
    rescuedQty: rescued.reduce((s, t) => s + t.quantity, 0),
    wastedQty: wasted.reduce((s, t) => s + t.quantity, 0),
    rescuedByCategory, wastedByCategory,
    wastedCost,
    nearExpiryRevenue,
    estimatedSavedValue,
    prevWastedQty: prevWasted.reduce((s, t) => s + t.quantity, 0),
    prevRescuedQty: prevRescued.reduce((s, t) => s + t.quantity, 0),
    topWasted,
    topRescuedCats,
    count: current.length,
  };
}

export function ImpactReports({ inv }: { inv: Inventory }) {
  const [kind, setKind] = useState<PeriodKind>('week');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');

  const report = useMemo(() => buildReport(inv, kind, customStart || undefined, customEnd || undefined), [inv, kind, customStart, customEnd]);

  if (inv.loading) return <div className="flex justify-center py-20"><Spinner className="text-green-600" size={28} /></div>;

  const total = report.rescuedQty + report.wastedQty;
  const rescueRate = total > 0 ? Math.round((report.rescuedQty / total) * 100) : null;
  const wasteRate = total > 0 ? Math.round((report.wastedQty / total) * 100) : null;
  const wasteChange = report.prevWastedQty > 0
    ? Math.round(((report.prevWastedQty - report.wastedQty) / report.prevWastedQty) * 100)
    : null;
  const rescuedChange = report.prevRescuedQty > 0
    ? Math.round(((report.rescuedQty - report.prevRescuedQty) / report.prevRescuedQty) * 100)
    : null;

  const maxCat = Math.max(1, ...Object.values(report.wastedByCategory), ...Object.values(report.rescuedByCategory));

  const exportCsv = async () => {
    const rows = inv.transactions
      .filter((t) => ['consumption', 'waste', 'donation'].includes(t.transaction_type))
      .map((t) => ({
        date: t.occurred_at.slice(0, 10),
        product: inv.products.find((p) => p.id === t.product_id)?.name ?? '',
        category: inv.products.find((p) => p.id === t.product_id)?.category ?? '',
        type: t.transaction_type,
        quantity: t.quantity,
        unit_cost: t.unit_cost,
        reason: t.reason ?? '',
      }));
    const csv = ['date,product,category,type,quantity,unit_cost,reason', ...rows.map((r) => `${r.date},"${r.product}","${r.category}",${r.type},${r.quantity},${r.unit_cost},"${r.reason}"`)].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `expiresmart-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Impact Reports</h1>
          <p className="text-sm text-gray-500">Calculated from your actual recorded consumption, sales, donations and wastage.</p>
        </div>
        <Button variant="secondary" onClick={exportCsv}><Download size={15} /> Export CSV</Button>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        {([['week', 'This week'], ['month', 'This month'], ['custom', 'Custom range']] as const).map(([k, lbl]) => (
          <button
            key={k}
            onClick={() => setKind(k)}
            className={`px-4 py-2 rounded-xl text-sm font-medium transition ${kind === k ? 'bg-green-600 text-white shadow-sm' : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'}`}
          >
            {lbl}
          </button>
        ))}
        {kind === 'custom' && (
          <div className="flex items-center gap-2">
            <input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} className="rounded-xl border border-gray-200 px-3 py-2 text-sm" />
            <span className="text-gray-400 text-sm">to</span>
            <input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} className="rounded-xl border border-gray-200 px-3 py-2 text-sm" />
          </div>
        )}
      </div>

      {inv.transactions.filter((t) => ['consumption', 'waste', 'donation'].includes(t.transaction_type)).length === 0 ? (
        <Card>
          <EmptyState
            icon={<BarChart3 size={22} />}
            title="No impact data yet"
            description="Reports are built from real events — record consumption, wastage, donations or sales first, then come back to see your impact."
          />
        </Card>
      ) : (
        <>
          <div className="text-sm text-gray-500 flex items-center gap-2">
            <CalendarDays size={14} /> {report.label}
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatTile icon={<Recycle size={16} />} tone="success" label="Products rescued" value={report.rescuedQty} sub={`${rescueRate ?? '—'}% rescue rate`} />
            <StatTile icon={<Trash2 size={16} />} tone="danger" label="Products wasted" value={report.wastedQty} sub={`${wasteRate ?? '—'}% wastage rate`} />
            <StatTile icon={<PiggyBank size={16} />} tone="success" label="Est. value saved" value={`$${report.estimatedSavedValue.toFixed(2)}`} sub="cost of goods used/donated" />
            <StatTile icon={<TrendingDown size={16} />} tone="danger" label="Cost of waste" value={`$${report.wastedCost.toFixed(2)}`} sub="purchase cost discarded" />
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
            <StatTile icon={<TrendingUp size={16} />} tone="info" label="Near-expiry revenue" value={`$${report.nearExpiryRevenue.toFixed(2)}`} sub="sales within 7 days of expiry" />
            <StatTile
              icon={<TrendingDown size={16} />}
              tone={wasteChange === null ? 'neutral' : wasteChange >= 0 ? 'success' : 'warning'}
              label="Wastage vs previous"
              value={wasteChange === null ? '—' : `${wasteChange > 0 ? '+' : ''}${wasteChange}%`}
              sub={report.prevWastedQty > 0 ? `previous: ${report.prevWastedQty}` : 'no previous data'}
            />
            <StatTile
              icon={<TrendingUp size={16} />}
              tone={rescuedChange === null ? 'neutral' : rescuedChange >= 0 ? 'success' : 'warning'}
              label="Rescued vs previous"
              value={rescuedChange === null ? '—' : `${rescuedChange > 0 ? '+' : ''}${rescuedChange}%`}
              sub={report.prevRescuedQty > 0 ? `previous: ${report.prevRescuedQty}` : 'no previous data'}
            />
          </div>

          <div className="grid lg:grid-cols-2 gap-6">
            <Card>
              <h2 className="font-semibold text-gray-900 mb-4">Rescued by category</h2>
              <CategoryBars data={report.rescuedByCategory} max={maxCat} color="bg-green-500" />
            </Card>
            <Card>
              <h2 className="font-semibold text-gray-900 mb-4">Wasted by category</h2>
              <CategoryBars data={report.wastedByCategory} max={maxCat} color="bg-red-400" />
            </Card>
          </div>

          <div className="grid lg:grid-cols-2 gap-6">
            <Card>
              <h2 className="font-semibold text-gray-900 mb-3">Most frequently wasted</h2>
              {report.topWasted.length === 0 ? <p className="text-sm text-gray-400">Nothing wasted in this period. Great job!</p> : (
                <ul className="space-y-1.5">
                  {report.topWasted.map((w) => (
                    <li key={w.name} className="flex justify-between text-sm"><span className="text-gray-700">{w.name}</span><Badge className="bg-red-50 text-red-600 border-red-100">{w.qty}</Badge></li>
                  ))}
                </ul>
              )}
            </Card>
            <Card>
              <h2 className="font-semibold text-gray-900 mb-3">Top rescued categories</h2>
              {report.topRescuedCats.length === 0 ? <p className="text-sm text-gray-400">No rescue activity recorded yet.</p> : (
                <ul className="space-y-1.5">
                  {report.topRescuedCats.map((c) => (
                    <li key={c.name} className="flex justify-between text-sm"><span className="text-gray-700">{c.name}</span><Badge className="bg-green-50 text-green-600 border-green-100">{c.qty}</Badge></li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <Card className="bg-gradient-to-br from-green-600 to-emerald-700 text-white border-0">
            <h2 className="font-semibold mb-2">Period summary</h2>
            <p className="text-sm text-green-50 leading-relaxed">
              {report.wastedQty === 0 && report.rescuedQty > 0
                ? `Zero waste recorded this period — ${report.rescuedQty} units were used or donated in time. Keep planning around your Use First list to maintain this.`
                : report.wastedQty === 0
                  ? 'No rescue or waste recorded in this period yet.'
                  : wasteChange !== null && wasteChange > 0
                    ? `You wasted ${report.wastedQty} units this period — that's ${wasteChange}% less than the previous period. Most-wasted: ${report.topWasted[0]?.name ?? '—'}. Try buying smaller quantities of frequently wasted items.`
                    : wasteChange !== null
                      ? `You wasted ${report.wastedQty} units, ${Math.abs(wasteChange)}% more than the previous period. Watch ${report.topWasted[0]?.name ?? 'your top wasted item'} and adjust purchase sizes.`
                      : `You used or donated ${report.rescuedQty} units and wasted ${report.wastedQty}. There is no previous-period data to compare yet — keep recording to see trends.`}
            </p>
          </Card>
        </>
      )}
    </div>
  );
}

function StatTile({ icon, label, value, sub, tone }: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
  sub: string;
  tone: 'success' | 'danger' | 'warning' | 'info' | 'neutral';
}) {
  const tones = {
    success: 'text-green-600',
    danger: 'text-red-600',
    warning: 'text-amber-600',
    info: 'text-sky-600',
    neutral: 'text-gray-500',
  };
  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
      <div className="flex items-center gap-2 text-xs font-medium text-gray-500 uppercase tracking-wide">
        {icon} {label}
      </div>
      <div className={`mt-2 text-2xl font-bold ${tones[tone]}`}>{value}</div>
      <div className="text-xs text-gray-400 mt-1">{sub}</div>
    </div>
  );
}

function CategoryBars({ data, max, color }: { data: Record<string, number>; max: number; color: string }) {
  const entries = Object.entries(data).sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) return <p className="text-sm text-gray-400 py-4 text-center">No data for this period.</p>;
  return (
    <div className="space-y-2.5">
      {entries.map(([cat, qty]) => (
        <div key={cat}>
          <div className="flex justify-between text-xs text-gray-600 mb-1">
            <span>{cat}</span><span>{qty}</span>
          </div>
          <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
            <div className={`h-full rounded-full ${color} transition-all`} style={{ width: `${(qty / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}
