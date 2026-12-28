// On Fun Fest Hub's admin pages: passes messages between the page and the extension.
const send = m => chrome.runtime.sendMessage({ from: 'hub', origin: location.origin, m });
window.addEventListener('message', e => {
  if (e.source !== window || e.origin !== location.origin) return;
  if (e.data?.ffx === 'ask') send(e.data.m).then(m => window.postMessage({ ffx: 'answer', id: e.data.id, m }, location.origin)).catch(() => {});
  if (e.data?.ffx === 'to-ext') send(e.data.m).catch(() => {});
});
chrome.runtime.onMessage.addListener(m => { window.postMessage({ ffx: 'to-page', m }, location.origin); });
