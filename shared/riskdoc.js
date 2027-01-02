// The standard risk assessment (migration 108): every form has the same layout, on a page, a phone and as a PDF, with the
// club's name and site as its title. Pure but for loadPdf; tested in tests/riskdoc.test.js.
// content: { written: 'July 2026', rows: [{ item, hazard, harm, controls, level, left, further }], sections: [{ title, lines }] }
import { esc } from './ui.js';
import { pdfText } from './register.js';
import { LEVELS, filedLate } from './risk.js';

export const COLUMNS = [['item', 'Activity, area or hazard', 42], ['hazard', 'What could go wrong', 48], ['harm', 'Who might be harmed, and how', 46], ['controls', 'What we do to reduce the risk', 77],
  ['level', 'Risk level', 17], ['left', 'Risk left after this', 18], ['further', 'Further action', 21]];
export const RISK_LEVELS = ['Low', 'Low–Medium', 'Medium', 'Medium–High', 'High'];
const levelBox = (k, v) => `<select name="c_${k}">${['', ...RISK_LEVELS, ...(v && !RISK_LEVELS.includes(v) ? [v] : [])].map(l => `<option value="${esc(l)}" ${l === (v || '') ? 'selected' : ''}>${esc(l) || 'Not set'}</option>`).join('')}</select>`;
/** One risk to type in; i = its place in the content it came from ('' = a new one). */
export const riskRow = (r = {}, i = '') => `<tr data-row="${i}">${COLUMNS.map(([k, l]) => `<td data-l="${l}">${k === 'level' || k === 'left' ? levelBox(k, r[k]) : `<textarea name="c_${k}" aria-label="${l}" rows="2" maxlength="${k === 'controls' ? 4000 : 2000}">${esc(r[k] || '')}</textarea>`}${k === 'item' ? '<button type="button" class="small" data-delrow>✕ Remove</button>' : ''}</td>`).join('')}</tr>`;
export const partBox = (s = { title: '', lines: [] }, i = '') => `<section data-part="${i}"><input name="c_title" aria-label="Heading" placeholder="Heading, e.g. Emergency procedures" value="${esc(s.title)}" maxlength="120"><textarea name="c_lines" aria-label="One point per line" placeholder="One point per line" rows="2">${esc(s.lines.join('\n'))}</textarea><button type="button" class="small" data-delrow>✕ Remove</button></section>`;
/** What's typed in the boxes, tidied for saving. content: what they were filled from; place: the club it's open at; places: every club of the business (toPlaces). */
export function readDoc(root, content, place, places, brand) {
  const name = place?.name && new RegExp(`(?<!\\w)${place.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w)`, 'g');
  // A box that hasn't been touched keeps its {club} and {site}; a changed one gets them back
  const keep = (v, was = '') => (fillText(was, place) === v ? was : /\{club\}/i.test(was) && name ? v.replace(name, '{club}') : v), val = (el, n) => el.querySelector(`[name=c_${n}]`).value;
  return cleanContent(toPlaces({ written: content.written,
    rows: [...root.querySelectorAll('[data-row]')].map(el => Object.fromEntries(COLUMNS.map(([k]) => [k, keep(val(el, k), content.rows[el.dataset.row || -1]?.[k])]))),
    sections: [...root.querySelectorAll('[data-part]')].map(el => { const was = content.sections[el.dataset.part || -1]; return { title: keep(val(el, 'title'), was?.title), lines: keep(val(el, 'lines'), (was?.lines || []).join('\n')).split('\n') }; }) }, places, brand));
}
const levelPill = l => (/high/i.test(l) ? 'bad' : /medium/i.test(l) ? 'warn' : 'ok');

