// Reads the text of an HSBC or Amex PDF statement (Personal/pdf.js gets it out of the file). A statement prints its own
// totals, so one is only used when its transactions add up to them exactly. Pure, tested in tests/personal.test.js.
// Never put real statements in this repo.
import { key, readAmount, readDate } from './importer.js';
const r2 = v => Math.round(v * 100) / 100;
const MONEY = { test: s => /^£?[\d,]*\d\.\d\d(CR|DR?)?$/i.test(s.replace(/\s/g, '')) };                        // the PDFs also put odd spaces inside numbers

/** Items on the same line of a page, left to right. items: [{p, x, y, w, s}] */
function linesOf(items) {
  const out = [];
  for (const i of [...items].sort((a, b) => a.p - b.p || b.y - a.y || a.x - b.x)) {
    const l = out.at(-1);
    if (l && l.p === i.p && Math.abs(l.y - i.y) <= 3) l.cells.push(i); else out.push({ p: i.p, y: i.y, cells: [i] });
  }
  for (const l of out) { l.cells.sort((a, b) => a.x - b.x); l.text = l.cells.map(c => c.s).join(' ').replace(/\s+/g, ' ').trim(); l.key = key(l.text); }
  return out;
}
const right = c => c.x + c.w;
const words = cells => cells.map(c => c.s).join(' ').replace(/^\)\)\)\s*/, '').replace(/\s+/g, ' ').trim();
const money = c => readAmount(c.s.replace(/\s*(CR|DR?)\s*$/i, ''));
/** The amount printed after a label, e.g. 'Opening Balance   £10.00' (the PDFs put odd spaces inside words). */
function after(lines, label) {
  const l = lines.find(x => x.key.startsWith(key(label)) && x.cells.some(c => MONEY.test(c.s.trim())));
  if (!l) return null;
  const c = l.cells.findLast(c => MONEY.test(c.s.trim())), v = money(c);
  return /CR\s*$/i.test(l.text) || /D\s*$/.test(c.s) ? -v : v;
}

