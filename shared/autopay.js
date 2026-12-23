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

/** Which kind of report the rows are: 'brighthorizons' (Reservation Number…) or 'computershare' (Advice Number / Amount Paid
 *  / Pay Date, Computershare's voucher "Payment History" CSV), else null. */
export function reportKind(rows = []) {
  const heads = rows.slice(0, 15).map(r => (r || []).map(c => String(c ?? '').toLowerCase()).join('|'));
  if (heads.some(h => /reservation\s*number/.test(h))) return 'brighthorizons';
  if (heads.some(h => /advice number/.test(h) && /amount paid/.test(h))) return 'computershare';
  return null;
}

/**
 * Computershare's voucher "Payment History" CSV → lines [{ reservation (advice number), child: '', care_date (pay date),
 * unit: 'Voucher payment', rate: null, amount }]. One line per payment into the bank; it has no child or parent, so it is
 * linked to an order by hand (or by suggestComputershare). The bank's sort code / account number columns are not kept.
 * Payments whose status says cancelled / returned / stopped are left out.
 */
export function parseComputershare(rows = []) {
  const h = rows.findIndex(r => (r || []).some(c => /advice number/i.test(String(c ?? ''))));
  if (h < 0) throw new Error('This doesn’t look like a Computershare payment history: no “Advice Number” column.');
  const head = rows[h].map(c => String(c ?? '').trim().toLowerCase());
  const col = re => head.findIndex(c => re.test(c));
  const C = { adv: col(/advice number/), amount: col(/amount paid|amount/), date: col(/pay date|date/), status: col(/pay status|status/), txn: col(/transaction number/) };
  const out = [];
  for (const r of rows.slice(h + 1)) {
    if (!r || !r[C.adv]) continue;
    if (C.status >= 0 && /cancel|return|stop|void|reject/i.test(String(r[C.status] ?? ''))) continue;
    const care_date = cellDate(r[C.date]), amount = money(r[C.amount]);
    if (!care_date || amount == null || amount <= 0) continue;
    out.push({ reservation: String(r[C.adv]).trim(), child: '', care_date, unit: 'Voucher payment', rate: null, amount });
  }
  return out;
}

/**
 * The order a Computershare payment most likely pays: a live order paid by childcare voucher (Computershare, or any
 * voucher) whose total is the payment's amount, made in the 120 days before the payment. Only when exactly one
 * order fits (a Computershare one first); else null. orders: [{ order_id, number, status, total, created_at, payment_title }]
 */
export function suggestComputershare(line, orders = []) {
  const pay = new Date(line.care_date + 'T23:59:59Z').getTime();
  const fits = orders.filter(o => !DEAD.includes(o.status) && /voucher|computershare/i.test(o.payment_title || '')
    && Math.abs((+o.total || 0) - line.amount) < 0.005 && o.created_at
    && new Date(o.created_at).getTime() <= pay && pay - new Date(o.created_at).getTime() <= 120 * 864e5);
  const cs = fits.filter(o => /computershare/i.test(o.payment_title || ''));
  const pick = cs.length === 1 ? cs[0] : !cs.length && fits.length === 1 ? fits[0] : null;
  return pick ? { order_id: pick.order_id, order_number: String(pick.number) } : null;
}

/** A CSV file's text → rows of cells (strings kept as typed, so "0011828656" and "22/12/2026" stay as they are). */
export function csvRows(text) {
  const rows = []; let row = [], cell = '', q = false;
  const t = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => String(c).trim() !== ''));
}
