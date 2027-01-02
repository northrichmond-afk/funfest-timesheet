// Puts the assessor's name, the date of assessment and the signature on a risk assessment's own PDF, in the places the form
// has for them (over the old ones where they're typed in). findSpots works out where from the text on the pages (pure,
// tested in tests/riskstamp.test.js); stampForm writes them. The file kept in the app is never changed.

const DOTS = /[.…_]{3,}/, MONTH = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|^\s*\/?\s*20\d\d\s*$/i;
const clean = s => String(s || '').trim();

/** pages: [{ w, h, items: [{ x, y, w, h, s }] }] (y from the bottom); measure(text): its width at any one size.
 *  → [{ p, what: 'name' | 'date' | 'sign', x, y, w, cover: { x, w } | null }] */
export function findSpots(pages, measure = s => s.length) {
  const spots = [], done = { line: false, table: false };
  // Where a part of an item starts and ends: its share of the item's width
  const at = (i, n) => i.x + i.w * (measure(i.s.slice(0, n)) / (measure(i.s) || 1));
  pages.forEach(({ items }, p) => {
    const row = i => items.filter(k => Math.abs(k.y - i.y) < 6), right = i => i.x + i.w;
    const next = (i, list) => Math.min(...list.filter(k => k.x > i.x + 1).map(k => k.x), pages[p].w - 30);
    if (p === 0) {   // the heading's table: Date of assessment: | July 2025 | Review date:
      const label = items.find(i => /^date of( risk)?( assessment)?\s*:?$/i.test(clean(i.s)) && row(i).some(k => k.x > i.x && /^review/i.test(clean(k.s))));
      if (label) {
        const end = Math.min(...row(label).filter(k => k.x > label.x && /^review/i.test(clean(k.s))).map(k => k.x));
        const box = items.filter(i => i.x >= label.x - 3 && i.x < end - 2 && i.y <= label.y + 5 && i.y > label.y - 45 && i !== label), old = box.filter(i => MONTH.test(i.s) && !/assessment/i.test(i.s));
        if (old.length) { const x = Math.min(...old.map(i => i.x)); spots.push({ p, what: 'date', x, y: old[0].y, w: Math.max(40, end - x - 4), cover: old.map(i => ({ x: i.x, y: i.y, w: i.w, h: i.h })) }); }
        else { const x = Math.max(right(label), ...box.filter(i => /assessment/i.test(i.s) && i.y > label.y - 25).map(right)) + 31; spots.push({ p, what: 'date', x, y: label.y, w: Math.max(40, end - x - 4), cover: null }); }
      }
    }
    if (!done.line) for (const i of items) {   // a line to fill in: Name of Assessor …… Date ……  Signature ……
      const m = /(names? of assessors?|assessed by)\s*:?\s*/i.exec(i.s); if (!m) continue;
      const from = m.index + m[0].length, rest = i.s.slice(from), dots = DOTS.exec(rest), typed = /^[A-Za-z]/.test(rest);
      if (!dots && !typed) continue;
      const stop = typed ? i.s.length : from + dots.index + dots[0].length, x = at(i, from);
      // A name already typed in: the whole line is written again, as where the name starts is only an estimate
      spots.push(typed ? { p, what: 'name', label: 'Name of Assessor: ', x: i.x, y: i.y, w: Math.max(160, i.w), cover: [{ x: i.x, y: i.y, w: i.w, h: i.h }] } : { p, what: 'name', x: x + 2, y: i.y, w: Math.max(60, at(i, stop) - x - 4), cover: null, dots: true });
      const line = row(i), near = items.filter(k => k.y < i.y - 5 && k.y > i.y - 36);
      for (const k of line) { const d = /(?:^|[^a-z] )date\s*:?\s*(?=[.…_]{3})/i.exec(k.s); if (!d) continue;
        const a = d.index + d[0].length, b = a + DOTS.exec(k.s.slice(a))[0].length; spots.push({ p, what: 'date', x: at(k, a) + 2, y: k.y, w: Math.max(44, at(k, b) - at(k, a) - 4), cover: null, dots: true }); break; }
      const s = (/name of manager/i.test(line.map(k => k.s).join(' ')) ? [] : line).concat(near.filter(k => !items.some(o => Math.abs(o.y - k.y) < 6 && /name of manager/i.test(o.s)))).find(k => /^\s*signature\b/i.test(k.s) && DOTS.test(k.s));
      if (s) { const n = /^\s*signature\s*:?\s*/i.exec(s.s)[0].length, x1 = at(s, n), typedSig = /[A-Za-z]{3}/.test(s.s.slice(n)); spots.push(typedSig ? { p, what: 'sign', label: 'Signature: ', x: s.x, y: s.y, w: 90, cover: [{ x: s.x, y: s.y, w: right(s) - s.x, h: s.h }] } : { p, what: 'sign', x: x1 + 4, y: s.y, w: Math.min(90, Math.max(50, right(s) - x1 - 6)), cover: null }); }
      done.line = true; break;
    }
    if (!done.table) table(/^(name of )?assessor\s*:?$/i, 'table');
    function table(title, kind) {   // a table of people: the first empty row under its headings
      const h = items.filter(i => title.test(clean(i.s))).sort((a, b) => b.y - a.y || a.x - b.x).map(i => (/^assessor$/i.test(clean(i.s)) ? items.find(k => /^name of$/i.test(clean(k.s)) && Math.abs(k.x - i.x) < 25 && k.y > i.y && k.y < i.y + 24) || i : i)).sort((a, b) => a.x - b.x)[0];
      if (!h) return;
      const heads = row(h).sort((a, b) => a.x - b.x), block = items.filter(i => i.y <= h.y + 1 && i.y > h.y - 34), y = Math.min(...block.map(i => i.y)) - 21;
      if (y < 50) return;   // the heading is at the foot of the page: its rows are on the next one
      const date = heads.filter(i => i.x < h.x && /^date\s*:?$/i.test(clean(i.s))).pop() || heads.find(i => i.x > h.x && /^date\b/i.test(clean(i.s))), sign = heads.find(i => i.x > h.x && /^signature\s*:?$/i.test(clean(i.s)) && (!date || date.x < h.x || i.x < date.x));
      spots.push({ p, what: 'name', x: h.x, y, w: next(h, heads) - h.x - 6, cover: null });
      if (date) spots.push({ p, what: 'date', x: date.x, y, w: Math.max(40, next(date, heads) - date.x - 6), cover: null });
      if (sign) spots.push({ p, what: 'sign', x: sign.x, y, w: Math.min(80, next(sign, heads) - sign.x - 6), cover: null });
      done[kind] = true;
    }
    pages[p].table = table;
  });
  // No place for the assessor: the first row of the list of people involved, if there is one
  if (!spots.some(s => s.what === 'name')) for (const pg of pages) { if (spots.some(s => s.what === 'name')) break; pg.table(/^names? of persons?\b/i, 'people'); }
  pages.forEach(pg => { delete pg.table; });
  return spots;
}

