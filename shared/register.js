// What Ofsted (the EYFS framework) asks of the daily register (migration 099): a key person for every child, children
// who haven't arrived followed up (who was called, when, what they said), and the printed register: filled in for an
// inspector, or blank as the paper backup. Pure functions, tested in tests/register.test.js.
const TZ = 'Europe/London';
const hhmm = ts => (ts ? new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ }) : '');
const londonDay = d => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const time = v => (/^\d{2}:\d{2}$/.test(v || '') ? v : null);
const arr = v => (Array.isArray(v) ? v : []);

/** When a child who hasn't arrived is flagged (Setup › Staff rules): all-day and morning children, afternoon-only children. */
export const alertTimes = (details = {}) => ({ am: time(details?.arrivalAlert?.am) || '10:00', pm: time(details?.arrivalAlert?.pm) || '14:00' });

/** What came of a call. The first ones explain the absence, so the child is marked absent. */
export const ABSENT_OUTCOMES = ['Not coming: unwell', 'Not coming: change of plans', 'Not coming: other reason'];
export const CALL_OUTCOMES = [...ABSENT_OUTCOMES, 'Coming later', 'No answer', 'Left a message', 'Number not working'];
export const NO_CONTACT = 'No reason known yet';

/** One call as text: '10:12 Pat Example (mother): No answer · note (by Jo)'. */
export const callText = c => `${hhmm(c.at)} ${c.who || 'Parent'}: ${c.outcome || ''}${c.note ? ` · ${c.note}` : ''}${c.by ? ` (by ${c.by})` : ''}`;

/** Absent, but nobody has said why: no reason on the note, or the last call didn't get one. */
export function unexplained(r = {}) {
  if (!r.absent_at || r.arrived_at) return false;
  const calls = arr(r.absence_calls);
  if (calls.length) return !ABSENT_OUTCOMES.includes(calls.at(-1).outcome);
  return !r.absent_note || String(r.absent_note).startsWith(NO_CONTACT);
}

/**
 * Who needs following up on this day's register: { late: [kids not arrived after their alert time, and not marked absent],
 * noReason: [absent, reason not known] }. Today: by the alert times; a past day: anyone never marked, if the register was
 * used that day (someone arrived); a day to come: nobody.
 */
export function followUps(kids = [], att = {}, day, times, now = new Date()) {
  const today = londonDay(now);
  if (!day || day > today) return { late: [], noReason: [] };
  const waiting = kids.filter(k => !att[k.key]?.arrived_at && !att[k.key]?.absent_at);
  const used = kids.some(k => att[k.key]?.arrived_at), clock = hhmm(now);
  return { late: day < today ? (used ? waiting : []) : waiting.filter(k => clock >= (k.session === 'PM' ? times.pm : times.am)),
    noReason: kids.filter(k => unexplained(att[k.key])) };
}
/** Milliseconds until the next alert time today (null: none left), so an open register flags children by itself. */
export function nextAlertIn(times, now = new Date()) {
  const [h, m, s] = now.toLocaleTimeString('en-GB', { timeZone: TZ, hourCycle: 'h23' }).split(':').map(Number);
  const secs = h * 3600 + m * 60 + s;
  const next = [times.am, times.pm].map(t => { const [a, b] = t.split(':').map(Number); return a * 3600 + b * 60; }).filter(t => t > secs).sort((a, b) => a - b)[0];
  return next ? (next - secs + 1) * 1000 : null;
}

/** The change to save after the call pop-up. call: { who, outcome, note } (who '' = nobody contacted); absent: ticked. */
export function callPatch(r = {}, { who, outcome, note, absent, by, at = new Date().toISOString() }) {
  const n = String(note || '').trim(), w = String(who || '').trim(), called = !!(w && outcome), patch = {};
  if (called) patch.absence_calls = [...arr(r.absence_calls), { at, by: by || null, who: w, outcome, note: n || null }];
  if (absent) {
    patch.absent_at = r.absent_at || at;
    const why = outcome?.replace('Not coming: ', '') || '';
    patch.absent_note = !called ? n || r.absent_note || NO_CONTACT
      : ABSENT_OUTCOMES.includes(outcome) ? [why[0].toUpperCase() + why.slice(1), n, `told by ${w}`].filter(Boolean).join(' · ')
        : [`${NO_CONTACT}: ${why.toLowerCase()}`, n].filter(Boolean).join(' · ');
  } else if (r.absent_at) Object.assign(patch, { absent_at: null, absent_note: null });
  return patch;
}

