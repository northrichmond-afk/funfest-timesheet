// The folders this browser remembers, one for each account (Chrome and Edge on a computer). Only their handles are kept,
// in this browser; the page can read a folder, never change it. DEFAULT is the main folder (e.g. Accounts):
// an account with no folder of its own uses the one named after it inside, else the main folder's own files.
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
/** Which of these folder names is the account's: the same name, else the only one with its words in it ('HSBC' aside). */
export function matchFolder(names, account) {
  const k = s => String(s).toUpperCase().replace(/[^A-Z0-9]/g, ''), same = names.filter(n => k(n) === k(account));
  if (same.length === 1) return same[0];
  const w = String(account).split(/\s+/).map(k).filter(x => x && x !== 'HSBC'), l = w.length ? names.filter(n => w.every(x => k(n).includes(x))) : [];
  return l.length === 1 ? l[0] : '';
}
/** The accounts' own folders inside a main folder, e.g. Accounts: {account id: handle}. Only these are ever opened. */
export async function insideFolder(main, accounts) {
  const dirs = {}, out = {};
  for await (const f of main.values()) if (f.kind === 'directory') dirs[f.name] = f;
  for (const a of accounts) { const n = matchFolder(Object.keys(dirs), a.name); if (n) out[a.id] = dirs[n]; }
  return out;
}
/** The folder's own CSV and PDF files (not its subfolders) changed since then (the last four months unless given), oldest first: {name, at, text} or
 *  {name, at, bytes}. missed: names of ones that couldn't be read, e.g. still in iCloud and not on this computer. */
export async function filesIn(h, since = Date.now() - 120 * 864e5) {
  const out = [], missed = [];
  for await (const f of h.values()) {
    if (f.kind !== 'file' || f.name.startsWith('.') || !/\.(csv|pdf)$/i.test(f.name)) continue;
    try {
      const file = await f.getFile();
      if (file.lastModified >= since) out.push({ name: f.name, at: file.lastModified, ...await contents(file) });
    } catch { missed.push(f.name); }
  }
  return { files: out.sort((a, b) => a.at - b.at), missed };
}
/** What's in a file: {bytes} for a PDF, {text} for a CSV. */
export const contents = async file => /\.pdf$/i.test(file.name) ? { bytes: new Uint8Array(await file.arrayBuffer()) } : { text: await file.text() };
/** Opens the file picker in a remembered folder. Undefined when this browser can't, null when nothing was picked. */
export async function pickFile(folder, accept) {
  if (!folder || typeof window.showOpenFilePicker !== 'function') return undefined;
  try {
    const [h] = await window.showOpenFilePicker({ startIn: folder, types: [{ accept }] });
    return await h.getFile();
  } catch (e) { return e.name === 'AbortError' ? null : undefined; }
}
/** A file is known by its contents, so its name (which can hold an account number) is never saved. */
export async function fingerprint(data) {
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', typeof data === 'string' ? new TextEncoder().encode(data) : data));
  return [...b.slice(0, 12)].map(x => x.toString(16).padStart(2, '0')).join('');
}
