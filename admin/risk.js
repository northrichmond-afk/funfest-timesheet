// Dashboard › Risk assessments (migration 105): the forms for the activities booked on a day at the club picked in the
// header, filled in and signed on the day (migration 106), the ones filed before with a search, every form kept, and
// the activities that have none. Most forms are written in the app in the standard layout (migration 108, riskdoc.js);
// others are files in the private bucket risk-forms.
import { remember } from '../shared/keep.js';
import { esc, toast } from '../shared/ui.js';
import { org } from '../shared/org.js';
import { liveLines } from '../shared/bookings.js';
import { clubsLoaded } from '../shared/clubs.js';
import { allRows } from '../shared/allrows.js';
import { uniqueActivities, dayRisks, everyDayForms, formsFor, reviewState, templatesFor, covers, readActivities, readFileName, formProblem, dayTasks, doneFor, filedLate, searchRecords, riskPdf } from '../shared/risk.js';
import { BUCKET, riskForm, riskSign, riskViewHTML, openForm, openFilled, filledPdf, stampInfo, formContent, standardPdf, openStandard } from '../shared/riskform.js';
import { COLUMNS, RISK_LEVELS, clubTitle, siteName, cleanContent, contentProblem, toPlaces } from '../shared/riskdoc.js';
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
const FORM_COLS = 'id,title,activities,clubs,every_day,review_on,path,file_name,uploaded_at,uploaded_by,archived_at,standard';
/** The title of every form at a club: its name and site, as on Setup › Business and clubs. */
const placeOf = slug => { const c = clubsLoaded.find(x => x.slug === slug) || {}; return { brand: org.brand, name: c.name || c.label || '', venue: c.details?.venue || c.details?.premises }; };
const headingOf = slug => clubTitle(placeOf(slug));
const clubsOf = f => (f.clubs ? f.clubs.map(clubName).join(', ') || 'No club' : 'Every club');