/** A child's key person: their own on the register, else the rota's for their age group (migration 100; planned: { id, name }). */
export const keyPersonOf = (r, planned) => (r?.key_person ? { id: r.key_person_id || '', name: r.key_person } : planned ? { ...planned, rota: true } : null);

/** Key people to start with: the one saved, else the child's last one when they're at the club that day.
 *  last: [{ child_key, key_person_id }] newest day first; staff: [{ id, name }] at the club. → Map(key → { id, name, suggested }) */
export function keyPeople(kids = [], att = {}, last = [], staff = []) {
  const here = new Map(staff.map(s => [s.id, s.name])), prev = new Map();
  for (const l of last) if (!prev.has(l.child_key)) prev.set(l.child_key, l.key_person_id);
  return new Map(kids.map(k => {
    const r = att[k.key] || {}, p = prev.get(k.key);
    return [k.key, r.key_person ? { id: r.key_person_id || '', name: r.key_person } : here.has(p) ? { id: p, name: here.get(p), suggested: true } : null];
  }));
}

/** 'corrected from 09:31 (reason)' for the arrival ('arrived') or leaving ('departed') time; '' if never corrected. */
export function fixText(r = {}, what) {
  const f = arr(r.time_fixes).filter(x => x.what === what);
  return f.length ? `corrected from ${hhmm(f[0].from)}: ${f.at(-1).reason}` : '';
}

// ── Printed register ──
/** Text the PDF's built-in letters can show: other accents are dropped (ł → l), anything else unknown is left out. */
export const pdfText = s => String(s ?? '').replace(/[łŁ]/g, c => (c === 'ł' ? 'l' : 'L')).replace(/→/g, 'to')
  .replace(/[^\x09\x0a\x20-\x7e\u00a0-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u20ac]/g, c => c.normalize('NFD').replace(/[^\x20-\x7e]/g, '')).replace(/ {2,}/g, ' ').trim();

const SESSION = { 'All day': 'All day', AM: 'Morning', PM: 'Afternoon' };
const surname = n => { const w = String(n || '').trim().split(/\s+/); return `${w.at(-1)} ${w.slice(0, -1).join(' ')}`.toLowerCase(); };
const first = s => String(s || '').trim().split(/\n/)[0].slice(0, 120);

/**
 * The register's rows for the PDF, by surname. blank: the paper backup (contacts, empty boxes), else what was recorded.
 * details: Map(key → child_details); contacts: Map(key → child_contacts row); outs(r): the trips out as text;
 * sendNote(k): the child's SEND need; planned(k): the rota's key person for their age group.
 */
export function registerRows(kids = [], att = {}, { blank = false, details = new Map(), contacts = new Map(), outs = () => [], sendNote = () => '', planned = () => null } = {}) {
  return [...kids].sort((a, b) => surname(a.name).localeCompare(surname(b.name))).map((k, i) => {
    const r = att[k.key] || {}, d = details.get(k.key) || {};
    const needs = [first(d.medical_notes) && `Medical: ${first(d.medical_notes)}`, (first(d.send_notes) || first(sendNote(k))) && `SEND: ${first(d.send_notes) || first(sendNote(k))}`].filter(Boolean);
    const base = [String(i + 1), [k.name, ...(blank ? needs : [])].join('\n'), [k.ageGroup, SESSION[k.session] || ''].filter(Boolean).join('\n'), keyPersonOf(r, planned(k))?.name || (blank ? '' : 'Not recorded')];
    if (blank) {
      const c = arr(contacts.get(k.key)?.contacts), list = c.length ? c : [{ name: k.parent?.name, phone: k.parent?.phone }];
      return [...base, list.map(x => [x.name, x.relationship && `(${x.relationship})`, x.phone].filter(Boolean).join(' ')).filter(Boolean).join('\n'), '', '', '', ''];
    }
    const fixes = ['arrived', 'departed'].map(w => fixText(r, w) && `${w === 'arrived' ? 'Arrival' : 'Leaving'} time ${fixText(r, w)}`);
    return [...base,
      r.arrived_at ? `${hhmm(r.arrived_at)}${r.dropped_off_by ? `\n${r.dropped_off_by}` : ''}${r.arrival_signature ? '\n(signed)' : ''}` : r.absent_at ? 'Absent' : 'Not recorded',
      r.departed_at ? `${hhmm(r.departed_at)}${r.collected_by ? `\n${r.collected_by}` : ''}${r.departure_signature ? '\n(signed)' : ''}` : r.arrived_at ? 'Not recorded' : '',
      [!r.arrived_at && r.absent_at && r.absent_note, ...arr(r.absence_calls).map(callText), ...outs(r), ...fixes].filter(Boolean).join('\n')];
  });
}
export const REGISTER_COLS = {
  blank: [['#', 8], ['Child', 52], ['Age / session', 24], ['Key person', 30], ['Contacts', 63], ['Arrived', 16], ['Brought by (sign)', 32], ['Left', 16], ['Collected by (sign)', 32]],
  filled: [['#', 8], ['Child', 48], ['Age / session', 26], ['Key person', 34], ['Arrived', 36], ['Left', 36], ['Absence, calls, trips out and corrections', 85]],
};

