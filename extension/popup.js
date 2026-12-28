const ask = m => chrome.runtime.sendMessage({ from: 'popup', m });
const when = t => new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' });
const line = (t, c) => { const p = document.createElement('p'); p.textContent = t; if (c) p.className = c; return p; };
const PAGES = { ho: ['https://manage.fun-fest.co.uk/view/viewrouter/(view:today)', 'Sign in to head office'], pp: ['https://pay.ponchopay.com/provider/admin/payments', 'Sign in to PonchoPay'] };
function show(job, s, hub) {
  const box = document.getElementById(job), $ = c => box.querySelector(c), busy = s.running || s.waiting;
  $('.s').replaceChildren(line(s.running ? 'Loading now…' : s.waiting ? 'Starts when the other load has finished…' : s.last ? `${s.last.ok ? '✅ Last load' : '⚠️ Last try'} ${when(s.last.at)}. ${s.last.text}` : 'Nothing loaded yet.', s.last && !s.last.ok && !busy ? 'warn' : ''), line(`Next: ${when(s.next)}`));
  $('.run').disabled = busy; $('.run').onclick = async () => { $('.run').disabled = true; await ask({ type: 'run', job }); setTimeout(draw, 800); };
  const [url, text] = s.need === 'hub' ? [`${hub}/admin/`, 'Sign in to Fun Fest Hub'] : PAGES[job];
  $('.sign').hidden = !s.need || busy; $('.sign').textContent = text; $('.sign').onclick = () => chrome.tabs.create({ url });
}
async function draw() {
  const s = await ask({ type: 'status' });
  show('ho', s, s.hub); document.getElementById('pp').hidden = !s.pp.on; if (s.pp.on) show('pp', s.pp, s.hub);
  document.getElementById('hub').onclick = () => chrome.tabs.create({ url: `${s.hub}/admin/` });
}
draw(); setInterval(draw, 3000);
