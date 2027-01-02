// Filling in and signing an activity's risk assessment on the day (Dashboard › Risk assessments and the staff app's
// Today): the form to read, the checks, any other risks found today, and a signature. Saved through risk_save
// (migrations 106 + 107) for today, or by an admin for a day that's over (shown as filed late); others running the activity
// sign the same one (risk_sign). A standard form (riskdoc.js) is drawn on the page; for one kept as a file, the file is shown with the assessor's name and the date in their places (riskstamp.js).
import { esc, toast } from './ui.js';
import { signaturePad } from './signature.js';
import { ANSWERS } from './safety.js';
import { LEVELS, riskChecks, recordProblem, filedLate } from './risk.js';
import { riskDocHTML, riskDocPdf, loadPdf, readDoc, riskRow, partBox, cleanContent, contentProblem } from './riskdoc.js';

export const BUCKET = 'risk-forms';
const isPdf = f => !f.standard && /\.pdf$/i.test(f.file_name), shows = f => /\.(pdf|png|jpe?g)$/i.test(f.file_name);
const offline = m => (/fetch|network/i.test(m || '') ? 'No signal: what you’ve written is still here. Try again when you have signal.' : m);
const when = t => new Date(t).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/London' });
const longDay = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const fileUrl = (sb, f, secs = 300) => sb.storage.from(BUCKET).createSignedUrl(f.path, secs, shows(f) ? {} : { download: f.file_name }).then(r => r, e => ({ error: e }));

/** Opens the file in a new tab (opened first, or the browser would block it), from a link that works for five minutes. */
export async function openForm(sb, f) {
  const w = window.open('', '_blank'), { data, error } = await fileUrl(sb, f);
  if (error || !data) { w?.close(); return toast(`Couldn’t open it: ${offline(error?.message || 'no link')}`, 6000); }
  if (w) { w.opener = null; w.location.href = data.signedUrl; } else location.href = data.signedUrl;
}

const shortDay = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
/** What goes on the form for one that's been filed: who filled it in, the day, their signature, and when it was really done. */
export const stampInfo = (r, signature) => ({ name: r.staff_name, date: shortDay(r.day), signature, footer: `Fun Fest Hub: filled in and signed by ${r.staff_name}, ${when(r.done_at)}, for ${longDay(r.day)}${filedLate(r) ? ' (filed late)' : ''}.` });
/** The form's PDF with the name and date on it (bytes); the file as it is when that can't be done. */
export async function filledPdf(sb, f, info) {
  const { data, error } = await sb.storage.from(BUCKET).download(f.path); if (error) throw new Error(error.message);
  const bytes = new Uint8Array(await data.arrayBuffer());
  try { return await (await import('./riskstamp.js')).stampForm(bytes, info); }
  catch (e) { console.warn('The name and date couldn’t be put on this form', e); return bytes; }
}
/** Opens a form with the name and date on it in a new tab. made: the same, already being made (a promise of an address). */
export async function openFilled(sb, f, info, made = null) {
  if (!isPdf(f)) return openForm(sb, f);
  const w = window.open('', '_blank');
  try {
    const url = await (made || filledPdf(sb, f, info).then(b => URL.createObjectURL(new Blob([b], { type: 'application/pdf' }))));
    if (w) w.location.href = url; else location.href = url;
  } catch (e) { w?.close(); toast(`Couldn’t open it: ${offline(e.message)}`, 6000); }
}

/** A standard form's content. */
export async function formContent(sb, f) {
  const { data, error } = await sb.rpc('risk_form_content', { p_id: f.id }).then(r => r, e => ({ error: e }));
  if (error || !data) throw new Error(offline(error?.message || 'the form isn’t there any more'));
  return data;
}
const printed = () => new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/London' });
/** A standard form as a PDF (a jsPDF document). info: as riskDocPdf; content: when it's already here. */
export async function standardPdf(sb, f, info, content = null) {
  const [[JsPDF, logo], c] = await Promise.all([loadPdf(), content || formContent(sb, f)]);
  return riskDocPdf(JsPDF, f, c, { printed: printed(), ...info }, logo);
}
/** Opens a standard form's PDF in a new tab (opened first, or the browser would block it). */
export async function openStandard(sb, f, info, content = null) {
  const w = window.open('', '_blank');
  try { const url = URL.createObjectURL((await standardPdf(sb, f, info, content)).output('blob')); if (w) w.location.href = url; else location.href = url; }
  catch (e) { w?.close(); toast(`Couldn’t make the PDF: ${e.message}`, 6000); }
}

const close = (dlg, cls) => dlg.addEventListener('close', () => { dlg.oncancel = null; dlg.classList.remove(cls); }, { once: true });
const sigBox = '<canvas class="sigpad"></canvas><button type="button" data-clear class="small">Clear</button>';

