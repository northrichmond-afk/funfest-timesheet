// Dashboard › Risk assessments (migration 105): the forms for the activities booked on a day at the club picked in the
// header, filled in and signed on the day (migration 106), the ones filed before with a search, every form kept, and
// the activities that have none. Files are in the private bucket risk-forms.
import { remember } from '../shared/keep.js';
import { esc, toast } from '../shared/ui.js';
import { org } from '../shared/org.js';
import { liveLines } from '../shared/bookings.js';
import { clubsLoaded } from '../shared/clubs.js';
import { allRows } from '../shared/allrows.js';
import { uniqueActivities, dayRisks, everyDayForms, formsFor, reviewState, readActivities, readFileName, formProblem, dayTasks, filedFor, filedLate, searchRecords, riskPdf } from '../shared/risk.js';
import { BUCKET, riskForm, riskSign, riskViewHTML, openForm, openFilled, filledPdf, stampInfo } from '../shared/riskform.js';
import { CLUBS, loadJsPDF } from './invoice.js';

const ACCEPT = '.pdf,.doc,.docx,.jpg,.jpeg,.png';
const MIME = { pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
const ext = n => String(n).split('.').pop().toLowerCase();
const london = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const addDays = (d, n) => { const t = new Date(`${d}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const fmt = (d, o = { weekday: 'short', day: 'numeric', month: 'short' }) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
const long = d => fmt(d, { day: 'numeric', month: 'short', year: 'numeric' });
const clubName = slug => { const c = clubsLoaded.find(x => x.slug === slug); return c ? c.label || c.name : slug; };
let day = '', find = '', from = '', to = '', look = '';
remember('risk', () => (day ? { day, from, to } : undefined), v => { ({ day, from = '', to = '' } = v); }, { daily: true });
const at = t => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' });
const COLS = 'id,club,day,activity,activity_key,form_id,form_title,checks,risks,notes,problems,staff_name,done_at,voided_at,voided_by,void_reason,risk_signatures(name,signed_at)';
const flat = rows => (rows || []).map(({ risk_signatures: s, ...r }) => ({ ...r, signers: [...(s || [])].sort((a, b) => a.signed_at.localeCompare(b.signed_at)).map(x => x.name) }));

const review = (f, today) => { const s = reviewState(f, today);
  return s === 'none' ? '<span class="pill warn">No review date</span>' : `<span class="pill ${{ overdue: 'bad', soon: 'warn', ok: 'ok' }[s]}">${s === 'overdue' ? 'Review was due' : 'Review by'} ${esc(long(f.review_on))}</span>`; };
const clubsOf = f => (f.clubs ? f.clubs.map(clubName).join(', ') || 'No club' : 'Every club');

/** ctx = { sb, dlg, club, clubLabel, me, staff: names, nextDay: () => Promise<date> } */
export async function riskPane(box, ctx) {
  const { sb, club } = ctx, today = london(), again = () => riskPane(box, ctx);
  if (!day) day = await ctx.nextDay();
  if (!from) { from = addDays(today, -90); to = today; }
  let forms, names, lines, filed, first;
  try {
    const get = async () => {
      const [f, a] = await Promise.all([allRows(o => sb.from('risk_forms').select('*', o).is('archived_at', null).order('title').order('id')), allRows(o => sb.from('activities').select('id,name', o).order('id'))]);
      return [f, a.map(x => x.name)];
    };
    const ok = q => q.then(({ data, error }) => { if (error) throw new Error(error.message); return data || []; });
    [[forms, names], lines, filed, first] = await Promise.all([get(), liveLines(sb, club, [day]), ok(sb.from('risk_records').select(COLS).eq('club', club).eq('day', day).limit(500)).then(flat),
      ok(sb.from('risk_records').select('day').eq('club', club).order('day').limit(1)).then(r => r[0]?.day || today)]);
    // An activity only the bookings have joins the list
    const have = new Set(names.map(n => n.toLowerCase()));
    if (lines.some(l => l.activity && !have.has(l.activity.trim().toLowerCase())) && (await sb.rpc('activities_add_booked')).data) [forms, names] = await get();
  } catch (e) { if (box.isConnected) box.innerHTML = `<div class="card msg bad">Couldn’t load the risk assessments: ${esc(e.message)}</div>`; return; }
  if (!box.isConnected) return;
  const known = uniqueActivities(names), rows = dayRisks(lines, forms, club), daily = everyDayForms(forms, club), c = { ...ctx, forms, known, again };
  const missing = rows.filter(r => !r.forms.length || r.other).length, tasks = dayTasks(rows, daily), todo = tasks.filter(t => !t.daily && !filedFor(filed, t.key, t.form?.id)).length;
  // One form of the day's list: today it opens to fill in and sign; once filed, what was filed
  const task = t => { const i = tasks.indexOf(t), r = filedFor(filed, t.key, t.form?.id), f = t.form;
    return `<div class="risk-form">${f ? `<button type="button" class="link" data-task="${i}">📄 ${esc(f.title)}</button> ${review(f, today)}${t.other ? ` <span class="pill warn">Written for ${esc(clubsOf(f))}</span>` : ''}` : `<span class="pill bad">No form</span> <button type="button" class="small" data-add="${esc(t.name)}">➕ Add form</button>`}
      <div class="small">${r ? `<span class="pill ${r.problems ? 'warn' : 'ok'}">✔ Filed ${filedLate(r) ? `late, ${esc(long(r.done_at.slice(0, 10)))}` : esc(at(r.done_at))}</span> ${esc(r.signers.join(', '))} <button type="button" class="link" data-rec="${r.id}">View</button> <button type="button" class="small" data-sign="${r.id}">✍ Add signature</button>`
        : day <= today ? `${day < today && day >= first && !t.daily ? '<span class="pill bad">Not filed</span> ' : ''}<button type="button" class="small ${day === today && !t.daily ? 'primary' : ''}" data-task="${i}">📝 Fill in and sign</button>` : ''}</div></div>`; };
  const formRow = (f, other) => `<div class="risk-form"><button type="button" class="link" data-open="${f.id}">📄 ${esc(f.title)}</button> ${review(f, today)}${other ? ` <span class="pill warn">Written for ${esc(clubsOf(f))}</span>` : ''}</div>`;
  box.innerHTML = `
    <div class="card"><div class="toolbar">
        <button type="button" data-step="-1" title="Day before">‹</button><input type="date" id="rkDay" style="width:auto" value="${day}" aria-label="Day">
        <button type="button" data-step="1" title="Day after">›</button><button type="button" id="rkNext">Next booking day</button><button type="button" id="rkToday" ${day === today ? 'disabled' : ''}>Today</button></div>
      <h2 style="margin:.6rem 0 .2rem">${esc(fmt(day, { weekday: 'long', day: 'numeric', month: 'long' }))}</h2>
      ${rows.length ? `<p class="small muted" style="margin-top:0">${rows.length} activit${rows.length === 1 ? 'y' : 'ies'} booked at ${esc(ctx.clubLabel(club) || 'this club')}.${day === today ? (todo ? ` <b>${todo} still to fill in and sign.</b>` : ' <b>All filled in and signed ✔</b>') : day > today ? ' They’re filled in and signed on the day.' : ''}${missing ? ` <b class="bad">${missing} without a form for this club.</b>` : ''}</p>` : `<p class="muted">No activities booked at ${esc(ctx.clubLabel(club) || 'this club')} that day.</p>`}
      ${daily.length ? `<div class="risk-row"><div><b>Every day</b></div><div>${tasks.filter(t => t.daily).map(task).join('')}</div></div>` : ''}
      ${rows.map(r => `<div class="risk-row"><div><b>${esc(r.name)}</b><div class="small muted">${esc(r.sessions.join(' + '))} · ${r.kids} child${r.kids === 1 ? '' : 'ren'}</div></div>
        <div>${tasks.filter(t => t.key === r.key && !t.daily).map(task).join('')}</div></div>`).join('')}</div>
    <details class="card" id="rkFiled" open><summary><b>Filed assessments</b> <span class="muted" id="rkCount"></span></summary>
      <div class="toolbar" style="margin-top:.8rem"><input type="search" id="rkLook" placeholder="🔍 Activity, person, risk…" value="${esc(look)}" aria-label="Search the filed assessments" style="max-width:16rem">
        <label>From <input type="date" id="rkFrom" value="${from}" max="${today}"></label><label>To <input type="date" id="rkTo" value="${to}" max="${today}"></label>
        <button type="button" id="rkEver">All dates</button><button type="button" id="rkPrint">🖨 Print these</button></div>
      <div class="table-wrap"><table><thead><tr><th>Day</th><th>Activity</th><th>Form</th><th>Signed by</th><th></th></tr></thead><tbody id="rkRecs"><tr><td colspan="5" class="muted">Loading…</td></tr></tbody></table></div></details>
    <details class="card" id="rkAll"><summary><b>All forms</b> <span class="muted">${forms.length}</span>${n(forms.filter(f => reviewState(f, today) === 'overdue').length, 'review overdue')}</summary>
      <div class="toolbar" style="margin-top:.8rem"><input type="search" id="rkFind" placeholder="🔍 Search" value="${esc(find)}" aria-label="Search the forms" style="max-width:16rem"><span class="grow"></span>
        <label class="btn primary" for="rkFiles">➕ Add forms</label><input type="file" id="rkFiles" multiple accept="${ACCEPT}" class="sr-file" aria-label="Choose risk assessment files"></div>
      <p class="small muted">Name each file after its activity and club, e.g. <i>Archery - ${esc(ctx.clubLabel(club) || "Club name")}.pdf</i> or <i>Autumn Gardens + Winter Gardens.pdf</i>, and it’s matched by itself. PDFs open on any phone; Word files are downloaded.</p>
      <div class="table-wrap"><table><thead><tr><th>Form</th><th>Activities</th><th>Club</th><th>Review</th><th></th></tr></thead><tbody id="rkList"></tbody></table></div></details>
    <details class="card" id="rkActs"><summary><b>Activities</b> <span class="muted">${known.length}</span>${n(known.filter(a => !formsFor(a.name, forms, club).forms.length).length, 'without a form')}</summary>
      <p class="small muted">Every activity on head office’s list, once each (age groups and times are together).</p>
      <div class="table-wrap"><table><tr><th>Activity</th><th>Forms at ${esc(ctx.clubLabel(club) || 'this club')}</th></tr>
      ${known.map(a => { const r = formsFor(a.name, forms, club); return `<tr><td><b>${esc(a.name)}</b>${a.names.length > 1 ? `<div class="small muted">${esc(a.names.filter(x => x !== a.name).join(' · '))}</div>` : ''}</td><td>${r.forms.map(f => formRow(f, r.other)).join('') || '<span class="muted">None</span>'}</td></tr>`; }).join('')}</table></div></details>`;
  const $ = s => box.querySelector(s);
  const list = () => {
    const words = find.toLowerCase().split(/\s+/).filter(Boolean);
    const show = forms.filter(f => { const t = [f.title, ...f.activities, clubsOf(f)].join(' ').toLowerCase(); return words.every(w => t.includes(w)); });
    $('#rkList').innerHTML = show.map(f => `<tr><td><button type="button" class="link" data-open="${f.id}">📄 ${esc(f.title)}</button></td><td>${f.every_day ? '<span class="pill info">Every day</span> ' : ''}${esc(f.activities.join(', ')) || (f.every_day ? '' : '<span class="muted">None</span>')}</td>
      <td>${esc(clubsOf(f))}</td><td>${review(f, today)}</td><td><button type="button" class="small" data-edit="${f.id}">✏ Edit</button></td></tr>`).join('') || `<tr><td colspan="5" class="muted">${forms.length ? 'Nothing found.' : 'No forms yet: ➕ Add forms.'}</td></tr>`;
  };
  list();
  let recs = [], shown = [];
  const drawRecs = () => { shown = searchRecords(recs, look); if (!$('#rkRecs')) return; $('#rkCount').textContent = `${shown.length}${recs.length >= 1000 ? ' (the newest 1000: pick fewer days)' : ''}`;
    $('#rkRecs').innerHTML = shown.map(r => `<tr><td>${esc(fmt(r.day, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }))}</td><td><button type="button" class="link" data-rec="${r.id}">${esc(r.activity)}</button></td><td class="small">${r.form_title ? esc(r.form_title) : '<span class="muted">No form</span>'}</td><td class="small">${esc(r.signers.join(', '))}</td>
      <td>${r.voided_at ? '<span class="pill warn">Mistake</span> ' : ''}${filedLate(r) ? '<span class="pill warn">Filed late</span> ' : ''}${r.problems ? `<span class="pill bad">${r.problems} problem${r.problems === 1 ? '' : 's'}</span>` : ''}${r.risks?.length ? ` <span class="pill info">${r.risks.length} other risk${r.risks.length === 1 ? '' : 's'}</span>` : ''}</td></tr>`).join('') || `<tr><td colspan="5" class="muted">${recs.length ? 'Nothing found.' : 'None filed between these dates.'}</td></tr>`; };
  const loadRecs = async () => { const { data, error } = await sb.from('risk_records').select(COLS).eq('club', club).gte('day', from).lte('day', to).order('day', { ascending: false }).order('done_at', { ascending: false }).limit(1000);
    if (error) { if ($('#rkRecs')) $('#rkRecs').innerHTML = `<tr><td colspan="5" class="bad">${esc(error.message)}</td></tr>`; return; } recs = flat(data); drawRecs(); };
  loadRecs();
  $('#rkLook').oninput = e => { look = e.target.value; drawRecs(); };
  const range = (a, b) => { if (!a || !b) return; [from, to] = a <= b ? [a, b] : [b, a]; $('#rkFrom').value = from; $('#rkTo').value = to; loadRecs(); };
  $('#rkFrom').onchange = e => range(e.target.value, to); $('#rkTo').onchange = e => range(from, e.target.value); $('#rkEver').onclick = () => range('2026-01-01', today);
  $('#rkPrint').onclick = e => print(ctx, e.target, [...shown].reverse(), `${long(from)} to ${long(to)}`);
  const go = d => { if (d) { day = d; again(); } };
  box.querySelectorAll('[data-step]').forEach(b => { b.onclick = () => go(addDays(day, +b.dataset.step)); });
  $('#rkDay').onchange = e => go(e.target.value); $('#rkToday').onclick = () => go(today); $('#rkNext').onclick = async () => go(await ctx.nextDay());
  $('#rkFind').oninput = e => { find = e.target.value; list(); };
  $('#rkFiles').onchange = e => { const files = [...e.target.files]; e.target.value = ''; if (files.length) addForms(c, files); };
  box.onclick = e => {
    const b = e.target.closest('[data-open],[data-edit],[data-add],[data-task],[data-rec],[data-sign]'); if (!b) return;
    const rec = [...filed, ...recs].find(r => r.id === (b.dataset.rec || b.dataset.sign)), fc = { sb, dlg: ctx.dlg, club, clubLabel: ctx.clubLabel(club), me: ctx.me, day, past: day < today };
    if (b.dataset.sign) return riskSign(fc, rec, ctx.staff, again);
    if (b.dataset.rec) return viewRecord(ctx, rec, again);
    if (b.dataset.task) { const t = tasks[+b.dataset.task]; const r = filedFor(filed, t.key, t.form?.id); return r ? viewRecord(ctx, r, again) : day <= today ? riskForm(fc, t, again) : openForm(sb, t.form); }
    const f = forms.find(x => x.id === (b.dataset.open || b.dataset.edit));
    if (b.dataset.add) pick(x => addForms(c, x, b.dataset.add)); else if (b.dataset.open) openForm(sb, f); else editForm(c, f);
  };
}
const n = (k, what) => (k ? ` <span class="pill warn">${k} ${what}</span>` : '');

const clubInfo = ctx => { const c = CLUBS[ctx.club] || {}; return { club: clubsLoaded.find(x => x.slug === ctx.club)?.name || ctx.clubLabel(ctx.club), ofsted: c.ofsted, company: c.company, printed: new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/London' }) }; };
async function signatures(sb, ids) {
  const by = new Map();
  for (let i = 0; i < ids.length; i += 50) { const { data, error } = await sb.from('risk_signatures').select('record_id,name,signature,signed_at').in('record_id', ids.slice(i, i + 50)).order('signed_at'); if (error) throw new Error(error.message);
    for (const s of data || []) by.set(s.record_id, [...(by.get(s.record_id) || []), s]); }
  return by;
}
const safeName = s => String(s).replace(/[^\p{L}\d ._-]/gu, ' ').replace(/\s+/g, ' ').trim();
/** The filled-in assessments as a PDF; one on its own has the form it's about after it. */
async function print(ctx, b, records, range) {
  const { sb } = ctx; b.disabled = true;
  try {
    const [JsPDF, sig] = await Promise.all([loadJsPDF(), signatures(sb, records.map(r => r.id))]);
    const doc = riskPdf(JsPDF, records.map(r => ({ ...r, signatures: sig.get(r.id) })), { ...clubInfo(ctx), range }), one = records.length === 1 && records[0];
    const name = one ? `Risk assessment ${one.activity} ${one.day}` : `Risk assessments ${ctx.clubLabel(ctx.club)} ${range}`;
    let bytes = doc.output('arraybuffer');
    if (one?.form_id) {
      const { data: f } = await sb.from('risk_forms').select('path').eq('id', one.form_id).maybeSingle();
      if (/\.pdf$/.test(f?.path || '')) {
        const filled = await filledPdf(sb, f, stampInfo(one, sig.get(one.id)?.[0]?.signature));
        const { PDFDocument } = await import('../shared/vendor/pdf-lib.esm.min.js'), out = await PDFDocument.load(bytes), form = await PDFDocument.load(filled, { ignoreEncryption: true });
        for (const p of await out.copyPages(form, form.getPageIndices())) out.addPage(p);
        bytes = await out.save();
      }
    }
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })), download: `${safeName(name)}.pdf` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    toast('Saved as a PDF: open it to print');
  } catch (e) { toast(`Couldn’t make the PDF: ${e.message}`, 6000); }
  b.disabled = false;
}

async function viewRecord(ctx, r, again) {
  const { dlg, sb } = ctx; let first;   // the signature of who filled it in, for the form
  dlg.innerHTML = `<div class="stack" style="min-width:min(560px,100%)">${riskViewHTML(r)}<div><b>Signed by</b><div id="rkSigs" class="small muted">${esc(r.signers.join(', '))}</div></div>
    <div style="display:flex;gap:.5rem;flex-wrap:wrap"><button type="button" class="primary" data-x>Close</button><button type="button" data-pdf>🖨 PDF with the form</button>${r.form_id ? '<button type="button" data-form>📄 Open the form</button>' : ''}${r.voided_at ? '' : '<button type="button" data-void>Saved by mistake…</button>'}</div>
    <form class="stack hidden" data-why><label>It stays on record, marked as a mistake. Why?<textarea name="t" rows="2" maxlength="500"></textarea></label><div><button class="danger">Mark as a mistake</button></div><div class="small bad" data-err></div></form></div>`;
  if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0;
  const $ = s => dlg.querySelector(s);
  $('[data-x]').onclick = () => dlg.close(); $('[data-pdf]').onclick = e => print(ctx, e.target, [r], long(r.day));
  // The version it was filled in from, also when there's a newer one now
  const file = r.form_id ? sb.from('risk_forms').select('path,file_name').eq('id', r.form_id).maybeSingle().then(x => x) : null;
  $('[data-form]')?.addEventListener('click', async () => { const { data } = await file; if (data) openFilled(sb, data, stampInfo(r, first)); else toast('The form isn’t there any more'); });
  $('[data-void]')?.addEventListener('click', () => { $('[data-why]').classList.remove('hidden'); $('[name=t]').focus(); });
  $('[data-why]').onsubmit = async e => { e.preventDefault(); const { error } = await sb.rpc('risk_void', { p_id: r.id, p_reason: $('[name=t]').value }); if (error) { $('[data-err]').textContent = error.message; return; } dlg.close(); toast('Marked as a mistake'); again(); };
  const sig = await signatures(sb, [r.id]).catch(() => null), box = $('#rkSigs'); first = sig?.get(r.id)?.[0]?.signature;
  if (box && sig) { box.classList.remove('muted'); box.innerHTML = (sig.get(r.id) || []).map(s => `<div style="margin:.4rem 0">${esc(s.name)}, ${esc(new Date(s.signed_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/London' }))}${/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(s.signature) ? `<br><img alt="Signature of ${esc(s.name)}" src="${s.signature}" style="max-width:200px;border:1px solid var(--line);border-radius:8px">` : ''}</div>`).join(''); }
}
function pick(done) { const i = Object.assign(document.createElement('input'), { type: 'file', accept: ACCEPT }); i.onchange = () => i.files.length && done([...i.files]); i.click(); }

// The details of one form: used when adding several and when editing one. f = { title, activities, unknown, clubs, every_day, review_on }
const fields = (f, i, known) => `
  <div class="risk-fields" data-f="${i}">
    <label>Name <input name="title" value="${esc(f.title)}" maxlength="150"></label>
    <label>Activities <input name="acts" value="${esc([...f.activities, ...(f.unknown || [])].join(' + '))}" placeholder="Archery + Axe Throwing"></label>
    <label>Add an activity <select name="more"><option value="">Choose…</option>${known.map(a => `<option>${esc(a.name)}</option>`).join('')}</select></label>
    <label>Review date <input type="date" name="review" value="${f.review_on || ''}"></label>
    <div class="ticks">${clubsLoaded.map(c => `<label><input type="checkbox" name="club" value="${esc(c.slug)}" ${!f.clubs || f.clubs.includes(c.slug) ? 'checked' : ''}> ${esc(c.label || c.name)}</label>`).join('')}
      <label><input type="checkbox" name="daily" ${f.every_day ? 'checked' : ''}> Show every day</label></div></div>`;
function wireFields(root) { root.querySelectorAll('[name=more]').forEach(s => { s.onchange = () => { const a = s.closest('.risk-fields').querySelector('[name=acts]'); if (s.value) a.value = [a.value.trim(), s.value].filter(Boolean).join(' + '); s.value = ''; }; }); }
function readFields(el, known) {
  const q = x => el.querySelector(`[name=${x}]`), { names, unknown } = readActivities(q('acts').value, known), clubs = [...el.querySelectorAll('[name=club]')], on = clubs.filter(x => x.checked).map(x => x.value);
  return { title: q('title').value.trim(), activities: names, unknown, clubs: on.length === clubs.length ? null : on, every_day: q('daily').checked, review_on: q('review').value || null };
}
const row = ({ unknown, ...f }) => f;
async function upload(sb, file) {
  const e = ext(file.name); if (!MIME[e]) throw new Error('only PDF, Word or picture files');
  if (file.size > 15 * 1024 * 1024) throw new Error('bigger than 15 MB');
  const path = `${org.id}/${crypto.randomUUID()}.${e}`, { error } = await sb.storage.from(BUCKET).upload(path, file, { contentType: MIME[e] });
  if (error) throw new Error(error.message);
  return { path, file_name: file.name };
}

/** Add forms: each file matched by its name, checked, then saved. activity: the one it was added from. */
function addForms(ctx, files, activity) {
  const { sb, dlg, known, forms, again, me, club } = ctx;
  const items = files.map(file => { const d = readFileName(file.name, known, clubsLoaded); if (activity) { d.unknown = []; d.activities = [...new Set([activity, ...d.activities])]; if (!d.clubs) d.clubs = clubsLoaded.length > 1 ? [club] : null; }
    const same = forms.find(f => f.title.toLowerCase() === d.title.toLowerCase()); return { file, d, same }; });
  dlg.innerHTML = `<form class="stack"><h2 style="margin:0">Add ${items.length} form${items.length === 1 ? '' : 's'}</h2><p class="small muted" style="margin:0">Check what each one is for. Untick any you don’t want.</p>
    ${items.map(({ d, same, file }, i) => `<section class="risk-item" data-i="${i}"><label><input type="checkbox" name="use" ${d.old ? '' : 'checked'}> <b>${esc(file.name)}</b></label>
      ${same ? '<span class="pill info">Replaces the one with the same name</span>' : ''}${d.unknown.length ? ' <span class="pill warn">Check the activity</span>' : ''}${fields({ ...d, review_on: same?.review_on }, i, known)}<div class="small bad" data-msg></div></section>`).join('')}
    <div class="msgs"></div><div class="toolbar"><button type="button" data-x>Cancel</button><span class="grow"></span><button class="primary">Save</button></div></form>`;
  wireFields(dlg); if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0;
  dlg.querySelector('[data-x]').onclick = () => dlg.close();
  dlg.querySelector('form').onsubmit = async ev => {
    ev.preventDefault();
    const todo = [...dlg.querySelectorAll('[data-i]')].filter(s => s.querySelector('[name=use]').checked).map(s => ({ s, ...items[+s.dataset.i], v: readFields(s, known) }));
    todo.forEach(t => { t.bad = formProblem(t.v); t.s.querySelector('[data-msg]').textContent = t.bad; });
    const first = todo.find(t => t.bad); if (first) return first.s.scrollIntoView({ block: 'center' });
    if (!todo.length) return dlg.close();
    const b = dlg.querySelector('.primary'), fails = []; b.disabled = true; let done = 0;
    for (const t of todo) {
      b.textContent = `Saving ${done + fails.length + 1} of ${todo.length}…`;
      try {
        const { error } = await sb.from('risk_forms').insert({ ...row(t.v), ...await upload(sb, t.file), uploaded_by: me?.name || me?.email || null });
        if (error) throw new Error(error.message);
        if (t.same) await sb.from('risk_forms').update({ archived_at: new Date().toISOString() }).eq('id', t.same.id);
        done++; t.s.remove();
      } catch (e) { fails.push(t); t.s.querySelector('[data-msg]').textContent = `Not saved: ${e.message}`; }
    }
    toast(`${done} form${done === 1 ? '' : 's'} saved ✓`, 4000);
    if (!fails.length) dlg.close(); else { b.disabled = false; b.textContent = 'Try again'; dlg.querySelector('.msgs').innerHTML = `<div class="msg bad">${fails.length} not saved.</div>`; }
    again();
  };
}

function editForm(ctx, f) {
  const { sb, dlg, known, again, me } = ctx;
  dlg.innerHTML = `<form class="stack"><h2 style="margin:0">${esc(f.title)}</h2>${fields(f, 0, known)}
    <label>Newer version <input type="file" name="file" accept="${ACCEPT}"></label><p class="small muted" style="margin:0">Added ${esc(new Date(f.uploaded_at).toLocaleDateString('en-GB'))}${f.uploaded_by ? ` by ${esc(f.uploaded_by)}` : ''}. The version it replaces is kept on record.</p>
    <div class="msgs"></div><div class="toolbar"><button type="button" data-x>Cancel</button><button type="button" data-off>Take off the list</button><span class="grow"></span><button class="primary">Save</button></div></form>`;
  wireFields(dlg); dlg.showModal(); dlg.scrollTop = 0;
  const say = m => { dlg.querySelector('.msgs').innerHTML = `<div class="msg bad">${esc(m)}</div>`; }, gone = () => sb.from('risk_forms').update({ archived_at: new Date().toISOString() }).eq('id', f.id);
  dlg.querySelector('[data-x]').onclick = () => dlg.close();
  const off = dlg.querySelector('[data-off]'); let sure = false;
  off.onclick = async () => { if (!sure) { sure = true; off.textContent = 'Tap again to take it off'; off.classList.add('danger'); return; }
    const { error } = await gone(); if (error) return say(error.message); dlg.close(); toast('Taken off the list'); again(); };
  dlg.querySelector('form').onsubmit = async ev => {
    ev.preventDefault(); const v = readFields(dlg.querySelector('.risk-fields'), known), bad = formProblem(v); if (bad) return say(bad);
    const b = dlg.querySelector('.primary'), file = dlg.querySelector('[name=file]').files[0]; b.disabled = true;
    try {
      const { error } = file ? await sb.from('risk_forms').insert({ ...row(v), ...await upload(sb, file), uploaded_by: me?.name || me?.email || null }) : await sb.from('risk_forms').update(row(v)).eq('id', f.id);
      if (error) throw new Error(error.message);
      if (file) { const r = await gone(); if (r.error) throw new Error(r.error.message); }
      dlg.close(); toast('Saved ✓'); again();
    } catch (e) { b.disabled = false; say(e.message); }
  };
}
