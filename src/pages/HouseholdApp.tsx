import { useState } from 'react';
import { Package, AlertTriangle, XCircle, ShoppingCart, Clock, Plus, ChefHat, History, ListChecks, Minus, Trash2, Droplets, Bell } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { Card, StatCard, Badge, Button, EmptyState, Spinner, Modal, Field, inputClass, Alert, useToast } from '@/components/ui';
import type { Inventory, ProductRow } from '@/lib/useInventory';
import { RISK_STYLES, getExpiryInfo, formatDate, todayStr, addDaysStr } from '@/lib/intelligence';
import { CATEGORIES, STORAGE_LOCATIONS, UNITS, type Product } from '@/lib/types';
import { RescueChat } from './RescueChat';
import { SettingsPage } from './SettingsPage';
import { FreshnessPage } from './FreshnessPage';
import { ReminderPopup } from './ReminderPopup';
import { MarketAnalyticsPage } from './MarketAnalytics';
import { getFreshnessInfo, FRESHNESS_STYLES, toDateStr } from '@/lib/freshness';

export const HOUSEHOLD_NAV = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'inventory', label: 'My Inventory' },
  { id: 'usefirst', label: 'Use First' },
  { id: 'freshness', label: 'Freshness After Opening' },
  { id: 'consumption', label: 'Consumption Tracker' },
  { id: 'shopping', label: 'Shopping List' },
  { id: 'rescue', label: 'Rescue My Stock' },
  { id: 'market_ml', label: 'Demand & ML Insights' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'settings', label: 'Settings' },
];

export function HouseholdApp({ inv }: { inv: Inventory }) {
  const [page, setPage] = useState('dashboard');
  const [focusProductId, setFocusProductId] = useState<string | null>(null);

  const openRescue = (productId: string) => {
    setFocusProductId(productId);
    setPage('rescue');
  };

  return (
    <AppShell
      nav={HOUSEHOLD_NAV}
      active={page}
      onNavigate={setPage}
      notifications={inv.notifications}
      onMarkAllRead={inv.markAllNotificationsRead}
    >
      {!inv.loading && <ReminderPopup inv={inv} onViewProduct={setPage} />}
      {page === 'dashboard' && <HouseholdDashboard inv={inv} onNavigate={setPage} onRescue={openRescue} />}
      {page === 'inventory' && <HouseholdInventory inv={inv} onRescue={openRescue} />}
      {page === 'usefirst' && <UseFirst inv={inv} onRescue={openRescue} />}
      {page === 'freshness' && <FreshnessPage inv={inv} onRescue={openRescue} />}
      {page === 'consumption' && <ConsumptionTracker inv={inv} />}
      {page === 'shopping' && <ShoppingListView inv={inv} />}
      {page === 'rescue' && <RescueChat rows={inv.rows} focusProductId={focusProductId} onClearFocus={() => setFocusProductId(null)} />}
      {page === 'market_ml' && <MarketAnalyticsPage />}
      {page === 'notifications' && <NotificationsView inv={inv} />}
      {page === 'settings' && <SettingsPage inv={inv} />}
    </AppShell>
  );
}

// ---------- Dashboard ----------