/** ctx = { sb, dlg, club, clubLabel, me: { name }, place: { brand, name, venue } for the title (clubTitle), day, past: that day is over, edit: for admins, the form itself can be changed here: { places, brand, save(form, content) → the new version, details(form, content) }, sign: false = only to read and change, not to fill in }; task = { key, name, form, other } (dayTasks) */
export function riskForm(ctx, task, done) {
  let f = task.form;
  const { dlg, sb } = ctx, id = crypto.randomUUID(), sign = ctx.sign !== false, past = !!ctx.past, qs = riskChecks(!!f, past), info = { name: ctx.me?.name || '', date: shortDay(ctx.day) };
  const made = f && isPdf(f) ? filledPdf(sb, f, info).then(b => URL.createObjectURL(new Blob([b], { type: 'application/pdf' }))) : null; made?.catch(() => {});
  const risk = () => `<div class="risk-item" data-risk><label>What’s the risk?<textarea name="risk" rows="2" maxlength="500"></textarea></label>
    <label>How high?<select name="level"><option value="">Choose…</option>${Object.entries(LEVELS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
    <label>What are you doing about it?<textarea name="action" rows="2" maxlength="500"></textarea></label><button type="button" class="small" data-del>✕ Remove</button></div>`;
  dlg.innerHTML = `<form class="stack safety-form" novalidate><h2>📝 ${esc(task.name)}</h2>
    ${sign ? `<p class="small muted" style="margin:0">Risk assessment for ${past ? `<b>${esc(longDay(ctx.day))}</b>` : 'today'}, ${esc(ctx.clubLabel)}.</p>${past ? '<div class="msg warn small">That day is over, so this is marked as filed late, with the real date and time you sign it.</div>' : ''}` : ''}${ctx.edit && f?.standard ? '<p class="small muted" style="margin:0">Change any risk by typing in it.</p>' : ''}
    ${f?.standard ? `${task.other ? '<div><span class="pill warn">Written for another club</span></div>' : ''}<div data-doc><p class="muted">Loading the form…</p></div><div><button type="button" class="small" data-read>🖨 Open as a PDF</button>${ctx.edit ? ' <button type="button" class="small" data-details>⚙ Name, clubs and review date</button> <button type="button" class="small primary" data-keep disabled>💾 Save changes to the form</button>' : ''}</div>` : f ? `<div><button type="button" class="primary" data-read>📄 Read the form</button>${task.other ? ' <span class="pill warn">Written for another club</span>' : ''}</div>${isPdf(f) ? '<div class="risk-view" data-view></div>' : ''}` : '<div class="msg warn small">There’s no form for this activity yet, so write down the risks below.</div>'}
    <div class="stack ${sign ? '' : 'hidden'}"><ol class="safety-q">${qs.map((q, i) => `<li data-q="${i}"><div>${esc(q)}</div><div class="safety-a" role="radiogroup" aria-label="${esc(q)}">${Object.entries(ANSWERS).map(([k, l]) => `<label class="${k}"><input type="radio" name="a${i}" value="${k}"><span>${l}</span></label>`).join('')}</div>
      <label class="small hidden" data-note="${i}">What’s the problem, and what have you done about it?<textarea name="n${i}" rows="2" maxlength="1000"></textarea></label></li>`).join('')}</ol>
    <div class="stack" data-risks><b>${f ? `Any other risks ${past ? 'that day' : 'today'}?` : 'Risks'}</b>${f ? '<span class="small muted">Only ones that aren’t on the form.</span>' : risk()}</div>
    <div><button type="button" class="small" data-more>➕ Add a risk</button></div>
    <label>Notes (optional)<textarea name="notes" rows="2" maxlength="2000"></textarea></label>
    <div><div class="small" style="font-weight:600;margin-bottom:.3rem">Signed by ${esc(ctx.me?.name || '')}</div>${sigBox}</div></div>
    <div class="msgs"></div><div style="display:flex;gap:.5rem;flex-wrap:wrap">${sign ? '<button class="primary" data-save>✔ Sign and file</button>' : ''}<button type="button" data-x>${sign ? 'Cancel' : 'Close'}</button></div></form>`;
  const form = dlg.querySelector('form'), $ = s => form.querySelector(s); let touched = false;
  dlg.oncancel = ev => { if (touched) ev.preventDefault(); };   // Escape doesn't throw away what's been written
  const size = f?.standard ? (ctx.edit ? 'riskwide' : 'xwide') : 'wide', about = { place: ctx.place, edit: !!ctx.edit, activity: task.daily ? '' : task.name, day: ctx.day, name: info.name }; let content = null;
  close(dlg, size); dlg.classList.add(size);
  dlg.showModal(); dlg.scrollTop = 0;
  const pad = signaturePad($('canvas'));
  $('[data-clear]').onclick = () => pad.clear();
  $('[data-read]')?.addEventListener('click', () => (f.standard ? openStandard(sb, f, about, read()) : openFilled(sb, f, info, made)));
  const drawDoc = () => formContent(sb, f).then(c => { content = c; const box = $('[data-doc]'); if (box) draw(); })
    .catch(e => { const box = $('[data-doc]'); if (!box) return; box.innerHTML = `<div class="msg bad">Couldn’t load the form: ${esc(e.message)} <button type="button" class="small">Try again</button></div>`; box.querySelector('button').onclick = drawDoc; });
  // An admin changes the form where it's read: saved as a new version, by itself or when it's signed
  const read = () => (ctx.edit && content && $('[data-row],[data-part]') ? readDoc($('[data-doc]'), content, ctx.place, ctx.edit.places, ctx.edit.brand) : content);
  const changed = () => !!ctx.edit && !!content && JSON.stringify(read()) !== JSON.stringify(cleanContent(content));
  const grow = t => { t.style.height = 'auto'; t.style.height = `${t.scrollHeight + 2}px`; };
  let saved = false;
  const keepForm = async () => {
    const c = read(), why = contentProblem(c); if (why) { bad(why); return false; }
    try { f = await ctx.edit.save(f, c); } catch (e) { bad(offline(e.message)); return false; }
    saved = true; content = c; draw(); return true;
  };
  const draw = () => { const box = $('[data-doc]'); if (!box) return; box.innerHTML = riskDocHTML(f, content, about); box.querySelectorAll('textarea').forEach(grow); if ($('[data-keep]')) $('[data-keep]').disabled = true; };
  if (f?.standard) drawDoc();
  if (ctx.edit && f?.standard) {
    dlg.addEventListener('close', () => { if (saved) done?.(); }, { once: true });
    const box = $('[data-doc]'), mark = () => { touched = true; $('[data-keep]').disabled = !changed(); };
    box.addEventListener('input', ev => { if (ev.target.tagName === 'TEXTAREA') grow(ev.target); mark(); });
    box.addEventListener('click', ev => { const b = ev.target.closest('button'); if (!b) return;
      if (b.matches('[data-delrow]')) b.closest('[data-row],[data-part]').remove();
      else if (b.matches('[data-addrow]')) { box.querySelector('tbody').insertAdjacentHTML('beforeend', riskRow()); box.querySelector('tbody tr:last-child textarea').focus(); }
      else if (b.matches('[data-addpart]')) { box.querySelector('.risk-doc').insertAdjacentHTML('beforeend', partBox()); box.querySelector('[data-part]:last-child input').focus(); } else return;
      mark(); });
    $('[data-keep]').onclick = async ev => { ev.target.disabled = true; $('.msgs').innerHTML = ''; if (await keepForm()) toast('Form saved ✓'); else ev.target.disabled = false; };
    $('[data-details]').onclick = () => { if (!content) return; if (touched && (changed() || sign) && !window.confirm('Leave this? What you’ve written here and not saved isn’t kept.')) return; // eslint-disable-line no-alert
      dlg.close(); setTimeout(() => ctx.edit.details(f, content), 0); };
  }
  // On a computer the form shows here too; phones show only a PDF's first page in a box, so they open it
  if ($('[data-view]') && window.matchMedia('(min-width: 900px) and (pointer: fine)').matches) made.then(url => {
    const box = $('[data-view]'); if (!box) return;
    const i = document.createElement('iframe'); i.src = `${url}#toolbar=0`; i.title = f.title; box.append(i);
  }).catch(() => {});
  $('[data-x]').onclick = () => { if (!touched || (!sign && !changed()) || window.confirm(sign ? 'Leave without filing this?' : 'Leave without saving your changes?')) dlg.close(); }; // eslint-disable-line no-alert
  $('[data-more]').onclick = () => { $('[data-risks]').insertAdjacentHTML('beforeend', risk()); [...form.querySelectorAll('[name=risk]')].pop().focus(); };
  form.addEventListener('click', ev => ev.target.closest('[data-del]')?.closest('[data-risk]').remove());
  form.addEventListener('input', () => { touched = true; });
  form.addEventListener('change', ev => { const m = /^a(\d+)$/.exec(ev.target.name || '');
    if (m) { $(`[data-note="${m[1]}"]`).classList.toggle('hidden', ev.target.value !== 'no'); $(`[data-q="${m[1]}"]`).classList.remove('todo'); } });
  const bad = t => { $('.msgs').innerHTML = `<div class="msg bad">${esc(t)}</div>`; };
  form.onsubmit = async ev => {
    ev.preventDefault(); if (!sign) return;
    const fd = new FormData(form), checks = qs.map((q, i) => ({ q, a: fd.get(`a${i}`) || '', note: fd.get(`a${i}`) === 'no' ? String(fd.get(`n${i}`) || '').trim() : '' }));
    const risks = [...form.querySelectorAll('[data-risk]')].map(r => Object.fromEntries(['risk', 'level', 'action'].map(k => [k, r.querySelector(`[name=${k}]`).value.trim()]))).filter(r => r.risk || r.level || r.action);
    const why = recordProblem({ checks, risks }, !!f);
    if (why) {
      checks.forEach((x, i) => $(`[data-q="${i}"]`).classList.toggle('todo', !x.a || (x.a === 'no' && !x.note)));
      $('.todo')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); return bad(why);
    }
    if (f?.standard && !content) return bad('The form hasn’t loaded yet, so it can’t be signed.');
    if (pad.isEmpty()) return bad('Please sign in the box.');
    const b = $('[data-save]'); b.disabled = true;
    if (changed() && !await keepForm()) { b.disabled = false; return; }
    const { error } = await sb.rpc('risk_save', { p_id: id, p_club: ctx.club, p_activity: task.name, p_key: task.key, p_form: f?.id || null, p_checks: checks, p_risks: risks, p_notes: fd.get('notes') || null, p_signature: pad.toDataURL(), ...(past ? { p_day: ctx.day } : {}) }).then(r => r, e => ({ error: e }));
    b.disabled = false; if (error) return bad(offline(error.message));
    saved = false; dlg.close(); toast(`${task.name}: signed and filed ✔`); done?.();
  };
}

