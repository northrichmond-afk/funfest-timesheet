// QR check-in for Dashboard › Attending children (migration 046, table child_codes).
//  • Each child gets one random code per club, kept for every booking. The QR holds only "FFH:<code>", never a name.
//  • 🔳 Code (on a child's row) shows the QR on screen, prints it or emails it to the parent.
//  • ✉ Email check-in codes sends codes to parents of the children booked on the day shown who haven't had one.
//  • 📷 Scan reads a code with the phone camera and hands the child back to the register, which then opens exactly
//    the same Arrived / Departed step as tapping the child (the tap flow itself is unchanged).
// QR libraries are kept in shared/vendor (qrcode-generator, MIT; jsQR, Apache-2.0) and loaded only when needed.
import { sb } from '../shared/supabase.js';
import { esc, toast } from '../shared/ui.js';
import { gmailToken, sendGmail, isEmail } from './gmail.js';
import { signatureText } from '../shared/templates.js';
import { defaultSender, brand } from '../shared/org.js';
import { CLUBS } from './invoice.js';
import { newCode, qrPayload, parseScan } from '../shared/checkin.js';

const loaded = {};
function loadScript(src) {
  return loaded[src] ||= new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = new URL(src, import.meta.url).href; s.onload = ok; s.onerror = () => fail(new Error(`Couldn’t load ${src}`));
    document.head.appendChild(s);
  });
}

/** The child's code at this club, made the first time it's needed. */
export async function codeFor(club, k) {
  const { data, error } = await sb.from('child_codes').select('*').eq('club', club).eq('child_key', k.key).maybeSingle();
  if (error) throw new Error(/child_codes|schema cache/i.test(error.message) ? 'Run supabase/046_child_codes.sql in Supabase first.' : error.message);
  if (data) return data;
  const row = { club, child_key: k.key, child_name: k.name, code: newCode(), parent_email: k.parent?.email || null };
  const { data: made, error: e2 } = await sb.from('child_codes').insert(row).select().single();
  if (e2) throw new Error(e2.message);
  return made;
}

/** A canvas with the QR drawn on it (white border included). */
async function qrCanvas(text, px = 8) {
  await loadScript('../shared/vendor/qrcode.js');
  const qr = window.qrcode(0, 'M'); qr.addData(text); qr.make();
  const n = qr.getModuleCount(), quiet = 4, size = (n + quiet * 2) * px;
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, size, size); g.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) if (qr.isDark(r, col)) g.fillRect((col + quiet) * px, (r + quiet) * px, px, px);
  return c;
}
const pngBytes = c => new Promise(ok => c.toBlob(b => b.arrayBuffer().then(a => ok(new Uint8Array(a))), 'image/png'));

const senderFor = club => (CLUBS[club]?.sendFrom || '').trim() || defaultSender();

/** Email one child's code to their parent (QR attached as a picture). */
async function emailCode(club, k, rec, token) {
  const to = (rec.parent_email || k.parent?.email || '').trim();
  if (!isEmail(to)) throw new Error(`No parent email for ${k.name}`);
  const clubName = CLUBS[club]?.name || brand();
  const first = (k.parent?.name || '').split(' ')[0];
  const text = `${first ? `Dear ${first},` : 'Hello,'}\n\nAttached is ${k.name}’s check-in code for ${clubName}. Please show it on your phone (or printed) when you drop off and collect ${k.name.split(' ')[0]}: we scan it to sign them in and out.\n\nThe code is just for ${k.name.split(' ')[0]} and stays the same for every booking, so please keep this email. We still check who is collecting at pick-up as usual.\n\n${signatureText(club)}`;
  const png = await pngBytes(await qrCanvas(qrPayload(rec.code), 10));
  await sendGmail({ token, from: senderFor(club), fromName: clubName, to, subject: `${k.name}: check-in code for ${clubName}`, text,
    attachments: [{ filename: `check-in-${k.name.replace(/[^\w]+/g, '-')}.png`, mimeType: 'image/png', bytes: png }] });
  await sb.from('child_codes').update({ sent_at: new Date().toISOString(), parent_email: to }).eq('id', rec.id);
}

