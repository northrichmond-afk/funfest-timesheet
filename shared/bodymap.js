// Body map for accident forms: a front and back outline (drawn here, no picture files), and the injured areas marked
// on it as dots. Marks are [{ x, y }] in the picture's own units (viewBox 0 0 400 300), saved in accident_reports.body_map.

const W = 400, H = 300;
const DARK = '#7d4c9e', FILL = '#f3eef8', MARK = '#e4002b';

// one figure centred on cx: limbs are thick round-ended lines drawn twice (outline, then fill)
function figure(cx, label) {
  const limbs = [
    [cx - 36, 76, cx - 52, 118], [cx - 52, 118, cx - 58, 160],   // arm (viewer's left)
    [cx + 36, 76, cx + 52, 118], [cx + 52, 118, cx + 58, 160],   // arm (viewer's right)
    [cx - 15, 150, cx - 18, 205], [cx - 18, 205, cx - 20, 262],  // leg
    [cx + 15, 150, cx + 18, 205], [cx + 18, 205, cx + 20, 262],  // leg
  ];
  const line = (w, c) => limbs.map(([a, b, d, e]) => `<line x1="${a}" y1="${b}" x2="${d}" y2="${e}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`).join('');
  return `<g>
    ${line(17, DARK)}${line(14, FILL)}
    <path d="M${cx - 38} 72 Q${cx} 64 ${cx + 38} 72 L${cx + 33} 152 Q${cx} 160 ${cx - 33} 152 Z" fill="${FILL}" stroke="${DARK}" stroke-width="1.6"/>
    <rect x="${cx - 6}" y="58" width="12" height="12" fill="${FILL}" stroke="${DARK}" stroke-width="1.6"/>
    <circle cx="${cx}" cy="42" r="17" fill="${FILL}" stroke="${DARK}" stroke-width="1.6"/>
    <circle cx="${cx - 59}" cy="166" r="6" fill="${FILL}" stroke="${DARK}" stroke-width="1.6"/><circle cx="${cx + 59}" cy="166" r="6" fill="${FILL}" stroke="${DARK}" stroke-width="1.6"/>
    <ellipse cx="${cx - 22}" cy="268" rx="9" ry="5" fill="${FILL}" stroke="${DARK}" stroke-width="1.6"/><ellipse cx="${cx + 22}" cy="268" rx="9" ry="5" fill="${FILL}" stroke="${DARK}" stroke-width="1.6"/>
    <text x="${cx}" y="292" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="13" font-weight="bold" fill="${DARK}">${label}</text>
  </g>`;
}

/** Only well-formed marks inside the picture (pure, tested). */
export const cleanMarks = m => (Array.isArray(m) ? m : [])
  .filter(p => p && Number.isFinite(+p.x) && Number.isFinite(+p.y) && p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H)
  .map(p => ({ x: Math.round(+p.x), y: Math.round(+p.y) })).slice(0, 40);

/** The body map as SVG text, with the marks as numbered red dots (pure, tested). */
export function bodyMapSVG(marks, { width = '100%' } = {}) {
  const m = cleanMarks(marks);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${width}" role="img" aria-label="Body map, front and back, ${m.length} area${m.length === 1 ? '' : 's'} marked" style="background:#fff;max-width:520px;display:block">
    ${figure(100, 'Front')}${figure(300, 'Back')}
    <text x="38" y="20" font-family="Arial,Helvetica,sans-serif" font-size="10" fill="#6b6870">R</text><text x="156" y="20" font-family="Arial,Helvetica,sans-serif" font-size="10" fill="#6b6870">L</text>
    <text x="238" y="20" font-family="Arial,Helvetica,sans-serif" font-size="10" fill="#6b6870">L</text><text x="356" y="20" font-family="Arial,Helvetica,sans-serif" font-size="10" fill="#6b6870">R</text>
    ${m.map((p, i) => `<g data-mark="${i}"><circle cx="${p.x}" cy="${p.y}" r="7" fill="${MARK}" fill-opacity=".85" stroke="#fff" stroke-width="1.5"/><text x="${p.x}" y="${p.y + 3.5}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="9" font-weight="bold" fill="#fff">${i + 1}</text></g>`).join('')}
  </svg>`;
}

/** Add a mark at (x, y), or remove the one within 9 units of it (pure, tested). */
export function toggleMark(marks, x, y) {
  const m = cleanMarks(marks);
  const hit = m.findIndex(p => Math.hypot(p.x - x, p.y - y) <= 9);
  if (hit >= 0) return m.filter((_, i) => i !== hit);
  return cleanMarks([...m, { x, y }]);
}

/** A PNG data URL of the body map (browser only), for the PDF. */
export function bodyMapPng(marks, px = 1200) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = px; c.height = Math.round(px * H / W);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = reject;
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(bodyMapSVG(marks, { width: W }));
  });
}

/** Opens the body map to mark (tap to add a dot, tap a dot to remove it). Resolves with the marks, or null if cancelled. */
export function editBodyMap(marks) {
  return new Promise(resolve => {
    const dlg = document.createElement('dialog');
    dlg.style.maxWidth = '640px';
    let m = cleanMarks(marks);
    dlg.innerHTML = `<div class="stack">
      <h2 style="margin:0">Body map</h2>
      <p class="small muted" style="margin:0">Tap where the injury is (front or back). Tap a dot again to remove it. Describe each numbered dot in the details box.</p>
      <div id="bmPic" style="touch-action:manipulation;cursor:crosshair"></div>
      <div class="row"><button type="button" class="primary" id="bmOk">Done</button><button type="button" id="bmClear">Clear all</button><button type="button" id="bmX">Cancel</button></div></div>`;
    document.body.append(dlg);
    const pic = dlg.querySelector('#bmPic');
    const draw = () => { pic.innerHTML = bodyMapSVG(m); };
    pic.addEventListener('click', ev => {
      const svg = pic.querySelector('svg'); const pt = svg.createSVGPoint();
      pt.x = ev.clientX; pt.y = ev.clientY;
      const p = pt.matrixTransform(svg.getScreenCTM().inverse());
      m = toggleMark(m, Math.round(p.x), Math.round(p.y)); draw();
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
