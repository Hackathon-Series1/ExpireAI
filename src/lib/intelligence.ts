import type { Batch, Product } from './types';

export type RiskLevel = 'expired' | 'today' | 'critical' | 'warning' | 'upcoming' | 'safe';

export interface ExpiryInfo {
  daysLeft: number;
  level: RiskLevel;
  label: string;
}

export function getExpiryInfo(expiryDate: string): ExpiryInfo {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const expiry = new Date(expiryDate + 'T00:00:00');
  const daysLeft = Math.round((expiry.getTime() - today.getTime()) / 86400000);

  if (daysLeft < 0) return { daysLeft, level: 'expired', label: 'Expired' };
  if (daysLeft === 0) return { daysLeft, level: 'today', label: 'Expires today' };
  if (daysLeft <= 3) return { daysLeft, level: 'critical', label: `Critical · ${daysLeft}d left` };
  if (daysLeft <= 7) return { daysLeft, level: 'warning', label: `Warning · ${daysLeft}d left` };
  if (daysLeft <= 30) return { daysLeft, level: 'upcoming', label: `Upcoming · ${daysLeft}d left` };
  return { daysLeft, level: 'safe', label: `Safe · ${daysLeft}d left` };
}

export const RISK_STYLES: Record<RiskLevel, { badge: string; dot: string }> = {
  expired: { badge: 'bg-red-100 text-red-700 border-red-200', dot: 'bg-red-500' },
  today: { badge: 'bg-red-100 text-red-700 border-red-200', dot: 'bg-red-500' },
  critical: { badge: 'bg-orange-100 text-orange-700 border-orange-200', dot: 'bg-orange-500' },
  warning: { badge: 'bg-amber-100 text-amber-700 border-amber-200', dot: 'bg-amber-500' },
  upcoming: { badge: 'bg-yellow-50 text-yellow-700 border-yellow-200', dot: 'bg-yellow-400' },
  safe: { badge: 'bg-green-50 text-green-700 border-green-200', dot: 'bg-green-500' },
};