/** 🔳 Code: show, print or email one child's QR. */
export async function codeDialog(ctx, club, k) {
  let rec;
  try { rec = await codeFor(club, k); } catch (e) { return toast(e.message, 7000); }
  const canvas = await qrCanvas(qrPayload(rec.code), 8);
  const email = rec.parent_email || k.parent?.email || '';
  ctx.dlg.innerHTML = `<form method="dialog" class="stack" style="text-align:center">
    <h2>${esc(k.name)}: check-in code</h2>
    <div id="qrBox"></div>
    <p class="small muted">Scan this at drop-off and pick-up. It stays the same for every booking.${rec.sent_at ? ` Emailed ${esc(new Date(rec.sent_at).toLocaleDateString('en-GB'))}.` : ''}</p>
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
    w.document.write(`<title>${esc(k.name)}</title><div style="font-family:sans-serif;text-align:center;margin-top:2cm"><h2>${esc(k.name)}</h2><img src="${canvas.toDataURL()}" style="width:6cm"><p>${esc(CLUBS[club]?.name || '')} check-in code</p></div>`);
    w.document.close(); w.onload = () => w.print(); setTimeout(() => w.print(), 400);
  };
  ctx.dlg.querySelector('#qrMail').onclick = async ev => {
    const b = ev.target; b.disabled = true; b.textContent = 'Sending…';
    try { const { token } = await gmailToken(senderFor(club)); await emailCode(club, k, rec, token); toast(`Code emailed to ${email}`); ctx.dlg.close(); }
    catch (e) { toast(e.message, 7000); b.disabled = false; b.textContent = '✉ Email to parent'; }
  };
}

/** ✉ Email check-in codes to parents of children booked on the day shown who haven't had one yet. */
export async function emailCodes(ctx, club, kids) {
  const { data: have, error } = await sb.from('child_codes').select('*').eq('club', club);
  if (error) return toast(/child_codes|schema cache/i.test(error.message) ? 'Run supabase/046_child_codes.sql in Supabase first.' : error.message, 7000);
  const byKey = new Map((have || []).map(r => [r.child_key, r]));
  const todo = kids.filter(k => !byKey.get(k.key)?.sent_at && isEmail(k.parent?.email));
  const noEmail = kids.filter(k => !byKey.get(k.key)?.sent_at && !isEmail(k.parent?.email)).length;
  if (!todo.length) return toast(noEmail ? `Everyone with a parent email has a code already (${noEmail} with no email on the booking)` : 'Every child booked on this day already has a code');
  if (!window.confirm(`Email check-in codes to the parents of ${todo.length} child${todo.length === 1 ? '' : 'ren'} who haven’t had one yet? (From ${senderFor(club)})`)) return; // eslint-disable-line no-alert
  let token;
  try { ({ token } = await gmailToken(senderFor(club))); } catch (e) { return toast(e.message, 7000); }
  let sent = 0; const failed = [];
  for (const k of todo) {
    try { await emailCode(club, k, byKey.get(k.key) || await codeFor(club, k), token); sent++; toast(`Sending codes… ${sent} of ${todo.length}`); }
    catch (e) { failed.push(`${k.name} (${e.message})`); }
  }
  toast(`${sent} code${sent === 1 ? '' : 's'} emailed${failed.length ? `; not sent: ${failed.join(', ')}` : ''}`, failed.length ? 10000 : 4000);
}

/** 📷 Scan: read QR codes with the camera; onChild(k) gets each booked child found. Keeps scanning until closed. */
export async function scanDialog(ctx, club, kids, onChild) {
  const { data: codes, error } = await sb.from('child_codes').select('code,child_key,child_name').eq('club', club);
  if (error) return toast(/child_codes|schema cache/i.test(error.message) ? 'Run supabase/046_child_codes.sql in Supabase first.' : error.message, 7000);
  const byCode = new Map((codes || []).map(r => [r.code, r]));
  if (!navigator.mediaDevices?.getUserMedia) return toast('This browser can’t use the camera. Open the site in Chrome or Safari.', 7000);
  ctx.dlg.innerHTML = `<form method="dialog" class="stack" style="text-align:center">
    <h2>📷 Scan check-in code</h2>
    <video id="scVid" playsinline muted style="width:100%;max-width:420px;border-radius:12px;background:#000"></video>
    <p id="scMsg" class="small">Point the camera at the child’s code.</p>
    <div class="row" style="justify-content:center"><button value="cancel">Close</button></div></form>`;
  ctx.dlg.showModal();
  const video = ctx.dlg.querySelector('#scVid'), msg = ctx.dlg.querySelector('#scMsg');
  let stream, stopped = false, pause = 0;
  const stop = () => { stopped = true; stream?.getTracks().forEach(t => t.stop()); };
  ctx.dlg.addEventListener('close', stop, { once: true });
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    video.srcObject = stream; await video.play();
  } catch (e) {
    msg.innerHTML = `<span class="msg bad">Camera not available: ${esc(e.message)}. Allow the camera for this site and try again.</span>`;
    return;
  }
  // Android Chrome has a built-in reader; otherwise (iPhone) use jsQR on camera frames
  let detect;
  if ('BarcodeDetector' in window && (await window.BarcodeDetector.getSupportedFormats?.().catch(() => []))?.includes('qr_code')) {
    const bd = new window.BarcodeDetector({ formats: ['qr_code'] });
    detect = async () => (await bd.detect(video))[0]?.rawValue;
  } else {
    await loadScript('../shared/vendor/jsQR.js');
    const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
    detect = async () => {
      const w = video.videoWidth, h = video.videoHeight; if (!w) return null;
      const s = Math.min(1, 640 / Math.max(w, h)); c.width = Math.round(w * s); c.height = Math.round(h * s);
      g.drawImage(video, 0, 0, c.width, c.height);
      return window.jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'dontInvert' })?.data;
    };
  }
  const say = (html, cls = '') => { msg.className = `small ${cls}`; msg.innerHTML = html; };
  const tick = async () => {
    if (stopped) return;
    if (Date.now() > pause) {
      const text = await detect().catch(() => null);
      if (text) {
        const code = parseScan(text), rec = code && byCode.get(code), k = rec && kids.find(x => x.key === rec.child_key);
        if (!code) { say('That isn’t a Fun Fest check-in code.', 'msg warn'); pause = Date.now() + 1500; }
        else if (!rec) { say('Code not recognised for this club.', 'msg warn'); pause = Date.now() + 1500; }
        else if (!k) { say(`${esc(rec.child_name)} isn’t booked on this day.`, 'msg warn'); pause = Date.now() + 2500; }
        else { stop(); ctx.dlg.close(); onChild(k); return; }
      }
    }
    setTimeout(tick, 200);
  };
  tick();
}
