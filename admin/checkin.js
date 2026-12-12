// QR check-in for Dashboard › Attending children (table child_codes, migrations 046 and 048).
//  • One random code per family (the parent's booking email) per club, kept for every booking. The QR holds only
//    "FFH:<code>", never a name. A parent booking several children has one code for all of them.
//  • 🔳 Code (on a child's row) shows the family's QR on screen, prints it or emails it to the parent.
//  • ✉ Email check-in codes sends codes to the families of the children booked on the day shown who haven't had one.
//  • 📷 Scan reads a code with the camera and pops up the family's children booked that day (shared/familydialog.js);
//    signing in or out then uses the register's own signature step. Tapping a child in the register is unchanged.
// QR libraries are kept in shared/vendor (qrcode-generator, MIT; jsQR, Apache-2.0) and loaded only when needed.
import { sb } from '../shared/supabase.js';
import { esc, toast } from '../shared/ui.js';
import { gmailToken, sendGmail, isEmail } from './gmail.js';
import { signatureText } from '../shared/templates.js';
import { defaultSender, brand } from '../shared/org.js';
import { CLUBS } from './invoice.js';
import { newCode, qrPayload, parseScan, families, familyChildren } from '../shared/checkin.js';
import { openScanner, loadVendor } from '../shared/scanner.js';

const notSetUp = m => (/child_codes|family_key|schema cache/i.test(m) ? 'Run supabase/048_family_codes.sql in Supabase first.' : m);
const names = list => list.length <= 1 ? (list[0] || '') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;

/** The family's code at this club, made the first time it's needed. f = { key, email, parentName, kids } */
export async function codeFor(club, f) {
  const { data, error } = await sb.from('child_codes').select('*').eq('club', club).eq('family_key', f.key).maybeSingle();
  if (error) throw new Error(notSetUp(error.message));
  if (data) return data;
  const row = { club, family_key: f.key, code: newCode(), parent_email: f.email || null, parent_name: f.parentName || null,
    child_key: f.kids[0]?.key || null, child_name: names(f.kids.map(k => k.name)) || null };
  const { data: made, error: e2 } = await sb.from('child_codes').insert(row).select().single();
  if (e2) throw new Error(notSetUp(e2.message));
  return made;
}

/** A canvas with the QR drawn on it (white border included). */
async function qrCanvas(text, px = 8) {
  await loadVendor('qrcode.js');
  const qr = window.qrcode(0, 'M'); qr.addData(text); qr.make();
  const n = qr.getModuleCount(), quiet = 4, size = (n + quiet * 2) * px;
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, size, size); g.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) if (qr.isDark(r, col)) g.fillRect((col + quiet) * px, (r + quiet) * px, px, px);
  return c;
}
const pngBytes = c => new Promise(ok => c.toBlob(b => b.arrayBuffer().then(a => ok(new Uint8Array(a))), 'image/png'));

const senderFor = club => (CLUBS[club]?.sendFrom || '').trim() || defaultSender();

/** Email a family's code to the parent (QR attached as a picture). */
async function emailCode(club, f, rec, token) {
  const to = (f.email || rec.parent_email || '').trim();
  if (!isEmail(to)) throw new Error(`No parent email for ${names(f.kids.map(k => k.name))}`);
  const clubName = CLUBS[club]?.name || brand();
  const first = (f.parentName || '').split(' ')[0];
  const kidsFirst = names(f.kids.map(k => k.name.split(' ')[0]));
  const many = f.kids.length > 1;
  const text = `${first ? `Dear ${first},` : 'Hello,'}\n\nAttached is your family’s check-in code for ${clubName}${many ? `, for ${kidsFirst}` : ''}. Please show it on your phone (or printed) when you drop off and collect ${kidsFirst}: we scan it to sign ${many ? 'them in and out together' : `${kidsFirst} in and out`}.\n\nThe code stays the same for every booking (and for any other children you book with us), so please keep this email. We still check who is collecting at pick-up as usual.\n\n${signatureText(club)}`;
  const png = await pngBytes(await qrCanvas(qrPayload(rec.code), 10));
  await sendGmail({ token, from: senderFor(club), fromName: clubName, to, subject: `Check-in code for ${clubName}${many ? '' : `: ${f.kids[0].name}`}`, text,
    attachments: [{ filename: 'check-in-code.png', mimeType: 'image/png', bytes: png }] });
  await sb.from('child_codes').update({ sent_at: new Date().toISOString(), parent_email: to }).eq('id', rec.id);
}

