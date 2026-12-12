import { useEffect, useMemo, useState } from 'react';
import {
  Package, AlertTriangle, XCircle, DollarSign, TrendingUp, Plus, ChefHat, History,
  ShoppingCart, ScanLine, Recycle, Percent, Layers, MinusCircle,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { AppShell } from '@/components/AppShell';
import { Card, StatCard, Badge, Button, EmptyState, Spinner, Modal, Field, inputClass, Alert, useToast } from '@/components/ui';
import type { Inventory, ProductRow } from '@/lib/useInventory';
import { RISK_STYLES, RISK_LEVEL_STYLES, getExpiryInfo, formatDate, todayStr, addDaysStr } from '@/lib/intelligence';
import { CATEGORIES, UNITS, type Product } from '@/lib/types';
import { UseFirstRow, NotificationsView } from './HouseholdApp';
import { RescueChat } from './RescueChat';
import { ScanProductPage } from './ScanProduct';
import { SettingsPage } from './SettingsPage';
import { SurplusRescuePage } from './SurplusRescue';
import { FreshnessPage } from './FreshnessPage';
import { ReminderPopup } from './ReminderPopup';
import { MarketAnalyticsPage } from './MarketAnalytics';

export const BUSINESS_NAV = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'scan', label: 'Scan Product' },
  { id: 'terminal', label: 'Sales Terminal' },
  { id: 'history', label: 'Sales History' },
  { id: 'alerts', label: 'Expiry Alerts' },
  { id: 'risk', label: 'Risk Overview' },
  { id: 'discounts', label: 'Discounts' },
  { id: 'rescue', label: 'Rescue My Stock' },
  { id: 'surplus', label: 'Surplus Rescue' },
  { id: 'freshness', label: 'Freshness After Opening' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'market_ml', label: 'Demand & ML Insights' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'settings', label: 'Settings' },
];

export function BusinessApp({ inv }: { inv: Inventory }) {
  const [page, setPage] = useState('dashboard');
  const [focusProductId, setFocusProductId] = useState<string | null>(null);

  const openRescue = (productId: string) => {
    setFocusProductId(productId);
    setPage('rescue');
  };

  return (
    <AppShell nav={BUSINESS_NAV} active={page} onNavigate={setPage} notifications={inv.notifications} onMarkAllRead={inv.markAllNotificationsRead}>
      {!inv.loading && <ReminderPopup inv={inv} onViewProduct={setPage} />}
      {page === 'dashboard' && <BusinessDashboard inv={inv} onNavigate={setPage} onRescue={openRescue} />}
      {page === 'inventory' && <BusinessInventory inv={inv} onRescue={openRescue} />}
      {page === 'scan' && <ScanProductPage inv={inv} />}
      {page === 'terminal' && <SalesTerminal inv={inv} />}
      {page === 'history' && <SalesHistory inv={inv} />}
      {page === 'alerts' && <ExpiryAlerts inv={inv} onRescue={openRescue} />}
      {page === 'risk' && <RiskOverview inv={inv} onRescue={openRescue} />}
      {page === 'discounts' && <DiscountsView inv={inv} />}
      {page === 'rescue' && <RescueChat rows={inv.rows} focusProductId={focusProductId} onClearFocus={() => setFocusProductId(null)} />}
      {page === 'surplus' && <SurplusRescuePage inv={inv} />}
      {page === 'freshness' && <FreshnessPage inv={inv} onRescue={openRescue} />}
      {page === 'analytics' && <Analytics inv={inv} />}
      {page === 'market_ml' && <MarketAnalyticsPage />}
      {page === 'notifications' && <NotificationsView inv={inv} />}
      {page === 'settings' && <SettingsPage inv={inv} />}
    </AppShell>
  );
}

// ---------- Dashboard ----------