/** Draws the register (A4 landscape). info: { club, ofsted, company, day (text), staff: [names], printed (text), blank }. */
export function registerPdf(JsPDF, rows, info) {
  const doc = new JsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  const cols = info.blank ? REGISTER_COLS.blank : REGISTER_COLS.filled, L = 12, R = 285, BOTTOM = 196, LINE = 3.9;
  const T = pdfText; let y = 0, page = 0;
  const head = () => {
    page++;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(125, 76, 158);
    doc.text(T(`${info.blank ? 'Paper register (backup)' : 'Daily register'}: ${info.club}`), L, 13);
    doc.setFontSize(10.5); doc.setTextColor(44, 44, 44); doc.text(T(info.day), R, 13, { align: 'right' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(107, 104, 112);
    const s = doc.splitTextToSize(T([info.ofsted && `Ofsted registration ${info.ofsted}`, info.staff?.length ? `Staff: ${info.staff.join(', ')}` : ''].filter(Boolean).join('   ·   ').replace(/·/g, '-')), R - L);
    if (s.length && s[0]) doc.text(s, L, 18.5);
    y = 20 + Math.max(1, s.length) * 3.6;
    doc.setFillColor(243, 240, 247); doc.rect(L, y, R - L, 6.5, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(44, 44, 44);
    let x = L; for (const [t, w] of cols) { doc.text(t, x + 1.2, y + 4.4); x += w; }
    y += 6.5;
  };
  const foot = () => { doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(107, 104, 112);
    doc.text(T(`${info.company ? `${info.company}. ` : ''}Printed ${info.printed}. Confidential: children's details. Keep it locked away${info.blank ? ', copy the times into Fun Fest Hub, then file it securely' : ''}.`), L, 204); doc.text(`Page ${page}`, R, 204, { align: 'right' }); };
  head();
  const all = info.blank ? [...rows, ...Array.from({ length: 4 }, (_, i) => [String(rows.length + i + 1), '', '', '', '', '', '', '', ''])] : rows;
  for (const row of all) {
    doc.setFontSize(8.5);
    const cells = row.map((v, i) => { doc.setFont('helvetica', i === 1 ? 'bold' : 'normal'); return String(v || '').split('\n').flatMap(t => doc.splitTextToSize(T(t), cols[i][1] - 2.4)); });
    const h = Math.max(info.blank ? 13 : 8, Math.max(...cells.map(c => c.length)) * LINE + 2.6);
    if (y + h > BOTTOM) { foot(); doc.addPage(); head(); }
    doc.setFontSize(8.5); doc.setDrawColor(200, 195, 205); doc.setLineWidth(0.2);
    let x = L;
    cells.forEach((c, i) => {
      doc.rect(x, y, cols[i][1], h);
      c.forEach((t, n) => { doc.setFont('helvetica', i === 1 && n === 0 ? 'bold' : 'normal'); doc.setTextColor(...(i === 1 && /^(Medical|SEND):/.test(t) ? [184, 67, 10] : [44, 44, 44])); doc.text(t, x + 1.2, y + 4 + n * LINE); });
      x += cols[i][1];
    });
    y += h;
  }
  foot();
  return doc;
}
