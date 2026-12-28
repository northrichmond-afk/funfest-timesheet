// Children's details from head office's registers (manage.fun-fest.co.uk › Registers). Head office's system has no way
// in for the app, so a bookmark does it: signed in there, with a location and day picked, the bookmark opens each
// activity's register, reads each child's name, D.O.B., Medical Notes, SEND Notes, Security Word and (Contact Info) the
// parent / guardian and emergency contacts, opens Fun Fest Hub (#dob-import) and hands them over, day by day: the day
// shown first, then the days the app asks for (contactDays in shared/childcontacts.js) to cover children it has no
// contacts for. It never reads home addresses or schools. The app fills in what a child's record (child_details,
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
/** Reading head office's Registers page, as source text: used by the bookmark below and by the Chrome extension
 *  (extension/ho-main.js, made from it by scripts/build-extension.mjs), so both read exactly the same things. Whoever
 *  uses it defines S(ms), a pause, and bad(), true when the run has to stop. */
export const HO_READER = `const X=e=>(e?.textContent||'').trim().replace(/\\s+/g,' '),L=(e,t)=>e.children.length===0&&X(e)===t,Q=(q,r=document)=>[...r.querySelectorAll(q)];`
    + `const until=async(f,ms)=>{for(const t=Date.now();Date.now()-t<ms;){if(f())return true;if(bad())return false;await S(100)}return !!f()};`
    + `const eyes=()=>Q('ion-icon[name="eye-outline"]').filter(e=>!e.closest('ion-modal'));`
    + `const loc=()=>X(document.querySelector('ion-select')?.shadowRoot?.querySelector('.select-text,[part=text]'));`
    + `const title=()=>Q('ion-title,.title,ion-toolbar').map(X).find(t=>/Registers/.test(t))||'';`
    + `const day=()=>{const m=title().match(/(\\d+)[a-z]*\\s+([A-Za-z]{3})[a-z]*\\s+(\\d{4})/);return m?m[3]+'-'+String('JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(m[2])/3+1).padStart(2,'0')+'-'+m[1].padStart(2,'0'):''};`
    + `const shut=async m=>{if(m){m.animated=false;await Promise.race([m.dismiss?.(),S(4000)]);await until(()=>!m.isConnected,3000)}},shutAll=async()=>{for(const m of Q('ion-modal').reverse())await shut(m)};`
    // one child's Contact Info pop-up: only the labels named here are read
    + `const info=async(card,name)=>{const b=Q('ion-label',card).find(e=>X(e)==='Contact Info')?.closest('ion-button');if(!b)return null;const was=new Set(Q('ion-modal'));b.click();let m;`
    + `const ok=await until(()=>{m=Q('ion-modal').find(x=>!was.has(x));return m&&X(m.querySelector('ion-title')).toLowerCase().endsWith(name.toLowerCase())&&Q('ion-label',m).some(e=>X(e)==='Parent / Guardian')},8000);`
    + `if(!ok){await shut(m);return null}await S(150);const V=i=>X({textContent:[...i.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join(' ')});`
    + `const P={kind:'parent'},list=[P];let cur=P,word='';for(const i of Q('ion-item,ion-item-divider',m)){const t=X(i.querySelector('ion-label'));if(i.matches('ion-item-divider')){if(/^Emergency Contact/.test(t))list.push(cur={kind:'emergency'});else if(t)cur=null;continue}`
    + `if(!cur)continue;const f={'Parent / Guardian':'name','Name':'name','Phone':'phone','Relationship to the child':'relationship','Relationship':'relationship','Legal responsibility for the child':'legal'}[t];if(f)cur[f]=V(i);else if(t==='Security Word')word=V(i)}`
    + `await shut(m);return{contacts:list,word}};`
    + `const cards=()=>{const o=[];for(const l of Q('ion-modal ion-col').filter(e=>L(e,'Child Name'))){let b=l.parentElement;`
    + `while(b&&!b.matches('ion-modal')&&Q('ion-col',b).filter(e=>L(e,'D.O.B.')).length!==1)b=b.parentElement;if(!b||b.matches('ion-modal'))continue;`
    + `const V=t=>X(Q('ion-col',b).find(e=>L(e,t))?.nextElementSibling);const R=t=>(Q('ion-col',b).find(e=>L(e,t))?.nextElementSibling?.textContent||'').trim();`
    + `const n=X(l.nextElementSibling);if(n)o.push({b,name:n,dob:V('D.O.B.'),medical:R('Medical Notes'),send:R('SEND Notes'),word:V('Security Word')})}return o};`
    + `const known=new Map(),read=async(i,n)=>{const all=new Map(),E=eyes().length;for(let k=0;k<E;k++){if(bad())return null;document.title='Fun Fest Hub: day '+i+' of '+n+', register '+(k+1)+' of '+E;`
    + `const eye=eyes()[k];(eye.closest('ion-item')||eye).click();await until(()=>cards().length,5000);await S(300);`
    + `for(const c of cards()){const id=c.name.toLowerCase(),kid=all.get(id)||{name:c.name,dob:c.dob,medical:c.medical,send:c.send};all.set(id,kid);`
    + `const kk=id+'|'+c.dob;if(!kid.contacts&&!bad()){const x=known.get(kk)||await info(c.b,c.name);if(x){known.set(kk,x);kid.contacts=x.contacts;kid.word=x.word||c.word}}}await shutAll()}return[...all.values()]};`
    + `const go=async d=>{const i=document.querySelector('input[type=date]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,d);for(const t of['input','change','blur'])i.dispatchEvent(new Event(t,{bubbles:true}));`
    + `await S(300);document.querySelector('ion-icon[name=refresh-outline]')?.closest('ion-button,button')?.click();if(!await until(()=>day()===d,10000))return false;await S(1500);await until(()=>eyes().length,6000);return true};`;
