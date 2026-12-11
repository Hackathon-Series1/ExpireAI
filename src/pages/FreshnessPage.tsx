import { useState } from 'react';
import { Droplets, CalendarClock, CheckCircle2, Trash2, Pencil, ChefHat, PackageX } from 'lucide-react';
import type { Inventory, ProductRow } from '@/lib/useInventory';
import { getFreshnessInfo, FRESHNESS_STYLES, toDateStr } from '@/lib/freshness';
import { Card, Badge, Button, EmptyState, Spinner, Modal, Field, inputClass, Alert, useToast } from '@/components/ui';
import { formatDate } from '@/lib/intelligence';

export function FreshnessPage({ inv, onRescue }: { inv: Inventory; onRescue: (id: string) => void }) {
  const opened = inv.rows.filter((r) => r.product.opened_at && r.totalRemaining > 0);
  const openable = inv.rows.filter((r) => !r.product.opened_at && r.totalRemaining > 0);
  const [editRow, setEditRow] = useState<ProductRow | null>(null);
  const [openRow, setOpenRow] = useState<ProductRow | null>(null);

  if (inv.loading) return <div className="flex justify-center py-20"><Spinner className="text-green-600" size={28} /></div>;

  const order = { past_use_by: 0, urgent: 1, use_soon: 2, fresh: 3 } as const;
  const sorted = [...opened].sort((a, b) => {
    const fa = getFreshnessInfo({ expiryDate: a.nextExpiry ?? a.product.created_at.slice(0, 10), openedAt: a.product.opened_at!, openShelfLifeDays: a.product.open_shelf_life_days });
    const fb = getFreshnessInfo({ expiryDate: b.nextExpiry ?? b.product.created_at.slice(0, 10), openedAt: b.product.opened_at!, openShelfLifeDays: b.product.open_shelf_life_days });
    return (fa ? order[fa.status] : 9) - (fb ? order[fb.status] : 9);
  });

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Freshness After Opening</h1>
        <p className="text-sm text-gray-500">
          Some products last months unopened but only days or weeks once opened. Mark them as opened and ExpireSmart
          tracks the post-opening use-by date alongside the printed expiry — whichever comes first.
        </p>
      </div>

      {opened.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Droplets size={22} />}
            title="Nothing is open right now"
            description={`Mark a product below as opened to start tracking its post-opening freshness. Sauces, dairy, juices and personal-care products benefit most.`}
          />
        </Card>
      ) : (
        <div className="space-y-3">
          {sorted.map((r) => (
            <FreshnessCard
              key={r.product.id}
              row={r}
              inv={inv}
              onRescue={onRescue}
              onEdit={() => setEditRow(r)}
            />
          ))}
        </div>
      )}

      {openable.length > 0 && (
        <Card>
          <h2 className="font-semibold text-gray-900 mb-3 flex items-center gap-2"><CalendarClock size={16} className="text-green-600" /> Mark as opened</h2>
          <p className="text-xs text-gray-500 mb-3">Unopened products with stock. Opening starts the post-opening clock.</p>
          <div className="flex flex-wrap gap-2">
            {openable.map((r) => (
              <Button key={r.product.id} variant="secondary" className="!py-1.5 !text-xs" onClick={() => setOpenRow(r)}>
                <Droplets size={13} /> {r.product.name}
              </Button>
            ))}
          </div>
        </Card>
      )}

      {openRow && (
        <OpenProductModal
          row={openRow}
          inv={inv}
          onClose={() => setOpenRow(null)}
        />
      )}
      {editRow && (
        <OpenProductModal
          row={editRow}
          inv={inv}
          existing
          onClose={() => setEditRow(null)}
        />
      )}
    </div>
  );
}

