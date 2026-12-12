// Check-in codes for children (pure helpers; the scanner and emails are in admin/checkin.js).
export const PREFIX = 'FFH:';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // no 0/O, 1/I: easy to read out if ever needed

/** A new random 12-character code. */
export function newCode(rand = n => crypto.getRandomValues(new Uint8Array(n))) {
  return [...rand(12)].map(b => ALPHABET[b % ALPHABET.length]).join('');
}
/** What goes in the QR. */
export const qrPayload = code => PREFIX + code;
/** The code from a scanned QR, or null if it isn't one of ours (pure, tested). */
export function parseScan(text) {
  const m = String(text || '').trim().match(/^FFH:([A-Z2-9]{12})$/i);
  return m ? m[1].toUpperCase() : null;
}

