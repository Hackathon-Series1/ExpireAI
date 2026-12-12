import { useCallback, useEffect, useState } from 'react';
import { HandHeart, Handshake, Package, Plus, X, Check, Inbox, Truck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import type { Inventory, ProductRow } from '@/lib/useInventory';
import { Card, Button, Badge, EmptyState, Spinner, Modal, Field, inputClass, Alert, useToast } from '@/components/ui';
import { getExpiryInfo, formatDate, todayStr, RISK_STYLES } from '@/lib/intelligence';
import type { Product, Batch } from '@/lib/types';

// Categories that must never be listed for donation (safety-consistent with the discount engine).
const DONATION_BLOCKED = ['Medicines', 'Personal care', 'Cleaning products'];

interface SurplusListing {
  id: string;
  user_id: string;
  product_id: string;
  batch_id: string;
  product_name: string;
  product_category: string;
  business_name: string;
  quantity: number;
  unit: string;
  expiry_date: string;
  notes: string | null;
  status: 'open' | 'fulfilled' | 'closed';
  created_at: string;
}

interface SurplusRequest {
  id: string;
  user_id: string;
  listing_id: string;
  requester_name: string;
  org_name: string | null;
  quantity: number;
  message: string | null;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
}

interface ListingView extends SurplusListing {
  product: Product | null;
  businessName: string;
  pendingQty: number;
}

export function SurplusRescuePage({ inv }: { inv: Inventory }) {
  const { session } = useAuth();
  const { showToast } = useToast();
  const [tab, setTab] = useState<'browse' | 'mine' | 'requests'>('browse');
  const [listings, setListings] = useState<ListingView[]>([]);
  const [requests, setRequests] = useState<SurplusRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  const uid = session?.user.id;

  const load = useCallback(async () => {
    if (!uid) return;
    setLoading(true);
    setError('');
    const [lRes, rRes, profilesRes] = await Promise.all([
      supabase.from('surplus_listings').select('*').order('created_at', { ascending: false }),
      supabase.from('surplus_requests').select('*').order('created_at', { ascending: false }),
      supabase.from('profiles').select('id, full_name, business_name'),
    ]);
    if (lRes.error || rRes.error) {
      setError('Could not load the surplus network. Please try again.');
      setLoading(false);
      return;
    }
    const profiles = (profilesRes.data ?? []) as { id: string; full_name: string; business_name: string | null }[];
    const nameOf = (id: string) => {
      const p = profiles.find((x) => x.id === id);
      return p?.business_name || p?.full_name || 'A business';
    };
    const reqs = rRes.data ?? [];
    const views: ListingView[] = (lRes.data ?? []).map((l: SurplusListing) => ({
      ...l,
      product: inv.products.find((p) => p.id === l.product_id) ?? null,
      businessName: l.business_name || nameOf(l.user_id),
      pendingQty: reqs.filter((r) => r.listing_id === l.id && r.status === 'pending').reduce((s, r) => s + Number(r.quantity), 0),
    }));
    setListings(views);
    setRequests(reqs);
    setLoading(false);
  }, [uid, inv.products]);

  useEffect(() => { void load(); }, [load]);

  const eligibleRows: ProductRow[] = inv.rows.filter((r) => {
    if (DONATION_BLOCKED.includes(r.product.category)) return false;
    return r.batches.some((b) => Number(b.remaining_quantity) > 0 && b.expiry_date >= todayStr());
  });

  const approveRequest = async (req: SurplusRequest, listing: ListingView) => {
    if (!listing.product) { showToast('error', 'The product for this listing no longer exists'); return; }
    const res = await inv.recordDonation(listing.product.id, Number(req.quantity), listing.batch_id);
    if (res.error) { showToast('error', res.error); return; }

    const newQty = Number(listing.quantity) - Number(req.quantity);
    const { error: lErr } = await supabase
      .from('surplus_listings')
      .update({ status: newQty <= 0 ? 'fulfilled' : 'open', quantity: Math.max(0, newQty), updated_at: new Date().toISOString() })
      .eq('id', listing.id);
    if (lErr) { showToast('error', lErr.message); return; }

    const { error: rErr } = await supabase.from('surplus_requests').update({ status: 'approved', updated_at: new Date().toISOString() }).eq('id', req.id);
    if (rErr) { showToast('error', rErr.message); return; }

    showToast('success', `Donation approved — ${req.quantity} ${listing.unit} of ${listing.product.name} recorded`);
    await load();
  };

  const rejectRequest = async (req: SurplusRequest) => {
    const { error: rErr } = await supabase.from('surplus_requests').update({ status: 'rejected', updated_at: new Date().toISOString() }).eq('id', req.id);
    if (rErr) { showToast('error', rErr.message); return; }
    showToast('info', 'Request rejected');
    await load();
  };

  const closeListing = async (listing: ListingView) => {
    const { error: lErr } = await supabase.from('surplus_listings').update({ status: 'closed', updated_at: new Date().toISOString() }).eq('id', listing.id);
    if (lErr) { showToast('error', lErr.message); return; }
    showToast('info', 'Listing closed');
    await load();
  };

  const incoming = requests.filter((r) => listings.some((l) => l.id === r.listing_id && l.user_id === uid));
  const myRequests = requests.filter((r) => r.user_id === uid);

  if (loading) return <div className="flex justify-center py-20"><Spinner className="text-green-600" size={28} /></div>;
  if (error) return <Alert kind="error">{error}</Alert>;

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Surplus Rescue Network</h1>
          <p className="text-sm text-gray-500">
            List eligible surplus for donation and respond to requests from community organizations. Only unexpired, safe products can be listed — never medicines or expired stock.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)} disabled={eligibleRows.length === 0}><Plus size={16} /> List surplus</Button>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        {([['browse', 'Available surplus', <Package size={15} key="p" />], ['mine', 'My listings', <Truck size={15} key="t" />], ['requests', `Requests${incoming.filter((r) => r.status === 'pending').length > 0 ? ` (${incoming.filter((r) => r.status === 'pending').length})` : ''}`, <Inbox size={15} key="i" />]] as const).map(([id, label, icon]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium transition ${tab === id ? 'bg-green-600 text-white shadow-sm' : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'}`}
          >
            {icon} {label}
          </button>
        ))}
      </div>

      {tab === 'browse' && (
        <div className="space-y-3">
          {listings.filter((l) => l.status === 'open' && l.user_id !== uid).length === 0 ? (
            <Card>
              <EmptyState
                icon={<HandHeart size={22} />}
                title="No surplus available right now"
                description="When businesses list eligible surplus stock, it appears here for community organizations to request."
              />
            </Card>
          ) : (
            listings.filter((l) => l.status === 'open' && l.user_id !== uid).map((l) => (
              <ListingCard key={l.id} listing={l} />
            ))
          )}
        </div>
      )}

      {tab === 'mine' && (
        <div className="space-y-3">
          {listings.filter((l) => l.user_id === uid).length === 0 ? (
            <Card>
              <EmptyState
                icon={<Truck size={22} />}
                title="You have no surplus listings"
                description="List near-expiry stock that is still safe and unexpired so community organizations can request it. Donations are recorded and counted in your impact reports."
                action={eligibleRows.length > 0 ? <Button onClick={() => setCreateOpen(true)}><Plus size={16} /> List surplus</Button> : undefined}
              />
            </Card>
          ) : (
            listings.filter((l) => l.user_id === uid).map((l) => (
              <ListingCard key={l.id} listing={l} isMine onClose={() => closeListing(l)} />
            ))
          )}
        </div>
      )}

      {tab === 'requests' && (
        <div className="space-y-3">
          {incoming.length === 0 ? (
            <Card>
              <EmptyState icon={<Inbox size={22} />} title="No requests yet" description="Requests for your surplus listings will appear here for you to approve or reject." />
            </Card>
          ) : (
            incoming.map((r) => {
              const listing = listings.find((l) => l.id === r.listing_id);
              return (
                <Card key={r.id}>
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-gray-900">{r.requester_name}</span>
                        {r.org_name && <Badge className="bg-gray-100 text-gray-600 border-gray-200">{r.org_name}</Badge>}
                        <StatusBadge status={r.status} />
                      </div>
                      <p className="text-sm text-gray-600 mt-1">
                        Requests <strong>{r.quantity}</strong> {listing?.unit ?? ''} of <strong>{listing?.product?.name ?? listing?.product_name ?? 'a listed product'}</strong>
                      </p>
                      {r.message && <p className="text-sm text-gray-500 mt-1 italic">"{r.message}"</p>}
                      <p className="text-[11px] text-gray-400 mt-1">{new Date(r.created_at).toLocaleString()}</p>
                    </div>
                    {r.status === 'pending' && listing && (
                      <div className="flex items-center gap-2">
                        <Button variant="primary" onClick={() => approveRequest(r, listing)}><Check size={15} /> Approve &amp; record donation</Button>
                        <Button variant="secondary" onClick={() => rejectRequest(r)}><X size={15} /> Reject</Button>
                      </div>
                    )}
                  </div>
                </Card>
              );
            })
          )}
        </div>
      )}

      {/* Requests I sent, shown at the bottom of browse for convenience */}
      {tab === 'browse' && myRequests.length > 0 && (
        <Card>
          <h2 className="font-semibold text-gray-900 mb-3">My requests</h2>
          <div className="space-y-2">
            {myRequests.map((r) => {
              const listing = listings.find((l) => l.id === r.listing_id);
              return (
                <div key={r.id} className="flex items-center justify-between text-sm">
                  <span className="text-gray-700">{listing?.product?.name ?? listing?.product_name ?? 'Listing removed'} · {r.quantity} {listing?.unit ?? ''}</span>
                  <StatusBadge status={r.status} />
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {createOpen && (
        <CreateListingModal
          inv={inv}
          onClose={() => setCreateOpen(false)}
          onCreated={() => { setCreateOpen(false); void load(); }}
        />
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: SurplusRequest['status'] | SurplusListing['status'] }) {
  const styles: Record<string, string> = {
    pending: 'bg-amber-50 text-amber-700 border-amber-200',
    approved: 'bg-green-50 text-green-700 border-green-200',
    rejected: 'bg-red-50 text-red-600 border-red-200',
    open: 'bg-green-50 text-green-700 border-green-200',
    fulfilled: 'bg-gray-100 text-gray-600 border-gray-200',
    closed: 'bg-gray-100 text-gray-400 border-gray-200',
  };
  return <Badge className={styles[status]}>{status}</Badge>;
}

function ListingCard({ listing, isMine = false, onClose }: { listing: ListingView; isMine?: boolean; onClose?: () => void }) {
  const { session } = useAuth();
  const { showToast } = useToast();
  const [requestOpen, setRequestOpen] = useState(false);
  const info = getExpiryInfo(listing.expiry_date);
  const available = Number(listing.quantity) - listing.pendingQty;

  return (
    <Card>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-semibold text-gray-900">{listing.product?.name ?? listing.product_name ?? 'Removed product'}</h3>
            {(listing.product?.category ?? listing.product_category) && <Badge className="bg-gray-100 text-gray-600 border-gray-200">{listing.product?.category ?? listing.product_category}</Badge>}
            <Badge className={RISK_STYLES[info.level].badge}>{info.label}</Badge>
            <StatusBadge status={listing.status} />
          </div>
          <p className="text-sm text-gray-500 mt-1">
            {available} {listing.unit} available (of {listing.quantity} listed) · from <strong>{listing.businessName}</strong> · expires {formatDate(listing.expiry_date)}
          </p>
          {listing.pendingQty > 0 && <p className="text-xs text-amber-600 mt-0.5">{listing.pendingQty} {listing.unit} already requested</p>}
          {listing.notes && <p className="text-sm text-gray-500 mt-1 italic">{listing.notes}</p>}
        </div>
        <div className="flex items-center gap-2">
          {!isMine && session && listing.status === 'open' && available > 0 && (
            <Button variant="primary" onClick={() => setRequestOpen(true)}><Handshake size={15} /> Request</Button>
          )}
          {isMine && listing.status === 'open' && (
            <Button variant="secondary" onClick={onClose}><X size={15} /> Close listing</Button>
          )}
        </div>
      </div>
      {requestOpen && (
        <RequestModal
          listing={listing}
          available={available}
          onClose={() => setRequestOpen(false)}
          onDone={async (ok, msg) => {
            setRequestOpen(false);
            showToast(ok ? 'success' : 'error', msg);
          }}
        />
      )}
    </Card>
  );
}

function RequestModal({ listing, available, onClose, onDone }: {
  listing: ListingView;
  available: number;
  onClose: () => void;
  onDone: (ok: boolean, msg: string) => void;
}) {
  const { profile } = useAuth();
  const [name, setName] = useState(profile?.business_name || profile?.full_name || '');
  const [orgName, setOrgName] = useState('');
  const [qty, setQty] = useState(String(Math.min(1, available)));
  const [message, setMessage] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setErr('');
    const q = Number(qty);
    if (!name.trim()) { setErr('Enter your name or organization contact.'); return; }
    if (!(q > 0) || q > available) { setErr(`Enter a quantity between 0 and ${available}.`); return; }
    setBusy(true);
    const { error } = await supabase.from('surplus_requests').insert({
      listing_id: listing.id,
      requester_name: name.trim(),
      org_name: orgName.trim() || null,
      quantity: q,
      message: message.trim() || null,
    });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    onDone(true, 'Request sent — the listing business will approve or reject it');
  };

  return (
    <Modal open onClose={onClose} title={`Request surplus — ${listing.product?.name ?? ''}`}>
      <div className="space-y-4">
        <p className="text-sm text-gray-500">{available} {listing.unit} available · expires {formatDate(listing.expiry_date)}</p>
        <Field label="Your name / contact">
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Organization (optional)">
          <input className={inputClass} value={orgName} onChange={(e) => setOrgName(e.target.value)} placeholder="e.g. Community Food Bank" />
        </Field>
        <Field label={`Quantity (${listing.unit})`} hint={`Up to ${available}`}>
          <input type="number" min="0" step="any" className={inputClass} value={qty} onChange={(e) => setQty(e.target.value)} />
        </Field>
        <Field label="Message (optional)">
          <textarea className={inputClass} rows={2} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Pickup timing, beneficiaries…" />
        </Field>
        {err && <Alert kind="error">{err}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={busy}>{busy ? <Spinner size={15} /> : <Handshake size={15} />} Send request</Button>
        </div>
      </div>
    </Modal>
  );
}

function CreateListingModal({ inv, onClose, onCreated }: { inv: Inventory; onClose: () => void; onCreated: () => void }) {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const eligible = inv.rows
    .filter((r) => !DONATION_BLOCKED.includes(r.product.category))
    .map((r) => ({
      row: r,
      batches: r.batches.filter((b) => Number(b.remaining_quantity) > 0 && b.expiry_date >= todayStr()),
    }))
    .filter((x) => x.batches.length > 0);

  const [productId, setProductId] = useState(eligible[0]?.row.product.id ?? '');
  const selected = eligible.find((x) => x.row.product.id === productId);
  const [batchId, setBatchId] = useState(selected?.batches[0]?.id ?? '');
  const batch = selected?.batches.find((b) => b.id === batchId) ?? selected?.batches[0];
  const [qty, setQty] = useState(batch ? String(Number(batch.remaining_quantity)) : '1');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState('');

  const submit = async () => {
    setErr('');
    if (!selected || !batch) { setErr('Pick a product and batch.'); return; }
    const q = Number(qty);
    if (!(q > 0) || q > Number(batch.remaining_quantity)) {
      setErr(`Enter a quantity between 0 and ${Number(batch.remaining_quantity)}.`);
      return;
    }
    const { error } = await supabase.from('surplus_listings').insert({
      product_id: selected.row.product.id,
      batch_id: batch.id,
      product_name: selected.row.product.name,
      product_category: selected.row.product.category,
      business_name: profile?.business_name || profile?.full_name || 'A business',
      quantity: q,
      unit: selected.row.product.unit,
      expiry_date: batch.expiry_date,
      notes: notes.trim() || null,
    });
    if (error) { setErr(error.message); return; }
    showToast('success', 'Surplus listed on the rescue network');
    onCreated();
  };

  return (
    <Modal open onClose={onClose} title="List surplus for donation" wide>
      <div className="space-y-4">
        {eligible.length === 0 ? (
          <Alert kind="info">No eligible stock. Only unexpired products outside restricted categories (medicines, personal care, cleaning) can be listed.</Alert>
        ) : (
          <>
            <Field label="Product">
              <select
                className={inputClass}
                value={productId}
                onChange={(e) => {
                  setProductId(e.target.value);
                  const next = eligible.find((x) => x.row.product.id === e.target.value);
                  setBatchId(next?.batches[0]?.id ?? '');
                  if (next?.batches[0]) setQty(String(Number(next.batches[0].remaining_quantity)));
                }}
              >
                {eligible.map((x) => (
                  <option key={x.row.product.id} value={x.row.product.id}>
                    {x.row.product.name} — {x.row.totalRemaining} {x.row.product.unit} in stock
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Batch">
              <select
                className={inputClass}
                value={batchId}
                onChange={(e) => {
                  setBatchId(e.target.value);
                  const b = selected?.batches.find((x) => x.id === e.target.value);
                  if (b) setQty(String(Number(b.remaining_quantity)));
                }}
              >
                {selected?.batches.map((b: Batch) => (
                  <option key={b.id} value={b.id}>Batch {b.batch_number ?? '—'} · expires {b.expiry_date} · {b.remaining_quantity} left</option>
                ))}
              </select>
            </Field>
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label={`Quantity (${selected?.row.product.unit ?? 'pcs'})`}>
                <input type="number" min="0" step="any" className={inputClass} value={qty} onChange={(e) => setQty(e.target.value)} />
              </Field>
              <Field label="Pickup notes (optional)">
                <input className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Pickup weekdays 9–5" />
              </Field>
            </div>
            {err && <Alert kind="error">{err}</Alert>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={onClose}>Cancel</Button>
              <Button onClick={submit}><HandHeart size={15} /> List surplus</Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