function FreshnessCard({ row, inv, onRescue, onEdit }: { row: ProductRow; inv: Inventory; onRescue: (id: string) => void; onEdit: () => void }) {
  const { showToast } = useToast();
  const [discardOpen, setDiscardOpen] = useState(false);
  const info = getFreshnessInfo({
    expiryDate: row.nextExpiry ?? row.product.created_at.slice(0, 10),
    openedAt: row.product.opened_at!,
    openShelfLifeDays: row.product.open_shelf_life_days,
  });
  if (!info) return null;
  const styles = FRESHNESS_STYLES[info.status];

  const finish = async () => {
    const res = await inv.recordConsumption(row.product.id, row.totalRemaining);
    if (res.error) showToast('error', res.error);
    else showToast('success', `${row.product.name} marked as finished`);
  };

  const discard = async () => {
    const res = await inv.recordWaste(row.product.id, row.totalRemaining, info.deadlineKind === 'opened' ? 'Past post-opening use-by' : 'Expired after opening');
    if (res.error) showToast('error', res.error);
    else showToast('success', `${row.product.name} recorded as discarded`);
    setDiscardOpen(false);
  };

  const timelineSteps = [
    { label: 'Purchased', date: row.product.purchase_date ?? row.product.created_at?.slice(0, 10), active: true },
    { label: 'Opened', date: row.product.opened_at, active: true },
    { label: info.status === 'fresh' ? 'Use soon' : 'Use by', date: info.effectiveDeadline, active: info.status !== 'past_use_by' },
  ];

  return (
    <Card className={info.status === 'past_use_by' ? 'border-red-200' : info.status === 'urgent' ? 'border-orange-200' : ''}>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`w-2 h-2 rounded-full ${styles.dot}`} />
            <h3 className="font-semibold text-gray-900">{row.product.name}</h3>
            <Badge className={styles.badge}>{info.label}</Badge>
            {row.product.open_shelf_life_source === 'user' && (
              <Badge className="bg-gray-100 text-gray-500 border-gray-200">user-entered duration</Badge>
            )}
            {row.product.is_medicine && <Badge className="bg-blue-50 text-blue-700 border-blue-200">Medicine</Badge>}
          </div>
          <div className="text-sm text-gray-500 mt-1">
            Opened {formatDate(row.product.opened_at)} · {info.daysSinceOpen} day{info.daysSinceOpen === 1 ? '' : 's'} open ·
            use-by {formatDate(info.effectiveDeadline)} (
            {info.daysLeft < 0 ? `${Math.abs(info.daysLeft)} day${Math.abs(info.daysLeft) === 1 ? '' : 's'} past` : `${info.daysLeft} left`})
            {row.product.open_shelf_life_days ? ` · ${row.product.open_shelf_life_days}d after opening` : ''}
          </div>
          {row.product.storage_instructions && (
            <div className="text-xs text-gray-500 mt-1">Storage: {row.product.storage_instructions}</div>
          )}
          {row.product.is_medicine && info.status === 'past_use_by' && (
            <div className="text-xs text-red-600 mt-1 font-medium">
              Expired medicine — follow pharmacist guidance for safe disposal. Do not use.
            </div>
          )}

          {/* Timeline */}
          <div className="flex items-center gap-1 mt-3">
            {timelineSteps.map((s, i) => (
              <div key={s.label} className="flex items-center gap-1">
                {i > 0 && <div className={`w-8 h-0.5 ${s.active ? 'bg-green-400' : 'bg-gray-200'}`} />}
                <div className="flex flex-col items-center">
                  <span className={`w-2 h-2 rounded-full ${s.active ? 'bg-green-500' : 'bg-gray-300'}`} />
                  <span className="text-[10px] text-gray-400 mt-0.5">{s.label}</span>
                  <span className="text-[10px] text-gray-500 font-medium">{s.date ? formatDate(s.date) : '—'}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap justify-end">
          <Button variant="primary" className="!px-3 !py-1.5 !text-xs" onClick={finish} title="Record all remaining stock as used">
            <CheckCircle2 size={14} /> Mark finished
          </Button>
          <Button variant="secondary" className="!px-3 !py-1.5 !text-xs" onClick={onEdit}>
            <Pencil size={14} /> Update details
          </Button>
          <Button variant="ghost" className="!px-3 !py-1.5 !text-xs !text-red-500 hover:!bg-red-50" onClick={() => setDiscardOpen(true)}>
            <Trash2 size={14} /> Discard
          </Button>
          <Button variant="ghost" className="!px-3 !py-1.5 !text-xs" onClick={() => onRescue(row.product.id)}>
            <ChefHat size={14} /> Rescue
          </Button>
        </div>
      </div>

      <Modal open={discardOpen} onClose={() => setDiscardOpen(false)} title={`Discard ${row.product.name}?`}>
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            This records the remaining <strong>{row.totalRemaining} {row.product.unit}</strong> as wastage and counts it
            in your impact reports. {info.status === 'past_use_by' ? 'The product is past its use-by date.' : ''}
          </p>
          {row.product.is_medicine && (
            <Alert kind="info">Expired medicine: dispose via a pharmacy take-back program or your local guidelines. Do not use, sell or donate.</Alert>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDiscardOpen(false)}>Cancel</Button>
            <Button variant="danger" onClick={discard}><PackageX size={15} /> Record discard</Button>
          </div>
        </div>
      </Modal>
    </Card>
  );
}

function OpenProductModal({ row, inv, existing = false, onClose }: {
  row: ProductRow;
  inv: Inventory;
  existing?: boolean;
  onClose: () => void;
}) {
  const { showToast } = useToast();
  const p = row.product;
  const [openDate, setOpenDate] = useState(p.opened_at ?? toDateStr(new Date()));
  const [days, setDays] = useState(p.open_shelf_life_days ? String(p.open_shelf_life_days) : '');
  const [source, setSource] = useState<'manufacturer' | 'user'>(p.open_shelf_life_source === 'manufacturer' ? 'manufacturer' : 'user');
  const [storage, setStorage] = useState(p.storage_instructions ?? '');
  const [error, setError] = useState('');

  const submit = async () => {
    setError('');
    const d = Number(days);
    if (!openDate) { setError('Opening date is required.'); return; }
    if (!(d > 0)) { setError('Enter the recommended duration after opening (in days).'); return; }
    const res = await inv.markOpened(p.id, openDate, Math.round(d), source, storage || undefined);
    if (res.error) { setError(res.error); return; }
    showToast('success', `${p.name} marked as opened — use-by reminders set`);
    onClose();
  };

  return (
    <Modal open onClose={onClose} title={existing ? `Update freshness — ${p.name}` : `Mark opened — ${p.name}`}>
      <div className="space-y-4">
        <p className="text-sm text-gray-500">
          Enter the recommended duration after opening. Check the product label — many packaged goods state
          "use within X days of opening". Durations you enter yourself are labelled as user-entered.
          {p.is_medicine && <strong> For medicines, follow the manufacturer or pharmacist guidance only.</strong>}
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date opened">
            <input type="date" className={inputClass} value={openDate} onChange={(e) => setOpenDate(e.target.value)} />
          </Field>
          <Field label="Use within (days after opening)" hint="e.g. 7, 14 or 30">
            <input type="number" min="1" step="1" className={inputClass} value={days} onChange={(e) => setDays(e.target.value)} placeholder="e.g. 14" />
          </Field>
        </div>
        <Field label="Duration source">
          <select className={inputClass} value={source} onChange={(e) => setSource(e.target.value as 'manufacturer' | 'user')}>
            <option value="manufacturer">From the manufacturer label</option>
            <option value="user">My own estimate</option>
          </select>
        </Field>
        <Field label="Storage instructions (optional)">
          <input className={inputClass} value={storage} onChange={(e) => setStorage(e.target.value)} placeholder="e.g. Keep refrigerated, keep lid closed" />
        </Field>
        <div className="rounded-xl bg-gray-50 border border-gray-100 p-3 text-xs text-gray-500">
          The post-opening use-by date is calculated from the opening date. The printed expiry date still applies —
          whichever comes first is treated as the deadline, and reminders follow your reminder settings.
        </div>
        {error && <Alert kind="error">{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={submit}>{existing ? 'Save changes' : 'Mark as opened'}</Button>
        </div>
      </div>
    </Modal>
  );
}
