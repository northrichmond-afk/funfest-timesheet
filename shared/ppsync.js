// Source of the helper the PonchoPay sync bookmark runs on pay.ponchopay.com (kept here so it can be tested).
// recent(path, cutoff): every result of a PonchoPay search dated on/after `cutoff` (ISO date), fetched 100 at a
// time and stopping once results are older than the cutoff. Works whichever way PonchoPay sorts the list.
export const RECENT_SRC = `const recent=async(p,C)=>{const s=p.includes('?')?'&':'?';`
  + `const get=async o=>{const r=await fetch(p+s+'limit=100&offset='+o);if(!r.ok)throw new Error(p+' '+r.status);return r.json()};`
  + `const d=x=>String(x.createdDate||x.bookingDate||x.valueDate||'').slice(0,10);`
  + `const j0=await get(0),T=j0.total||0,f=j0.results||[];const out=[...f];`
  + `const desc=f.length<2||d(f[0])>=d(f[f.length-1]);`
  + `if(desc){for(let o=100;o<T&&out.length&&d(out[out.length-1])>=C;o+=100){const j=await get(o);if(!j.results.length)break;out.push(...j.results);document.title='Fun Fest sync '+out.length}}`
  + `else{out.length=0;for(let o=Math.floor(Math.max(T-1,0)/100)*100;o>=0;o-=100){const j=o===0?j0:await get(o);out.push(...j.results);document.title='Fun Fest sync '+out.length;if(j.results.length&&d(j.results[0])<C)break}}`
  + `return out.filter(x=>!d(x)||d(x)>=C)};`;
