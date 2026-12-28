// On head office's management site: passes messages between the reader (ho-main.js, only active in the tab the extension
// opened) and the extension, and says when the person is signed in there, so a load that needed it can carry on.
const send = m => chrome.runtime.sendMessage({ from: 'ho', m });
window.addEventListener('message', e => {
  if (e.source !== window || e.data?.ffx !== 'to-ext') return;
  const m = e.data.m;
  if (m?.type === 'sleep') send(m).then(() => window.postMessage({ ffx: 'to-page', m: { type: 'slept', id: m.id } }, location.origin)).catch(() => {});
  else send(m).catch(() => {});
});
chrome.runtime.onMessage.addListener(m => { window.postMessage({ ffx: 'to-page', m }, location.origin); });
if (!/[?&]ffsync=1/.test(location.search)) {
  let n = 0;
  const look = setInterval(() => {
    if (document.querySelector('ion-select ion-select-option')) { clearInterval(look); send({ type: 'signed-in' }).catch(() => {}); } else if (++n > 60) clearInterval(look);
  }, 2000);
}