function BusinessDashboard({ inv, onNavigate, onRescue }: { inv: Inventory; onNavigate: (p: string) => void; onRescue: (id: string) => void }) {
  const withStock = inv.rows.filter((r) => r.totalRemaining > 0);
  const expiring = withStock.filter((r) => r.nextExpiry && getExpiryInfo(r.nextExpiry).daysLeft >= 0 && getExpiryInfo(r.nextExpiry).daysLeft <= 7);
  const expiredCount = inv.batches.filter((b) => Number(b.remaining_quantity) > 0 && b.expiry_date < todayStr()).length;
  const highRisk = inv.rows.filter((r) => r.risk && (r.risk.level === 'high' || r.risk.level === 'critical') && r.totalRemaining > 0);
  const lowStock = inv.rows.filter((r) => r.isLowStock);
  const totalValue = inv.rows.reduce((s, r) => s + r.inventoryValue, 0);
  const revenue = inv.sales.reduce((s, x) => s + Number(x.revenue), 0);
  const revenue7d = inv.sales.filter((s) => new Date(s.created_at).getTime() > Date.now() - 7 * 86400000).reduce((s, x) => s + Number(x.revenue), 0);
  const rescuedQty = inv.transactions.filter((t) => ['consumption', 'donation'].includes(t.transaction_type)).reduce((s, t) => s + t.quantity, 0);
  const wastedQty = inv.transactions.filter((t) => t.transaction_type === 'waste').reduce((s, t) => s + t.quantity, 0);

  if (inv.loading) return <div className="flex justify-center py-20"><Spinner className="text-green-600" size={28} /></div>;
  if (inv.error) return <Alert kind="error">{inv.error}</Alert>;

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Business dashboard</h1>
        <p className="text-sm text-gray-500">Inventory health, risk and recovery at a glance.</p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard icon={<Package size={14} />} label="Products" value={inv.rows.length} onClick={() => onNavigate('inventory')} />
        <StatCard icon={<Layers size={14} />} label="Stock units" value={Math.round(inv.rows.reduce((s, r) => s + r.totalRemaining, 0) * 10) / 10} />
        <StatCard icon={<DollarSign size={14} />} label="Inventory value" value={`$${totalValue.toFixed(0)}`} tone="info" />
        <StatCard icon={<TrendingUp size={14} />} label="Revenue (7d)" value={`$${revenue7d.toFixed(0)}`} tone="success" onClick={() => onNavigate('analytics')} />
        <StatCard icon={<ClockIcon />} label="Expiring ≤7d" value={expiring.length} tone="warning" onClick={() => onNavigate('alerts')} />
        <StatCard icon={<XCircle size={14} />} label="Expired batches" value={expiredCount} tone="danger" onClick={() => onNavigate('alerts')} />
        <StatCard icon={<AlertTriangle size={14} />} label="High risk" value={highRisk.length} tone="danger" onClick={() => onNavigate('risk')} />
        <StatCard icon={<ShoppingCart size={14} />} label="Low stock" value={lowStock.length} tone="warning" onClick={() => onNavigate('inventory')} />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        <StatCard icon={<Recycle size={14} />} label="Products rescued" value={rescuedQty} tone="success" />
        <StatCard icon={<TrashIcon />} label="Products wasted" value={wastedQty} tone="danger" />
        <StatCard icon={<DollarSign size={14} />} label="Total revenue" value={`$${revenue.toFixed(0)}`} tone="success" onClick={() => onNavigate('analytics')} />
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <Card>
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-gray-900">Needs attention</h2>
            <Button variant="ghost" onClick={() => onNavigate('risk')}>Risk overview</Button>
          </div>
          {highRisk.length === 0 && expiring.length === 0 ? (
            <p className="text-sm text-gray-400 py-4 text-center">Nothing urgent. Inventory looks healthy.</p>
          ) : (
            <div className="space-y-2">
              {[...highRisk, ...expiring.filter((e) => !highRisk.includes(e))].slice(0, 5).map((r) => (
                <UseFirstRow key={r.product.id} row={r} onRescue={onRescue} compact />
              ))}
            </div>
          )}
        </Card>

        <Card>
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-gray-900">Quick actions</h2>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <QuickAction icon={<ScanLine size={18} />} label="Scan product" onClick={() => onNavigate('scan')} />
            <QuickAction icon={<ShoppingCart size={18} />} label="Sales terminal" onClick={() => onNavigate('terminal')} />
            <QuickAction icon={<Percent size={18} />} label="Discounts" onClick={() => onNavigate('discounts')} />
            <QuickAction icon={<Plus size={18} />} label="Add product" onClick={() => onNavigate('inventory')} />
            <QuickAction icon={<TrendingUp size={18} />} label="Demand & ML Insights" onClick={() => onNavigate('market_ml')} />
          </div>
        </Card>
      </div>
    </div>
  );
}

function ClockIcon() { return <TrendingUp size={14} />; }
function TrashIcon() { return <MinusCircle size={14} />; }

function QuickAction({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex flex-col items-center gap-2 rounded-xl border border-gray-100 bg-gray-50 py-4 text-sm font-medium text-gray-700 hover:border-green-300 hover:bg-green-50 transition">
      <span className="text-green-600">{icon}</span>
      {label}
    </button>
  );
}

// ---------- Inventory ----------

function BusinessInventory({ inv, onRescue }: { inv: Inventory; onRescue: (id: string) => void }) {
  const [addOpen, setAddOpen] = useState(false);
  const [editProduct, setEditProduct] = useState<Product | null>(null);

  return (
    <div className="max-w-5xl space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Inventory</h1>
          <p className="text-sm text-gray-500">{inv.rows.length} products · {inv.batches.length} batches</p>
        </div>
        <Button onClick={() => setAddOpen(true)}><Plus size={16} /> Add product</Button>
      </div>

      {inv.loading ? (
        <div className="flex justify-center py-16"><Spinner className="text-green-600" size={24} /></div>
      ) : inv.rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Package size={22} />}
            title="No products yet"
            description="Add products and batches to track expiry, risk and sales. Use Scan Product to add via barcode."
            action={<Button onClick={() => setAddOpen(true)}><Plus size={16} /> Add your first product</Button>}
          />
        </Card>
      ) : (
        <div className="space-y-3">
          {inv.rows.map((r) => (
            <BusinessProductCard key={r.product.id} row={r} inv={inv} onRescue={onRescue} onEdit={() => setEditProduct(r.product)} />
          ))}
        </div>
      )}

      <BusinessProductModal open={addOpen} onClose={() => setAddOpen(false)} inv={inv} />
      <BusinessProductModal open={!!editProduct} onClose={() => setEditProduct(null)} inv={inv} existing={editProduct} />
    </div>
  );
}

