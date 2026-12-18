// Body map for accident forms, using the pictures from Fun Fest's own Body Map form (2026): the whole body front and
// back, the head (face, back, both sides), the backs of the hands, the palms, the feet (outer, inner, top and soles).
// The injured areas are marked as numbered dots: [{ v: view id, x, y }] in that picture's pixels (each picture is
// 640 wide), saved in accident_reports.body_map. The pictures are in shared/bodymap/.

export const VIEWS = [
  { id: 'body', file: 'body.png', h: 669, title: 'Body', parts: ['Front', 'Back'] },
  { id: 'head_front_back', file: 'head_front_back.png', h: 418, title: 'Head', parts: ['Face', 'Back of the head'] },
  { id: 'head_sides', file: 'head_sides.png', h: 404, title: 'Head sides', parts: ['Right side', 'Left side'] },
  { id: 'hands_back', file: 'hands_back.png', h: 454, title: 'Backs of the hands', parts: ['Right', 'Left'] },
  { id: 'palms', file: 'palms.png', h: 402, title: 'Palms', parts: ['Right', 'Left'] },
  { id: 'feet_outer', file: 'feet_outer.png', h: 185, title: 'Feet, outer side', parts: ['Right', 'Left'] },
  { id: 'feet_inner', file: 'feet_inner.png', h: 174, title: 'Feet, inner side', parts: ['Right', 'Left'] },
  { id: 'feet_top_soles', file: 'feet_top_soles.png', h: 317, title: 'Feet, top and soles', parts: ['Top', 'Soles'] },
];
export const W = 640;
const MARK = '#e4002b';
const view = id => VIEWS.find(x => x.id === id);
const picUrl = v => new URL(`./bodymap/${v.file}`, import.meta.url).href;

/** Only well-formed marks on a known picture (pure, tested). */
export const cleanMarks = m => (Array.isArray(m) ? m : [])
  .filter(p => p && view(p.v) && Number.isFinite(+p.x) && Number.isFinite(+p.y) && p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= view(p.v).h)
  .map(p => ({ v: p.v, x: Math.round(+p.x), y: Math.round(+p.y) })).slice(0, 60);

/** Add a mark on picture v at (x, y), or remove the one within 14 pixels of it (pure, tested). */
export function toggleMark(marks, v, x, y) {
  const m = cleanMarks(marks);
  const hit = m.findIndex(p => p.v === v && Math.hypot(p.x - x, p.y - y) <= 14);
  if (hit >= 0) return m.filter((_, i) => i !== hit);
  return cleanMarks([...m, { v, x, y }]);
}