/** Somebody else running the activity signs one already filed today. names: staff to choose from (any name can be typed). */
export function riskSign(ctx, r, names, done) {
  const { dlg, sb } = ctx;
  dlg.innerHTML = `<form class="stack" novalidate><h2>✍ ${esc(r.activity)}</h2><p class="small muted" style="margin:0">Signed so far: ${esc((r.signers || []).join(', '))}. By signing, you confirm you’ve read this risk assessment.</p>
    <label>Your name<input name="name" list="rkNames" maxlength="120" autocomplete="off"></label><datalist id="rkNames">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
    <div>${sigBox}</div><div class="msgs"></div><div style="display:flex;gap:.5rem"><button class="primary">Sign</button><button type="button" data-x>Cancel</button></div></form>`;
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
  const form = dlg.querySelector('form'), pad = signaturePad(form.querySelector('canvas')), bad = t => { form.querySelector('.msgs').innerHTML = `<div class="msg bad">${esc(t)}</div>`; };
  form.querySelector('[data-clear]').onclick = () => pad.clear(); form.querySelector('[data-x]').onclick = () => dlg.close();
  form.onsubmit = async ev => {
    ev.preventDefault(); const name = form.elements.name.value.trim();
    if (!name) return bad('Please give your name.'); if (pad.isEmpty()) return bad('Please sign in the box.');
    const b = form.querySelector('.primary'); b.disabled = true;
    const { error } = await sb.rpc('risk_sign', { p_id: r.id, p_name: name, p_signature: pad.toDataURL() }).then(x => x, e => ({ error: e })); b.disabled = false;
    if (error) return bad(offline(error.message));
    dlg.close(); toast('Signed ✔'); done?.();
  };
}