/** The bookmark (runs on head office's Registers page): see the top of this file for what it reads. Written as plain
 *  source so it can be read (a child already read on an earlier day isn't opened again); it only ever talks to the Fun Fest Hub window it opened (origin checked both ways). */
export function dobBookmarklet(target, adminOrigin) {
  const code = `(async()=>{const A=${JSON.stringify(target)},O=${JSON.stringify(adminOrigin)};`
    + `if(location.origin!=='${HO_ORIGIN}'){alert('Open the head office Registers page first');return}`
    + `if(window.ffBusy){alert('Already reading: look at the Fun Fest Hub window');return}`
    + `let w,stop='';const S=ms=>new Promise(r=>setTimeout(r,ms)),bad=()=>w.closed||stop;`
    + HO_READER
    + `if(!loc()||/^select/i.test(loc())){alert('Pick the location first (top left), then click the bookmark again');return}`
    + `w=window.open(A,'ffdob'+Date.now(),'popup,width=560,height=700');`
    + `if(!w){alert('Your browser blocked Fun Fest Hub from opening. Allow pop-ups for this site, then click the bookmark again.');return}`
    + `window.ffBusy=true;const place=loc();let ready=false,days=null;const T0=document.title;`
    + `const onMsg=e=>{if(e.origin!==O||e.source!==w)return;if(e.data==='ff-ready')ready=true;if(e.data?.type==='ff-days')days=e.data.days||[];if(e.data?.type==='ff-error')stop=e.data.message||'error'};addEventListener('message',onMsg);`
    + `const post=m=>w.postMessage(m,O); `
    + `try{if(!await until(()=>ready,45000))throw Error(w.closed?'the Fun Fest Hub window was closed':'Fun Fest Hub did not answer. Make sure you are signed in to Fun Fest Hub (admin) in this browser, then click the bookmark again');`
    + `await shutAll();const first=day();post({type:'ff-start',location:place,day:first});if(!await until(()=>days,45000))throw Error(stop||'Fun Fest Hub did not answer');`
    + `const list=[...(eyes().length?[first]:[]),...days.filter(d=>d!==first)];for(let i=0;i<list.length;i++){if(i||list[0]!==first){if(!await go(list[i]))continue}`
    + `if(loc()!==place)throw Error('the location was changed');const c=await read(i+1,list.length);if(!c)break;post({type:'ff-day',location:place,day:list[i],children:c,i:i+1,n:list.length})}`
    + `if(stop)throw Error(stop);if(w.closed)throw Error('the Fun Fest Hub window was closed. What was read is saved; click the bookmark again to carry on');post({type:'ff-end'})}`
    + `catch(e){if(!w.closed)post({type:'ff-stop',message:e.message});alert('Fun Fest Hub: '+e.message)}finally{window.ffBusy=false;removeEventListener('message',onMsg);document.title=T0}})()`;
  return 'javascript:' + encodeURIComponent(code);
}
