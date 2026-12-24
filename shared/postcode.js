// UK postcode → map location, for a club's clock-in venue (api.postcodes.io: free, no key; allowed in _headers' CSP).

/** The last UK postcode in a piece of text, tidied ("tw93hj" → "TW9 3HJ"), else ''. Pure, tested. */
export function ukPostcode(text) {
  const all = String(text || '').toUpperCase().match(/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/g);
  if (!all) return '';
  const p = all.at(-1).replace(/\s+/g, '');
  return `${p.slice(0, -3)} ${p.slice(-3)}`;
}

/** { lat, lng } of a UK postcode's centre, or null. */
export async function postcodeLatLng(postcode, fetcher = fetch) {
  if (!postcode) return null;
  try {
    const r = await fetcher(`https://api.postcodes.io/postcodes/${encodeURIComponent(postcode)}`);
    if (!r.ok) return null;
    const j = await r.json();
    return j?.result?.latitude != null ? { lat: j.result.latitude, lng: j.result.longitude } : null;
  } catch { return null; }
}