const amex = {
  issuer: 'amex',
  read(lines) {
    const date = readDate((/(\d\d\/\d\d\/\d\d)$/.exec(lines.find(l => /\d\d\/\d\d\/\d\d$/.test(l.text))?.text || '') || [])[1] || '');
    const at = lines.findIndex(l => l.key.startsWith('PREVIOUSCLOSINGBALANCE'));
    const tot = at < 0 ? [] : (lines.slice(at + 1, at + 4).find(l => l.cells.filter(c => MONEY.test(c.s.trim())).length >= 4)?.cells || []).filter(c => MONEY.test(c.s.trim())).map(money);
    if (!date || tot.length !== 4) return null;
    const [open, credits, debits, close] = tot, tx = [];
    const start = (/Statement Period From (\d{1,2} \w+)(?: \d{4})? to /i.exec(lines.find(l => l.key.startsWith('STATEMENTPERIODFROM'))?.text || '') || [])[1];
    const when = s => { const d = readDate(`${s.slice(4)} ${s.slice(0, 3)} ${date.slice(0, 4)}`); return d && d > date ? `${date.slice(0, 4) - 1}${d.slice(4)}` : d; };   // no year is printed
    for (const l of lines) {
      const day = l.cells.filter(c => c.x < 95 && /^[A-Z][a-z]{2} \d{1,2}$/.test(c.s.trim())).map(c => when(c.s.trim()));
      const amt = l.cells.findLast(c => right(c) > 500 && MONEY.test(c.s.trim()));
      if (day.length === 2 && day.every(Boolean) && amt) tx.push({ date: day[0], posted: day[1], text: words(l.cells.filter(c => c.x >= 95 && right(c) < 400)), amount: r2(-money(amt) * (/CR/i.test(l.text.slice(-3)) ? -1 : 1)) });
      else if (l.key === 'CR' && tx.length) tx.at(-1).amount = Math.abs(tx.at(-1).amount);          // printed under the amount
    }
    return { date, from: start ? when(start.replace(/^(\d+) (\w{3})\w*$/, '$2 $1')) : null, tx, open: -open, close: -close, ins: credits, outs: debits };
  },
};
const hsbcCard = {
  issuer: 'hsbc-card',
  read(lines) {
    const date = readDate((/^Statement Date (\d\d \w+ \d{4})/.exec(lines.find(l => l.key.startsWith('STATEMENTDATE'))?.text || '') || [])[1] || '');
    const [open, outs, ins, close] = ['Previous Balance', 'Debits', 'Credits', 'New Balance'].map(l => after(lines, l)), tx = [];
    if (!date || [open, outs, ins, close].includes(null)) return null;
    for (const l of lines) {
      const day = l.cells.filter(c => c.x < 190 && /^\d\d \w{3} \d\d$/.test(c.s.trim())).map(c => readDate(c.s.trim()));
      const amt = l.cells.findLast(c => c.x > 470 && MONEY.test(c.s.trim()));
      if (day.length === 2 && day.every(Boolean) && amt) tx.push({ date: day[0], posted: day[0], text: words(l.cells.filter(c => c.x >= 190 && c.x < 470)), amount: r2(money(amt) * (/CR$/i.test(l.text) ? 1 : -1)) });
    }
    return { date, tx, open: -open, close: -close, ins: Math.abs(ins), outs: Math.abs(outs) };
  },
};
const hsbcBank = {
  issuer: 'bank',
  read(lines) {
    const period = lines.map(l => /^(\d{1,2} \w+)( \d{4})? to (\d{1,2} \w+ \d{4})/.exec(l.text)).find(Boolean), date = readDate(period?.[3] || '');
    let start = date && readDate(period[1] + (period[2] || ` ${date.slice(0, 4)}`));
    if (start > date) start = `${start.slice(0, 4) - 1}${start.slice(4)}`;
    const [open, ins, outs, close] = ['Opening Balance', 'Payments In', 'Payments Out', 'Closing Balance'].map(l => after(lines, l)), tx = [];
    if (!date || [open, ins, outs, close].includes(null)) return null;
    let on = false, day = null, now = null, bal = open, ok = true;
    for (const l of lines) {
      if (/BALANCEBROUGHTFORWARD/.test(l.key)) { on = true; now = null; continue; }
      if (/BALANCECARRIEDFORWARD/.test(l.key)) { on = false; continue; }
      if (!on) continue;
      const d = l.cells.find(c => c.x < 100 && /^\d\d \w{3} \d\d$/.test(c.s.trim()));
      if (d) day = readDate(d.s.trim());
      const how = l.cells.find(c => c.x >= 100 && c.x < 135);
      if (how) now = { date: day, text: '', dd: how.s.trim() === 'DD' };             // DD, CR, BP...: a new payment
      if (!now) continue;
      now.text = `${now.text} ${words(l.cells.filter(c => c.x >= 135 && c.x < 340))}`.trim();
      const cash = l.cells.filter(c => c.x >= 340 && MONEY.test(c.s.trim()));
      const paid = cash.find(c => right(c) < 500), run = cash.find(c => right(c) >= 500);
      if (paid) { const a = r2(money(paid) * (right(paid) < 420 ? -1 : 1)); tx.push({ ...now, posted: now.date, amount: a }); bal = r2(bal + a); now = null; }
      if (run && r2(money(run) * (/D\s*$/.test(run.s) ? -1 : 1)) !== bal) ok = false;              // the balance printed that day
    }
    return ok ? { date, from: start, tx, open, close, ins, outs } : { date, tx, open, close, ins, outs: NaN };
  },
};

/** {issuer, date, from, to, tx: [{date, posted, text, amount}], open, close} with money out negative, or {error}.
 *  open and close: what was in the bank, or on a card minus what was owed. */
export function readStatement(items) {
  const lines = linesOf(items), all = lines.map(l => l.key).join(' ');
  if (!items.length) return { error: 'It has no text to read, so it may be a scan.' };
  const kind = /OPENINGBALANCE/.test(all) && /PAYMENTSOUT/.test(all) ? hsbcBank : /HSBC/.test(all) && /CREDITCARDSTATEMENT/.test(all) ? hsbcCard : /AMERICANEXPRESS/.test(all) && /PREVIOUSCLOSINGBALANCE/.test(all) ? amex : null;
  if (!kind) return { error: 'It doesn\'t look like an HSBC or Amex statement.' };
  const s = kind.read(lines);
  if (!s) return { issuer: kind.issuer, error: 'Its layout wasn\'t recognised. Use the CSV download instead.' };
  const sum = f => r2(s.tx.filter(f).reduce((a, t) => a + Math.abs(t.amount), 0));
  if (sum(t => t.amount > 0) !== r2(s.ins) || sum(t => t.amount < 0) !== r2(s.outs) || r2(s.open + s.ins - s.outs) !== r2(s.close) || s.tx.some(t => !t.date))
    return { issuer: kind.issuer, date: s.date, error: 'Its transactions don\'t add up to the totals printed on it, so it wasn\'t used. Use the CSV download instead.' };
  s.tx.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  const from = s.from || s.tx.map(t => t.posted).sort()[0] || s.date;
  return { issuer: kind.issuer, date: s.date, from, to: s.date, tx: s.tx, open: r2(s.open), close: r2(s.close) };
}