/** 🔳 Code: show, print or email the QR of the family a child belongs to. kids = the children booked on the day shown. */
export async function codeDialog(ctx, club, k, kids = [k]) {
  const f = families(kids).find(x => x.kids.some(c => c.key === k.key)) || families([k])[0];
  let rec;
  try { rec = await codeFor(club, f); } catch (e) { return toast(e.message, 7000); }
  const canvas = await qrCanvas(qrPayload(rec.code), 8);
  const email = f.email || rec.parent_email || '';
  ctx.dlg.innerHTML = `<form method="dialog" class="stack" style="text-align:center">
    <h2>Check-in code${f.parentName ? `: ${esc(f.parentName)}` : ''}</h2>
    <div id="qrBox"></div>
    <p><b>${esc(names(f.kids.map(c => c.name)))}</b></p>
    <p class="small muted">One code for the family: scan it at drop-off and pick-up for all their children. It stays the same for every booking.${rec.sent_at ? ` Emailed ${esc(new Date(rec.sent_at).toLocaleDateString('en-GB'))}.` : ''}</p>
    <div class="row" style="justify-content:center">
      <button type="button" id="qrPrint">🖨 Print</button>
      <button type="button" id="qrMail" ${isEmail(email) ? '' : 'disabled title="No parent email on the booking"'}>✉ Email to parent${isEmail(email) ? ` (${esc(email)})` : ''}</button>
      <button value="cancel">Close</button>
    </div></form>`;
  canvas.style.maxWidth = '260px'; canvas.style.width = '100%';
  ctx.dlg.querySelector('#qrBox').appendChild(canvas);
  ctx.dlg.showModal();
  ctx.dlg.querySelector('#qrPrint').onclick = () => {
    const w = window.open('', '_blank');
    if (!w) return toast('Allow pop-ups to print');
    w.document.write(`<title>Check-in code</title><div style="font-family:sans-serif;text-align:center;margin-top:2cm"><h2>${esc(names(f.kids.map(c => c.name)))}</h2><img src="${canvas.toDataURL()}" style="width:6cm"><p>${esc(CLUBS[club]?.name || '')} check-in code</p></div>`);
    w.document.close(); w.onload = () => w.print(); setTimeout(() => w.print(), 400);
  };
  ctx.dlg.querySelector('#qrMail').onclick = async ev => {
    const b = ev.target; b.disabled = true; b.textContent = 'Sending…';
    try { const { token } = await gmailToken(senderFor(club)); await emailCode(club, f, rec, token); toast(`Code emailed to ${email}`); ctx.dlg.close(); }
    catch (e) { toast(e.message, 7000); b.disabled = false; b.textContent = '✉ Email to parent'; }
  };
}

/** ✉ Email check-in codes to the families of children booked on the day shown who haven't had one yet. */
export async function emailCodes(ctx, club, kids) {
  const { data: have, error } = await sb.from('child_codes').select('*').eq('club', club);
  if (error) return toast(notSetUp(error.message), 7000);
  const byKey = new Map((have || []).map(r => [r.family_key, r]));
  const fams = families(kids).filter(f => !byKey.get(f.key)?.sent_at);
  const todo = fams.filter(f => isEmail(f.email)), noEmail = fams.length - todo.length;
  if (!todo.length) return toast(noEmail ? `Every family with an email has a code already (${noEmail} with no email on the booking)` : 'Every family booked on this day already has a code');
  if (!window.confirm(`Email check-in codes to ${todo.length} famil${todo.length === 1 ? 'y' : 'ies'} who haven’t had one yet (one code per family)? From ${senderFor(club)}.`)) return; // eslint-disable-line no-alert
  let token;
  try { ({ token } = await gmailToken(senderFor(club))); } catch (e) { return toast(e.message, 7000); }
  let sent = 0; const failed = [];
  for (const f of todo) {
    try { await emailCode(club, f, byKey.get(f.key) || await codeFor(club, f), token); sent++; toast(`Sending codes… ${sent} of ${todo.length}`); }
    catch (e) { failed.push(`${names(f.kids.map(k => k.name))} (${e.message})`); }
  }
  toast(`${sent} code${sent === 1 ? '' : 's'} emailed${failed.length ? `; not sent: ${failed.join(', ')}` : ''}`, failed.length ? 10000 : 4000);
}

/** 📷 Scan: read a family's code with the camera; onFamily(children, parentName) gets their children booked that day. */
export async function scanDialog(ctx, club, kids, onFamily) {
  const { data: codes, error } = await sb.from('child_codes').select('code,family_key,parent_name,child_name').eq('club', club);
  if (error) return toast(notSetUp(error.message), 7000);
  const byCode = new Map((codes || []).map(r => [r.code, r]));
  let found = null;
  ctx.dlg.addEventListener('close', () => { if (found) onFamily(found.kids, found.parent); }, { once: true });
  await openScanner(ctx.dlg, text => {
    const code = parseScan(text), rec = code && byCode.get(code);
    if (!code) return { msg: 'That isn’t a Fun Fest check-in code.', warn: true };
    if (!rec) return { msg: 'Code not recognised for this club.', warn: true };
    const list = familyChildren(kids, rec);
    if (!list.length) return { msg: `${rec.parent_name || rec.child_name || 'This family'}: no children booked on this day.`, warn: true };
    found = { kids: list, parent: list[0].parent?.name || rec.parent_name || '' }; return { done: true };
  }).catch(e => toast(e.message, 7000));
}
