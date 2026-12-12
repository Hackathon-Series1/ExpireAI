import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from './supabase';
import { useAuth } from './auth';
import type { AppNotification, Batch, InventoryTransaction, Product, Sale, ShoppingListItem, ReminderDefaults, ReminderEvent } from './types';
import { computeRiskScore, computeVelocity, getExpiryInfo, suggestDiscount, todayStr, type RiskScore } from './intelligence';

const DISMISSED_PREFIX = '[dismissed] ';

export interface ProductRow {
  product: Product;
  batches: Batch[];
  totalRemaining: number;
  totalInitial: number;
  nextExpiry: string | null; // earliest expiry among batches with stock
  risk: RiskScore | null;
  velocity: number;
  isLowStock: boolean;
  inventoryValue: number; // purchase price * remaining
  isExpired: boolean;
}

export interface NewProductInput {
  name: string;
  category: string;
  brand?: string;
  barcode?: string;
  unit: string;
  isMedicine?: boolean;
  storageLocation?: string;
  purchaseDate?: string;
  minThreshold?: number;
  storageInstructions?: string;
  batch?: {
    batchNumber?: string;
    manufacturingDate?: string;
    expiryDate: string;
    quantity: number;
    purchasePrice?: number;
    sellingPrice?: number;
    minThreshold?: number;
  };
}

