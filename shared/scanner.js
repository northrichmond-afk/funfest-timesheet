// Camera QR scanner in a dialog, shared by the admin register (admin/checkin.js) and the staff app (app/children.js).
// handle(text) is called with each QR read; it returns { done: true } to close the scanner, or { msg, warn } to show a
// message and keep scanning (after a short pause). Android Chrome uses its built-in reader; otherwise (iPhone) jsQR,
// kept in shared/vendor and loaded only when needed.
import { esc } from './ui.js';

const loaded = {};
export function loadVendor(file) {
  return loaded[file] ||= new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = new URL(`./vendor/${file}`, import.meta.url).href; s.onload = ok; s.onerror = () => fail(new Error(`Couldn’t load ${file}`));
    document.head.appendChild(s);
  });
}

export async function openScanner(dlg, handle, { title = '📷 Scan check-in code', hint = 'Point the camera at the child’s code.' } = {}) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser can’t use the camera. Open the site in Chrome or Safari.');
  dlg.innerHTML = `<form method="dialog" class="stack" style="text-align:center">
    <h2>${esc(title)}</h2>
    <video id="scVid" playsinline muted style="width:100%;max-width:420px;border-radius:12px;background:#000"></video>
    <p id="scMsg" class="small">${esc(hint)}</p>
    <div class="row" style="justify-content:center"><button value="cancel">Close</button></div></form>`;
  dlg.showModal();
  const video = dlg.querySelector('#scVid'), msg = dlg.querySelector('#scMsg');
  let stream, stopped = false, pause = 0, busy = false;
  const stop = () => { stopped = true; stream?.getTracks().forEach(t => t.stop()); };
  dlg.addEventListener('close', stop, { once: true });
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    video.srcObject = stream; await video.play();
  } catch (e) {
    msg.innerHTML = `<span class="msg bad">Camera not available: ${esc(e.message)}. Allow the camera for this site and try again.</span>`;
    return;
  }
  let detect;
  if ('BarcodeDetector' in window && (await window.BarcodeDetector.getSupportedFormats?.().catch(() => []))?.includes('qr_code')) {
    const bd = new window.BarcodeDetector({ formats: ['qr_code'] });
    detect = async () => (await bd.detect(video))[0]?.rawValue;
  } else {
    await loadVendor('jsQR.js');
    const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
    detect = async () => {
      const w = video.videoWidth, h = video.videoHeight; if (!w) return null;
      const s = Math.min(1, 640 / Math.max(w, h)); c.width = Math.round(w * s); c.height = Math.round(h * s);
      g.drawImage(video, 0, 0, c.width, c.height);
      return window.jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'dontInvert' })?.data;
    };
  }
  const tick = async () => {
    if (stopped) return;
    if (!busy && Date.now() > pause) {
      const text = await detect().catch(() => null);
      if (text) {
        busy = true;
        const r = await Promise.resolve(handle(text)).catch(e => ({ msg: e.message, warn: true }));
        busy = false;
        if (r?.done) { stop(); dlg.close(); return; }
        if (r?.msg) { msg.className = `small msg ${r.warn ? 'warn' : 'info'}`; msg.textContent = r.msg; pause = Date.now() + 2000; }
      }
    }
    setTimeout(tick, 200);
  };
  tick();
}