let libs = null;
const load = () => (libs ||= Promise.all([import('./vendor/pdf.min.mjs'), import('./vendor/pdf-lib.esm.min.js')]).then(([pdfjs, pdfLib]) => {
  if (typeof window !== 'undefined') pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;
  return { pdfjs, pdfLib };
}).catch(e => { libs = null; throw e; }));

/** bytes: the form's PDF (Uint8Array); info: { name, date ('21 Dec 2026'), signature (png data URL, optional), footer (optional) }. → Uint8Array */
export async function stampForm(bytes, info, got = null) {
  const { pdfjs, pdfLib } = got || await load(), { PDFDocument, StandardFonts, rgb } = pdfLib;
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true }), font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold), set = new Set(font.getCharacterSet());
  const safe = s => [...String(s || '').normalize('NFC')].map(c => (set.has(c.codePointAt(0)) ? c : c.normalize('NFD')[0]?.match(/[\x20-\x7e]/) ? c.normalize('NFD')[0] : '?')).join('');
  const task = pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, disableFontFace: true, verbosity: 0 }), pages = [];
  try {
    const d = await task.promise;
    for (let p = 1; p <= d.numPages; p++) { const pg = await d.getPage(p), v = pg.getViewport({ scale: 1 });
      pages.push({ w: v.width, h: v.height, turned: pg.rotate % 360 !== 0, items: pg.rotate % 360 ? [] : (await pg.getTextContent()).items.filter(i => i.str?.trim()).map(i => ({ x: i.transform[4], y: i.transform[5], w: i.width, h: i.height, s: i.str })) }); }
  } finally { task.destroy(); }
  const spots = findSpots(pages, s => font.widthOfTextAtSize(safe(s), 10)), ink = rgb(0.1, 0.16, 0.55), png = info.signature ? await doc.embedPng(info.signature).catch(() => null) : null;
  const write = (pg, text, x, y, w, dots) => { const t = safe(text); let size = 10; while (size > 6 && bold.widthOfTextAtSize(t, size) > w) size -= 0.5;
    if (dots) pg.drawRectangle({ x: x - 1, y: y - 2.5, width: bold.widthOfTextAtSize(t, size) + 2, height: 5, color: rgb(1, 1, 1) });   // not through the dotted line
    pg.drawText(t, { x, y, size, font: bold, color: ink }); };
  for (const s of spots) {
    const pg = doc.getPage(s.p);
    for (const c of s.cover || []) pg.drawRectangle({ x: c.x - 1, y: c.y - 2.2, width: c.w + 2, height: 2.2 + Math.max(9, (c.h || 10) * 0.86), color: rgb(1, 1, 1) });
    if (s.what === 'name') write(pg, (s.label || '') + info.name, s.x, s.y + 1, s.w, s.dots);
    else if (s.what === 'date') write(pg, info.date, s.x, s.y + 1, s.w, s.dots);
    else { let x = s.x; if (s.label) { write(pg, s.label, x, s.y + 1, 80); x += 58; }
      if (!png) continue; const k = Math.min(s.w / png.width, 20 / png.height); pg.drawImage(png, { x, y: s.y - 3, width: png.width * k, height: png.height * k }); }
  }
  // A form with no place for one of them has it at the foot of its first page
  const miss = [!spots.some(s => s.what === 'name') && `Name of assessor: ${info.name}`, !spots.some(s => s.what === 'date') && `Date of assessment: ${info.date}`].filter(Boolean).join('     ');
  const first = doc.getPage(0);
  if (miss) write(first, miss, 36, 20, first.getWidth() - 110);
  if (info.footer) for (const pg of doc.getPages()) pg.drawText(safe(info.footer), { x: 36, y: 9, size: 7, font, color: rgb(0.42, 0.41, 0.44) });
  return doc.save();
}
