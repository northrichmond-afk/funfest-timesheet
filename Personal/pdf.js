// Gets the text out of a PDF in this browser with pdf.js (Mozilla, 4.10.38, Apache 2.0, kept in vendor/ so no outside
// site is asked for anything and the file never leaves the computer). Loaded only when there's a PDF to read.
import { readStatement } from './statement.js';
let lib = null;
async function items(bytes) {
  lib ??= await import('./vendor/pdf.min.mjs');
  lib.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;
  const task = lib.getDocument({ data: bytes.slice(), isEvalSupported: false, disableFontFace: true, verbosity: 0 }), out = [];
  try {
    const doc = await task.promise;
    for (let p = 1; p <= Math.min(doc.numPages, 60); p++) for (const i of (await (await doc.getPage(p)).getTextContent()).items) if (i.str?.trim()) out.push({ p, x: i.transform[4], y: i.transform[5], w: i.width, s: i.str });
  } finally { task.destroy(); }
  return out;
}
/** What readStatement gives for the file. bytes: Uint8Array */
export async function readPdf(bytes) {
  try { return readStatement(await items(bytes)); }
  catch (e) { return { error: e.name === 'PasswordException' ? 'It\'s locked with a password.' : 'It couldn\'t be opened.' }; }
}