/** ctx = { sb, dlg, club, clubLabel, me, staff: names, nextDay: () => Promise<date> } */
export async function riskPane(box, ctx) {
  const { sb, club } = ctx, today = london(), again = () => riskPane(box, ctx);
  if (!day) day = await ctx.nextDay();
  if (!from) { from = addDays(today, -90); to = today; }
  let forms, names, lines, filed, first, temps;
  try {
    const get = async () => {
      const [f, a] = await Promise.all([allRows(o => sb.from('risk_forms').select(FORM_COLS, o).is('archived_at', null).order('title').order('id')), allRows(o => sb.from('activities').select('id,name', o).order('id'))]);
      return [f, a.map(x => x.name)];
    };
    const ok = q => q.then(({ data, error }) => { if (error) throw new Error(error.message); return data || []; });
    [[forms, names], lines, filed, first, temps] = await Promise.all([get(), liveLines(sb, club, [day]), ok(sb.from('risk_records').select(COLS).eq('club', club).eq('day', day).limit(500)).then(flat),
      ok(sb.from('risk_records').select('day').eq('club', club).order('day').limit(1)).then(r => r[0]?.day || today),
      sb.rpc('risk_templates').then(({ data }) => data || [], () => [])]);   // other franchisees': none for the business they come from
    // An activity only the bookings have joins the list
    const have = new Set(names.map(n => n.toLowerCase()));
    if (lines.some(l => l.activity && !have.has(l.activity.trim().toLowerCase())) && (await sb.rpc('activities_add_booked')).data) [forms, names] = await get();
  } catch (e) { if (box.isConnected) box.innerHTML = `<div class="card msg bad">Couldn’t load the risk assessments: ${esc(e.message)}</div>`; return; }
  if (!box.isConnected) return;
  const known = uniqueActivities(names), rows = dayRisks(lines, forms, club), daily = everyDayForms(forms, club), templates = templatesFor(temps, forms), c = { ...ctx, forms, known, again, templates };
  const missing = rows.filter(r => !r.forms.length || r.other).length, tasks = dayTasks(rows, daily), todo = tasks.filter(t => !t.daily && !doneFor(filed, t, tasks)).length;
  // One form of the day's list: today it opens to fill in and sign; once filed, what was filed
  const task = t => { const i = tasks.indexOf(t), r = doneFor(filed, t, tasks), f = t.form;
    return `<div class="risk-form">${f ? `<button type="button" class="link" data-task="${i}">📄 ${esc(f.title)}</button> ${review(f, today)}${t.other ? ` <span class="pill warn">Written for ${esc(clubsOf(f))}</span>` : ''}` : `<span class="pill bad">No form</span> ${templates.some(x => covers(x, t.key)) ? `<button type="button" class="small primary" data-temp="${esc(t.key)}">📚 Use the template</button> ` : ''}<button type="button" class="small" data-new="${esc(t.name)}">✏ Write the form</button> <button type="button" class="small" data-add="${esc(t.name)}">📎 Add a file</button>`}
      <div class="small">${r ? `<span class="pill ${r.problems ? 'warn' : 'ok'}">✔ Filed ${filedLate(r) ? `late, ${esc(long(r.done_at.slice(0, 10)))}` : esc(at(r.done_at))}</span> ${esc(r.signers.join(', '))} <button type="button" class="link" data-rec="${r.id}">View</button> <button type="button" class="small" data-sign="${r.id}">✍ Add signature</button>`
        : day <= today ? `${t.daily ? '' : day === today ? (f ? '<span class="pill warn">To sign</span>' : '') : day >= first ? '<span class="pill bad">Not filed</span>' : ''}` : ''}</div></div>`; };
  const formRow = (f, other) => `<div class="risk-form"><button type="button" class="link" data-open="${f.id}">📄 ${esc(f.title)}</button> ${review(f, today)}${other ? ` <span class="pill warn">Written for ${esc(clubsOf(f))}</span>` : ''}</div>`;
  box.innerHTML = `
    ${templates.length && !forms.length ? `<div class="card"><b>Start with the Fun Fest templates</b><p class="small" style="margin:.3rem 0 .6rem">${templates.length} ready-made risk assessments you can add to your clubs, then change to suit your site.</p><button type="button" class="primary" data-temp="">📚 See the templates</button></div>` : ''}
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
        ${templates.length ? `<button type="button" data-temp="">📚 Templates (${templates.length})</button> ` : ''}<button type="button" class="primary" data-new="">✏ Write a form</button> <label class="btn" for="rkFiles">📎 Add files</label><input type="file" id="rkFiles" multiple accept="${ACCEPT}" class="sr-file" aria-label="Choose risk assessment files"></div>
      <p class="small muted">Forms written here all have the same layout, and take the name of the club they’re opened at: here <b>${esc(headingOf(club))}</b>. For files, name each one after its activity and club, e.g. <i>Archery - ${esc(ctx.clubLabel(club) || "Club name")}.pdf</i> or <i>Autumn Gardens + Winter Gardens.pdf</i>, and it’s matched by itself. PDFs open on any phone; Word files are downloaded.</p>
      <div class="table-wrap"><table><thead><tr><th>Form</th><th>Activities</th><th>Club</th><th>Review</th><th></th></tr></thead><tbody id="rkList"></tbody></table></div></details>
    <details class="card" id="rkActs"><summary><b>Activities</b> <span class="muted">${known.length}</span>${n(known.filter(a => !formsFor(a.name, forms, club).forms.length).length, 'without a form')}</summary>
      <p class="small muted">Every activity on head office’s list, once each (age groups and times are together).</p>
      <div class="table-wrap"><table><tr><th>Activity</th><th>Forms at ${esc(ctx.clubLabel(club) || 'this club')}</th></tr>
      ${known.map(a => { const r = formsFor(a.name, forms, club); return `<tr><td><b>${esc(a.name)}</b>${a.names.length > 1 ? `<div class="small muted">${esc(a.names.filter(x => x !== a.name).join(' · '))}</div>` : ''}</td><td>${r.forms.map(f => formRow(f, r.other)).join('') || '<span class="muted">None</span>'}</td></tr>`; }).join('')}</table></div></details>`;
  const $ = s => box.querySelector(s);
  const list = () => {
    const words = find.toLowerCase().split(/\s+/).filter(Boolean);
    const show = forms.filter(f => { const t = [f.title, ...f.activities, clubsOf(f)].join(' ').toLowerCase(); return words.every(w => t.includes(w)); });
    $('#rkList').innerHTML = show.map(f => `<tr><td><button type="button" class="link" data-open="${f.id}">📄 ${esc(f.title)}</button>${f.standard ? '' : ' <span class="pill info">File</span>'}</td><td>${f.every_day ? '<span class="pill info">Every day</span> ' : ''}${esc(f.activities.join(', ')) || (f.every_day ? '' : '<span class="muted">None</span>')}</td>
      <td>${esc(clubsOf(f))}</td><td>${review(f, today)}</td><td><button type="button" class="small" data-edit="${f.id}">✏ Edit</button></td></tr>`).join('') || `<tr><td colspan="5" class="muted">${forms.length ? 'Nothing found.' : 'No forms yet.'}</td></tr>`;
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
    const b = e.target.closest('[data-open],[data-edit],[data-add],[data-new],[data-task],[data-rec],[data-sign],[data-temp]'); if (!b) return;
    if (b.dataset.temp !== undefined) return addTemplates(c, b.dataset.temp);
    const rec = [...filed, ...recs].find(r => r.id === (b.dataset.rec || b.dataset.sign)), fc = { sb, dlg: ctx.dlg, club, clubLabel: ctx.clubLabel(club), place: placeOf(club), me: ctx.me, day, past: day < today, edit: editor(c) };
    if (b.dataset.sign) return riskSign(fc, rec, ctx.staff, again);
    if (b.dataset.rec) return viewRecord(ctx, rec, again);
    if (b.dataset.task) { const t = tasks[+b.dataset.task]; const r = doneFor(filed, t, tasks); return r ? viewRecord(ctx, r, again) : day <= today ? riskForm(fc, t, again) : showForm(c, t.form, t.daily ? '' : t.name); }
    if (b.dataset.new !== undefined) return writeForm(c, { title: b.dataset.new, activities: b.dataset.new ? readActivities(b.dataset.new, known).names : [], clubs: null, every_day: false }, { written: new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }), rows: [{}], sections: [] });
    const f = forms.find(x => x.id === (b.dataset.open || b.dataset.edit));
    if (b.dataset.add) pick(x => addForms(c, x, b.dataset.add)); else if (b.dataset.open) showForm(c, f); else if (f.standard) formContent(sb, f).then(x => writeForm(c, f, x), e => toast(e.message, 6000)); else editForm(c, f);
  };
}
const n = (k, what) => (k ? ` <span class="pill warn">${k} ${what}</span>` : '');