/** One picture with its numbered dots, as SVG (dots are numbered across the whole map). */
export function viewSVG(id, marks, { width = '100%' } = {}) {
  const v = view(id), m = cleanMarks(marks);
  const dots = m.map((p, i) => [p, i]).filter(([p]) => p.v === id);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${v.h}" width="${width}" data-view="${id}" role="img" aria-label="${v.title}: ${dots.length} marked" style="background:#fff;display:block;max-width:100%">
    <image href="${picUrl(v)}" x="0" y="0" width="${W}" height="${v.h}"/>
    ${dots.map(([p, i]) => `<g data-mark="${i}"><circle cx="${p.x}" cy="${p.y}" r="13" fill="${MARK}" fill-opacity=".85" stroke="#fff" stroke-width="2.5"/><text x="${p.x}" y="${p.y + 6}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="16" font-weight="bold" fill="#fff">${i + 1}</text></g>`).join('')}
  </svg>`;
}
const caption = v => `<div class="small muted" style="display:flex;justify-content:space-around">${v.parts.map(p => `<span>${p}</span>`).join('')}</div>`;

/** The marked pictures (all of them when all is true) with captions, as HTML (pure, tested). */
export function bodyMapHTML(marks, { all = false, width = '320' } = {}) {
  const m = cleanMarks(marks);
  const shown = VIEWS.filter(v => all || m.some(p => p.v === v.id));
  return shown.map(v => `<figure style="margin:.3rem 0;display:inline-block;vertical-align:top;width:${width}px;max-width:100%">
    <figcaption class="small" style="font-weight:600">${v.title}</figcaption>${viewSVG(v.id, m)}${caption(v)}</figure>`).join(' ');
}

/** PNG data URLs of the marked pictures with their dots (browser only), for the PDF: [{ title, parts, png, w, h }]. */
export async function bodyMapPngs(marks) {
  const m = cleanMarks(marks), out = [];
  for (const v of VIEWS.filter(x => m.some(p => p.v === x.id))) {
    const img = await new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = picUrl(v); });
    const c = document.createElement('canvas'); c.width = W; c.height = v.h;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, v.h); g.drawImage(img, 0, 0, W, v.h);
    m.forEach((p, i) => {
      if (p.v !== v.id) return;
      g.beginPath(); g.arc(p.x, p.y, 13, 0, Math.PI * 2); g.fillStyle = 'rgba(228,0,43,.85)'; g.fill();
      g.lineWidth = 2.5; g.strokeStyle = '#fff'; g.stroke();
      g.fillStyle = '#fff'; g.font = 'bold 16px Arial'; g.textAlign = 'center'; g.fillText(String(i + 1), p.x, p.y + 6);
    });
    out.push({ title: v.title, parts: v.parts, png: c.toDataURL('image/png'), w: W, h: v.h });
  }
  return out;
}

/** Opens the body map to mark: pick a picture, tap where the injury is (tap a dot to remove it).
 *  Resolves with the marks, or null if cancelled. */
export function editBodyMap(marks) {
  return new Promise(resolve => {
    const dlg = document.createElement('dialog');
    dlg.style.maxWidth = '720px';
    let m = cleanMarks(marks), cur = (m[0] || {}).v || 'body';
    dlg.innerHTML = `<div class="stack">
      <h2 style="margin:0">Body map</h2>
      <p class="small muted" style="margin:0">Pick the picture, then tap where the injury is. Tap a dot again to remove it. Describe each numbered dot in the details box.</p>
      <div class="row" id="bmTabs" style="flex-wrap:wrap;gap:.3rem"></div>
      <div id="bmPic" style="touch-action:manipulation;cursor:crosshair"></div>
      <div class="row"><button type="button" class="primary" id="bmOk">Done</button><button type="button" id="bmClear">Clear all</button><button type="button" id="bmX">Cancel</button></div></div>`;
    document.body.append(dlg);
    const pic = dlg.querySelector('#bmPic'), tabs = dlg.querySelector('#bmTabs');
    const draw = () => {
      tabs.innerHTML = VIEWS.map(v => { const n = m.filter(p => p.v === v.id).length;
        return `<button type="button" data-v="${v.id}" class="small${v.id === cur ? ' primary' : ''}">${v.title}${n ? ` (${n})` : ''}</button>`; }).join('');
      pic.innerHTML = viewSVG(cur, m) + caption(view(cur));
    };
    tabs.addEventListener('click', ev => { const b = ev.target.closest('[data-v]'); if (b) { cur = b.dataset.v; draw(); } });
    pic.addEventListener('click', ev => {
      const svg = pic.querySelector('svg'); if (!svg) return;
      const pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY;
      const p = pt.matrixTransform(svg.getScreenCTM().inverse());
      m = toggleMark(m, cur, Math.round(p.x), Math.round(p.y)); draw();
    });
    const done = v => { dlg.close(); dlg.remove(); resolve(v); };
    dlg.querySelector('#bmOk').onclick = () => done(m);
    dlg.querySelector('#bmClear').onclick = () => { m = []; draw(); };
    dlg.querySelector('#bmX').onclick = () => done(null);
    dlg.addEventListener('cancel', ev => { ev.preventDefault(); done(null); });
    draw();
    dlg.showModal();
  });
}