export function formatDate(d: string | null | undefined): string {
  if (!d) return '—';
  return new Date(d + 'T00:00:00').toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function toLocalDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function todayStr(): string {
  return toLocalDateStr(new Date());
}

export function addDaysStr(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return toLocalDateStr(d);
}

// ---------- Risk score (deterministic, 0-100) ----------

export interface RiskScore {
  score: number; // 0-100
  level: 'low' | 'medium' | 'high' | 'critical';
  reasons: string[];
}

export function computeRiskScore(
  product: Product,
  batch: Batch,
  velocityPerDay: number, // avg units consumed/sold per day over the batch lifetime
): RiskScore {
  const { daysLeft } = getExpiryInfo(batch.expiry_date);
  const reasons: string[] = [];
  let score = 0;

  // Shelf-life pressure: 0-50 pts. The less time remains, the higher.
  if (daysLeft < 0) {
    score += 50;
    reasons.push('Batch has already expired');
  } else if (daysLeft === 0) {
    score += 48;
    reasons.push('Expires today');
  } else if (daysLeft <= 3) {
    score += 42;
    reasons.push(`Only ${daysLeft} day${daysLeft === 1 ? '' : 's'} until expiry`);
  } else if (daysLeft <= 7) {
    score += 32;
    reasons.push('Less than a week of shelf life');
  } else if (daysLeft <= 30) {
    score += Math.round(18 - (daysLeft - 7) * 0.5);
    reasons.push('Expiring within 30 days');
  } else {
    score += 4;
  }

  // Quantity at stake: 0-25 pts
  const remaining = batch.remaining_quantity;
  let qtyPts = 0;
  if (remaining <= 0) {
    qtyPts = 0;
  } else if (remaining >= 100) qtyPts = 25;
  else qtyPts = Math.max(6, Math.round(remaining / 4));
  score += qtyPts;
  if (remaining > 50) reasons.push(`Large quantity still in stock (${remaining})`);

  // Velocity: 0-20 pts. Slow movement relative to remaining time = higher risk.
  if (remaining > 0 && daysLeft >= 0) {
    if (velocityPerDay <= 0.01) {
      score += 20;
      reasons.push('No recorded sales or consumption yet');
    } else {
      const daysToDeplete = remaining / velocityPerDay;
      if (daysLeft === 0) {
        score += 18;
      } else if (daysToDeplete > daysLeft * 2) {
        score += 20;
        reasons.push('Current usage pace will not clear stock before expiry');
      } else if (daysToDeplete > daysLeft) {
        score += 12;
        reasons.push('Stock may outlast shelf life at current pace');
      } else if (daysToDeplete < daysLeft / 3) {
        score += 2;
        reasons.push('Moving quickly — likely to clear in time');
      } else {
        score += 6;
      }
    }
  } else if (remaining > 0 && daysLeft < 0) {
    score += 20;
    reasons.push('Unsold expired stock');
  }

  // Category / storage modifiers: 0-5 pts
  const perishable = ['Dairy', 'Fruits', 'Vegetables'].includes(product.category);
  if (perishable) {
    score += 5;
    reasons.push('Highly perishable category');
  } else if (product.category === 'Medicines') {
    score += 5;
    reasons.push('Medicine — requires quarantine when expired');
  }

  score = Math.max(0, Math.min(100, score));
  const level = score >= 75 ? 'critical' : score >= 50 ? 'high' : score >= 25 ? 'medium' : 'low';
  if (reasons.length === 0) reasons.push('Stock is moving well and expiry is far');
  return { score, level, reasons };
}

export const RISK_LEVEL_STYLES: Record<RiskScore['level'], string> = {
  low: 'bg-green-100 text-green-700',
  medium: 'bg-yellow-100 text-yellow-700',
  high: 'bg-orange-100 text-orange-700',
  critical: 'bg-red-100 text-red-700',
};

// ---------- Discount engine (deterministic rules) ----------

export interface DiscountSuggestion {
  percent: number;
  reason: string;
}

export function suggestDiscount(daysLeft: number, qtyRemaining: number, category: string): DiscountSuggestion | null {
  const restricted = ['Medicines', 'Personal care', 'Cleaning products'].includes(category);
  if (restricted) return null;
  if (daysLeft < 0) return null; // never discount expired
  if (daysLeft > 7 && qtyRemaining < 10) return null;

  if (daysLeft <= 1) return { percent: 40, reason: 'Expires within a day — deep discount to clear stock' };
  if (daysLeft <= 3) return { percent: 30, reason: 'Critical shelf life remaining with unsold stock' };
  if (daysLeft <= 7) return { percent: 20, reason: 'Short remaining shelf life — attract early buyers' };
  if (qtyRemaining >= 50) return { percent: 10, reason: 'Large stock with limited time — move volume now' };
  return null;
}

// ---------- Velocity ----------

export function computeVelocity(transactions: { quantity: number; occurred_at: string; batch_id: string | null }[], batch: Batch): number {
  const relevant = transactions.filter((t) => t.batch_id === batch.id);
  if (relevant.length === 0) return 0;
  const created = new Date(batch.created_at).getTime();
  const end = Date.now();
  const days = Math.max(1, (end - created) / 86400000);
  const totalMoved = relevant.reduce((s, t) => s + t.quantity, 0);
  return totalMoved / days;
}

// ---------- GS1 barcode parsing ----------

export interface GS1Parsed {
  gtin?: string;
  batchNumber?: string;
  expiryDate?: string; // yyyy-mm-dd
  productionDate?: string;
  raw: string;
}

// Parses GS1 Application Identifier barcodes: (01) GTIN, (17) expiry, (11) production, (10) batch/lot.
// Supports both AI-in-parentheses and plain concatenated formats.
export function parseGS1(raw: string): GS1Parsed {
  const result: GS1Parsed = { raw };
  let s = raw.replace(/\s+/g, '');
  const hasParens = /\(01\)|\(10\)|\(11\)|\(17\)/.test(s);

  const takeFixed = (ai: string, len: number) => {
    if (s.startsWith(ai)) {
      const val = s.slice(ai.length, ai.length + len);
      s = s.slice(ai.length + len);
      return val;
    }
    return null;
  };
  const takeVar = (ai: string) => {
    if (s.startsWith(ai)) {
      s = s.slice(ai.length);
      const gs = s.indexOf(String.fromCharCode(29)); // FNC1 group separator
      if (hasParens && s.startsWith('(')) {
        const openNext = s.indexOf('(', 1);
        const stop = openNext === -1 ? s.length : openNext;
        const val = s.slice(0, stop);
        s = s.slice(stop);
        return val.replace(/[()]/g, '');
      }
      if (gs === -1) {
        const val = s;
        s = '';
        return val;
      }
      const val = s.slice(0, gs);
      s = s.slice(gs + 1);
      return val;
    }
    return null;
  };

  // normalized loop
  let guard = 0;
  while (s.length > 0 && guard++ < 20) {
    if (s.startsWith('(')) {
      const m = s.match(/^\((\d{2})\)/);
      if (!m) break;
      const ai = m[1];
      s = s.slice(m[0].length);
      const close = s.indexOf('(');
      const val = close === -1 ? s : s.slice(0, close);
      s = close === -1 ? '' : s.slice(close);
      assign(result, ai, val);
      continue;
    }
    if (s.startsWith('01')) { const v = takeFixed('01', 14); if (v !== null) { result.gtin = v; continue; } }
    if (s.startsWith('11')) { const v = takeFixed('11', 6); if (v !== null) { result.productionDate = yyMmDD(v); continue; } }
    if (s.startsWith('17')) { const v = takeFixed('17', 6); if (v !== null) { result.expiryDate = yyMmDD(v); continue; } }
    if (s.startsWith('10')) { const v = takeVar('10'); if (v !== null) { result.batchNumber = v; continue; } }
    // Unrecognized prefix — stop to avoid garbage
    break;
  }
  return result;
}

function assign(r: GS1Parsed, ai: string, val: string) {
  if (ai === '01') r.gtin = val;
  else if (ai === '10') r.batchNumber = val;
  else if (ai === '11') r.productionDate = yyMmDD(val);
  else if (ai === '17') r.expiryDate = yyMmDD(val);
}

// GS1 dates are YYMMDD; day "00" means "end of month".
function yyMmDD(v: string): string {
  if (!/^\d{6}$/.test(v)) return v;
  const yy = parseInt(v.slice(0, 2), 10);
  const mm = v.slice(2, 4);
  const dd = v.slice(4, 6);
  const year = yy < 51 ? 2000 + yy : 1900 + yy;
  if (dd === '00') {
    const lastDay = new Date(year, parseInt(mm, 10), 0).getDate();
    return `${year}-${mm}-${lastDay}`;
  }
  return `${year}-${mm}-${dd}`;
}
