// Freshness-after-opening and smart-reminder logic. Deterministic, date-based.

export type FreshnessStatus = 'fresh' | 'use_soon' | 'urgent' | 'past_use_by';

export interface FreshnessInfo {
  status: FreshnessStatus;
  label: string;
  daysSinceOpen: number;
  daysLeft: number; // until effective deadline (min of printed expiry, post-opening use-by)
  postOpeningUseBy: string | null; // yyyy-mm-dd
  effectiveDeadline: string; // yyyy-mm-dd
  deadlineKind: 'expiry' | 'opened'; // which deadline is governing
}

const addDays = (d: Date, n: number): Date => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};

export const toDateStr = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const todayDateStr = (): string => toDateStr(new Date());

/**
 * Computes freshness for an opened product. Only meaningful when openedAt is set.
 * The effective deadline is the earliest of the printed expiry and the post-opening
 * use-by date — never later than either.
 */
export function getFreshnessInfo(opts: {
  expiryDate: string;
  openedAt: string;
  openShelfLifeDays: number | null;
}): FreshnessInfo | null {
  const { expiryDate, openedAt, openShelfLifeDays } = opts;
  if (!openedAt) return null;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const opened = new Date(openedAt + 'T00:00:00');
  const daysSinceOpen = Math.max(0, Math.round((today.getTime() - opened.getTime()) / 86400000));

  let postOpeningUseBy: string | null = null;
  if (openShelfLifeDays && openShelfLifeDays > 0) {
    postOpeningUseBy = toDateStr(addDays(opened, openShelfLifeDays));
  }

  // Effective deadline = whichever printed or post-opening date comes first.
  let effectiveDeadline = expiryDate;
  let deadlineKind: 'expiry' | 'opened' = 'expiry';
  if (postOpeningUseBy && postOpeningUseBy < effectiveDeadline) {
    effectiveDeadline = postOpeningUseBy;
    deadlineKind = 'opened';
  }

  const deadline = new Date(effectiveDeadline + 'T00:00:00');
  const daysLeft = Math.round((deadline.getTime() - today.getTime()) / 86400000);

  let status: FreshnessStatus;
  if (daysLeft < 0) status = 'past_use_by';
  else if (daysLeft <= 2) status = 'urgent';
  else if (daysLeft <= 7) status = 'use_soon';
  else status = 'fresh';

  const labels: Record<FreshnessStatus, string> = {
    fresh: 'Fresh',
    use_soon: 'Use soon',
    urgent: 'Urgent',
    past_use_by: 'Past use-by',
  };

  return {
    status,
    label: labels[status],
    daysSinceOpen,
    daysLeft,
    postOpeningUseBy,
    effectiveDeadline,
    deadlineKind,
  };
}

export const FRESHNESS_STYLES: Record<FreshnessStatus, { badge: string; dot: string; ring: string }> = {
  fresh: { badge: 'bg-green-50 text-green-700 border-green-200', dot: 'bg-green-500', ring: 'ring-green-100' },
  use_soon: { badge: 'bg-yellow-50 text-yellow-700 border-yellow-200', dot: 'bg-yellow-400', ring: 'ring-yellow-100' },
  urgent: { badge: 'bg-orange-100 text-orange-700 border-orange-200', dot: 'bg-orange-500', ring: 'ring-orange-100' },
  past_use_by: { badge: 'bg-red-100 text-red-700 border-red-200', dot: 'bg-red-500', ring: 'ring-red-100' },
};

// ---------- Smart reminders ----------

export interface ReminderSetting {
  default_days: number;
  category_days: Record<string, number>;
}

/**
 * Resolve the reminder window for a product:
 * per-product override > category default > account default. Disabled products return null.
 */
export function resolveReminderDays(opts: {
  category: string;
  reminderDays: number | null;
  remindersEnabled: boolean;
  setting: ReminderSetting;
}): number | null {
  if (!opts.remindersEnabled) return null;
  if (opts.reminderDays && opts.reminderDays > 0) return opts.reminderDays;
  const cat = opts.setting.category_days[opts.category];
  if (cat && cat > 0) return cat;
  return opts.setting.default_days > 0 ? opts.setting.default_days : null;
}

export interface DueReminder {
  productId: string;
  productName: string;
  category: string;
  deadlineKind: 'expiry' | 'opened';
  deadlineDate: string; // yyyy-mm-dd
  daysLeft: number;
  windowDays: number;
}

/**
 * Due reminders for a product row (with open_shelf_life_days). Covers both deadline
 * kinds and reports which one triggered. A reminder is due when daysLeft <= window;
 * already-expired items are included as critical.
 */
export function computeDueRemindersForProduct(opts: {
  product: {
    id: string;
    name: string;
    category: string;
    expiry_date?: string;
    opened_at: string | null;
    open_shelf_life_days: number | null;
    reminder_days: number | null;
    reminders_enabled: boolean;
  };
  earliestStockExpiry: string | null;
  setting: ReminderSetting;
  today?: string;
}): DueReminder[] {
  const todayStr = opts.today ?? todayDateStr();
  const today = new Date(todayStr + 'T00:00:00');
  const p = opts.product;
  const windowDays = resolveReminderDays({
    category: p.category,
    reminderDays: p.reminder_days,
    remindersEnabled: p.reminders_enabled,
    setting: opts.setting,
  });
  if (!windowDays) return [];

  const printedExpiry = opts.earliestStockExpiry ?? p.expiry_date;
  if (!printedExpiry) return [];
  const out: DueReminder[] = [];

  const daysToExpiry = Math.round((new Date(printedExpiry + 'T00:00:00').getTime() - today.getTime()) / 86400000);
  if (daysToExpiry <= windowDays) {
    out.push({
      productId: p.id,
      productName: p.name,
      category: p.category,
      deadlineKind: 'expiry',
      deadlineDate: printedExpiry,
      daysLeft: daysToExpiry,
      windowDays,
    });
  }

  if (p.opened_at && p.open_shelf_life_days && p.open_shelf_life_days > 0) {
    const f = getFreshnessInfo({ expiryDate: printedExpiry, openedAt: p.opened_at, openShelfLifeDays: p.open_shelf_life_days });
    if (f && f.deadlineKind === 'opened') {
      const daysToOpen = Math.round((new Date(f.effectiveDeadline + 'T00:00:00').getTime() - today.getTime()) / 86400000);
      if (daysToOpen <= windowDays) {
        out.push({
          productId: p.id,
          productName: p.name,
          category: p.category,
          deadlineKind: 'opened',
          deadlineDate: f.effectiveDeadline,
          daysLeft: daysToOpen,
          windowDays,
        });
      }
    }
  }
  return out;
}

export const REMINDER_PRESETS = [1, 2, 3, 7, 14, 30];