const clubInfo = ctx => { const c = CLUBS[ctx.club] || {}; return { club: headingOf(ctx.club), place: placeOf(ctx.club), ofsted: c.ofsted, company: c.company, printed: new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/London' }) }; };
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
    const [JsPDF, sig] = await Promise.all([loadJsPDF(), signatures(sb, records.map(r => r.id))]), one = records.length === 1 && records[0];
    const { data: f } = one?.form_id ? await sb.from('risk_forms').select(FORM_COLS).eq('id', one.form_id).maybeSingle() : {};
    // A standard form is one document, filled in; a file has the filled-in part in front of it
    const doc = f?.standard ? await standardPdf(sb, f, { ...clubInfo(ctx), activity: one.activity_key === 'site' ? '' : one.activity, day: one.day, name: one.staff_name, record: { ...one, signatures: sig.get(one.id) || [] } }) : riskPdf(JsPDF, records.map(r => ({ ...r, signatures: sig.get(r.id) })), { ...clubInfo(ctx), range });
    const name = one ? `Risk assessment ${one.activity} ${one.day}` : `Risk assessments ${ctx.clubLabel(ctx.club)} ${range}`;
    let bytes = doc.output('arraybuffer');
    if (f && !f.standard) {
      if (/\.pdf$/.test(f.path || '')) {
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
  const file = r.form_id ? sb.from('risk_forms').select(FORM_COLS).eq('id', r.form_id).maybeSingle().then(x => x) : null;
  $('[data-form]')?.addEventListener('click', async () => { const { data } = await file; if (data?.standard) openStandard(sb, data, { ...clubInfo(ctx), activity: r.activity_key === 'site' ? '' : r.activity, day: r.day, name: r.staff_name }); else if (data) openFilled(sb, data, stampInfo(r, first)); else toast('The form isn’t there any more'); });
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
    const same = forms.find(f => !f.standard && f.title.toLowerCase() === d.title.toLowerCase()); return { file, d, same }; });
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

/** The templates to add to this business's clubs. key: only the ones about that activity. */
function addTemplates(ctx, key) {
  const { sb, dlg, again } = ctx, list = key ? ctx.templates.filter(t => covers(t, key)).map((t, i) => ({ ...t, on: !i })) : ctx.templates, boxes = () => [...dlg.querySelectorAll('[name=t]')];
  dlg.innerHTML = `<form class="stack" style="min-width:min(560px,100%)"><h2 style="margin:0">Risk assessment templates</h2>
    <p class="small muted" style="margin:0">Each one ticked is copied to your own forms, for all your clubs, and takes the name of the club it’s opened at. <b>They’re a starting point:</b> read each one, change it to suit your site and set its review date before you rely on it.</p>
    ${list.length > 1 ? '<label><input type="checkbox" name="all"> <b>Tick all</b></label>' : ''}
    <div class="stack" style="gap:.45rem">${list.map(t => `<label><input type="checkbox" name="t" value="${t.id}" ${t.on ? 'checked' : ''}> ${esc(t.title)} <span class="small muted">${t.risks} risk${t.risks === 1 ? '' : 's'}${t.on || key ? '' : ' · another version of one above or below'}</span></label>`).join('')}</div>
    <div class="small bad" data-err></div><div class="toolbar"><button type="button" data-x>Cancel</button><span class="grow"></span><button class="primary"></button></div></form>`;
  const b = dlg.querySelector('.primary'), all = dlg.querySelector('[name=all]');
  const count = () => { const k = boxes().filter(x => x.checked).length; b.textContent = `Add ${k} form${k === 1 ? '' : 's'}`; b.disabled = !k; if (all) { all.checked = k === list.length; all.indeterminate = k > 0 && k < list.length; } };
  count(); dlg.querySelector('form').onchange = e => { if (e.target === all) boxes().forEach(x => { x.checked = all.checked; }); count(); };
  if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0;
  dlg.querySelector('[data-x]').onclick = () => dlg.close();
  dlg.querySelector('form').onsubmit = async e => {
    e.preventDefault(); b.disabled = true; b.textContent = 'Adding…';
    const { data, error } = await sb.rpc('risk_templates_add', { p_ids: boxes().filter(x => x.checked).map(x => x.value) });
    if (error) { dlg.querySelector('[data-err]').textContent = error.message; count(); return; }
    dlg.close(); toast(`${data} form${data === 1 ? '' : 's'} added ✓`, 4000); again();
  };
}

/** A form opened from a list: to read and change, not to fill in. */
function showForm(ctx, f, activity = '') {
  const { sb, dlg, club } = ctx; if (!f.standard) return openForm(sb, f);
  riskForm({ sb, dlg, club, clubLabel: ctx.clubLabel(club), place: placeOf(club), sign: false, edit: editor(ctx) }, { name: activity || f.title, form: f, daily: !activity }, ctx.again);
}
/** What the pop-up needs to change a form where it's read (riskForm's ctx.edit). */
const editor = ctx => ({ places: clubsLoaded.map(x => placeOf(x.slug)), brand: org.brand, save: (f, content) => newVersion(ctx, f, { title: f.title, activities: f.activities, clubs: f.clubs, every_day: f.every_day, review_on: f.review_on }, content), details: (f, content) => writeForm(ctx, f, content) });
/** Saves what a form says: a new row, and the old one is archived. Refused if somebody else has changed it meanwhile. */
async function newVersion({ sb, me }, f, v, content) {
  const a = await sb.from('risk_forms').insert({ ...v, content, path: f.path || null, file_name: f.file_name || null, uploaded_by: me?.name || me?.email || null }).select(FORM_COLS).single();
  if (a.error) throw new Error(a.error.message);
  if (!f.id) return a.data;
  const off = id => sb.from('risk_forms').update({ archived_at: new Date().toISOString() }).eq('id', id).is('archived_at', null).select('id'), old = await off(f.id);
  if (!old.error && old.data.length) return a.data;
  await off(a.data.id); throw new Error(old.error?.message || 'Somebody else has changed this form since you opened it. Close it and open it again.');
}

/** Write a standard form, or change one (f.id). Changing what it says makes a new version; the old one stays with what was filed on it. */
function writeForm(ctx, f, content) {
  const { sb, dlg, known, again } = ctx; let c = { written: content.written || '', rows: content.rows.map(r => ({ ...r })), sections: content.sections.map(s => ({ ...s })) };
  const before = JSON.stringify(cleanContent(content)), $ = s => dlg.querySelector(s), val = (el, n) => el.querySelector(`[name=${n}]`).value;
  const read = () => { c = { written: val(dlg, 'written'), rows: [...dlg.querySelectorAll('[data-r]')].map(el => Object.fromEntries(COLUMNS.map(([k]) => [k, val(el, k)]))), sections: [...dlg.querySelectorAll('[data-s]')].map(el => ({ title: val(el, 'stitle'), lines: val(el, 'slines').split('\n') })) }; };
  const level = (k, v) => `<select name="${k}">${['', ...RISK_LEVELS, ...(v && !RISK_LEVELS.includes(v) ? [v] : [])].map(l => `<option ${l === (v || '') ? 'selected' : ''} value="${esc(l)}">${esc(l) || 'Not set'}</option>`).join('')}</select>`;
  const draw = (openRow = -1) => {
    const top = { ...f, unknown: [] };
    dlg.innerHTML = `<form class="stack" novalidate><h2 style="margin:0">${f.id ? `✏ ${esc(f.title)}` : '✏ Write a risk assessment'}</h2>
      <p class="small muted" style="margin:0">The title, the assessor and the date are put on by themselves. In the wording, write <b>{club}</b> for the club’s name and <b>{site}</b> for its school: each club sees its own, here <b>${esc(placeOf(ctx.club).name)}</b> and <b>${esc(siteName(placeOf(ctx.club).venue) || 'the school')}</b>.</p>
      <div data-top>${fields(top, 0, known)}</div><label style="max-width:16rem">Form written <input name="written" value="${esc(c.written)}" maxlength="60" placeholder="July 2026"></label>
      <h3 style="margin:0">Risks</h3><p class="small muted" style="margin:0">Tap a risk to change it.</p>
      ${c.rows.map((r, i) => `<details class="risk-item" data-r="${i}" ${i === openRow || (c.rows.length === 1 && !r.item) ? 'open' : ''}><summary>✏ <b>${esc(r.item || r.hazard || 'New risk').split('\n')[0]}</b> ${r.level || r.left ? '' : '<span class="pill warn">No risk level</span>'}</summary>
        <div class="risk-fields">${COLUMNS.map(([k, l]) => `<label${k === 'controls' ? ' style="grid-column:1/-1"' : ''}>${l} ${k === 'level' || k === 'left' ? level(k, r[k]) : `<textarea name="${k}" rows="${k === 'controls' ? 4 : k === 'further' ? 1 : 2}" maxlength="${k === 'controls' ? 4000 : 2000}">${esc(r[k] || '')}</textarea>`}</label>`).join('')}</div>
        <button type="button" class="small" data-delr="${i}">✕ Remove this risk</button></details>`).join('')}
      <div><button type="button" data-addr>➕ Add a risk</button></div>
      <h3 style="margin:0">Extra parts</h3>
      ${c.sections.map((s, i) => `<div class="risk-item" data-s="${i}"><label>Heading <input name="stitle" value="${esc(s.title)}" maxlength="120"></label><label>One point per line <textarea name="slines" rows="${Math.min(10, s.lines.length + 1)}">${esc(s.lines.join('\n'))}</textarea></label><button type="button" class="small" data-dels="${i}">✕ Remove</button></div>`).join('')}
      <div><button type="button" data-adds>➕ Add a part</button> <span class="small muted">e.g. Emergency procedures</span></div>
      <div class="msgs"></div><div class="toolbar"><button type="button" data-x>Cancel</button>${f.id ? '<button type="button" data-off>Take off the list</button>' : ''}${f.path ? '<button type="button" data-file>📎 Original file</button>' : ''}<span class="grow"></span><button class="primary">Save</button></div></form>`;
    wireFields(dlg);
    $('[data-x]').onclick = () => dlg.close();
    $('[data-file]')?.addEventListener('click', () => openForm(sb, f));
    const keep = () => { read(); Object.assign(f2, readFields($('.risk-fields'), known)); };
    const redo = (fn, i) => { keep(); fn(); f = { ...f, ...f2 }; const y = dlg.scrollTop; draw(i); dlg.scrollTop = y; };
    $('[data-addr]').onclick = () => redo(() => c.rows.push({}), c.rows.length);
    $('[data-adds]').onclick = () => redo(() => c.sections.push({ title: '', lines: [] }));
    dlg.querySelectorAll('[data-delr]').forEach(b => { b.onclick = () => redo(() => c.rows.splice(+b.dataset.delr, 1)); });
    dlg.querySelectorAll('[data-dels]').forEach(b => { b.onclick = () => redo(() => c.sections.splice(+b.dataset.dels, 1)); });
    let sure = false; $('[data-off]')?.addEventListener('click', async ev => { if (!sure) { sure = true; ev.target.textContent = 'Tap again to take it off'; ev.target.classList.add('danger'); return; }
      const { error } = await sb.from('risk_forms').update({ archived_at: new Date().toISOString() }).eq('id', f.id); if (error) return say(error.message); dlg.close(); toast('Taken off the list'); again(); });
    $('form').onsubmit = save;
  };
  const f2 = {}, say = m => { $('.msgs').innerHTML = `<div class="msg bad">${esc(m)}</div>`; };
  async function save(ev) {
    ev.preventDefault(); read(); const v = readFields($('.risk-fields'), known), tidy = cleanContent(toPlaces(cleanContent(c), clubsLoaded.map(x => placeOf(x.slug)), org.brand)), bad = formProblem(v) || contentProblem(tidy); if (bad) return say(bad);
    const b = $('.primary'), changed = JSON.stringify(tidy) !== before; b.disabled = true;
    try {
      if (!f.id || changed) await newVersion(ctx, f, row(v), tidy);
      else { const q = await sb.from('risk_forms').update(row(v)).eq('id', f.id); if (q.error) throw new Error(q.error.message); }
      dlg.close(); toast('Saved ✓'); again();
    } catch (e) { b.disabled = false; say(e.message); }
  }
  dlg.classList.add('wide'); dlg.addEventListener('close', () => dlg.classList.remove('wide'), { once: true });
  draw(); dlg.showModal(); dlg.scrollTop = 0;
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
