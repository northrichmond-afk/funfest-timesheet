// AutoPay reports (e.g. Bright Horizons): reading the report, and finding the website order each line pays for.
// Pure functions, tested in tests/autopay.test.js. Data: table autopay_lines (migration 035).

const iso = d => d.toISOString().slice(0, 10);

/** A report cell's date (Date, "2026-07-20 02:00:00", "20/07/2026" or an Excel day number) → "2026-07-20". */
export function cellDate(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date) return iso(new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate())));
  if (typeof v === 'number') return iso(new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5));
  const s = String(v).trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}
const money = v => { const n = parseFloat(String(v ?? '').replace(/[£,\s]/g, '')); return Number.isFinite(n) ? Math.round(n * 100) / 100 : null; };

/**
 * The report's rows (arrays of cells, as read from the spreadsheet) → lines
 * [{ reservation, child, care_date, unit, rate, amount }]. The heading row is found by "Reservation Number".
 */
export function parseAutopay(rows = []) {
  const h = rows.findIndex(r => (r || []).some(c => /reservation\s*number/i.test(String(c ?? ''))));
  if (h < 0) throw new Error('This doesn’t look like an AutoPay report: no “Reservation Number” column.');
  const head = rows[h].map(c => String(c ?? '').trim().toLowerCase());
  const col = re => head.findIndex(c => re.test(c));
  const C = { res: col(/reservation/), child: col(/care recipient|child|name/), date: col(/care date|date/), unit: col(/unit/), rate: col(/rate/), amount: col(/net amount|amount/) };
  const out = [];
  for (const r of rows.slice(h + 1)) {
    if (!r || !r[C.res]) continue;
    const care_date = cellDate(r[C.date]), amount = money(r[C.amount]);
    if (!care_date || amount == null) continue;
    out.push({ reservation: String(r[C.res]).trim(), child: String(r[C.child] ?? '').trim(), care_date,
      unit: C.unit >= 0 ? String(r[C.unit] ?? '').trim() || null : null, rate: C.rate >= 0 ? money(r[C.rate]) : null, amount });
  }
  return out;
}

const norm = s => String(s || '').toLowerCase().replace(/[^a-z\s'-]/g, ' ').replace(/\s+/g, ' ').trim();
/** "Lana Hirani, Lia Hirani" → ["lana hirani", "lia hirani"] */
export const childNames = s => String(s || '').split(/,|&|\band\b/i).map(norm).filter(Boolean);
// same child: same first name and same surname (the website may add a middle name)
const sameChild = (a, b) => { const x = a.split(' '), y = b.split(' '); return x[0] === y[0] && x[x.length - 1] === y[y.length - 1]; };

const DEAD = ['cancelled', 'refunded', 'failed', 'trash'];
/**
 * The order each line pays for: a live order with a booking for that child on that day. Voucher orders
 * (payment by childcare voucher) are preferred when there are several. Returns the lines with
 * { order_id, order_number } (null when none is found).
 * bookingLines: [{ order_id, day, child }]; orders: [{ order_id, number, status, payment_title }]
 */
export function matchAutopay(lines, bookingLines = [], orders = []) {
  const byId = new Map(orders.map(o => [o.order_id, o]));
  return lines.map(l => {
    const names = childNames(l.child);
    const cands = [...new Set(bookingLines.filter(b => b.day === l.care_date && names.some(n => sameChild(n, norm(b.child)))).map(b => b.order_id))]
      .map(id => byId.get(id)).filter(o => o && !DEAD.includes(o.status));
    cands.sort((a, b) => (/voucher/i.test(b.payment_title || '') - /voucher/i.test(a.payment_title || '')) || (a.order_id - b.order_id));
    const o = cands[0];
    return { ...l, order_id: o ? o.order_id : null, order_number: o ? String(o.number) : null };
  });
}

/** AutoPay money per order, for the reconciliation: [{ site, order_id, amount, provider }]. */
export function autopayUses(lines = []) {
  const map = new Map();
  for (const l of lines) {
    if (l.order_id == null) continue;
    const k = `${l.site}|${l.order_id}`;
    const u = map.get(k) || { site: l.site, order_id: +l.order_id, amount: 0, provider: l.provider || 'Bright Horizons' };
    u.amount = Math.round((u.amount + (+l.amount || 0)) * 100) / 100;
    map.set(k, u);
  }
  return [...map.values()];
}