/** The site's name from the club's venue: "Kings C of E Primary School (Cumberland Road, …)" → "Kings C of E Primary School". */
export const siteName = venue => String(venue || '').split(/[(,\n]/)[0].trim();
/** The title of every form: "Fun Fest Richmond, Kings C of E Primary School". */
export function clubTitle({ brand = 'Fun Fest', name = '', venue = '' } = {}) {
  const site = siteName(venue), club = name.toLowerCase().startsWith(brand.toLowerCase()) ? name : `${brand} ${name}`.trim();
  return site && site.toLowerCase() !== name.toLowerCase() ? `${club}, ${site}` : club;
}
/** What it's about: the activity, else the form's name ("Site Risk Assessment" → "Site"). */
const subject = (f, info) => info.activity || f.title.replace(/\s*risk assessment$/i, '') || f.title;
/** The wording is kept once for every club, with {club} and {site} where a club's name or its school goes. place = { name, venue }, as clubTitle. */
const fillText = (v, place) => String(v ?? '').replace(/\{club\}/gi, () => place?.name || 'the club').replace(/\{site\}/gi, () => siteName(place?.venue) || 'the school');
const inWords = (c, fn) => ({ ...c, rows: c.rows.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, fn(v)]))), sections: c.sections.map(s => ({ title: fn(s.title), lines: s.lines.map(fn) })) });
export const fillPlaces = (c, place) => inWords(c, v => fillText(v, place));
/** A club's own names typed in the wording become the places: "Kings School" → "{site}", "Fun Fest Riverside" → "Fun Fest {club}". */
export function toPlaces(c, places, brand = 'Fun Fest') {
  const safe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), swaps = places.flatMap(p => [[siteName(p.venue), '{site}'], [p.name && `${brand} ${p.name}`, `${brand} {club}`]])
    .filter(([a]) => a && a.length > 5).sort((a, b) => b[0].length - a[0].length).map(([a, b]) => [new RegExp(`(?<!\\w)${safe(a)}(?!\\w)`, 'gi'), b]);
  return inWords(c, v => swaps.reduce((t, [a, b]) => t.replace(a, () => b), String(v ?? '')));
}
const text = (s, max) => String(s ?? '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/ *\n\s*/g, '\n').trim().slice(0, max);
/** Tidied for saving: empty rows, lines and sections go. */
export const cleanContent = c => ({ written: text(c?.written, 60),
  rows: (c?.rows || []).map(r => Object.fromEntries(COLUMNS.map(([k]) => [k, text(r[k], k === 'controls' ? 4000 : 2000)]))).filter(r => Object.values(r).some(Boolean)),
  sections: (c?.sections || []).map(s => ({ title: text(s.title, 120), lines: (Array.isArray(s.lines) ? s.lines : String(s.lines || '').split('\n')).map(l => text(l, 2000)).filter(Boolean) })).filter(s => s.title || s.lines.length) });
/** What stops it being saved ('' = fine). */
export function contentProblem(c) {
  if (!c.rows.length && !c.sections.length) return 'Write down at least one risk.';
  const r = c.rows.find(x => !x.item && !x.hazard); if (r) return 'Each row needs the activity, area or hazard.';
  const s = c.sections.find(x => !x.title); return s ? 'Each extra part needs a heading.' : '';
}
const longDate = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const when = t => new Date(t).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/London' });
/** The box under the title. info: { day, name } of the assessment (none: a form not being filled in). */
export const docFacts = (f, c, info = {}) => [['Date of assessment', info.day ? longDate(info.day) : ''], ['Name of assessor', info.name || ''], ['Review date', f.review_on ? longDate(f.review_on) : 'Not set'], ['Form written', c.written || 'Not known']];

/** On a page: a table, or one card per row on a phone. info: { place: the club's { brand, name, venue }, activity, day, name, edit: with boxes to change it in (readDoc) } */
export function riskDocHTML(f, content, info) {
  const c = fillPlaces(content, info.place);
  return `<article class="risk-doc"><header><img src="${new URL('./brand/fun-fest-logo.png', import.meta.url).href}" alt=""><div><h3>${esc(clubTitle(info.place))}</h3><p>Risk assessment: <b>${esc(subject(f, info))}</b></p></div></header>
    <dl>${docFacts(f, c, info).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v) || '—'}</dd></div>`).join('')}</dl>
    ${c.rows.length || info.edit ? `<table><thead><tr>${COLUMNS.map(([, l]) => `<th>${l}</th>`).join('')}</tr></thead><tbody>${info.edit ? c.rows.map(riskRow).join('') : c.rows.map(r => `<tr>${COLUMNS.map(([k, l]) => `<td data-l="${l}"${r[k] ? '' : ' class="none"'}>${['level', 'left'].includes(k) && r[k] ? `<span class="pill ${levelPill(r[k])}">${esc(r[k])}</span>` : esc(r[k]).replace(/\n/g, '<br>')}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<p class="msg warn small">No risks are written down on this form yet.</p>'}
    ${info.edit ? `<div><button type="button" class="small" data-addrow>➕ Add a risk to the form</button> <button type="button" class="small" data-addpart>➕ Add a part</button></div>${c.sections.map(partBox).join('')}` : c.sections.map(s => `<section><h4>${esc(s.title)}</h4><ul>${s.lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul></section>`).join('')}</article>`;
}

let jsPdf = null, logo = null;
/** The PDF library and the logo (a picture for it). */
export function loadPdf() {
  jsPdf ||= window.jspdf ? Promise.resolve(window.jspdf.jsPDF) : new Promise((ok, no) => { const s = document.createElement('script'); s.src = new URL('./vendor/jspdf.umd.min.js', import.meta.url).href; s.onload = () => ok(window.jspdf.jsPDF); s.onerror = () => { jsPdf = null; no(new Error('no signal, or the PDF part didn’t load')); }; document.head.appendChild(s); });
  logo ||= fetch(new URL('./brand/fun-fest-logo.png', import.meta.url)).then(r => r.blob()).then(b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(b); })).catch(() => { logo = null; return null; });
  return Promise.all([jsPdf, logo]);
}
/** As a PDF (A4, landscape). info: { place, activity, day, name, company, ofsted, printed, record: the filled-in one with signatures: [{ name, signature, signed_at }] } */
export function riskDocPdf(JsPDF, f, content, info, logoPng = null) {
  const c = fillPlaces(content, info.place);
  const doc = new JsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' }), T = pdfText, L = 14, R = 283, W = R - L, BOTTOM = 194, LH = 3.5;
  const ink = [44, 44, 44], grey = [107, 104, 112], purple = [125, 76, 158], red = [185, 28, 28], r = info.record, facts = docFacts(f, c, info);
  let y = 0, page = 0;
  const font = (size, bold = false, colour = ink) => { doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(...colour); };
  const wrap = (t, w, size, bold) => { font(size, bold); return String(t || '').split('\n').flatMap(l => doc.splitTextToSize(T(l), w)); };
  const foot = () => { font(7.5, false, grey); doc.text(T([info.company, info.ofsted && `Ofsted registration ${info.ofsted}`, r ? `Filled in and signed by ${r.staff_name}, ${when(r.done_at)}${filedLate(r) ? ' (filed late)' : ''}` : `Printed ${info.printed}`].filter(Boolean).join('. ')), L, 203); doc.text(`Page ${page}`, R, 203, { align: 'right' }); };
  const head = () => { page++;
    if (logoPng) { try { doc.addImage(logoPng, 'PNG', L, 7, 23, 16.9); } catch { /* without the logo */ } }
    font(15, true, purple); doc.text(T(clubTitle(info.place)), L + 28, 14); font(11.5, true); doc.text(T(`Risk assessment: ${subject(f, info)}`), L + 28, 21); y = 28; };
  const newPage = () => { if (page) { foot(); doc.addPage(); } head(); };
  const room = h => { if (y + h > BOTTOM) { newPage(); y += 5; } };
  newPage();
  const fw = W / facts.length; doc.setDrawColor(200, 196, 208);
  facts.forEach(([k, v], i) => { doc.rect(L + i * fw, y, fw, 11); font(7.5, false, grey); doc.text(k, L + i * fw + 2, y + 4); font(9.5, true); doc.text(doc.splitTextToSize(T(v), fw - 4)[0] || '', L + i * fw + 2, y + 8.7); }); y += 15;
  const th = () => { const cells = COLUMNS.map(([, l, w]) => wrap(l, w - 3, 8, true)), h = Math.max(...cells.map(x => x.length)) * 3.6 + 3; let x = L;
    doc.setFillColor(243, 240, 247); doc.rect(L, y, W, h, 'F'); cells.forEach((t, i) => { doc.rect(x, y, COLUMNS[i][2], h); font(8, true, purple); doc.text(t, x + 1.5, y + 4); x += COLUMNS[i][2]; }); y += h; };
  if (c.rows.length) {
    th();
    for (const row of c.rows) {
      let cells = COLUMNS.map(([k, , w]) => wrap(/level|left/.test(k) ? String(row[k] || '').replace('–', '–\n') : row[k], w - 3, 8.5, k === 'item'));
      const all = Math.max(...cells.map(t => t.length)) * LH + 3;
      if (y + all > BOTTOM && all < BOTTOM - 45) { newPage(); th(); }
      while (cells.some(t => t.length)) {   // a row longer than a page carries on over it
        let fit = Math.floor((BOTTOM - y - 3) / LH); if (fit < 2) { newPage(); th(); fit = Math.floor((BOTTOM - y - 3) / LH); }
        const now = cells.map(t => t.slice(0, fit)), h = Math.max(...now.map(t => t.length)) * LH + 3; let x = L;
        now.forEach((t, i) => { const [k, , w] = COLUMNS[i]; doc.rect(x, y, w, h); font(8.5, k === 'item' || k === 'level', /level|left/.test(k) && /high/i.test(row[k]) ? red : ink); if (t.length) doc.text(t, x + 1.5, y + 4.2); x += w; });
        y += h; cells = cells.map(t => t.slice(fit)); if (cells.some(t => t.length)) { newPage(); th(); }
      }
    }
  } else { font(9, true, red); doc.text('No risks are written down on this form yet.', L, y + 3); y += 6; }
  y += 6;
  const title = (t, after = 1) => { room(6 + after * 4.4); font(10, true, purple); doc.text(T(t), L, y); y += 5; };
  const para = (t, { x = L, colour = ink, bold = false } = {}) => { for (const line of wrap(t, R - x, 9, bold)) { room(4.4); font(9, bold, colour); doc.text(line, x, y); y += 4.4; } };
  for (const s of c.sections) { title(s.title); for (const l of s.lines) { room(4.4); font(9); doc.text('-', L + 1, y); para(l, { x: L + 4 }); } y += 2.5; }
  if (r) {
    room(40); title(`On the day: ${new Date(`${r.day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}`);
    if (filedLate(r)) para(`Filed late: filled in on ${when(r.done_at)}`, { bold: true });
    if (r.voided_at) para(`Saved by mistake: ${r.void_reason} (${r.voided_by || ''}, ${when(r.voided_at)}). Doesn't count.`, { colour: red, bold: true });
    for (const k of r.checks || []) { room(5); font(9, true, k.a === 'no' ? red : ink); doc.text({ yes: 'Yes', no: 'Problem', na: 'N/A' }[k.a] || '', L, y); para(k.q, { x: L + 19 }); if (k.note) para(`Problem: ${k.note}`, { x: L + 19, colour: red }); }
    if (r.risks?.length) { y += 2; title('Other risks found on the day', 2); for (const x of r.risks) { para(`${LEVELS[x.level]}: ${x.risk}`, { bold: true }); para(`What was done: ${x.action}`, { x: L + 4, colour: grey }); } }
    if (r.notes) { y += 1; para(`Notes: ${r.notes}`); }
    y += 2; title('Signatures', 4); let x = L, top = y;
    for (const s of r.signatures || []) { if (x + 64 > R) { x = L; top += 20; } if (top + 18 > BOTTOM) { newPage(); top = y; x = L; }
      font(9, true); doc.text(doc.splitTextToSize(T(s.name), 62)[0] || '', x, top); font(7.5, false, grey); doc.text(when(s.signed_at), x, top + 3.6);
      if (/^data:image\/png/.test(s.signature || '')) { try { doc.addImage(s.signature, 'PNG', x, top + 4.5, 36, 11.5); } catch { /* unreadable picture: the name and time stay */ } } x += 68; }
    y = top + 20;
  }
  foot();
  return doc;
}
