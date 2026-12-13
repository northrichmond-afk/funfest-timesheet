// Setup › Email templates › Automatic welcome email: per club, switch it on or off and make the Google Apps Script
// (shared/welcomescript.js) that sends "Fun Fest Important Information" with the family's QR code to each new family.
// Database side: supabase/056_welcome_email.sql (welcome_keys, welcome_new_key, welcome_pending, welcome_done).
import { sb } from '../shared/supabase.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../shared/config.js';
import { esc, toast } from '../shared/ui.js';
import { TEMPLATES } from '../shared/templates.js';
import { welcomeScript, howToSteps } from '../shared/welcomescript.js';
import { emailLogoUrl } from './gmail.js';

const when = ts => new Date(ts).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export async function welcomeCard(box) {
  const again = () => welcomeCard(box);
  const [{ data: clubs, error }, { data: keys, error: e2 }] = await Promise.all([
    sb.from('clubs').select('slug,label,name,active,details').eq('active', true).order('sort').order('name'),
    sb.from('welcome_keys').select('club,created_at,last_run,last_result'),
  ]);
  if (error) { box.innerHTML = `<div class="msg bad">${esc(error.message)}</div>`; return; }
  if (e2) { box.innerHTML = `<div class="msg warn small">Run supabase/056_welcome_email.sql in Supabase first.</div>`; return; }
  const keyFor = slug => (keys || []).find(k => k.club === slug);
  box.innerHTML = `
    <p class="small muted">Each new family with a booking from today onwards is sent the <b>Fun Fest Important Information</b> email (the template above) with their QR check-in code, once. A family who has booked before keeps the same code. Orders made before you switch a club on are left out. The email is sent from the club’s Google account by a small script you paste in once.</p>
    <div class="table-wrap"><table>
      <tr><th>Club</th><th>Automatic welcome email</th><th>Script</th><th>Last run</th></tr>
      ${(clubs || []).map(c => { const k = keyFor(c.slug), on = !!c.details?.welcomeAuto; return `<tr>
        <td><b>${esc(c.label || c.name)}</b></td>
        <td><label class="check"><input type="checkbox" data-on="${esc(c.slug)}" ${on ? 'checked' : ''}> <span>${on ? `On since ${esc(when(c.details.welcomeSince))}` : 'Off'}</span></label>
          ${!c.details?.whatsapp || !c.details?.hoursPhone ? `<div class="small muted">Tip: add the WhatsApp link and club-hours phone on Business and clubs › Edit ${esc(c.label || c.name)} › Parent information.</div>` : ''}</td>
        <td>${k ? `<span class="small">Made ${esc(when(k.created_at))}</span><br>` : ''}<button type="button" class="small" data-script="${esc(c.slug)}">${k ? 'Make a new script' : 'Make the script'}</button> <button type="button" class="small" data-how="${esc(c.slug)}">❓ How to add it</button></td>
        <td class="small">${k?.last_run ? `${esc(when(k.last_run))}: ${esc(k.last_result || '')}` : '<span class="muted">not yet</span>'}</td></tr>
        <tr hidden id="ws-${esc(c.slug)}"><td colspan="4"></td></tr>`; }).join('')}
    </table></div>`;
  box.querySelectorAll('[data-on]').forEach(cb => cb.onchange = async () => {
    const c = clubs.find(x => x.slug === cb.dataset.on);
    if (cb.checked && !window.confirm(`Switch on the automatic welcome email for ${c.label || c.name}? Families who book from now on will be emailed (once each), as soon as the script is set up.`)) { cb.checked = false; return; } // eslint-disable-line no-alert
    const details = { ...(c.details || {}), welcomeAuto: cb.checked, ...(cb.checked ? { welcomeSince: new Date().toISOString() } : {}) };
    const { error: e } = await sb.from('clubs').update({ details }).eq('slug', c.slug);
    toast(e ? e.message : cb.checked ? `On for ${c.label || c.name}` : `Off for ${c.label || c.name}`); again();
  });
  const account = c => esc(c.details?.sendFrom || c.details?.email || `${c.label || c.name}’s Google account`);
  box.querySelectorAll('[data-how]').forEach(b => b.onclick = () => {
    const c = clubs.find(x => x.slug === b.dataset.how), row = box.querySelector(`#ws-${CSS.escape(c.slug)}`);
    const open = !row.hidden && row.dataset.show === 'how';
    row.hidden = open; row.dataset.show = 'how';
    if (!open) row.firstElementChild.innerHTML = `<div class="stack"><b>Adding the script to ${esc(c.label || c.name)}’s Google account</b>
      <ol class="small" style="margin:0;padding-left:1.4rem"><li value="1">Switch the club on (the tick box).</li><li value="2"><b>Make the script</b>, then <b>Copy the script</b> (it is shown only once).</li>${howToSteps(esc(c.name || c.label), account(c))}</ol>
      <p class="small muted" style="margin:0">If Google shows an error at the permission step, your Google Workspace admin may have blocked Apps Script or outside connections for the account.</p></div>`;
  });
  box.querySelectorAll('[data-script]').forEach(b => b.onclick = async () => {
    const c = clubs.find(x => x.slug === b.dataset.script);
    if (keyFor(c.slug) && !window.confirm(`Make a new script for ${c.label || c.name}? The one already in its Google account stops working until you replace it.`)) return; // eslint-disable-line no-alert
    const [{ data: key, error: e }, qrLib] = await Promise.all([
      sb.rpc('welcome_new_key', { p_club: c.slug }),
      fetch(new URL('../shared/vendor/qrcode.js', import.meta.url)).then(r => r.text()),
    ]);
    if (e) return toast(e.message);
    const def = { subject: TEMPLATES.parent_info.subject, body: TEMPLATES.parent_info.body, signature: TEMPLATES.signature.body, logo: emailLogoUrl() };
    const code = welcomeScript({ url: SUPABASE_URL, anon: SUPABASE_ANON_KEY, key, club: c.slug, clubName: c.name || c.label, def, qrLib });
    const row = box.querySelector(`#ws-${CSS.escape(c.slug)}`); row.hidden = false; row.dataset.show = 'script';
    row.firstElementChild.innerHTML = `<div class="stack">
      <ol class="small" style="margin:0;padding-left:1.4rem">${howToSteps(esc(c.name || c.label), account(c))}</ol>
      <p class="small warn" style="margin:0">The script holds the club’s key: keep it only in that Google account. This is the only time it is shown.</p>
      <textarea readonly rows="8" style="font-family:monospace;font-size:.75rem">${esc(code)}</textarea>
      <div class="row"><button type="button" class="primary" data-copy>Copy the script</button></div></div>`;
    row.querySelector('[data-copy]').onclick = async () => { await navigator.clipboard.writeText(code); toast('Copied'); };
  });
}