export function useInventory() {
  const { session } = useAuth();
  const uid = session?.user.id;
  const [products, setProducts] = useState<Product[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [transactions, setTransactions] = useState<InventoryTransaction[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [shoppingList, setShoppingList] = useState<ShoppingListItem[]>([]);
  const [reminderDefaults, setReminderDefaults] = useState<ReminderDefaults | null>(null);
  const [reminderEvents, setReminderEvents] = useState<ReminderEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    if (!uid) return;
    setLoading(true);
    setError('');
    const [p, b, t, s, n, sl, rd, re] = await Promise.all([
      supabase.from('products').select('*').order('created_at', { ascending: false }),
      supabase.from('batches').select('*').order('expiry_date', { ascending: true }),
      supabase.from('inventory_transactions').select('*').order('occurred_at', { ascending: false }).limit(1000),
      supabase.from('sales').select('*').order('created_at', { ascending: false }).limit(1000),
      supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(100),
      supabase.from('shopping_list').select('*').order('created_at', { ascending: false }),
      supabase.from('reminder_defaults').select('*').maybeSingle(),
      supabase.from('reminder_events').select('*').order('shown_at', { ascending: false }).limit(300),
    ]);
    if (p.error || b.error || t.error || s.error || n.error || sl.error || rd.error || re.error) {
      setError('Could not load your inventory. Please try again.');
      setLoading(false);
      return;
    }
    setProducts(p.data ?? []);
    setBatches(b.data ?? []);
    setTransactions(t.data ?? []);
    setSales(s.data ?? []);
    setNotifications((n.data ?? []).filter((item) => !item.message.startsWith(DISMISSED_PREFIX)));
    setShoppingList(sl.data ?? []);
    setReminderDefaults((rd.data as ReminderDefaults) ?? null);
    setReminderEvents(re.data ?? []);
    setLoading(false);
  }, [uid]);

  useEffect(() => {
    if (uid) reload();
    else { setLoading(false); setProducts([]); setBatches([]); setTransactions([]); setSales([]); setNotifications([]); setShoppingList([]); setReminderDefaults(null); setReminderEvents([]); }
  }, [uid, reload]);

  const rows: ProductRow[] = useMemo(() => {
    return products.map((product) => {
      const pb = batches.filter((b) => b.product_id === product.id);
      const totalRemaining = pb.reduce((s, b) => s + Number(b.remaining_quantity), 0);
      const totalInitial = pb.reduce((s, b) => s + Number(b.initial_quantity), 0);
      const inStock = pb.filter((b) => b.remaining_quantity > 0).sort((a, b2) => a.expiry_date.localeCompare(b2.expiry_date));
      const nextExpiry = inStock[0]?.expiry_date ?? null;
      const velocity = pb.reduce((s, b) => s + computeVelocity(transactions, b), 0);
      const primaryBatch = inStock[0] ?? pb[0] ?? null;
      const risk = primaryBatch && Number(primaryBatch.remaining_quantity) > 0
        ? computeRiskScore(product, primaryBatch, velocity)
        : null;
      const isLowStock = totalRemaining > 0 && totalRemaining <= Number(product.min_threshold);
      const inventoryValue = pb.reduce((s, b) => s + Number(b.remaining_quantity) * Number(b.purchase_price), 0);
      const isExpired = totalRemaining > 0 && pb.every((b) => Number(b.remaining_quantity) === 0 || b.expiry_date < todayStr());
      return { product, batches: pb, totalRemaining, totalInitial, nextExpiry, risk, velocity, isLowStock, inventoryValue, isExpired };
    });
  }, [products, batches, transactions]);

  // ---------- mutations ----------

  const addProduct = async (input: NewProductInput): Promise<{ error: string | null }> => {
    if (!uid) return { error: 'Not signed in' };
    if (!input.name.trim()) return { error: 'Product name is required.' };
    if (input.batch) {
      if (!input.batch.expiryDate) return { error: 'Expiry date is required.' };
      if (!(Number(input.batch.quantity) > 0)) return { error: 'Quantity must be greater than zero.' };
    }
    const { data: prod, error: pErr } = await supabase
      .from('products')
      .insert({
        name: input.name.trim(),
        category: input.category,
        brand: input.brand || null,
        barcode: input.barcode || null,
        unit: input.unit,
        is_medicine: input.isMedicine ?? input.category === 'Medicines',
        storage_location: input.storageLocation || null,
        purchase_date: input.purchaseDate || null,
        min_threshold: input.minThreshold ?? 0,
        storage_instructions: input.storageInstructions || null,
      })
      .select()
      .maybeSingle();
    if (pErr || !prod) return { error: pErr?.message ?? 'Could not save product.' };

    if (input.batch) {
      const { data: insertedBatch, error: bErr } = await supabase.from('batches').insert({
        product_id: prod.id,
        batch_number: input.batch.batchNumber || null,
        manufacturing_date: input.batch.manufacturingDate || null,
        expiry_date: input.batch.expiryDate,
        initial_quantity: input.batch.quantity,
        remaining_quantity: input.batch.quantity,
        purchase_price: input.batch.purchasePrice ?? 0,
        selling_price: input.batch.sellingPrice ?? 0,
        min_threshold: input.batch.minThreshold ?? 0,
      }).select('id').maybeSingle();
      if (bErr) return { error: bErr.message };
      const { error: txErr } = await supabase.from('inventory_transactions').insert({
        product_id: prod.id,
        batch_id: insertedBatch?.id ?? null,
        transaction_type: 'initial',
        quantity: input.batch.quantity,
        reason: 'Initial stock',
        unit_cost: input.batch.purchasePrice ?? 0,
      });
      if (txErr) return { error: txErr.message };
    }
    await reload();
    return { error: null };
  };

  const addBatch = async (productId: string, batch: NonNullable<NewProductInput['batch']>): Promise<{ error: string | null }> => {
    if (!batch.expiryDate) return { error: 'Expiry date is required.' };
    if (!(Number(batch.quantity) > 0)) return { error: 'Quantity must be greater than zero.' };
    const { data: insertedBatch, error: bErr } = await supabase.from('batches').insert({
      product_id: productId,
      batch_number: batch.batchNumber || null,
      manufacturing_date: batch.manufacturingDate || null,
      expiry_date: batch.expiryDate,
      initial_quantity: batch.quantity,
      remaining_quantity: batch.quantity,
      purchase_price: batch.purchasePrice ?? 0,
      selling_price: batch.sellingPrice ?? 0,
      min_threshold: batch.minThreshold ?? 0,
    }).select('id').maybeSingle();
    if (bErr) return { error: bErr.message };
    const { error: txErr } = await supabase.from('inventory_transactions').insert({
      product_id: productId,
      batch_id: insertedBatch?.id ?? null,
      transaction_type: 'restock',
      quantity: batch.quantity,
      reason: 'Restocked batch',
      unit_cost: batch.purchasePrice ?? 0,
    });
    if (txErr) return { error: txErr.message };
    await reload();
    return { error: null };
  };

  const updateBatch = async (batchId: string, updates: Partial<Pick<Batch, 'batch_number' | 'expiry_date' | 'initial_quantity' | 'remaining_quantity' | 'purchase_price' | 'selling_price' | 'min_threshold' | 'manufacturing_date'>>): Promise<{ error: string | null }> => {
    const { error } = await supabase.from('batches').update(updates).eq('id', batchId);
    if (error) return { error: error.message };
    await reload();
    return { error: null };
  };

  const deleteBatch = async (batchId: string): Promise<{ error: string | null }> => {
    const { error } = await supabase.from('batches').delete().eq('id', batchId);
    if (error) return { error: error.message };
    await reload();
    return { error: null };
  };

  const updateProduct = async (productId: string, updates: Partial<Pick<Product, 'name' | 'category' | 'brand' | 'barcode' | 'unit' | 'storage_location' | 'purchase_date' | 'min_threshold' | 'is_medicine' | 'opened_at' | 'open_shelf_life_days' | 'open_shelf_life_source' | 'storage_instructions' | 'reminder_days' | 'reminders_enabled'>>): Promise<{ error: string | null }> => {
    const { error } = await supabase.from('products').update(updates).eq('id', productId);
    if (error) return { error: error.message };
    await reload();
    return { error: null };
  };

  const markOpened = async (productId: string, openedDate: string, shelfLifeDays: number, source: 'manufacturer' | 'user', storageInstructions?: string): Promise<{ error: string | null }> => {
    const res = await updateProduct(productId, {
      opened_at: openedDate,
      open_shelf_life_days: shelfLifeDays,
      open_shelf_life_source: source,
      ...(storageInstructions !== undefined ? { storage_instructions: storageInstructions } : {}),
    });
    return res;
  };

  const markUnopened = async (productId: string): Promise<{ error: string | null }> => {
    return updateProduct(productId, { opened_at: null, open_shelf_life_days: null, open_shelf_life_source: null });
  };

  const deleteProduct = async (productId: string): Promise<{ error: string | null }> => {
    const { error } = await supabase.from('products').delete().eq('id', productId);
    if (error) return { error: error.message };
    await reload();
    return { error: null };
  };

  /**
   * Deduct stock from a product using FEFO (First Expired, First Out).
   * Spreads the deduction across batches by earliest expiry, skipping expired
   * batches and optional excluded batch ids. Records ledger + sale rows.
   */
  const deductStock = async (opts: {
    productId: string;
    quantity: number;
    type: InventoryTransaction['transaction_type'];
    reason?: string;
    batchId?: string; // explicit batch (skips FEFO)
    recordSale?: boolean;
    unitPriceOverride?: number;
  }): Promise<{ error: string | null }> => {
    if (!uid) return { error: 'Not signed in' };
    const qty = Number(opts.quantity);
    if (!(qty > 0)) return { error: 'Quantity must be greater than zero.' };

    const pb = batches
      .filter((b) => b.product_id === opts.productId && Number(b.remaining_quantity) > 0)
      .sort((a, b) => a.expiry_date.localeCompare(b.expiry_date));
    if (pb.length === 0) return { error: 'No stock available for this product.' };

    const today = todayStr();
    let candidates = pb;
    if (opts.type === 'sale') {
      candidates = pb.filter((b) => b.expiry_date >= today);
      if (candidates.length === 0) return { error: 'All remaining stock of this product has expired and cannot be sold.' };
    }
    const target = opts.batchId ? candidates.filter((b) => b.id === opts.batchId) : candidates;
    if (opts.batchId && target.length === 0) return { error: 'Selected batch not found.' };

    const available = target.reduce((s, b) => s + Number(b.remaining_quantity), 0);
    if (available < qty) return { error: `Not enough stock. Only ${available} available.` };

    let remaining = qty;
    const rows: { batch: Batch; take: number }[] = [];
    for (const b of target) {
      if (remaining <= 0) break;
      const take = Math.min(Number(b.remaining_quantity), remaining);
      rows.push({ batch: b, take });
      remaining -= take;
    }

    for (const { batch, take } of rows) {
      const unitPrice = opts.unitPriceOverride ?? (Number(batch.selling_price) || 0);
      const unitCost = Number(batch.purchase_price) || 0;
      if (opts.type === 'sale') {
        const { error: chkErr } = await supabase.rpc('sell_batch_security_check', { p_batch_id: batch.id, p_qty: take });
        if (chkErr) return { error: chkErr.message };
      }
      const { error: upErr } = await supabase
        .from('batches')
        .update({ remaining_quantity: Number(batch.remaining_quantity) - take })
        .eq('id', batch.id);
      if (upErr) return { error: upErr.message };
      const { error: txErr } = await supabase.from('inventory_transactions').insert({
        product_id: opts.productId,
        batch_id: batch.id,
        transaction_type: opts.type,
        quantity: take,
        reason: opts.reason ?? null,
        unit_cost: unitCost,
        unit_price: unitPrice,
        revenue: opts.recordSale ? take * unitPrice : 0,
      });
      if (txErr) return { error: txErr.message };
      if (opts.recordSale) {
        const { error: sErr } = await supabase.from('sales').insert({
          product_id: opts.productId,
          batch_id: batch.id,
          quantity: take,
          unit_price: unitPrice,
          revenue: take * unitPrice,
        });
        if (sErr) return { error: sErr.message };
      }
    }

    await reload();
    return { error: null };
  };

  const sell = (productId: string, quantity: number, batchId?: string, unitPriceOverride?: number) =>
    deductStock({ productId, quantity, type: 'sale', reason: 'Sold via sales terminal', batchId, recordSale: true, unitPriceOverride });

  const recordConsumption = (productId: string, quantity: number, batchId?: string) =>
    deductStock({ productId, quantity, type: 'consumption', reason: 'Household consumption', batchId });

  const recordWaste = (productId: string, quantity: number, reason: string, batchId?: string) =>
    deductStock({ productId, quantity, type: 'waste', reason, batchId });

  const recordDonation = (productId: string, quantity: number, batchId?: string) =>
    deductStock({ productId, quantity, type: 'donation', reason: 'Donated via rescue network', batchId });

  const recordRestock = async (productId: string, quantity: number, batch: NonNullable<NewProductInput['batch']>): Promise<{ error: string | null }> => {
    const res = await addBatch(productId, batch);
    return res;
  };

  // ---------- notifications ----------

  const generatingNotifsRef = useMemo(() => ({ current: false }), []);
  const generateNotifications = useCallback(async () => {
    if (!uid || generatingNotifsRef.current) return;
    generatingNotifsRef.current = true;
    try {
      const { data: existing, error: exErr } = await supabase.from('notifications').select('message').limit(300);
      if (exErr) { setError(exErr.message); return; }
      const seen = new Set(
        (existing ?? []).map((n) => (n.message.startsWith(DISMISSED_PREFIX) ? n.message.slice(DISMISSED_PREFIX.length) : n.message)),
      );
      const rows: Omit<AppNotification, 'id' | 'created_at' | 'user_id'>[] = [];

      for (const product of products) {
        const pb = batches.filter((b) => b.product_id === product.id && Number(b.remaining_quantity) > 0);
        const totalRemaining = pb.reduce((s, b) => s + Number(b.remaining_quantity), 0);
        for (const b of pb) {
          const info = getExpiryInfo(b.expiry_date);
          if (info.level === 'expired') {
            const msg = product.is_medicine
              ? `${product.name} expired on ${b.expiry_date}. Quarantined for safe disposal — do not sell or use.`
              : `${product.name} expired on ${b.expiry_date}. Excluded from sale — record wastage or disposal.`;
            if (!seen.has(msg)) { seen.add(msg); rows.push({ message: msg, type: 'expired', priority: 'critical', is_read: false, product_id: product.id }); }
          } else if (info.level === 'today') {
            const msg = `${product.name} expires today — take action now.`;
            if (!seen.has(msg)) { seen.add(msg); rows.push({ message: msg, type: 'expiry', priority: 'high', is_read: false, product_id: product.id }); }
          } else if (info.level === 'critical' || info.level === 'warning') {
            const msg = `${product.name} is approaching expiry (${info.daysLeft} day${info.daysLeft === 1 ? '' : 's'} left).`;
            if (!seen.has(msg)) { seen.add(msg); rows.push({ message: msg, type: 'expiry', priority: info.level === 'critical' ? 'high' : 'medium', is_read: false, product_id: product.id }); }
          }
        }
        if (totalRemaining > 0 && totalRemaining <= Number(product.min_threshold) && Number(product.min_threshold) > 0) {
          const msg = `${product.name} stock is running low (${totalRemaining} ${product.unit} left).`;
          if (!seen.has(msg)) { seen.add(msg); rows.push({ message: msg, type: 'low_stock', priority: 'medium', is_read: false, product_id: product.id }); }
        }
      }
      const highRisk = rows.filter((r) => r.priority === 'critical' || r.priority === 'high').length;
      if (highRisk >= 5 && products.length > 0) {
        const msg = `${highRisk} items in your inventory need urgent attention.`;
        if (!seen.has(msg)) { seen.add(msg); rows.push({ message: msg, type: 'risk', priority: 'high', is_read: false, product_id: null }); }
      }
      if (rows.length === 0) return;
      const { error: insErr } = await supabase.from('notifications').insert(rows);
      if (insErr) setError(insErr.message);
    } finally {
      generatingNotifsRef.current = false;
    }
  }, [uid, products, batches, generatingNotifsRef]);

  // Generate once per load cycle using freshly reloaded products/batches
  const notifGeneratedRef = useMemo(() => ({ current: false }), []);
  useEffect(() => {
    if (loading) { notifGeneratedRef.current = false; return; }
    if (notifGeneratedRef.current) return;
    notifGeneratedRef.current = true;
    (async () => {
      await generateNotifications();
      const { data, error: nErr } = await supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(100);
      if (nErr) { setError(nErr.message); return; }
      setNotifications((data ?? []).filter((item) => !item.message.startsWith(DISMISSED_PREFIX)));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  const markNotificationRead = async (id: string): Promise<{ error: string | null }> => {
    const { error: err } = await supabase.from('notifications').update({ is_read: true }).eq('id', id);
    if (err) { setError(err.message); return { error: err.message }; }
    setNotifications((ns) => ns.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
    return { error: null };
  };

  const dismissNotification = async (id: string): Promise<{ error: string | null }> => {
    const target = notifications.find((n) => n.id === id);
    const nextMessage = target
      ? (target.message.startsWith(DISMISSED_PREFIX) ? target.message : `${DISMISSED_PREFIX}${target.message}`)
      : undefined;
    const { error: err } = await supabase
      .from('notifications')
      .update({ is_read: true, ...(nextMessage !== undefined ? { message: nextMessage } : {}) })
      .eq('id', id);
    if (err) { setError(err.message); return { error: err.message }; }
    setNotifications((ns) => ns.filter((n) => n.id !== id));
    return { error: null };
  };

  const markAllNotificationsRead = async (): Promise<{ error: string | null }> => {
    const unread = notifications.filter((n) => !n.is_read).map((n) => n.id);
    if (unread.length === 0) return { error: null };
    const { error: err } = await supabase.from('notifications').update({ is_read: true }).in('id', unread);
    if (err) { setError(err.message); return { error: err.message }; }
    setNotifications((ns) => ns.map((n) => ({ ...n, is_read: true })));
    return { error: null };
  };

  // ---------- reminders ----------

  const saveReminderDefaults = async (defaultDays: number, categoryDays: Record<string, number>): Promise<{ error: string | null }> => {
    if (!uid) return { error: 'Not signed in' };
    const payload = { default_days: defaultDays, category_days: categoryDays, updated_at: new Date().toISOString() };
    const { error } = await supabase.from('reminder_defaults').upsert(payload, { onConflict: 'user_id' });
    if (error) return { error: error.message };
    setReminderDefaults((prev) => prev
      ? { ...prev, ...payload }
      : { id: '', user_id: uid, default_days: defaultDays, category_days: categoryDays });
    return { error: null };
  };

  const updateReminderEvent = async (id: string, status: ReminderEvent['status'], snoozeUntil?: string): Promise<{ error: string | null }> => {
    const { error } = await supabase.from('reminder_events').update({
      status,
      ...(snoozeUntil ? { snooze_until: snoozeUntil } : {}),
    }).eq('id', id);
    if (error) return { error: error.message };
    setReminderEvents((es) => es.map((e) => (e.id === id ? { ...e, status, snooze_until: snoozeUntil ?? e.snooze_until } : e)));
    return { error: null };
  };

  const upsertReminderEvent = async (
    productId: string,
    deadlineKind: 'expiry' | 'opened',
    dueDate: string,
    status: ReminderEvent['status'],
    snoozeUntil?: string,
  ): Promise<{ data: ReminderEvent | null; error: string | null }> => {
    if (!uid) return { data: null, error: 'Not signed in' };
    const { data, error: err } = await supabase
      .from('reminder_events')
      .upsert(
        {
          product_id: productId,
          deadline_kind: deadlineKind,
          due_date: dueDate,
          status,
          snooze_until: snoozeUntil ?? null,
          shown_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,product_id,deadline_kind,due_date' },
      )
      .select()
      .maybeSingle();
    if (err) {
      setError(err.message);
      return { data: null, error: err.message };
    }
    if (data) {
      const row = data as ReminderEvent;
      setReminderEvents((es) => {
        const idx = es.findIndex(
          (e) =>
            e.id === row.id ||
            (e.product_id === row.product_id && e.deadline_kind === row.deadline_kind && e.due_date === row.due_date),
        );
        if (idx >= 0) {
          const copy = [...es];
          copy[idx] = row;
          return copy;
        }
        return [row, ...es];
      });
      return { data: row, error: null };
    }
    return { data: null, error: null };
  };

  const recordReminderShown = async (productId: string, deadlineKind: 'expiry' | 'opened', dueDate: string): Promise<ReminderEvent | null> => {
    const res = await upsertReminderEvent(productId, deadlineKind, dueDate, 'shown');
    return res.data;
  };

  // ---------- shopping list ----------

  const addShoppingItem = async (productName: string, quantity: number, unit?: string): Promise<{ error: string | null }> => {
    if (!productName.trim()) return { error: 'Product name is required.' };
    const { error: err } = await supabase.from('shopping_list').insert({ product_name: productName.trim(), quantity, unit: unit || null });
    if (err) { setError(err.message); return { error: err.message }; }
    await reload();
    return { error: null };
  };
  const toggleShoppingItem = async (item: ShoppingListItem): Promise<{ error: string | null }> => {
    const { error: err } = await supabase.from('shopping_list').update({ is_completed: !item.is_completed }).eq('id', item.id);
    if (err) { setError(err.message); return { error: err.message }; }
    await reload();
    return { error: null };
  };
  const removeShoppingItem = async (id: string): Promise<{ error: string | null }> => {
    const { error: err } = await supabase.from('shopping_list').delete().eq('id', id);
    if (err) { setError(err.message); return { error: err.message }; }
    await reload();
    return { error: null };
  };

  // ---------- discounts ----------

  const computeSuggestionsForBatches = () => {
    const out: { batch: Batch; product: Product; suggestion: NonNullable<ReturnType<typeof suggestDiscount>> }[] = [];
    for (const b of batches) {
      if (Number(b.remaining_quantity) <= 0) continue;
      const product = products.find((p) => p.id === b.product_id);
      if (!product) continue;
      const info = getExpiryInfo(b.expiry_date);
      if (info.level === 'expired') continue;
      const s = suggestDiscount(info.daysLeft, Number(b.remaining_quantity), product.category);
      if (s) out.push({ batch: b, product, suggestion: s });
    }
    return out;
  };

  return {
    products, batches, transactions, sales, notifications, shoppingList, rows,
    reminderDefaults, reminderEvents,
    loading, error, reload,
    addProduct, addBatch, updateBatch, deleteBatch, updateProduct, deleteProduct,
    markOpened, markUnopened,
    saveReminderDefaults, updateReminderEvent, upsertReminderEvent, recordReminderShown,
    sell, recordConsumption, recordWaste, recordDonation, recordRestock,
    markNotificationRead, dismissNotification, markAllNotificationsRead,
    addShoppingItem, toggleShoppingItem, removeShoppingItem,
    computeSuggestionsForBatches,
  };
}

export type Inventory = ReturnType<typeof useInventory>;
