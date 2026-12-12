import { useEffect, useRef, useState } from 'react';
import { BellRing, Clock, ChevronRight, ChevronLeft, Package } from 'lucide-react';
import type { Inventory } from '@/lib/useInventory';
import { computeDueRemindersForProduct, type DueReminder } from '@/lib/freshness';
import { formatDate } from '@/lib/intelligence';
import { Button, Badge, useToast } from '@/components/ui';

const SNOOZE_OPTIONS = [
  { hours: 4, label: '4 hours' },
  { hours: 24, label: 'Tomorrow' },
  { hours: 24 * 3, label: '3 days' },
];

/**
 * Session-scoped reminder popup. On mount it computes due reminders from real
 * inventory + per-product reminder settings, then shows them one by one in a modal.
 * Each shown reminder is recorded in reminder_events; dismissed/snoozed reminders
 * are not re-shown in this session (snoozed ones reappear after their snooze time
 * in a future session).
 */
export function ReminderPopup({ inv, onViewProduct }: { inv: Inventory; onViewProduct: (page: string) => void }) {
  const { showToast } = useToast();
  const [queue, setQueue] = useState<DueReminder[]>([]);
  const [idx, setIdx] = useState(0);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current || inv.loading) return;
    startedRef.current = true;
    const seen = new Set(
      inv.reminderEvents
        .filter((e) => e.status === 'dismissed' || e.status === 'shown')
        .map((e) => `${e.product_id}:${e.deadline_kind}:${e.due_date}`),
    );
    const snoozed = new Set(
      inv.reminderEvents
        .filter((e) => e.status === 'snoozed' && e.snooze_until && new Date(e.snooze_until).getTime() > Date.now())
        .map((e) => `${e.product_id}:${e.deadline_kind}:${e.due_date}`),
    );
    const due: DueReminder[] = [];
    for (const r of inv.rows) {
      const candidates = computeDueRemindersForProduct({
        product: r.product,
        earliestStockExpiry: r.nextExpiry,
        setting: inv.reminderDefaults ?? { default_days: 3, category_days: {} },
      });
      for (const c of candidates) {
        const key = `${c.productId}:${c.deadlineKind}:${c.deadlineDate}`;
        if (seen.has(key) || snoozed.has(key)) continue;
        due.push(c);
      }
    }
    due.sort((a, b) => a.daysLeft - b.daysLeft);
    if (due.length > 0) {
      setQueue(due);
      // record shown (best-effort)
      (async () => {
        for (const c of due) {
          const existing = inv.reminderEvents.find(
            (e) => e.product_id === c.productId && e.deadline_kind === c.deadlineKind && e.due_date === c.deadlineDate,
          );
          if (existing) {
            if (existing.status === 'snoozed') {
              await inv.upsertReminderEvent(c.productId, c.deadlineKind, c.deadlineDate, 'shown');
            }
          } else {
            await inv.recordReminderShown(c.productId, c.deadlineKind, c.deadlineDate);
          }
        }
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inv.loading]);

  const current = queue[idx] ?? null;

  const dismiss = async () => {
    if (!current) return;
    const res = await inv.upsertReminderEvent(current.productId, current.deadlineKind, current.deadlineDate, 'dismissed');
    if (res.error) { showToast('error', res.error); return; }
    setIdx((i) => i + 1);
  };

  const snooze = async (hours: number) => {
    if (!current) return;
    const until = new Date(Date.now() + hours * 3600000).toISOString();
    const res = await inv.upsertReminderEvent(current.productId, current.deadlineKind, current.deadlineDate, 'snoozed', until);
    if (res.error) { showToast('error', res.error); return; }
    showToast('info', `Reminder snoozed until ${new Date(until).toLocaleString([], { hour: '2-digit', minute: '2-digit', weekday: 'short' })}`);
    setIdx((i) => i + 1);
  };

  const markFinished = async () => {
    if (!current) return;
    const row = inv.rows.find((r) => r.product.id === current.productId);
    if (row && row.totalRemaining > 0) {
      const res = await inv.recordConsumption(row.product.id, row.totalRemaining);
      if (res.error) { showToast('error', res.error); return; }
      const remRes = await inv.upsertReminderEvent(current.productId, current.deadlineKind, current.deadlineDate, 'resolved');
      if (remRes.error) { showToast('error', remRes.error); return; }
      showToast('success', `${row.product.name} marked as finished`);
    } else {
      await inv.upsertReminderEvent(current.productId, current.deadlineKind, current.deadlineDate, 'resolved');
    }
    setIdx((i) => i + 1);
  };

  const visible = queue[idx];
  if (!visible) return null;

  const urgency = visible.daysLeft < 0 ? 'critical' : visible.daysLeft <= 1 ? 'high' : visible.daysLeft <= 3 ? 'warning' : 'info';
  const tone = {
    critical: { bg: 'bg-red-50 border-red-200', text: 'text-red-700', badge: 'bg-red-100 text-red-700 border-red-200', countdown: 'text-red-600' },
    high: { bg: 'bg-orange-50 border-orange-200', text: 'text-orange-700', badge: 'bg-orange-100 text-orange-700 border-orange-200', countdown: 'text-orange-600' },
    warning: { bg: 'bg-amber-50 border-amber-200', text: 'text-amber-700', badge: 'bg-amber-100 text-amber-700 border-amber-200', countdown: 'text-amber-600' },
    info: { bg: 'bg-sky-50 border-sky-200', text: 'text-sky-700', badge: 'bg-sky-100 text-sky-700 border-sky-200', countdown: 'text-sky-600' },
  }[urgency];

  const heading = visible.deadlineKind === 'opened'
    ? `${visible.productName} should be used soon after opening`
    : visible.daysLeft < 0
      ? `${visible.productName} has expired`
      : `${visible.productName} expires in ${visible.daysLeft} day${visible.daysLeft === 1 ? '' : 's'}`;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-gray-900/50 backdrop-blur-sm" />
      <div className={`relative w-full max-w-md rounded-2xl shadow-xl border ${tone.bg} overflow-hidden animate-[fadeIn_.2s_ease-out]`}>
        <div className="p-6">
          <div className="flex items-center gap-2 mb-4">
            <span className={`w-9 h-9 rounded-xl bg-white flex items-center justify-center ${tone.text}`}>
              <BellRing size={18} />
            </span>
            <div>
              <div className={`text-sm font-bold ${tone.text}`}>Reminder</div>
              <div className="text-[11px] text-gray-500">
                {idx + 1} of {queue.length} · remind me {visible.windowDays} day{visible.windowDays === 1 ? '' : 's'} before
              </div>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <span className="w-12 h-12 rounded-xl bg-white flex items-center justify-center text-gray-400 shrink-0">
              <Package size={22} />
            </span>
            <div className="min-w-0">
              <h3 className="font-bold text-gray-900">{heading}</h3>
              <p className="text-sm text-gray-600 mt-0.5">
                {visible.deadlineKind === 'opened' ? 'Post-opening use-by' : 'Expiry date'}: {formatDate(visible.deadlineDate)}
              </p>
            </div>
          </div>

          <div className="mt-4 flex items-center gap-2">
            <Badge className={tone.badge}>
              <Clock size={12} />
              {visible.daysLeft < 0
                ? `${Math.abs(visible.daysLeft)} day${Math.abs(visible.daysLeft) === 1 ? '' : 's'} past`
                : visible.daysLeft === 0
                  ? 'Today'
                  : `${visible.daysLeft} day${visible.daysLeft === 1 ? '' : 's'} left`}
            </Badge>
            <Badge className="bg-white text-gray-600 border-gray-200">{visible.category}</Badge>
            {visible.deadlineKind === 'opened' && <Badge className="bg-white text-gray-600 border-gray-200">after opening</Badge>}
          </div>

          <div className="mt-5 grid grid-cols-2 gap-2">
            <Button variant="primary" onClick={() => { onViewProduct('inventory'); setIdx((i) => i + 1); }} className="col-span-2">
              View inventory <ChevronRight size={15} />
            </Button>
            <Button variant="secondary" onClick={markFinished}>Mark finished</Button>
            <Button variant="secondary" onClick={dismiss}>Dismiss</Button>
          </div>

          <div className="mt-3 flex items-center justify-center gap-2">
            <span className="text-[11px] text-gray-400 flex items-center gap-1"><ChevronLeft size={11} /> Snooze:</span>
            {SNOOZE_OPTIONS.map((s) => (
              <button
                key={s.hours}
                onClick={() => snooze(s.hours)}
                className="text-[11px] font-medium text-gray-500 hover:text-green-700 hover:underline"
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
