import { useEffect, useState } from 'react';
import { Bell, Loader2, Save } from 'lucide-react';
import type { Inventory } from '@/lib/useInventory';
import { REMINDER_PRESETS } from '@/lib/freshness';
import { Card, Button, Field, inputClass, Alert, useToast } from '@/components/ui';
import { CATEGORIES } from '@/lib/types';

export function ReminderSettingsPanel({ inv }: { inv: Inventory }) {
  const { showToast } = useToast();
  const current = inv.reminderDefaults;
  const [defaultDays, setDefaultDays] = useState<string>(String(current?.default_days ?? 3));
  const [categoryDays, setCategoryDays] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const [k, v] of Object.entries(current?.category_days ?? {})) init[k] = String(v);
    return init;
  });
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');

  // Sync from loaded Supabase data when available, without overwriting unsaved user edits.
  useEffect(() => {
    if (current && !busy && !dirty) {
      setDefaultDays(String(current.default_days));
      const synced: Record<string, string> = {};
      for (const [k, v] of Object.entries(current.category_days ?? {})) synced[k] = String(v);
      setCategoryDays(synced);
    }
  }, [current, busy, dirty]);

  const save = async () => {
    setError('');
    const d = Number(defaultDays);
    if (!(d >= 0)) { setError('Default reminder must be 0 or more days.'); return; }
    const cats: Record<string, number> = {};
    for (const [k, v] of Object.entries(categoryDays)) {
      if (v === '' || v === undefined) continue;
      const n = Number(v);
      if (!(n >= 0)) { setError(`Invalid value for ${k}.`); return; }
      cats[k] = n;
    }
    setBusy(true);
    const res = await inv.saveReminderDefaults(Math.round(d), cats);
    setBusy(false);
    if (res.error) { setError(res.error); return; }
    setDirty(false);
    showToast('success', 'Reminder preferences saved');
  };

  return (
    <Card>
      <h2 className="font-semibold text-gray-900 flex items-center gap-2"><Bell size={16} className="text-green-600" /> Smart reminders</h2>
      <p className="text-sm text-gray-500 mt-1 mb-4">
        Choose how early you want to be reminded before each deadline. Reminders appear as a pop-up when you open
        ExpireAI. Per-product settings (on each product) override category defaults, which override this account default.
      </p>

      <div className="space-y-5">
        <Field label="Account default — remind me this many days before expiry" hint="Set 0 to disable account-wide reminders.">
          <div className="flex items-center gap-2 flex-wrap">
            <input
              type="number"
              min="0"
              step="1"
              className={`${inputClass} !w-24`}
              value={defaultDays}
              onChange={(e) => { setDirty(true); setDefaultDays(e.target.value); }}
            />
            {REMINDER_PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => { setDirty(true); setDefaultDays(String(p)); }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${Number(defaultDays) === p ? 'bg-green-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
              >
                {p}d
              </button>
            ))}
          </div>
        </Field>

        <div>
          <span className="block text-sm font-medium text-gray-700 mb-2">Category overrides (optional)</span>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {CATEGORIES.map((c) => (
              <label key={c} className="block">
                <span className="block text-xs text-gray-500 mb-1">{c}</span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  placeholder="default"
                  className={`${inputClass} !py-1.5 !text-xs`}
                  value={categoryDays[c] ?? ''}
                  onChange={(e) => { setDirty(true); setCategoryDays((prev) => ({ ...prev, [c]: e.target.value })); }}
                />
              </label>
            ))}
          </div>
        </div>

        <div className="rounded-xl bg-gray-50 border border-gray-100 p-3 text-xs text-gray-500">
          Examples: Moisturizer (Personal care) 14 days, Shampoo 2 days, Milk (Dairy) 2 days, Mayonnaise 3 days
          before its post-opening use-by date. Products marked as opened also remind you before their
          post-opening use-by date using the same windows.
        </div>

        {error && <Alert kind="error">{error}</Alert>}
        <Button onClick={save} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" size={15} /> : <Save size={15} />} Save preferences
        </Button>
      </div>
    </Card>
  );
}
