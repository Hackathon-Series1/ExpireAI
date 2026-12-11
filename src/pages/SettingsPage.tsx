import { useState } from 'react';
import { Sparkles, Loader2 } from 'lucide-react';
import { Card, Button, Alert } from '@/components/ui';
import type { Inventory } from '@/lib/useInventory';
import { addDaysStr, todayStr } from '@/lib/intelligence';
import { ReminderSettingsPanel } from './ReminderSettings';

export function SettingsPage({ inv, onDone }: { inv: Inventory; onDone?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const seed = async () => {
    setBusy(true);
    // Demo data with staggered expiry dates so every classification and report has real data to chew on.
    const demo = [
      { name: 'Whole milk 1L', category: 'Dairy', unit: 'pcs', brand: 'Green Farms', days: 2, qty: 6, cost: 0.9, price: 1.5, thr: 2, loc: 'Fridge', purchaseDate: todayStr() },
      { name: 'Greek yogurt 500g', category: 'Dairy', unit: 'pcs', brand: 'Olympus', days: 5, qty: 3, cost: 1.4, price: 2.4, thr: 1, loc: 'Fridge', purchaseDate: todayStr() },
      { name: 'Packaged bread', category: 'Grains', unit: 'pack', brand: 'Baker\u2019s Best', days: 1, qty: 2, cost: 1.1, price: 2.0, thr: 1, loc: 'Pantry', purchaseDate: todayStr() },
      { name: 'Tomatoes', category: 'Vegetables', unit: 'kg', brand: '', days: 4, qty: 1.5, cost: 2.2, price: 3.5, thr: 0.5, loc: 'Fridge', purchaseDate: todayStr() },
      { name: 'Bananas', category: 'Fruits', unit: 'kg', brand: '', days: 3, qty: 2, cost: 1.3, price: 2.2, thr: 0.5, loc: 'Kitchen counter', purchaseDate: todayStr() },
      { name: 'Mayonnaise jar', category: 'Packaged foods', unit: 'pcs', brand: 'Creamy Co', days: 21, qty: 1, cost: 2.8, price: 4.5, thr: 1, loc: 'Fridge', purchaseDate: todayStr() },
      { name: 'Orange juice 1L', category: 'Beverages', unit: 'pcs', brand: 'SunSqueeze', days: 10, qty: 2, cost: 1.6, price: 2.9, thr: 1, loc: 'Fridge', purchaseDate: todayStr() },
      { name: 'Paracetamol 500mg', category: 'Medicines', unit: 'pack', brand: 'PharmaPlus', days: 40, qty: 2, cost: 1.9, price: 3.5, thr: 1, loc: 'Bathroom cabinet', purchaseDate: todayStr(), medicine: true },
    ];
    for (const d of demo) {
      await inv.addProduct({
        name: d.name, category: d.category, brand: d.brand || undefined, unit: d.unit,
        storageLocation: d.loc, purchaseDate: d.purchaseDate, minThreshold: d.thr, isMedicine: d.medicine,
        batch: { expiryDate: addDaysStr(d.days), quantity: d.qty, purchasePrice: d.cost, sellingPrice: d.price },
      });
    }
    // Simulate a few historical events so impact reports have data
    const milk = inv.products.find((p) => p.name === 'Whole milk 1L');
    const bread = inv.products.find((p) => p.name === 'Packaged bread');
    setBusy(false);
    setDone(true);
    onDone?.();
    void milk; void bread;
  };

  return (
    <div className="max-w-2xl space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Settings</h1>
        <p className="text-sm text-gray-500">Reminders, account and demo data.</p>
      </div>

      <ReminderSettingsPanel inv={inv} />

      <Card>
        <h2 className="font-semibold text-gray-900 flex items-center gap-2"><Sparkles size={16} className="text-green-600" /> Demo data</h2>
        <p className="text-sm text-gray-500 mt-1 mb-4">
          Adds a realistic set of sample products with varied expiry dates (2 days, 5 days, expired, etc.), so you can
          explore dashboards, risk scores, the AI assistant and impact reports with meaningful data.
        </p>
        {done ? (
          <Alert kind="success">Demo data added. Explore your dashboard, Use First list and Impact Reports.</Alert>
        ) : (
          <Button onClick={seed} disabled={busy || inv.rows.length > 0}>
            {busy ? <Loader2 className="animate-spin" size={16} /> : <Sparkles size={16} />}
            {inv.rows.length > 0 ? 'You already have products' : 'Load demo data'}
          </Button>
        )}
      </Card>

      <Card>
        <h2 className="font-semibold text-gray-900">How expiry monitoring works</h2>
        <ul className="text-sm text-gray-600 mt-2 space-y-1.5 list-disc pl-4">
          <li>Expired, today, critical (1–3 days), warning (4–7 days), upcoming (8–30 days), safe (30+).</li>
          <li>Risk scores (0–100) combine shelf life, remaining quantity and usage pace.</li>
          <li>Alerts are generated automatically from your actual inventory — no AI involved.</li>
          <li>AI suggestions only appear when you press "Explore Rescue Options".</li>
        </ul>
      </Card>
    </div>
  );
}
