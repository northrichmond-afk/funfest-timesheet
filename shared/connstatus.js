// Green / red for the Status page: WordPress, PonchoPay, bank statements. Pure, no network.
const DAY = 86400000;
export const when = ts => (ts ? new Date(ts).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'never');
const day = d => (d ? new Date(String(d).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '—');

/** The Status button's colour without testing each website (fast, at page load): orders fetched within a day, no fetch error. */
export const ordersFresh = (settings = {}, now = Date.now()) =>
  !!settings.woo_synced_at && !settings.woo_last_error && (now - new Date(settings.woo_synced_at)) / DAY <= 1;

/** Green / red for each source. Pure, so it can be tested. */
export function judge({ clubs = [], tests = {}, settings = {}, lastBankDate = null, lastEventAt = null, now = Date.now() }) {
  const age = ts => (ts ? (now - new Date(ts)) / DAY : Infinity);
  const failed = clubs.filter(c => !tests[c.slug]?.ok);
  const fetchedAge = age(settings.woo_synced_at);   // red when orders haven't been fetched for over a day
  const wp = {
    ok: clubs.length > 0 && !failed.length && !settings.woo_last_error && fetchedAge <= 1,
    detail: !clubs.length ? 'No clubs set up (Admin › Clubs).'
      : failed.length ? failed.map(c => `${c.label || c.name}: ${tests[c.slug]?.message || 'not tested'}`).join(' · ')
        : settings.woo_last_error ? `Last order fetch failed: ${settings.woo_last_error}`
          : fetchedAge > 1 ? (settings.woo_synced_at ? 'Orders not fetched for over a day: press Refresh orders, and check the schedule (Setup › Connections).' : 'Orders never fetched: press Refresh orders.')
            : clubs.map(c => `${c.label || c.name}: ${tests[c.slug].message}`).join(' · '),
    last: settings.woo_synced_at,
  };
  // Webhook messages keep payments up to date between bookmark syncs; payouts still need a sync now and then
  const synced = age(settings.pp_synced_at), heard = age(lastEventAt);
  const pp = {
    ok: synced <= 2 || (heard <= 2 && synced <= 7),
    detail: [
      !settings.pp_synced_at ? 'Never loaded.' : synced <= 2 ? 'Loaded in the last 2 days.'
        : synced <= 7 && heard <= 2 ? 'Payments arriving from PonchoPay; press Load now this week for payouts.'
          : 'Not loaded for over 2 days: press Load now.',
      lastEventAt ? `Last message from PonchoPay: ${when(lastEventAt)}.` : '',
    ].filter(Boolean).join(' '),
    last: settings.pp_synced_at,
  };
  const bankAge = lastBankDate ? (now - new Date(lastBankDate + 'T23:59:59Z')) / DAY : Infinity;
  const bank = {
    ok: bankAge <= 4,
    detail: lastBankDate ? `Latest transaction: ${day(lastBankDate)}.${bankAge <= 4 ? '' : ' Download a new bank statement into the bank folder, then Refresh.'}` : 'No bank statements read yet.',
    last: settings.bank_synced_at,
  };
  return { wp, pp, bank };
}


/** Registers and PonchoPay on the Status page, from the Chrome extension's answer (s: { running, waiting, last: { at, ok } })
 *  when this browser has it, else from base (true / false, or null = can't tell). → 'busy' | 'ok' | 'bad' | '' */
export function loadState(s, base = null, now = Date.now()) {
  if (s?.running || s?.waiting) return 'busy';
  if (s?.last) return s.last.ok && (now - s.last.at) / DAY <= 2 ? 'ok' : 'bad';
  return base === null ? '' : base ? 'ok' : 'bad';
}
