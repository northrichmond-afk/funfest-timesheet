// Made by scripts/build-extension.mjs from shared/dobsync.js (HO_READER): don't edit here.
// Reads head office's registers in the tab the extension opened (?ffsync=1), and does nothing anywhere else on the site.
(() => {
  if (!/[?&]ffsync=1/.test(location.search)) return;
  const pending = new Map(); let n = 0, days = null;
  const tell = m => window.postMessage({ ffx: 'to-ext', m }, location.origin);
  window.addEventListener('message', e => {
    if (e.source !== window || e.data?.ffx !== 'to-page') return;
    const m = e.data.m;
    if (m?.type === 'slept') { const f = pending.get(m.id); pending.delete(m.id); f?.(); } else if (m?.type === 'ff-days') days = m.days || [];
  });
  // Chrome slows timers and stops drawing in a window nobody can see (screen off or locked), which is when this runs:
  // pauses are timed by the extension instead, and the page is told to draw anyway
  const S = ms => new Promise(r => { const id = ++n; pending.set(id, r); tell({ type: 'sleep', id, ms }); setTimeout(() => { if (pending.delete(id)) r(); }, ms + 15000); });   // (carries on if the answer is lost)
  const raf = window.requestAnimationFrame.bind(window), frames = new Map();
  const frame = id => { const f = frames.get(id); frames.delete(id); f?.(performance.now()); };
  window.requestAnimationFrame = f => { const id = ++n; frames.set(id, f); if (document.hidden) S(16).then(() => frame(id)); else raf(() => frame(id)); return id; };
  window.cancelAnimationFrame = id => frames.delete(id);
  document.addEventListener('visibilitychange', () => { if (document.hidden) for (const id of [...frames.keys()]) S(16).then(() => frame(id)); });
  const bad = () => false;
  const X=e=>(e?.textContent||'').trim().replace(/\s+/g,' '),L=(e,t)=>e.children.length===0&&X(e)===t,Q=(q,r=document)=>[...r.querySelectorAll(q)];const until=async(f,ms)=>{for(const t=Date.now();Date.now()-t<ms;){if(f())return true;if(bad())return false;await S(100)}return !!f()};const eyes=()=>Q('ion-icon[name="eye-outline"]').filter(e=>!e.closest('ion-modal'));const loc=()=>X(document.querySelector('ion-select')?.shadowRoot?.querySelector('.select-text,[part=text]'));const title=()=>Q('ion-title,.title,ion-toolbar').map(X).find(t=>/Registers/.test(t))||'';const day=()=>{const m=title().match(/(\d+)[a-z]*\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/);return m?m[3]+'-'+String('JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(m[2])/3+1).padStart(2,'0')+'-'+m[1].padStart(2,'0'):''};const shut=async m=>{if(m){m.animated=false;await Promise.race([m.dismiss?.(),S(4000)]);await until(()=>!m.isConnected,3000)}},shutAll=async()=>{for(const m of Q('ion-modal').reverse())await shut(m)};const info=async(card,name)=>{const b=Q('ion-label',card).find(e=>X(e)==='Contact Info')?.closest('ion-button');if(!b)return null;const was=new Set(Q('ion-modal'));b.click();let m;const ok=await until(()=>{m=Q('ion-modal').find(x=>!was.has(x));return m&&X(m.querySelector('ion-title')).toLowerCase().endsWith(name.toLowerCase())&&Q('ion-label',m).some(e=>X(e)==='Parent / Guardian')},8000);if(!ok){await shut(m);return null}await S(150);const V=i=>X({textContent:[...i.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join(' ')});const P={kind:'parent'},list=[P];let cur=P,word='';for(const i of Q('ion-item,ion-item-divider',m)){const t=X(i.querySelector('ion-label'));if(i.matches('ion-item-divider')){if(/^Emergency Contact/.test(t))list.push(cur={kind:'emergency'});else if(t)cur=null;continue}if(!cur)continue;const f={'Parent / Guardian':'name','Name':'name','Phone':'phone','Relationship to the child':'relationship','Relationship':'relationship','Legal responsibility for the child':'legal'}[t];if(f)cur[f]=V(i);else if(t==='Security Word')word=V(i)}await shut(m);return{contacts:list,word}};const cards=()=>{const o=[];for(const l of Q('ion-modal ion-col').filter(e=>L(e,'Child Name'))){let b=l.parentElement;while(b&&!b.matches('ion-modal')&&Q('ion-col',b).filter(e=>L(e,'D.O.B.')).length!==1)b=b.parentElement;if(!b||b.matches('ion-modal'))continue;const V=t=>X(Q('ion-col',b).find(e=>L(e,t))?.nextElementSibling);const R=t=>(Q('ion-col',b).find(e=>L(e,t))?.nextElementSibling?.textContent||'').trim();const n=X(l.nextElementSibling);if(n)o.push({b,name:n,dob:V('D.O.B.'),medical:R('Medical Notes'),send:R('SEND Notes'),word:V('Security Word')})}return o};const known=new Map(),read=async(i,n)=>{const all=new Map(),E=eyes().length;for(let k=0;k<E;k++){if(bad())return null;document.title='Fun Fest Hub: day '+i+' of '+n+', register '+(k+1)+' of '+E;const eye=eyes()[k];(eye.closest('ion-item')||eye).click();await until(()=>cards().length,5000);await S(300);for(const c of cards()){const id=c.name.toLowerCase(),kid=all.get(id)||{name:c.name,dob:c.dob,medical:c.medical,send:c.send};all.set(id,kid);const kk=id+'|'+c.dob;if(!kid.contacts&&!bad()){const x=known.get(kk)||await info(c.b,c.name);if(x){known.set(kk,x);kid.contacts=x.contacts;kid.word=x.word||c.word}}}await shutAll()}return[...all.values()]};const go=async d=>{const i=document.querySelector('input[type=date]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,d);for(const t of['input','change','blur'])i.dispatchEvent(new Event(t,{bubbles:true}));await S(300);document.querySelector('ion-icon[name=refresh-outline]')?.closest('ion-button,button')?.click();if(!await until(()=>day()===d,10000))return false;await S(1500);await until(()=>eyes().length,6000);return true};
  const options = () => Q('ion-select-option', document.querySelector('ion-select') || document.createElement('i'));
  const pick = async name => {
    const s = document.querySelector('ion-select'), o = options().find(x => X(x) === name); if (!o) return false;
    s.value = o.value; s.dispatchEvent(new CustomEvent('ionChange', { detail: { value: o.value }, bubbles: true }));
    const ok = await until(() => loc() === name && document.querySelector('input[type=date]'), 15000); await S(2500); return ok;
  };
  (async () => {
    if (!await until(() => options().length, 90000)) throw Error('Head office’s Registers page didn’t load.');
    await S(500);
    const places = options().map(X).filter(Boolean);
    for (const place of places) {
      if (!await pick(place)) throw Error('Couldn’t choose ' + place + ' on head office’s page.');
      days = null; tell({ type: 'ff-start', location: place, day: day() });
      if (!await until(() => days, 60000)) throw Error('Fun Fest Hub didn’t answer.');
      const list = days;
      for (let i = 0; i < list.length; i++) {
        if (!await go(list[i])) continue;
        if (loc() !== place) throw Error('The location was changed.');
        const children = await read(i + 1, list.length);
        tell({ type: 'ff-day', location: place, day: list[i], children, i: i + 1, n: list.length });
      }
      tell({ type: 'ff-end' });
    }
    tell({ type: 'ff-finished' });
  })().catch(e => tell({ type: 'ff-failed', message: e.message }));
})();
