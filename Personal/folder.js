// The downloads folder this browser remembers (Chrome and Edge on a computer). Only its handle is kept, in this browser;
// the page can read the folder, never change it.
const DB = 'personal-page', STORE = 'handles', KEY = 'downloads';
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
export const savedFolder = () => idb('readonly', s => s.get(KEY)).then(h => h || null).catch(() => null);
export const forgetFolder = () => idb('readwrite', s => s.delete(KEY)).catch(() => {});

/** Asks for the folder and remembers it. Null when the person closes the picker. */
export async function pickFolder(now) {
  try {
    const h = await window.showDirectoryPicker(now ? { mode: 'read', startIn: now } : { id: 'personal-cash', mode: 'read', startIn: 'documents' });
    await idb('readwrite', s => s.put(h, KEY));
    return h;
  } catch (e) { if (e.name === 'AbortError') return null; throw e; }
}
export async function mayRead(h, ask) {
  let p = await h.queryPermission({ mode: 'read' });
  if (p !== 'granted' && ask) p = await h.requestPermission({ mode: 'read' }).catch(() => p);
  return p === 'granted';
}
/** The folder's own files ending in ext (not its subfolders) from the last four months, oldest first.
 *  missed: names of ones that couldn't be read, e.g. still in iCloud and not on this computer. */
export async function filesIn(h, ext) {
  const out = [], missed = [];
  for await (const f of h.values()) {
    if (f.kind !== 'file' || f.name.startsWith('.') || !f.name.toLowerCase().endsWith(ext)) continue;
    try {
      const file = await f.getFile();
      if (Date.now() - file.lastModified < 120 * 864e5) out.push({ name: f.name, at: file.lastModified, text: await file.text() });
    } catch { missed.push(f.name); }
  }
  return { files: out.sort((a, b) => a.at - b.at), missed };
}
/** Opens the file picker in the default folder. Undefined when this browser can't, null when nothing was picked. */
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