function HouseholdDashboard({ inv, onNavigate, onRescue }: { inv: Inventory; onNavigate: (p: string) => void; onRescue: (id: string) => void }) {
  const withStock = inv.rows.filter((r) => r.totalRemaining > 0);
  const expiringSoon = withStock.filter((r) => {
    if (!r.nextExpiry) return false;
    const d = getExpiryInfo(r.nextExpiry).daysLeft;
    return d >= 0 && d <= 7;
  });
  const expired = withStock.filter((r) => r.isExpired || (r.nextExpiry && getExpiryInfo(r.nextExpiry).daysLeft < 0));
  const lowStock = inv.rows.filter((r) => r.isLowStock);
  const recent = inv.rows.slice(0, 5);
  const useFirst = [...withStock].filter((r) => r.nextExpiry).sort((a, b) => (a.nextExpiry ?? '').localeCompare(b.nextExpiry ?? '')).slice(0, 5);

  if (inv.loading) return <div className="flex justify-center py-20"><Spinner className="text-green-600" size={28} /></div>;
  if (inv.error) return <Alert kind="error">{inv.error}</Alert>;

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Household dashboard</h1>
        <p className="text-sm text-gray-500">Your kitchen at a glance — track smarter, waste less.</p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <StatCard icon={<Package size={14} />} label="Products" value={inv.rows.length} onClick={() => onNavigate('inventory')} />
        <StatCard icon={<Clock size={14} />} label="Expiring ≤7d" value={expiringSoon.length} tone="warning" onClick={() => onNavigate('usefirst')} />
        <StatCard icon={<XCircle size={14} />} label="Expired" value={expired.length} tone="danger" onClick={() => onNavigate('usefirst')} />
        <StatCard icon={<AlertTriangle size={14} />} label="Low stock" value={lowStock.length} tone="warning" onClick={() => onNavigate('shopping')} />
        <StatCard icon={<ShoppingCart size={14} />} label="Shopping list" value={inv.shoppingList.filter((s) => !s.is_completed).length} onClick={() => onNavigate('shopping')} />
      </div>

      {expiringSoon.length > 0 && (
        <Alert kind="info">
          You have {expiringSoon.length} product{expiringSoon.length === 1 ? '' : 's'} expiring within 7 days. Check the <strong>Use First</strong> list.
        </Alert>
      )}

      <div className="flex items-center justify-between gap-3 flex-wrap bg-white rounded-2xl border border-gray-100 px-4 py-3 shadow-sm">
        <div className="text-xs text-gray-600">
          Explore the 30-product synthetic dataset, demand trends, and 7-day ML forecasts separately from your personal inventory.
        </div>
        <Button variant="secondary" className="!py-1.5 !text-xs shrink-0" onClick={() => onNavigate('market_ml')}>
          Open Demand &amp; ML Insights
        </Button>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <Card>
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-gray-900 flex items-center gap-2"><Clock size={16} className="text-amber-500" /> Use first</h2>
            <Button variant="ghost" onClick={() => onNavigate('usefirst')}>View all</Button>
          </div>
          {useFirst.length === 0 ? (
            <p className="text-sm text-gray-400 py-4 text-center">Nothing expiring soon. Well stocked!</p>
          ) : (
            <div className="space-y-2">
              {useFirst.map((r) => <UseFirstRow key={r.product.id} row={r} onRescue={onRescue} compact />)}
            </div>
          )}
        </Card>

        <Card>
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-gray-900 flex items-center gap-2"><History size={16} className="text-green-600" /> Recently added</h2>
            <Button variant="ghost" onClick={() => onNavigate('inventory')}>All products</Button>
          </div>
          {recent.length === 0 ? (
            <EmptyState
              icon={<Package size={22} />}
              title="No products yet"
              description="Add your first product to start tracking expiry dates."
              action={<Button onClick={() => onNavigate('inventory')}><Plus size={16} /> Add product</Button>}
            />
          ) : (
            <div className="space-y-2">
              {recent.map((r) => (
                <div key={r.product.id} className="flex items-center justify-between gap-3 py-1.5">
                  <div>
                    <div className="text-sm font-medium text-gray-900">{r.product.name}</div>
                    <div className="text-xs text-gray-400">{r.totalRemaining} {r.product.unit} · added {formatDate(r.product.created_at?.slice(0, 10))}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

// ---------- Inline mark-as-opened (product card) ----------

function OpenFreshnessInlineModal({ open, onClose, row, inv }: { open: boolean; onClose: () => void; row: ProductRow; inv: Inventory }) {
  const { showToast } = useToast();
  const [openDate, setOpenDate] = useState(toDateStr(new Date()));
  const [days, setDays] = useState('');
  const [source, setSource] = useState<'manufacturer' | 'user'>('user');
  const [error, setError] = useState('');

  const submit = async () => {
    setError('');
    const d = Number(days);
    if (!(d > 0)) { setError('Enter the recommended duration after opening (check the product label).'); return; }
    const res = await inv.markOpened(row.product.id, openDate, Math.round(d), source);
    if (res.error) { setError(res.error); return; }
    showToast('success', `${row.product.name} marked as opened — track it under Freshness After Opening`);
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title={`Mark opened — ${row.product.name}`}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date opened">
            <input type="date" className={inputClass} value={openDate} onChange={(e) => setOpenDate(e.target.value)} />
          </Field>
          <Field label="Use within (days)" hint="From the label, e.g. 7, 14 or 30">
            <input type="number" min="1" step="1" className={inputClass} value={days} onChange={(e) => setDays(e.target.value)} placeholder="e.g. 14" />
          </Field>
        </div>
        <Field label="Duration source">
          <select className={inputClass} value={source} onChange={(e) => setSource(e.target.value as 'manufacturer' | 'user')}>
            <option value="manufacturer">From the manufacturer label</option>
            <option value="user">My own estimate</option>
          </select>
        </Field>
        {error && <Alert kind="error">{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={submit}>Mark as opened</Button>
        </div>
      </div>
    </Modal>
  );
}

// ---------- Use First row (shared) ----------

export function UseFirstRow({ row, onRescue, compact = false }: { row: ProductRow; onRescue: (id: string) => void; compact?: boolean }) {
  const info = row.nextExpiry ? getExpiryInfo(row.nextExpiry) : null;
  if (!info) return null;
  const styles = RISK_STYLES[info.level];
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-gray-100 bg-white px-3 py-2.5">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className={`w-2 h-2 rounded-full ${styles.dot}`} />
          <span className="text-sm font-medium text-gray-900 truncate">{row.product.name}</span>
          {row.product.is_medicine && <Badge className="bg-blue-50 text-blue-700 border-blue-200">Medicine</Badge>}
        </div>
        <div className="text-xs text-gray-400 mt-0.5">
          {row.totalRemaining} {row.product.unit} · {info.label}
          {row.product.storage_location ? ` · ${row.product.storage_location}` : ''}
        </div>
        {row.risk && !compact && (
          <div className="text-xs text-gray-500 mt-1">Risk {row.risk.score}/100 ({row.risk.level}) — {row.risk.reasons[0]}</div>
        )}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <Badge className={styles.badge}>{info.label}</Badge>
        <Button variant="primary" onClick={() => onRescue(row.product.id)} className="!px-3 !py-1.5 !text-xs">
          <ChefHat size={14} /> Explore Rescue Options
        </Button>
      </div>
    </div>
  );
}

function UseFirst({ inv, onRescue }: { inv: Inventory; onRescue: (id: string) => void }) {
  const withStock = inv.rows.filter((r) => r.totalRemaining > 0 && r.nextExpiry);
  const sorted = [...withStock].sort((a, b) => (a.nextExpiry ?? '').localeCompare(b.nextExpiry ?? ''));
  return (
    <div className="max-w-3xl space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Use First</h1>
        <p className="text-sm text-gray-500">Products ordered by expiry urgency. Open rescue options when you're ready to act.</p>
      </div>
      {sorted.length === 0 ? (
        <Card><EmptyState icon={<Clock size={22} />} title="Nothing urgent" description="No products are expiring soon. Add products to track them here." /></Card>
      ) : (
        <div className="space-y-2">
          {sorted.map((r) => <UseFirstRow key={r.product.id} row={r} onRescue={onRescue} />)}
        </div>
      )}
    </div>
  );
}

// ---------- Inventory ----------

function HouseholdInventory({ inv, onRescue }: { inv: Inventory; onRescue: (id: string) => void }) {
  const [addOpen, setAddOpen] = useState(false);
  const [editProduct, setEditProduct] = useState<Product | null>(null);

  return (
    <div className="max-w-4xl space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">My Inventory</h1>
          <p className="text-sm text-gray-500">{inv.rows.length} product{inv.rows.length === 1 ? '' : 's'} tracked</p>
        </div>
        <Button onClick={() => setAddOpen(true)}><Plus size={16} /> Add product</Button>
      </div>

      {inv.loading ? (
        <div className="flex justify-center py-16"><Spinner className="text-green-600" size={24} /></div>
      ) : inv.rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Package size={22} />}
            title="Your inventory is empty"
            description="Add products with quantities and expiry dates to start tracking what to use first."
            action={<Button onClick={() => setAddOpen(true)}><Plus size={16} /> Add your first product</Button>}
          />
        </Card>
      ) : (
        <div className="space-y-3">
          {inv.rows.map((r) => (
            <HouseholdProductCard key={r.product.id} row={r} inv={inv} onRescue={onRescue} onEdit={() => setEditProduct(r.product)} />
          ))}
        </div>
      )}

      <ProductFormModal open={addOpen} onClose={() => setAddOpen(false)} inv={inv} />
      <ProductFormModal open={!!editProduct} onClose={() => setEditProduct(null)} inv={inv} existing={editProduct} />
    </div>
  );
}

function HouseholdProductCard({ row, inv, onRescue, onEdit }: {
  row: ProductRow;
  inv: Inventory;
  onRescue: (id: string) => void;
  onEdit: () => void;
}) {
  const { showToast } = useToast();
  const [consumptionOpen, setConsumptionOpen] = useState(false);
  const [openModal, setOpenModal] = useState(false);
  const info = row.nextExpiry ? getExpiryInfo(row.nextExpiry) : null;
  const styles = info ? RISK_STYLES[info.level] : null;
  const fresh = row.product.opened_at
    ? getFreshnessInfo({ expiryDate: row.nextExpiry ?? row.product.created_at.slice(0, 10), openedAt: row.product.opened_at, openShelfLifeDays: row.product.open_shelf_life_days })
    : null;


  return (
    <Card>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-semibold text-gray-900">{row.product.name}</h3>
            {row.product.brand && <span className="text-xs text-gray-400">{row.product.brand}</span>}
            <Badge className="bg-gray-100 text-gray-600 border-gray-200">{row.product.category}</Badge>
            {row.product.is_medicine && <Badge className="bg-blue-50 text-blue-700 border-blue-200">Medicine</Badge>}
            {info && styles && <Badge className={styles.badge}>{info.label}</Badge>}
            {fresh && <Badge className={FRESHNESS_STYLES[fresh.status].badge}><Droplets size={12} /> {fresh.label} after opening</Badge>}
            {row.isLowStock && <Badge className="bg-amber-50 text-amber-700 border-amber-200">Low stock</Badge>}
          </div>
          <div className="text-sm text-gray-500 mt-1">
            {row.totalRemaining} {row.product.unit} remaining of {row.totalInitial}
            {row.product.storage_location && ` · ${row.product.storage_location}`}
            {row.nextExpiry && ` · next expiry ${formatDate(row.nextExpiry)}`}
          </div>
          {row.risk && (
            <div className="text-xs text-gray-500 mt-1">
              Risk score: <span className="font-semibold">{row.risk.score}/100 ({row.risk.level})</span> — {row.risk.reasons[0]}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="secondary" onClick={() => setConsumptionOpen(true)}>Record usage</Button>
          {!row.product.opened_at && <Button variant="secondary" onClick={() => setOpenModal(true)}><Droplets size={15} /> Mark as opened</Button>}
          <Button variant="primary" onClick={() => onRescue(row.product.id)}><ChefHat size={15} /> Explore Rescue Options</Button>
          <Button variant="ghost" onClick={onEdit}>Edit</Button>
          <Button
            variant="ghost"
            onClick={async () => {
              const res = await inv.deleteProduct(row.product.id);
              if (res.error) showToast('error', res.error);
            }}
            className="!text-red-500 hover:!bg-red-50"
          >
            Delete
          </Button>
        </div>
      </div>

      {row.batches.length > 1 && (
        <div className="mt-3 border-t border-gray-50 pt-3">
          <div className="text-xs font-medium text-gray-500 mb-2">{row.batches.length} batches (used first-expired-first)</div>
          <div className="space-y-1">
            {row.batches.map((b) => {
              return (
                <div key={b.id} className="flex items-center justify-between text-xs text-gray-600 bg-gray-50 rounded-lg px-3 py-1.5">
                  <span>Batch {b.batch_number ?? '—'} · expires {formatDate(b.expiry_date)}</span>
                  <span className="flex items-center gap-2">
                    {Number(b.remaining_quantity) === 0 && <span className="text-gray-400">empty</span>}
                    {Number(b.remaining_quantity) > 0 && b.expiry_date < todayStr() && <Badge className={RISK_STYLES.expired.badge}>Expired</Badge>}
                    <span className="font-medium">{b.remaining_quantity} {row.product.unit}</span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <ConsumptionModal
        open={consumptionOpen}
        onClose={() => setConsumptionOpen(false)}
        row={row}
        inv={inv}
      />

      <OpenFreshnessInlineModal open={openModal} onClose={() => setOpenModal(false)} row={row} inv={inv} />
    </Card>
  );
}

function ConsumptionModal({ open, onClose, row, inv }: {
  open: boolean;
  onClose: () => void;
  row: ProductRow;
  inv: Inventory;
}) {
  const { showToast } = useToast();
  const [customQty, setCustomQty] = useState('');
  const [discardMode, setDiscardMode] = useState(false);
  const remaining = row.totalRemaining;
  const half = Math.max(1, Math.round(remaining / 2));

  const act = async (qty: number, mode: 'use' | 'waste') => {
    const q = Math.min(qty, remaining);
    if (!(q > 0)) { showToast('error', 'Not enough stock remaining'); return; }
    const res = mode === 'use'
      ? await inv.recordConsumption(row.product.id, q)
      : await inv.recordWaste(row.product.id, q, 'Spoiled / discarded');
    if (res.error) showToast('error', res.error);
    else showToast('success', mode === 'use' ? `Recorded ${q} ${row.product.unit} used` : `Recorded ${q} ${row.product.unit} discarded`);
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title={`Record usage — ${row.product.name}`}>
      <div className="space-y-4">
        <p className="text-sm text-gray-500">Remaining: <strong>{remaining} {row.product.unit}</strong></p>

        <div className="grid grid-cols-2 gap-2">
          <Button variant={discardMode ? 'secondary' : 'primary'} onClick={() => setDiscardMode(false)}>Consumed / used</Button>
          <Button variant={discardMode ? 'danger' : 'secondary'} onClick={() => setDiscardMode(true)}>Discarded / spoiled</Button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {[1, half, remaining].map((q, i) => (
            <Button key={i} variant="secondary" onClick={() => act(q, discardMode ? 'waste' : 'use')} disabled={remaining <= 0}>
              {i === 0 ? `1 ${row.product.unit}` : i === 1 ? `Half (${half})` : 'All'}
            </Button>
          ))}
        </div>

        <Field label={`Custom quantity (${row.product.unit})`}>
          <input type="number" min="0" step="any" className={inputClass} value={customQty} onChange={(e) => setCustomQty(e.target.value)} placeholder="e.g. 0.25" />
        </Field>

        <Button
          className="w-full"
          variant={discardMode ? 'danger' : 'primary'}
          onClick={() => {
            const q = Number(customQty);
            if (!(q > 0)) { showToast('error', 'Enter a quantity greater than zero'); return; }
            act(q, discardMode ? 'waste' : 'use');
          }}
        >
          {discardMode ? 'Record as discarded' : 'Record as used'}
        </Button>
      </div>
    </Modal>
  );
}

// ---------- Product form (add/edit) ----------

function ProductFormModal({ open, onClose, inv, existing }: {
  open: boolean;
  onClose: () => void;
  inv: Inventory;
  existing?: Product | null;
}) {
  const { showToast } = useToast();
  const [name, setName] = useState(existing?.name ?? '');
  const [category, setCategory] = useState<string>(existing?.category ?? 'Dairy');
  const [brand, setBrand] = useState(existing?.brand ?? '');
  const [unit, setUnit] = useState(existing?.unit ?? 'pcs');
  const [storage, setStorage] = useState(existing?.storage_location ?? 'Fridge');
  const [purchaseDate, setPurchaseDate] = useState(existing?.purchase_date ?? todayStr());
  const [minThreshold, setMinThreshold] = useState(String(existing?.min_threshold ?? 1));
  const [reminderDays, setReminderDays] = useState(existing?.reminder_days != null ? String(existing.reminder_days) : '');
  const [remindersEnabled, setRemindersEnabled] = useState(existing?.reminders_enabled ?? true);
  const [storageInstructions, setStorageInstructions] = useState(existing?.storage_instructions ?? '');
  const [expiry, setExpiry] = useState(addDaysStr(7));
  const [qty, setQty] = useState('1');
  const [error, setError] = useState('');
  const isEdit = !!existing;

  const submit = async () => {
    setError('');
    if (isEdit && existing) {
      const res = await inv.updateProduct(existing.id, {
        name: name.trim(),
        category,
        brand: brand || null,
        unit,
        storage_location: storage,
        purchase_date: purchaseDate || null,
        min_threshold: Number(minThreshold) || 0,
        reminder_days: reminderDays === '' ? null : Number(reminderDays),
        reminders_enabled: remindersEnabled,
        storage_instructions: storageInstructions || null,
      });
      if (res.error) { setError(res.error); return; }
      showToast('success', 'Product updated');
      onClose();
    } else {
      const res = await inv.addProduct({
        name, category, brand, unit,
        storageLocation: storage,
        purchaseDate,
        minThreshold: Number(minThreshold) || 0,
        storageInstructions: storageInstructions || undefined,
        batch: { expiryDate: expiry, quantity: Number(qty) },
      });
      if (res.error) { setError(res.error); return; }
      showToast('success', `${name.trim()} added to your inventory`);
      onClose();
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={isEdit ? 'Edit product' : 'Add household product'}>
      <div className="space-y-4">
        <Field label="Product name">
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Whole milk" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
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
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Brand (optional)">
            <input className={inputClass} value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="e.g. Acme" />
          </Field>
          <Field label="Storage location">
            <select className={inputClass} value={storage} onChange={(e) => setStorage(e.target.value)}>
              {STORAGE_LOCATIONS.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Purchase date">
            <input type="date" className={inputClass} value={purchaseDate ?? ''} onChange={(e) => setPurchaseDate(e.target.value)} />
          </Field>
          <Field label="Low-stock threshold" hint="Alert me when total remaining falls to this">
            <input type="number" min="0" step="any" className={inputClass} value={minThreshold} onChange={(e) => setMinThreshold(e.target.value)} />
          </Field>
        </div>

        <div className="rounded-xl bg-gray-50 border border-gray-100 p-4 space-y-3">
          <div className="text-sm font-medium text-gray-700 flex items-center gap-1.5"><Bell size={14} className="text-green-600" /> Reminder settings</div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Remind me before expiry" hint="Leave blank to use your category/account default">
              <select
                className={inputClass}
                value={reminderDays}
                onChange={(e) => setReminderDays(e.target.value)}
              >
                <option value="">Use default</option>
                {[1, 2, 3, 7, 14, 30].map((d) => <option key={d} value={d}>{d} day{d === 1 ? '' : 's'} before</option>)}
                <option value="0">No reminder</option>
              </select>
            </Field>
            <label className="flex items-center gap-2 mt-6 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={remindersEnabled}
                onChange={(e) => setRemindersEnabled(e.target.checked)}
                className="w-4 h-4 accent-green-600"
              />
              Reminders enabled for this product
            </label>
          </div>
          <Field label="Storage instructions (optional)" hint="Shown on the freshness card after opening">
            <input className={inputClass} value={storageInstructions} onChange={(e) => setStorageInstructions(e.target.value)} placeholder="e.g. Keep refrigerated after opening" />
          </Field>
        </div>

        {!isEdit && (
          <div className="rounded-xl bg-gray-50 border border-gray-100 p-4 space-y-3">
            <div className="text-sm font-medium text-gray-700">Initial stock</div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Quantity">
                <input type="number" min="0" step="any" className={inputClass} value={qty} onChange={(e) => setQty(e.target.value)} />
              </Field>
              <Field label="Expiry date">
                <input type="date" className={inputClass} value={expiry} onChange={(e) => setExpiry(e.target.value)} />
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

// ---------- Consumption tracker ----------

function ConsumptionTracker({ inv }: { inv: Inventory }) {
  const withStock = inv.rows.filter((r) => r.totalRemaining > 0);
  const recentTx = inv.transactions
    .filter((t) => t.transaction_type === 'consumption' || t.transaction_type === 'waste')
    .slice(0, 20);

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Consumption Tracker</h1>
        <p className="text-sm text-gray-500">Quickly record what you use or throw away. Inventory updates instantly.</p>
      </div>

      <Card>
        <h2 className="font-semibold text-gray-900 mb-3">In stock</h2>
        {withStock.length === 0 ? (
          <p className="text-sm text-gray-400">No products with stock. Add products first.</p>
        ) : (
          <div className="space-y-2">
            {withStock.map((r) => {
              const info = r.nextExpiry ? getExpiryInfo(r.nextExpiry) : null;
              return (
                <div key={r.product.id} className="flex items-center justify-between gap-3 rounded-xl border border-gray-100 px-3 py-2.5">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-gray-900">{r.product.name}</div>
                    <div className="text-xs text-gray-400">{r.totalRemaining} {r.product.unit} left{info ? ` · ${info.label}` : ''}</div>
                  </div>
                  <QuickConsumeButtons row={r} inv={inv} />
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card>
        <h2 className="font-semibold text-gray-900 mb-3 flex items-center gap-2"><History size={16} /> Recent activity</h2>
        {recentTx.length === 0 ? (
          <p className="text-sm text-gray-400">No consumption recorded yet.</p>
        ) : (
          <div className="space-y-1.5">
            {recentTx.map((t) => {
              const p = inv.products.find((x) => x.id === t.product_id);
              return (
                <div key={t.id} className="flex items-center justify-between text-sm">
                  <span className={t.transaction_type === 'waste' ? 'text-red-600' : 'text-green-700'}>
                    {t.transaction_type === 'waste' ? 'Discarded' : 'Used'} {t.quantity} {p?.unit ?? ''} {p ? `· ${p.name}` : ''}
                  </span>
                  <span className="text-xs text-gray-400">{new Date(t.occurred_at).toLocaleDateString()}</span>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}

function QuickConsumeButtons({ row, inv }: { row: ProductRow; inv: Inventory }) {
  const { showToast } = useToast();
  const remaining = row.totalRemaining;
  const [qty, setQty] = useState(1);
  const max = remaining;
  const clamp = (v: number) => Math.max(1, Math.min(max, Math.round(v * 1000) / 1000));

  const act = async (mode: 'use' | 'waste') => {
    const q = Math.min(qty, remaining);
    if (!(q > 0)) { showToast('error', 'Not enough stock remaining'); return; }
    const res = mode === 'use'
      ? await inv.recordConsumption(row.product.id, q)
      : await inv.recordWaste(row.product.id, q, 'Spoiled / discarded');
    if (res.error) { showToast('error', res.error); return; }
    showToast('success', `Recorded ${q} ${row.product.unit} ${mode === 'use' ? 'used' : 'discarded'}`);
    setQty(1);
  };

  return (
    <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
      <div className="flex items-center rounded-xl border border-gray-200 bg-white overflow-hidden">
        <button
          onClick={() => setQty((q) => clamp(q - 1))}
          disabled={max <= 0 || qty <= 1}
          className="px-2.5 py-1.5 text-gray-600 hover:bg-gray-100 disabled:opacity-30 disabled:cursor-not-allowed transition"
          title="Less"
          aria-label="Decrease quantity"
        >
          <Minus size={15} />
        </button>
        <input
          type="number"
          min="1"
          step="any"
          max={max}
          value={qty}
          onChange={(e) => {
            const v = Number(e.target.value);
            setQty(Number.isFinite(v) && v > 0 ? v : 1);
          }}
          disabled={max <= 0}
          className="w-14 text-center text-sm font-semibold text-gray-900 border-x border-gray-200 py-1.5 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none disabled:opacity-50"
        />
        <button
          onClick={() => setQty((q) => clamp(q + 1))}
          disabled={max <= 0 || qty >= max}
          className="px-2.5 py-1.5 text-gray-600 hover:bg-gray-100 disabled:opacity-30 disabled:cursor-not-allowed transition"
          title="More"
          aria-label="Increase quantity"
        >
          <Plus size={15} />
        </button>
      </div>
      <span className="text-xs text-gray-400">{row.product.unit}</span>
      <Button variant="primary" className="!px-3 !py-1.5 !text-xs" onClick={() => act('use')} disabled={max <= 0}>
        Used
      </Button>
      <Button variant="ghost" className="!px-2.5 !py-1.5 !text-xs !text-red-500 hover:!bg-red-50" onClick={() => act('waste')} disabled={max <= 0} title="Record as discarded">
        <Trash2 size={14} />
      </Button>
    </div>
  );
}

// ---------- Shopping list ----------

function ShoppingListView({ inv }: { inv: Inventory }) {
  const { showToast } = useToast();
  const [name, setName] = useState('');
  const [qty, setQty] = useState('1');
  const lowStockSuggestions = inv.rows.filter((r) => r.isLowStock);

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Shopping List</h1>
        <p className="text-sm text-gray-500">Items you need to buy. Low-stock alerts offer to add items here.</p>
      </div>

      {lowStockSuggestions.length > 0 && (
        <Card className="border-amber-200 bg-amber-50/50">
          <h2 className="text-sm font-semibold text-amber-700 mb-2">Running low</h2>
          <div className="flex flex-wrap gap-2">
            {lowStockSuggestions.map((r) => (
              <Button
                key={r.product.id}
                variant="secondary"
                className="!py-1.5 !text-xs"
                onClick={() => inv.addShoppingItem(r.product.name, 1, r.product.unit)}
              >
                <Plus size={13} /> {r.product.name}
              </Button>
            ))}
          </div>
        </Card>
      )}

      <Card>
        <form
          className="flex gap-2 mb-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!name.trim()) return;
            await inv.addShoppingItem(name, Number(qty) || 1);
            showToast('success', 'Added to shopping list');
            setName('');
            setQty('1');
          }}
        >
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="Item name" />
          <input type="number" min="1" step="any" className={`${inputClass} !w-20`} value={qty} onChange={(e) => setQty(e.target.value)} />
          <Button type="submit"><Plus size={16} /></Button>
        </form>

        {inv.shoppingList.length === 0 ? (
          <p className="text-sm text-gray-400 text-center py-6">Your shopping list is empty.</p>
        ) : (
          <div className="space-y-1.5">
            {inv.shoppingList.map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-3 rounded-xl border border-gray-100 px-3 py-2">
                <label className="flex items-center gap-3 min-w-0">
                  <input
                    type="checkbox"
                    checked={item.is_completed}
                    onChange={() => inv.toggleShoppingItem(item)}
                    className="w-4 h-4 rounded accent-green-600"
                  />
                  <span className={`text-sm ${item.is_completed ? 'text-gray-400 line-through' : 'text-gray-900'}`}>
                    {item.product_name} {item.quantity ? `× ${item.quantity}` : ''} {item.unit ?? ''}
                  </span>
                </label>
                <button onClick={() => inv.removeShoppingItem(item.id)} className="text-gray-400 hover:text-red-500 text-xs">Remove</button>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

// ---------- Notifications view ----------

export function NotificationsView({ inv }: { inv: Inventory }) {
  return (
    <div className="max-w-2xl space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Notifications</h1>
          <p className="text-sm text-gray-500">Alerts generated from your actual inventory.</p>
        </div>
        <Button variant="secondary" onClick={inv.markAllNotificationsRead} disabled={inv.notifications.every((n) => n.is_read)}>
          Mark all read
        </Button>
      </div>
      <Card className="p-0 overflow-hidden">
        {inv.notifications.length === 0 ? (
          <EmptyState icon={<ListChecks size={22} />} title="No notifications" description="Expiry and low-stock alerts will appear here as your inventory changes." />
        ) : (
          <div className="divide-y divide-gray-50">
            {inv.notifications.map((n) => (
              <div key={n.id} className={`flex items-start justify-between gap-3 px-4 py-3 ${!n.is_read ? 'bg-green-50/40' : ''}`}>
                <div>
                  <p className={`text-sm ${n.is_read ? 'text-gray-500' : 'text-gray-900 font-medium'}`}>{n.message}</p>
                  <span className="text-[11px] text-gray-400">{new Date(n.created_at).toLocaleString()} · {n.type} · {n.priority}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {!n.is_read && (
                    <button onClick={() => inv.markNotificationRead(n.id)} className="text-xs font-medium text-green-600 hover:underline">Mark read</button>
                  )}
                  <button onClick={() => inv.dismissNotification(n.id)} className="text-xs text-gray-400 hover:text-red-500">Dismiss</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