function BusinessProductCard({ row, inv, onRescue, onEdit }: { row: ProductRow; inv: Inventory; onRescue: (id: string) => void; onEdit: () => void }) {
  const { showToast } = useToast();
  const [batchOpen, setBatchOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const info = row.nextExpiry ? getExpiryInfo(row.nextExpiry) : null;

  return (
    <Card>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-semibold text-gray-900">{row.product.name}</h3>
            {row.product.brand && <span className="text-xs text-gray-400">{row.product.brand}</span>}
            <Badge className="bg-gray-100 text-gray-600 border-gray-200">{row.product.category}</Badge>
            {row.product.barcode && <span className="text-xs text-gray-400 font-mono">{row.product.barcode}</span>}
            {row.product.is_medicine && <Badge className="bg-blue-50 text-blue-700 border-blue-200">Medicine</Badge>}
            {info && <Badge className={RISK_STYLES[info.level].badge}>{info.label}</Badge>}
            {row.risk && <Badge className={RISK_LEVEL_STYLES[row.risk.level]}>Risk {row.risk.score}</Badge>}
            {row.isLowStock && <Badge className="bg-amber-50 text-amber-700 border-amber-200">Low stock</Badge>}
          </div>
          <div className="text-sm text-gray-500 mt-1">
            {row.totalRemaining} {row.product.unit} in stock · value ${row.inventoryValue.toFixed(2)}
          </div>
          {row.risk && <div className="text-xs text-gray-500 mt-1">{row.risk.reasons.join(' · ')}</div>}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="secondary" onClick={() => setBatchOpen(true)}><Plus size={14} /> Batch</Button>
          <Button variant="secondary" onClick={() => setAdjustOpen(true)}>Adjust</Button>
          <Button variant="primary" onClick={() => onRescue(row.product.id)}><ChefHat size={15} /> Rescue</Button>
          <Button variant="ghost" onClick={onEdit}>Edit</Button>
          <Button
            variant="ghost"
            className="!text-red-500 hover:!bg-red-50"
            onClick={async () => {
              const res = await inv.deleteProduct(row.product.id);
              if (res.error) showToast('error', res.error);
            }}
          >
            Delete
          </Button>
        </div>
      </div>

      <div className="mt-3 border-t border-gray-50 pt-3 space-y-1">
        {row.batches.map((b) => {
          const bi = getExpiryInfo(b.expiry_date);
          const isExpired = b.expiry_date < todayStr();
          return (
            <div key={b.id} className="flex items-center justify-between gap-2 text-xs bg-gray-50 rounded-lg px-3 py-2 flex-wrap">
              <span className="text-gray-600">
                Batch <strong>{b.batch_number ?? '—'}</strong> · expires {formatDate(b.expiry_date)}
                {b.manufacturing_date ? ` · mfg ${formatDate(b.manufacturing_date)}` : ''}
              </span>
              <span className="flex items-center gap-2">
                <Badge className={RISK_STYLES[bi.level].badge}>{bi.label}</Badge>
                {isExpired && Number(b.remaining_quantity) > 0 && <Badge className="bg-blue-50 text-blue-700 border-blue-200">Cannot be sold</Badge>}
                <span className="font-medium text-gray-800">{b.remaining_quantity}/{b.initial_quantity} {row.product.unit}</span>
                <span className="text-gray-400">${Number(b.selling_price).toFixed(2)}/{row.product.unit}</span>
                {Number(b.remaining_quantity) > 0 && !isExpired && (
                  <button
                    className="text-green-600 hover:underline font-medium"
                    onClick={async () => {
                      const res = await inv.recordWaste(row.product.id, Number(b.remaining_quantity), 'Expired — recorded as wastage', b.id);
                      if (res.error) showToast('error', res.error);
                      else showToast('success', 'Expired stock recorded as wastage');
                    }}
                  >
                    Record wastage
                  </button>
                )}
              </span>
            </div>
          );
        })}
      </div>

      <BatchModal open={batchOpen} onClose={() => setBatchOpen(false)} row={row} inv={inv} />
      <AdjustModal open={adjustOpen} onClose={() => setAdjustOpen(false)} row={row} inv={inv} />
    </Card>
  );
}

function BatchModal({ open, onClose, row, inv }: { open: boolean; onClose: () => void; row: ProductRow; inv: Inventory }) {
  const { showToast } = useToast();
  const [batchNumber, setBatchNumber] = useState('');
  const [mfgDate, setMfgDate] = useState('');
  const [expiry, setExpiry] = useState(addDaysStr(14));
  const [qty, setQty] = useState('10');
  const [cost, setCost] = useState('');
  const [price, setPrice] = useState('');
  const [error, setError] = useState('');

  return (
    <Modal open={open} onClose={onClose} title={`Add batch — ${row.product.name}`}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Batch / lot number">
            <input className={inputClass} value={batchNumber} onChange={(e) => setBatchNumber(e.target.value)} placeholder="e.g. LOT-2041" />
          </Field>
          <Field label="Manufacturing date (optional)">
            <input type="date" className={inputClass} value={mfgDate} onChange={(e) => setMfgDate(e.target.value)} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Expiry date">
            <input type="date" className={inputClass} value={expiry} onChange={(e) => setExpiry(e.target.value)} />
          </Field>
          <Field label={`Quantity (${row.product.unit})`}>
            <input type="number" min="0" step="any" className={inputClass} value={qty} onChange={(e) => setQty(e.target.value)} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Purchase price per unit">
            <input type="number" min="0" step="any" className={inputClass} value={cost} onChange={(e) => setCost(e.target.value)} placeholder="0.00" />
          </Field>
          <Field label="Selling price per unit">
            <input type="number" min="0" step="any" className={inputClass} value={price} onChange={(e) => setPrice(e.target.value)} placeholder="0.00" />
          </Field>
        </div>
        {error && <Alert kind="error">{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button
            onClick={async () => {
              const res = await inv.addBatch(row.product.id, {
                batchNumber, manufacturingDate: mfgDate || undefined, expiryDate: expiry,
                quantity: Number(qty), purchasePrice: Number(cost) || 0, sellingPrice: Number(price) || 0,
              });
              if (res.error) { setError(res.error); return; }
              showToast('success', 'Batch added');
              onClose();
            }}
          >
            Add batch
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function AdjustModal({ open, onClose, row, inv }: { open: boolean; onClose: () => void; row: ProductRow; inv: Inventory }) {
  const { showToast } = useToast();
  const [type, setType] = useState<'waste' | 'donation' | 'consumption' | 'adjustment'>('waste');
  const [qty, setQty] = useState('1');
  const [reason, setReason] = useState('');
  const [batchId, setBatchId] = useState('');

  const reasons: Record<string, string[]> = {
    waste: ['Damaged', 'Spoiled', 'Expired', 'Contaminated'],
    donation: ['Eligible surplus donation'],
    consumption: ['Internal use / staff'],
    adjustment: ['Stock count correction', 'Return to supplier', 'Theft / loss'],
  };

  return (
    <Modal open={open} onClose={onClose} title={`Adjust stock — ${row.product.name}`}>
      <div className="space-y-4">
        <Field label="Adjustment type">
          <select className={inputClass} value={type} onChange={(e) => { setType(e.target.value as typeof type); setReason(''); }}>
            <option value="waste">Wastage / spoilage</option>
            <option value="donation">Donation</option>
            <option value="consumption">Internal consumption</option>
            <option value="adjustment">Correction / other</option>
          </select>
        </Field>
        <Field label="Batch">
          <select className={inputClass} value={batchId} onChange={(e) => setBatchId(e.target.value)}>
            <option value="">Auto (earliest expiry first)</option>
            {row.batches.filter((b) => Number(b.remaining_quantity) > 0).map((b) => (
              <option key={b.id} value={b.id}>Batch {b.batch_number ?? '—'} · expires {b.expiry_date} · {b.remaining_quantity} left</option>
            ))}
          </select>
        </Field>
        <Field label={`Quantity (${row.product.unit})`}>
          <input type="number" min="0" step="any" className={inputClass} value={qty} onChange={(e) => setQty(e.target.value)} />
        </Field>
        <Field label="Reason">
          <select className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="">Select reason…</option>
            {reasons[type].map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button
            variant={type === 'waste' ? 'danger' : 'primary'}
            onClick={async () => {
              const q = Number(qty);
              if (!(q > 0)) { showToast('error', 'Enter a quantity greater than zero'); return; }
              let res: { error: string | null };
              if (type === 'waste') res = await inv.recordWaste(row.product.id, q, reason || 'Adjustment', batchId || undefined);
              else if (type === 'donation') res = await inv.recordDonation(row.product.id, q, batchId || undefined);
              else res = await inv.recordConsumption(row.product.id, q, batchId || undefined);
              if (res.error) { showToast('error', res.error); return; }
              showToast('success', 'Stock adjusted');
              onClose();
            }}
          >
            Apply adjustment
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// ---------- Business product modal ----------

function BusinessProductModal({ open, onClose, inv, existing }: { open: boolean; onClose: () => void; inv: Inventory; existing?: Product | null }) {
  const { showToast } = useToast();
  const [name, setName] = useState(existing?.name ?? '');
  const [category, setCategory] = useState(existing?.category ?? 'Dairy');
  const [brand, setBrand] = useState(existing?.brand ?? '');
  const [barcode, setBarcode] = useState(existing?.barcode ?? '');
  const [unit, setUnit] = useState(existing?.unit ?? 'pcs');
  const [isMedicine, setIsMedicine] = useState(existing?.is_medicine ?? false);
  const [minThreshold, setMinThreshold] = useState(String(existing?.min_threshold ?? 5));
  const [batchNumber, setBatchNumber] = useState('');
  const [expiry, setExpiry] = useState(addDaysStr(30));
  const [qty, setQty] = useState('20');
  const [cost, setCost] = useState('');
  const [price, setPrice] = useState('');
  const [reminderDays, setReminderDays] = useState<string>(existing?.reminder_days != null ? String(existing.reminder_days) : '');
  const [remindersEnabled, setRemindersEnabled] = useState(existing?.reminders_enabled ?? true);
  const [storageInstructions, setStorageInstructions] = useState(existing?.storage_instructions ?? '');
  const [error, setError] = useState('');
  const isEdit = !!existing;

  const submit = async () => {
    setError('');
    if (isEdit && existing) {
      const res = await inv.updateProduct(existing.id, {
        name: name.trim(), category, brand: brand || null, barcode: barcode || null, unit,
        is_medicine: isMedicine, min_threshold: Number(minThreshold) || 0,
        reminder_days: reminderDays === '' ? null : Number(reminderDays),
        reminders_enabled: remindersEnabled,
        storage_instructions: storageInstructions.trim() || null,
      });
      if (res.error) { setError(res.error); return; }
      showToast('success', 'Product updated');
      onClose();
    } else {
      const res = await inv.addProduct({
        name, category, brand, barcode, unit, isMedicine,
        minThreshold: Number(minThreshold) || 0,
        storageInstructions: storageInstructions.trim() || undefined,
        batch: {
          batchNumber, expiryDate: expiry, quantity: Number(qty),
          purchasePrice: Number(cost) || 0, sellingPrice: Number(price) || 0,
        },
      });
      if (res.error) { setError(res.error); return; }
      showToast('success', `${name.trim()} added`);
      onClose();
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={isEdit ? 'Edit product' : 'Add business product'} wide>
      <div className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Product name">
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Fresh milk 1L" />
          </Field>
          <Field label="Barcode / product ID (optional)">
            <input className={inputClass} value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder="e.g. 5901234123457" />
          </Field>
        </div>
        <div className="grid sm:grid-cols-3 gap-3">
          <Field label="Category">
            <select className={inputClass} value={category} onChange={(e) => setCategory(e.target.value)}>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Unit">
            <select className={inputClass} value={unit} onChange={(e) => setUnit(e.target.value)}>
              {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </Field>
          <Field label="Brand">
            <input className={inputClass} value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="e.g. Acme" />
          </Field>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Low-stock threshold">
            <input type="number" min="0" step="any" className={inputClass} value={minThreshold} onChange={(e) => setMinThreshold(e.target.value)} />
          </Field>
          <label className="flex items-center gap-2 mt-6 text-sm text-gray-700">
            <input type="checkbox" checked={isMedicine} onChange={(e) => setIsMedicine(e.target.checked)} className="w-4 h-4 accent-green-600" />
            Medicine (expired stock is quarantined, never sold)
          </label>
        </div>

        {isEdit && (
          <div className="rounded-xl bg-gray-50 border border-gray-100 p-4 space-y-3">
            <div className="text-sm font-medium text-gray-700">Reminder settings</div>
            <div className="grid sm:grid-cols-2 gap-3 items-end">
              <Field label="Remind me before expiry">
                <select
                  className={inputClass}
                  value={reminderDays}
                  onChange={(e) => setReminderDays(e.target.value)}
                >
                  <option value="">Use account default</option>
                  {[1, 2, 3, 7, 14, 30].map((d) => <option key={d} value={d}>{d} days before</option>)}
                  <option value="-1">No reminder</option>
                </select>
              </Field>
              <label className="flex items-center gap-2 text-sm text-gray-700 pb-2">
                <input type="checkbox" checked={remindersEnabled} onChange={(e) => setRemindersEnabled(e.target.checked)} className="w-4 h-4 accent-green-600" />
                Reminders enabled for this product
              </label>
            </div>
            <Field label="Storage instructions (optional)" hint="Shown on the freshness page after opening">
              <input className={inputClass} value={storageInstructions} onChange={(e) => setStorageInstructions(e.target.value)} placeholder="e.g. Refrigerate after opening" />
            </Field>
          </div>
        )}

        {!isEdit && (
          <div className="rounded-xl bg-gray-50 border border-gray-100 p-4 space-y-3">
            <div className="text-sm font-medium text-gray-700">First batch</div>
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Batch / lot number">
                <input className={inputClass} value={batchNumber} onChange={(e) => setBatchNumber(e.target.value)} placeholder="e.g. LOT-2041" />
              </Field>
              <Field label="Expiry date">
                <input type="date" className={inputClass} value={expiry} onChange={(e) => setExpiry(e.target.value)} />
              </Field>
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              <Field label="Quantity">
                <input type="number" min="0" step="any" className={inputClass} value={qty} onChange={(e) => setQty(e.target.value)} />
              </Field>
              <Field label="Purchase price/unit">
                <input type="number" min="0" step="any" className={inputClass} value={cost} onChange={(e) => setCost(e.target.value)} placeholder="0.00" />
              </Field>
              <Field label="Selling price/unit">
                <input type="number" min="0" step="any" className={inputClass} value={price} onChange={(e) => setPrice(e.target.value)} placeholder="0.00" />
              </Field>
            </div>
          </div>
        )}

        {error && <Alert kind="error">{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={submit}>{isEdit ? 'Save changes' : 'Add product'}</Button>
        </div>
      </div>
    </Modal>
  );
}

// ---------- Sales Terminal ----------

function SalesTerminal({ inv }: { inv: Inventory }) {
  const { showToast } = useToast();
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<{ row: ProductRow; qty: number; batchId?: string }[]>([]);
  const [batchPick, setBatchPick] = useState<{ row: ProductRow } | null>(null);

  const sellable = inv.rows.filter((r) => {
    const hasSellable = r.batches.some((b) => Number(b.remaining_quantity) > 0 && b.expiry_date >= todayStr());
    return hasSellable && (r.product.name.toLowerCase().includes(search.toLowerCase()) || (r.product.barcode ?? '').includes(search));
  });

  const addToCart = (row: ProductRow, qty: number, batchId?: string) => {
    const qtyNum = Number(qty);
    if (!(qtyNum > 0)) { showToast('error', 'Quantity must be greater than zero'); return; }
    setCart((c) => {
      const i = c.findIndex((x) => x.row.product.id === row.product.id && x.batchId === batchId);
      if (i >= 0) {
        const next = [...c];
        next[i] = { ...next[i], qty: next[i].qty + qtyNum };
        return next;
      }
      return [...c, { row, qty: qtyNum, batchId }];
    });
    setBatchPick(null);
  };

  const checkout = async () => {
    for (const item of cart) {
      const res = await inv.sell(item.row.product.id, item.qty, item.batchId);
      if (res.error) { showToast('error', `${item.row.product.name}: ${res.error}`); return; }
    }
    showToast('success', `Sale complete — ${cart.length} item${cart.length === 1 ? '' : 's'} deducted (FEFO)`);
    setCart([]);
  };

  const total = cart.reduce((s, c) => {
    const cheapest = c.row.batches.filter((b) => Number(b.remaining_quantity) > 0 && b.expiry_date >= todayStr())
      .sort((a, b) => a.expiry_date.localeCompare(b.expiry_date))[0];
    return s + c.qty * Number(cheapest?.selling_price ?? 0);
  }, 0);

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Smart Sales Terminal</h1>
        <p className="text-sm text-gray-500">Stock is deducted first-expired-first-out (FEFO). Expired batches are blocked from sale.</p>
      </div>

      <div className="grid lg:grid-cols-5 gap-6">
        <div className="lg:col-span-3 space-y-3">
          <input className={inputClass} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search products by name or barcode…" />
          {sellable.length === 0 ? (
            <Card><EmptyState icon={<ShoppingCart size={22} />} title="Nothing sellable found" description="No products with unexpired stock match your search." /></Card>
          ) : (
            sellable.map((r) => {
              const fefoBatch = r.batches.filter((b) => Number(b.remaining_quantity) > 0 && b.expiry_date >= todayStr())
                .sort((a, b) => a.expiry_date.localeCompare(b.expiry_date))[0];
              return (
                <Card key={r.product.id}>
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div>
                      <div className="font-medium text-gray-900">{r.product.name}</div>
                      <div className="text-xs text-gray-500">
                        {r.totalRemaining} {r.product.unit} available · FEFO batch expires {formatDate(fefoBatch?.expiry_date)} · ${Number(fefoBatch?.selling_price ?? 0).toFixed(2)}/{r.product.unit}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button variant="primary" onClick={() => addToCart(r, 1)}><Plus size={14} /> Add 1</Button>
                      {r.batches.filter((b) => Number(b.remaining_quantity) > 0).length > 1 && (
                        <Button variant="secondary" onClick={() => setBatchPick({ row: r })}>Pick batch</Button>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })
          )}
        </div>

        <div className="lg:col-span-2">
          <Card className="sticky top-20">
            <h2 className="font-semibold text-gray-900 mb-3">Current sale</h2>
            {cart.length === 0 ? (
              <p className="text-sm text-gray-400 py-6 text-center">Cart is empty. Add products to start a sale.</p>
            ) : (
              <div className="space-y-2 mb-4">
                {cart.map((c) => (
                  <div key={c.row.product.id} className="flex items-center justify-between text-sm">
                    <div>
                      <div className="font-medium text-gray-800">{c.row.product.name}</div>
                      <div className="text-xs text-gray-400">{c.qty} × ${Number(c.row.batches.filter((b) => Number(b.remaining_quantity) > 0 && b.expiry_date >= todayStr()).sort((a, b) => a.expiry_date.localeCompare(b.expiry_date))[0]?.selling_price ?? 0).toFixed(2)}</div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button className="px-1.5 rounded-lg hover:bg-gray-100 text-gray-500" onClick={() => setCart((cs) => cs.map((x) => x.row.product.id === c.row.product.id ? { ...x, qty: Math.max(1, x.qty - 1) } : x).filter((x) => x.qty > 0))}>−</button>
                      <button className="px-1.5 rounded-lg hover:bg-gray-100 text-gray-500" onClick={() => setCart((cs) => cs.map((x) => x.row.product.id === c.row.product.id ? { ...x, qty: x.qty + 1 } : x))}>+</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="flex items-center justify-between border-t border-gray-100 pt-3 mb-4">
              <span className="text-sm font-medium text-gray-600">Total</span>
              <span className="text-xl font-bold text-gray-900">${total.toFixed(2)}</span>
            </div>
            <Button className="w-full" onClick={checkout} disabled={cart.length === 0}>Complete sale</Button>
          </Card>
        </div>
      </div>

      {batchPick && (
        <Modal open onClose={() => setBatchPick(null)} title={`Choose batch — ${batchPick.row.product.name}`}>
          <div className="space-y-2">
            {batchPick.row.batches.filter((b) => Number(b.remaining_quantity) > 0).sort((a, b) => a.expiry_date.localeCompare(b.expiry_date)).map((b, i) => {
              const bi = getExpiryInfo(b.expiry_date);
              return (
                <div key={b.id} className="flex items-center justify-between rounded-xl border border-gray-100 px-3 py-2.5">
                  <div>
                    <div className="text-sm font-medium text-gray-900">Batch {b.batch_number ?? '—'} {i === 0 && <Badge className="bg-green-50 text-green-700 border-green-200">FEFO pick</Badge>}</div>
                    <div className="text-xs text-gray-400">{b.remaining_quantity} left · expires {formatDate(b.expiry_date)} · ${Number(b.selling_price).toFixed(2)}</div>
                  </div>
                  <Badge className={RISK_STYLES[bi.level].badge}>{bi.label}</Badge>
                  <Button variant="secondary" onClick={() => addToCart(batchPick.row, 1, b.id)}>Select</Button>
                </div>
              );
            })}
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------- Sales History ----------

function SalesHistory({ inv }: { inv: Inventory }) {
  const nameOf = (id: string | null) => inv.products.find((p) => p.id === id)?.name ?? 'Unknown';
  const total = inv.sales.reduce((s, x) => s + Number(x.revenue), 0);
  return (
    <div className="max-w-3xl space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Sales History</h1>
          <p className="text-sm text-gray-500">{inv.sales.length} sales · ${total.toFixed(2)} total revenue</p>
        </div>
      </div>
      <Card className="p-0 overflow-hidden">
        {inv.sales.length === 0 ? (
          <EmptyState icon={<History size={22} />} title="No sales yet" description="Complete a sale in the Sales Terminal and it will appear here." />
        ) : (
          <div className="divide-y divide-gray-50">
            {inv.sales.map((s) => (
              <div key={s.id} className="flex items-center justify-between px-4 py-3">
                <div>
                  <div className="text-sm font-medium text-gray-900">{nameOf(s.product_id)}</div>
                  <div className="text-xs text-gray-400">
                    {s.quantity} units × ${Number(s.unit_price).toFixed(2)} · {new Date(s.created_at).toLocaleString()}
                  </div>
                </div>
                <span className="font-semibold text-green-600">${Number(s.revenue).toFixed(2)}</span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

// ---------- Expiry Alerts ----------

function ExpiryAlerts({ inv, onRescue }: { inv: Inventory; onRescue: (id: string) => void }) {
  const alertRows = inv.rows
    .filter((r) => r.totalRemaining > 0 && r.nextExpiry)
    .map((r) => ({ r, info: getExpiryInfo(r.nextExpiry!) }))
    .filter(({ info }) => info.level !== 'safe')
    .sort((a, b) => a.info.daysLeft - b.info.daysLeft);

  return (
    <div className="max-w-3xl space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Expiry Alerts</h1>
        <p className="text-sm text-gray-500">Products requiring attention, most urgent first.</p>
      </div>
      {alertRows.length === 0 ? (
        <Card><EmptyState icon={<Package size={22} />} title="No expiry alerts" description="Nothing is expiring within 30 days. Keep it up!" /></Card>
      ) : (
        <div className="space-y-2">
          {alertRows.map(({ r }) => <UseFirstRow key={r.product.id} row={r} onRescue={onRescue} />)}
        </div>
      )}
    </div>
  );
}

// ---------- Risk Overview ----------

function RiskOverview({ inv, onRescue }: { inv: Inventory; onRescue: (id: string) => void }) {
  const scored = inv.rows
    .filter((r) => r.risk && r.totalRemaining > 0)
    .sort((a, b) => (b.risk?.score ?? 0) - (a.risk?.score ?? 0));

  const counts = { low: 0, medium: 0, high: 0, critical: 0 };
  scored.forEach((r) => { counts[r.risk!.level]++; });

  return (
    <div className="max-w-3xl space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Risk Overview</h1>
        <p className="text-sm text-gray-500">
          Deterministic expiry-risk scores (0–100) from shelf life, stock level and movement pace. This is an inventory risk score, not a food-safety prediction.
        </p>
      </div>

      <div className="grid grid-cols-4 gap-3">
        {(['critical', 'high', 'medium', 'low'] as const).map((lvl) => (
          <div key={lvl} className={`rounded-2xl p-4 text-center ${RISK_LEVEL_STYLES[lvl]}`}>
            <div className="text-2xl font-bold capitalize">{lvl}</div>
            <div className="text-sm">{counts[lvl]} products</div>
          </div>
        ))}
      </div>

      {scored.length === 0 ? (
        <Card><EmptyState icon={<AlertTriangle size={22} />} title="No risk data" description="Add products with stock to see their risk scores." /></Card>
      ) : (
        <div className="space-y-2">
          {scored.map((r) => (
            <Card key={r.product.id}>
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-semibold text-gray-900">{r.product.name}</h3>
                    <Badge className={RISK_LEVEL_STYLES[r.risk!.level]}>{r.risk!.level} risk</Badge>
                    {r.product.is_medicine && <Badge className="bg-blue-50 text-blue-700 border-blue-200">Medicine</Badge>}
                  </div>
                  <ul className="mt-1.5 space-y-0.5">
                    {r.risk!.reasons.map((reason, i) => (
                      <li key={i} className="text-xs text-gray-500">• {reason}</li>
                    ))}
                  </ul>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right">
                    <div className="text-2xl font-bold text-gray-900">{r.risk!.score}</div>
                    <div className="text-[11px] text-gray-400">/ 100</div>
                  </div>
                  <Button variant="primary" onClick={() => onRescue(r.product.id)}><ChefHat size={14} /> Rescue</Button>
                </div>
              </div>
              <div className="mt-3 h-2 rounded-full bg-gray-100 overflow-hidden">
                <div
                  className={`h-full rounded-full ${r.risk!.score >= 75 ? 'bg-red-500' : r.risk!.score >= 50 ? 'bg-orange-500' : r.risk!.score >= 25 ? 'bg-amber-400' : 'bg-green-500'}`}
                  style={{ width: `${r.risk!.score}%` }}
                />
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- Discounts ----------

function DiscountsView({ inv }: { inv: Inventory }) {
  const { showToast } = useToast();
  const [dismissed, setDismissed] = useState<Record<string, boolean>>({});

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase
        .from('discount_recommendations')
        .select('batch_id, status')
        .in('status', ['approved', 'rejected']);
      if (error) { showToast('error', error.message); return; }
      if (data) {
        const map: Record<string, boolean> = {};
        for (const r of data as { batch_id: string; status: string }[]) map[r.batch_id] = true;
        setDismissed(map);
      }
    })();
  }, [showToast]);

  const suggestions = inv.computeSuggestionsForBatches().filter(({ batch }) => !dismissed[batch.id]);

  const apply = async (batchId: string, percent: number, reason: string, currentPrice: number) => {
    const suggested = Math.round(currentPrice * (1 - percent / 100) * 100) / 100;
    const res = await inv.updateBatch(batchId, { selling_price: suggested });
    if (res.error) { showToast('error', res.error); return; }
    const { error: recErr } = await supabase.from('discount_recommendations').upsert(
      { batch_id: batchId, suggested_discount_percent: percent, reason, suggested_price: suggested, status: 'approved' },
      { onConflict: 'user_id,batch_id' },
    );
    if (recErr) { showToast('error', recErr.message); return; }
    showToast('success', `Discount applied — new price $${suggested.toFixed(2)}`);
    setDismissed((d) => ({ ...d, [batchId]: true }));
  };

  const reject = async (batchId: string, percent: number, reason: string, currentPrice: number) => {
    const suggested = Math.round(currentPrice * (1 - percent / 100) * 100) / 100;
    const { error: recErr } = await supabase.from('discount_recommendations').upsert(
      { batch_id: batchId, suggested_discount_percent: percent, reason, suggested_price: suggested, status: 'rejected' },
      { onConflict: 'user_id,batch_id' },
    );
    if (recErr) { showToast('error', recErr.message); return; }
    showToast('info', 'Discount suggestion dismissed');
    setDismissed((d) => ({ ...d, [batchId]: true }));
  };

  return (
    <div className="max-w-3xl space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Discount Recommendations</h1>
        <p className="text-sm text-gray-500">
          Rule-based suggestions for eligible near-expiry stock. You approve or reject each one — nothing is discounted automatically. Expired products, medicines and restricted categories are never suggested.
        </p>
      </div>

      {suggestions.length === 0 ? (
        <Card><EmptyState icon={<Percent size={22} />} title="No suggestions right now" description="When eligible products approach expiry with unsold stock, suggestions appear here for your approval." /></Card>
      ) : (
        suggestions.map(({ batch, product, suggestion }) => {
          const info = getExpiryInfo(batch.expiry_date);
          const suggestedPrice = Math.round(Number(batch.selling_price) * (1 - suggestion.percent / 100) * 100) / 100;
          return (
            <Card key={batch.id} className="border-amber-200 bg-amber-50/40">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-semibold text-gray-900">{product.name}</h3>
                    <Badge className="bg-amber-100 text-amber-700 border-amber-200">-{suggestion.percent}% suggested</Badge>
                    <Badge className={RISK_STYLES[info.level].badge}>{info.label}</Badge>
                  </div>
                  <p className="text-sm text-gray-600 mt-1">{suggestion.reason}</p>
                  <p className="text-sm text-gray-700 mt-1">
                    {batch.remaining_quantity} {product.unit} in stock · current ${Number(batch.selling_price).toFixed(2)} → suggested <strong>${suggestedPrice.toFixed(2)}</strong>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button variant="primary" onClick={() => apply(batch.id, suggestion.percent, suggestion.reason, Number(batch.selling_price))}>Approve</Button>
                  <Button variant="secondary" onClick={() => reject(batch.id, suggestion.percent, suggestion.reason, Number(batch.selling_price))}>Reject</Button>
                </div>
              </div>
            </Card>
          );
        })
      )}
    </div>
  );
}

// ---------- Analytics ----------

function Analytics({ inv }: { inv: Inventory }) {
  const soldByProduct = useMemo(() => {
    const m: Record<string, number> = {};
    inv.sales.forEach((s) => { m[s.product_id ?? 'unknown'] = (m[s.product_id ?? 'unknown'] ?? 0) + Number(s.revenue); });
    return Object.entries(m).map(([id, revenue]) => ({
      name: inv.products.find((p) => p.id === id)?.name ?? 'Unknown',
      revenue,
    })).sort((a, b) => b.revenue - a.revenue);
  }, [inv.sales, inv.products]);

  const totalRevenue = inv.sales.reduce((s, x) => s + Number(x.revenue), 0);
  const wastedCost = inv.transactions.filter((t) => t.transaction_type === 'waste').reduce((s, t) => s + t.quantity * Number(t.unit_cost), 0);
  const nearExpiryRevenue = inv.sales.filter((s) => {
    const batch = inv.batches.find((b) => b.id === s.batch_id);
    if (!batch) return false;
    const diff = (new Date(batch.expiry_date + 'T00:00:00').getTime() - new Date(s.created_at).getTime()) / 86400000;
    return diff >= -0.5 && diff <= 7;
  }).reduce((s, x) => s + Number(x.revenue), 0);

  const slowMovers = inv.rows
    .filter((r) => r.totalRemaining > 0 && r.velocity <= 0.01)
    .slice(0, 8);
  const maxRevenue = Math.max(1, ...soldByProduct.map((s) => s.revenue));

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Analytics</h1>
        <p className="text-sm text-gray-500">Sales performance and inventory movement.</p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard icon={<DollarSign size={14} />} label="Total sales" value={inv.sales.length} />
        <StatCard icon={<TrendingUp size={14} />} label="Revenue" value={`$${totalRevenue.toFixed(2)}`} tone="success" />
        <StatCard icon={<Percent size={14} />} label="Near-expiry revenue" value={`$${nearExpiryRevenue.toFixed(2)}`} tone="info" />
        <StatCard icon={<MinusCircle size={14} />} label="Wastage cost" value={`$${wastedCost.toFixed(2)}`} tone="danger" />
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <Card>
          <h2 className="font-semibold text-gray-900 mb-4">Revenue by product</h2>
          {soldByProduct.length === 0 ? <p className="text-sm text-gray-400">No sales recorded yet.</p> : (
            <div className="space-y-2.5">
              {soldByProduct.slice(0, 8).map((s) => (
                <div key={s.name}>
                  <div className="flex justify-between text-xs text-gray-600 mb-1"><span>{s.name}</span><span>${s.revenue.toFixed(2)}</span></div>
                  <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
                    <div className="h-full rounded-full bg-green-500" style={{ width: `${(s.revenue / maxRevenue) * 100}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card>
          <h2 className="font-semibold text-gray-900 mb-4">Slow-moving stock</h2>
          {slowMovers.length === 0 ? <p className="text-sm text-gray-400">Everything is moving. Nice.</p> : (
            <div className="space-y-2">
              {slowMovers.map((r) => (
                <div key={r.product.id} className="flex items-center justify-between text-sm">
                  <span className="text-gray-700">{r.product.name}</span>
                  <Badge className="bg-amber-50 text-amber-700 border-amber-200">{r.totalRemaining} {r.product.unit} · no movement</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