/** One that's been filed, as it was filled in (signatures come separately). */
export const riskViewHTML = r => `<h2>📝 ${esc(r.activity)}</h2>
  <p class="small muted" style="margin:0">${esc(longDay(r.day))} · filled in by <b>${esc(r.staff_name)}</b>, ${esc(when(r.done_at))}${filedLate(r) ? ' <span class="pill warn">Filed late</span>' : ''}</p>
  ${r.voided_at ? `<div class="msg warn small">Saved by mistake, so it doesn’t count: ${esc(r.void_reason)} (${esc(r.voided_by || '')}, ${esc(when(r.voided_at))})</div>` : ''}
  <p style="margin:0"><b>Form:</b> ${r.form_title ? esc(r.form_title) : 'none, the risks were written down on the day'}</p>
  <ol class="safety-q view">${(r.checks || []).map(x => `<li><div>${esc(x.q)} <span class="pill ${x.a === 'yes' ? 'ok' : x.a === 'no' ? 'bad' : 'info'}">${esc(ANSWERS[x.a] || '')}</span></div>${x.note ? `<div class="small">${esc(x.note)}</div>` : ''}</li>`).join('')}</ol>
  ${r.risks?.length ? `<div><b>Other risks found on the day</b>${r.risks.map(x => `<div class="risk-item" style="margin-top:.4rem"><span class="pill ${{ L: 'ok', M: 'warn', H: 'bad' }[x.level]}">${esc(LEVELS[x.level])}</span> ${esc(x.risk)}<div class="small muted">What was done: ${esc(x.action)}</div></div>`).join('')}</div>` : ''}
  ${r.notes ? `<p><b>Notes:</b> ${esc(r.notes)}</p>` : ''}`;
