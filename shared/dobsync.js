// Dates of birth from head office's registers (manage.fun-fest.co.uk › Registers). Head office's system has no way in
// for the app, so a bookmark does it: signed in there, with a location and day picked, the bookmark opens each
// activity's register, reads only each child's name and D.O.B., opens Fun Fest Hub (#dob-import) and hands them over.
// The app keeps a date of birth (child_details, migration 073) for children who don't have one yet.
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
/** child_details rows from what the bookmark read: each child matched by name to the day's booked children (their
 *  register key), else keyed by name as the bookings do; skips children who already have a date of birth (pure, tested).
 *  kids: [{ child, child_id }] booking lines; have: Set of child_keys that already have one. */
export function dobRows(list, kids, club, have = new Set(), at = new Date().toISOString()) {
  const byName = new Map((kids || []).map(k => [norm(k.child), k.child_id || norm(k.child)]));
  const out = new Map();
  for (const c of list || []) {
    const dob = parseUkDate(c.dob), name = String(c.name || '').trim().replace(/\s+/g, ' ');
    if (!dob || !name) continue;
    const key = byName.get(norm(name)) || norm(name);
    if (have.has(key) || out.has(key)) continue;
    out.set(key, { club, child_key: key, child_name: name, date_of_birth: dob, updated_at: at, updated_by: HO_BY });
  }
  return [...out.values()];
}

/** The bookmark (runs on head office's Registers page). Reads names and D.O.B. only (not notes or contacts). */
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
    + `const d=[...b.querySelectorAll('ion-col')].find(e=>L(e,'D.O.B.'));const n=l.nextElementSibling?.textContent.trim();if(n)o.push({name:n,dob:d.nextElementSibling?.textContent.trim()||''})}return o};`
    + `await close();const all=new Map();let i=0;for(const eye of eyes){i++;document.title='Fun Fest Hub: reading register '+i+' of '+eyes.length;(eye.closest('ion-item')||eye).click();let g=[];`
    + `for(let t=0;t<40;t++){await S(250);g=read();if(g.length){await S(300);g=read();break}}for(const k of g)all.set(k.name.toLowerCase(),k);await close()}`
    + `const sel=document.querySelector('ion-select');const loc=(sel?.shadowRoot?.querySelector('.select-text,[part=text]')?.textContent||'').trim();`
    + `const title=[...document.querySelectorAll('ion-title,.title,ion-toolbar')].map(e=>e.textContent).find(t=>/Registers/.test(t))||document.body.innerText.slice(0,200);`
    + `data={type:'ff-dob',location:loc,title,children:[...all.values()]};document.title='Fun Fest Hub: sending '+all.size+' children';send()})()`;
  return 'javascript:' + encodeURIComponent(code);
}
