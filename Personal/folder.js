// The folders this browser remembers, one for each account (Chrome and Edge on a computer). Only their handles are kept,
// in this browser; the page can read a folder, never change it. DEFAULT is the single folder from before, still used
// for an account with no folder of its own.
const DB = 'personal-page', STORE = 'handles';
export const DEFAULT = 'downloads';
export const slot = id => `account:${id}`;
export const canPick = () => typeof window.showDirectoryPicker === 'function';

function idb(mode, fn) {
  return new Promise((ok, fail) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(STORE, mode), req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => { open.result.close(); ok(req?.result); };
      tx.onerror = () => { open.result.close(); fail(tx.error); };
    };
  });
}
export const savedFolder = k => idb('readonly', s => s.get(k)).then(h => h || null).catch(() => null);
export const forgetFolder = k => idb('readwrite', s => s.delete(k)).catch(() => {});

/** Asks for the folder and remembers it. Null when the person closes the picker. near: where the picker opens. */
export async function pickFolder(k, near) {
  try {
    const h = await window.showDirectoryPicker({ mode: 'read', startIn: near || 'documents' });
    await idb('readwrite', s => s.put(h, k));
    return h;
  } catch (e) { if (e.name === 'AbortError') return null; throw e; }
}
/** The different folders, each with the accounts it's for: [{h, ids}]. own: {account id: handle} */
export async function groupFolders(own) {
  const out = [];
  for (const [id, h] of Object.entries(own)) {
    if (!h) continue;
    let g; for (const x of out) if (await x.h.isSameEntry(h)) g = x;
    if (g) g.ids.push(id); else out.push({ h, ids: [id] });
  }
  return out;
}
export async function mayRead(h, ask) {
  let p = await h.queryPermission({ mode: 'read' });
  if (p !== 'granted' && ask) p = await h.requestPermission({ mode: 'read' }).catch(() => p);
  return p === 'granted';
}
/** The folder's own files ending in ext (not its subfolders) from the last four months, oldest first.
 *  missed: names of ones that couldn't be read, e.g. still in iCloud and not on this computer. */
export async function filesIn(h, ext) {
  const out = [], missed = []; let pdfs = 0;
  for await (const f of h.values()) {
    if (f.kind === 'file' && /\.pdf$/i.test(f.name)) pdfs++;
    if (f.kind !== 'file' || f.name.startsWith('.') || !f.name.toLowerCase().endsWith(ext)) continue;
    try {
      const file = await f.getFile();
      if (Date.now() - file.lastModified < 120 * 864e5) out.push({ name: f.name, at: file.lastModified, text: await file.text() });
    } catch { missed.push(f.name); }
  }
  return { files: out.sort((a, b) => a.at - b.at), missed, pdfs };
}
/** Opens the file picker in a remembered folder. Undefined when this browser can't, null when nothing was picked. */
export async function pickFile(folder, ext, mime) {
  if (!folder || typeof window.showOpenFilePicker !== 'function') return undefined;
  try {
    const [h] = await window.showOpenFilePicker({ startIn: folder, types: [{ accept: { [mime]: [ext] } }] });
    return await h.getFile();
  } catch (e) { return e.name === 'AbortError' ? null : undefined; }
}
/** A file is known by its contents, so its name (which can hold an account number) is never saved. */
export async function fingerprint(text) {
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...b.slice(0, 12)].map(x => x.toString(16).padStart(2, '0')).join('');
}
