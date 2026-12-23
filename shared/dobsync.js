// Children's details from head office's registers (manage.fun-fest.co.uk › Registers). Head office's system has no way
// in for the app, so a bookmark does it: signed in there, with a location and day picked, the bookmark opens each
// activity's register, reads each child's name, D.O.B., Medical Notes and SEND Notes (not security words or contacts),
// opens Fun Fest Hub (#dob-import) and hands them over. The app fills in what a child's record (child_details,
// migrations 073 + 074) doesn't have yet; it never overwrites details typed in or taken from an email.
export const HO_ORIGIN = 'https://manage.fun-fest.co.uk';
export const HO_REGISTERS = `${HO_ORIGIN}/view/viewrouter/(view:today)`;
export const HO_BY = 'head office registers';

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = n => String(n).padStart(2, '0');

/** "21/01/2021" → "2021-01-21"; anything else → null (pure, tested). */
export function parseUkDate(s) {
  const m = String(s || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const [d, mo, y] = [+m[1], +m[2], +m[3]];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 1990) return null;
  return `${y}-${pad(mo)}-${pad(d)}`;
}
/** "Registers - Tue 22nd Dec 2026" → "2026-12-22" (pure, tested). */
export function registerDay(title) {
  const m = String(title || '').match(/(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/);
  if (!m || !MONTHS[m[2].toLowerCase()]) return null;
  return `${m[3]}-${pad(MONTHS[m[2].toLowerCase()])}-${pad(+m[1])}`;
}
const norm = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
/** The club (slug) whose name matches head office's location name, e.g. "North Richmond" → northrichmond (pure, tested). */
export function clubForLocation(loc, clubs) {
  const l = norm(loc).replace(/[^a-z0-9]/g, '');
  if (!l) return null;
  const hit = (clubs || []).find(([slug, label]) => {
    const a = norm(label).replace(/^fun fest\s*/, '').replace(/[^a-z0-9]/g, ''), b = norm(slug).replace(/[^a-z0-9]/g, '');
    return a === l || b === l || (a && (a.includes(l) || l.includes(a)));
  });
  return hit ? hit[0] : null;
}
/** A note from head office: empty for "N/A", "none", "-", "no" and the like (pure, tested). */
export function cleanNote(t) {
  const v = String(t || '').trim().replace(/\s+\n/g, '\n');
  return /^(n\.?\/?a\.?|not applicable|none\.?|nil|no|-+|\.|no(ne)? known|nothing|0)$/i.test(v) ? '' : v;
}
/** The records to save: each child read by the bookmark merged into what's kept already, filling only what's empty
 *  (pure, tested). existing: Map child_key → child_details row. */
export function mergeChildDetails(list, kids, club, existing = new Map(), at = new Date().toISOString()) {
  const byName = new Map((kids || []).map(k => [norm(k.child), k.child_id || norm(k.child)]));
  const out = new Map();
  for (const c of list || []) {
    const name = String(c.name || '').trim().replace(/\s+/g, ' ');
    if (!name) continue;
    const key = byName.get(norm(name)) || norm(name);
    if (out.has(key)) continue;
    const was = existing.get(key) || {}, row = { club, child_key: key, child_name: was.child_name || name };
    let changed = false;
    const dob = parseUkDate(c.dob), med = cleanNote(c.medical), send = cleanNote(c.send);
    row.date_of_birth = was.date_of_birth || dob || null; if (!was.date_of_birth && dob) { changed = true; row.updated_by = HO_BY; row.updated_at = at; }
    row.medical_notes = was.medical_notes || med || null; row.medical_source = was.medical_source || null;
    if (!was.medical_notes && med) { changed = true; row.medical_source = 'head office'; }
    row.send_notes = was.send_notes || send || null; row.send_source = was.send_source || null;
    if (!was.send_notes && send) { changed = true; row.send_source = 'head office'; }
    if (!changed) continue;
    if (!row.updated_at) { row.updated_at = was.updated_at || at; row.updated_by = was.updated_by || HO_BY; }
    row.notes_updated_at = at;
    out.set(key, row);
  }
  return [...out.values()];
}
/** The bookmark (runs on head office's Registers page). Reads name, D.O.B., Medical Notes and SEND Notes only
 *  (never security words or contact details). */
export function dobBookmarklet(target, adminOrigin) {
  const code = `(async()=>{const A=${JSON.stringify(target)},O=${JSON.stringify(adminOrigin)};`
    + `if(location.origin!=='${HO_ORIGIN}'){alert('Open the head office Registers page first');return}`
    + `const S=ms=>new Promise(r=>setTimeout(r,ms)),L=(e,t)=>e.children.length===0&&e.textContent.trim()===t;`
    + `const eyes=[...document.querySelectorAll('ion-icon[name="eye-outline"]')].filter(e=>!e.closest('ion-modal'));`
    + `if(!eyes.length){alert('No registers on this page: open Registers, pick the location and the day, then click the bookmark again');return}`
    + `let ready=false,data=null,sent=false;const w=window.open(A,'ffdob');`
    + `if(!w){alert('Your browser blocked Fun Fest Hub from opening. Allow pop-ups for this site, then click the bookmark again.');return}`
    + `const send=()=>{if(ready&&data&&!sent&&w){sent=true;w.postMessage(data,O)}};`
    + `setTimeout(()=>{if(!ready)alert('Fun Fest Hub did not answer. Make sure you are signed in to Fun Fest Hub (admin) in this browser, then click the bookmark again.')},45000);`
    + `addEventListener('message',e=>{if(e.origin!==O)return;if(e.data==='ff-ready'){ready=true;send()}if(e.data&&e.data.type==='ff-done')document.title='Fun Fest Hub: '+e.data.saved+' dates of birth saved'});`
    + `const close=async()=>{const m=document.querySelector('ion-modal');if(m){await m.dismiss?.();await S(400)}};`
    + `const read=()=>{const o=[];for(const l of [...document.querySelectorAll('ion-modal ion-col')].filter(e=>L(e,'Child Name'))){let b=l.parentElement;`
    + `while(b&&!b.matches('ion-modal')&&[...b.querySelectorAll('ion-col')].filter(e=>L(e,'D.O.B.')).length!==1)b=b.parentElement;if(!b||b.matches('ion-modal'))continue;`
    + `const V=t=>{const x=[...b.querySelectorAll('ion-col')].find(e=>L(e,t));return x?.nextElementSibling?.textContent.trim()||''};`
    + `const n=l.nextElementSibling?.textContent.trim();if(n)o.push({name:n,dob:V('D.O.B.'),medical:V('Medical Notes'),send:V('SEND Notes')})}return o};`
    + `await close();const all=new Map();let i=0;for(const eye of eyes){i++;document.title='Fun Fest Hub: reading register '+i+' of '+eyes.length;(eye.closest('ion-item')||eye).click();let g=[];`
    + `for(let t=0;t<40;t++){await S(250);g=read();if(g.length){await S(300);g=read();break}}for(const k of g)all.set(k.name.toLowerCase(),k);await close()}`
    + `const sel=document.querySelector('ion-select');const loc=(sel?.shadowRoot?.querySelector('.select-text,[part=text]')?.textContent||'').trim();`
    + `const title=[...document.querySelectorAll('ion-title,.title,ion-toolbar')].map(e=>e.textContent).find(t=>/Registers/.test(t))||document.body.innerText.slice(0,200);`
    + `data={type:'ff-dob',location:loc,title,children:[...all.values()]};document.title='Fun Fest Hub: sending '+all.size+' children';send()})()`;
  return 'javascript:' + encodeURIComponent(code);
}
