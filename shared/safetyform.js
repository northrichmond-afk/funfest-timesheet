// The safety check form (Dashboard › Safety checks and the staff app's Today): every question answered Yes / Problem /
// N/A, what the problem is, notes and a signature. Saved through safety_save (migration 104) for today only.
import { esc, toast } from './ui.js';
import { signaturePad } from './signature.js';
import { ANSWERS, DRILL_FIELDS, checkProblem, resultText, extraText } from './safety.js';

const when = t => new Date(t).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/London' });
const longDay = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

/** ctx = { sb, dlg, club, clubLabel, me: { name } } */
export function safetyForm(ctx, check, done) {
  const { dlg, sb } = ctx, id = crypto.randomUUID();
  dlg.innerHTML = `<form class="stack safety-form" novalidate>
    <h2>🦺 ${esc(check.name)}</h2>
    <p class="small muted" style="margin:0">${esc(ctx.clubLabel)}. Look at each thing before you answer.</p>
    ${check.key === 'drill' ? `<div class="row">${DRILL_FIELDS.map(([k, l, t]) => `<label>${esc(l)}<input name="x_${k}" type="${t}" ${t === 'number' ? 'min="0" max="999" step="any" inputmode="decimal"' : ''}></label>`).join('')}</div>` : ''}
    <ol class="safety-q">${check.items.map((q, i) => `<li data-q="${i}"><div>${esc(q)}</div>
      <div class="safety-a" role="radiogroup" aria-label="${esc(q)}">${Object.entries(ANSWERS).map(([k, l]) => `<label class="${k}"><input type="radio" name="a${i}" value="${k}"><span>${l}</span></label>`).join('')}</div>
      <label class="small hidden" data-note="${i}">What’s the problem, and what have you done about it?<textarea name="n${i}" rows="2" maxlength="1000"></textarea></label></li>`).join('')}</ol>
    <label>Notes (optional)<textarea name="notes" rows="2" maxlength="2000"></textarea></label>
    <div><div class="small" style="font-weight:600;margin-bottom:.3rem">Signed by ${esc(ctx.me?.name || '')}</div>
      <canvas class="sigpad"></canvas><button type="button" data-clear class="small">Clear</button></div>
    <div class="msgs"></div>
    <div style="display:flex;gap:.5rem;flex-wrap:wrap"><button class="primary">✔ Save check</button><button type="button" data-x>Cancel</button></div></form>`;
  const form = dlg.querySelector('form'); let touched = false;
  // Escape doesn't throw away answers already given
  dlg.oncancel = ev => { if (touched) ev.preventDefault(); };
  dlg.addEventListener('close', () => { dlg.oncancel = null; }, { once: true });
  dlg.showModal(); dlg.scrollTop = 0;
  const pad = signaturePad(form.querySelector('canvas'));
  form.querySelector('[data-clear]').onclick = () => pad.clear();
  form.querySelector('[data-x]').onclick = () => { if (!touched || window.confirm('Leave without saving this check?')) dlg.close(); }; // eslint-disable-line no-alert
  form.addEventListener('change', ev => {
    touched = true;
    const m = /^a(\d+)$/.exec(ev.target.name || '');
    if (m) { form.querySelector(`[data-note="${m[1]}"]`).classList.toggle('hidden', ev.target.value !== 'no'); form.querySelector(`[data-q="${m[1]}"]`).classList.remove('todo'); }
  });
  const bad = t => { form.querySelector('.msgs').innerHTML = `<div class="msg bad">${esc(t)}</div>`; };
  form.onsubmit = async ev => {
    ev.preventDefault();
    const fd = new FormData(form);
    const items = check.items.map((q, i) => ({ q, a: fd.get(`a${i}`) || '', note: fd.get(`a${i}`) === 'no' ? String(fd.get(`n${i}`) || '').trim() : '' }));
    const why = checkProblem(items);
    if (why) {
      items.forEach((x, i) => form.querySelector(`[data-q="${i}"]`).classList.toggle('todo', !x.a || (x.a === 'no' && !x.note)));
      form.querySelector('.todo')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return bad(why);
    }
    if (pad.isEmpty()) return bad('Please sign in the box.');
    const btn = form.querySelector('button.primary'); btn.disabled = true;
    const extra = check.key === 'drill' ? Object.fromEntries(DRILL_FIELDS.map(([k]) => [k, String(fd.get(`x_${k}`) || '').trim()])) : {};
    const { error } = await sb.rpc('safety_save', { p_id: id, p_club: ctx.club, p_kind: check.key, p_title: check.name, p_items: items, p_extra: extra, p_notes: fd.get('notes') || null, p_signature: pad.toDataURL() })
      .then(r => r, e => ({ error: e }));
    btn.disabled = false;
    if (error) return bad(/fetch|network/i.test(error.message || '') ? 'No signal: your answers are still here. Try Save again when you have signal.' : error.message);
    dlg.close(); toast(`${check.name} saved ✔`); done?.();
  };
}

/** A finished check as it was answered (the signature comes separately). */
export function safetyViewHTML(r) {
  return `<h2>🦺 ${esc(r.title)}</h2>
    <p class="small muted" style="margin:0">${esc(longDay(r.day))} · done by <b>${esc(r.staff_name)}</b>, ${esc(when(r.done_at))} · ${esc(resultText(r))}</p>
    ${r.voided_at ? `<div class="msg warn small">Saved by mistake, so it doesn’t count: ${esc(r.void_reason)} (${esc(r.voided_by || '')}, ${esc(when(r.voided_at))})</div>` : ''}
    ${extraText(r.extra) ? `<p><b>${esc(extraText(r.extra))}</b></p>` : ''}
    <ol class="safety-q view">${(r.items || []).map(x => `<li><div>${esc(x.q)} <span class="pill ${x.a === 'yes' ? 'ok' : x.a === 'no' ? (x.fixed ? 'warn' : 'bad') : 'info'}">${esc(ANSWERS[x.a] || '')}</span></div>
      ${x.note ? `<div class="small">${esc(x.note)}</div>` : ''}${x.fixed ? `<div class="small muted">✔ Put right ${esc(when(x.fixed.at))} by ${esc(x.fixed.by || '')}: ${esc(x.fixed.note)}</div>` : ''}</li>`).join('')}</ol>
    ${r.notes ? `<p><b>Notes:</b> ${esc(r.notes)}</p>` : ''}`;
}
