const $ = id => document.getElementById(id), ask = type => chrome.runtime.sendMessage({ from: 'popup', m: { type } });
const when = t => new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' });
const line = (t, c) => { const p = document.createElement('p'); p.textContent = t; if (c) p.className = c; return p; };
const HO = 'https://manage.fun-fest.co.uk/view/viewrouter/(view:today)';
async function draw() {
  const s = await ask('status');
  $('s').replaceChildren(line(s.running ? 'Loading the registers now…' : s.last ? `${s.last.ok ? '✅ Last load' : '⚠️ Last try'} ${when(s.last.at)}. ${s.last.text}` : 'Nothing loaded yet.', s.last && !s.last.ok && !s.running ? 'warn' : ''), line(`Next: ${when(s.next)}`));
  $('run').disabled = s.running;
  $('sign').hidden = !s.need || s.running; $('sign').textContent = s.need === 'ho' ? 'Sign in to head office' : 'Sign in to Fun Fest Hub';
  $('sign').onclick = () => chrome.tabs.create({ url: s.need === 'ho' ? HO : `${s.hub}/admin/` });
  $('hub').onclick = () => chrome.tabs.create({ url: `${s.hub}/admin/` });
}
$('run').onclick = async () => { await ask('run'); setTimeout(draw, 800); };
draw();
