// Green / red for the Status page: WordPress, PonchoPay, bank statements. Pure, no network.
const DAY = 86400000;
export const when = ts => (ts ? new Date(ts).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'never');
const day = d => (d ? new Date(String(d).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '—');

/** Green / red for each source. Pure, so it can be tested. */
export function judge({ clubs = [], tests = {}, settings = {}, lastBankDate = null, lastEventAt = null, now = Date.now() }) {
  const age = ts => (ts ? (now - new Date(ts)) / DAY : Infinity);
  const failed = clubs.filter(c => !tests[c.slug]?.ok);
  const wp = {
    ok: clubs.length > 0 && !failed.length && !settings.woo_last_error,
    detail: !clubs.length ? 'No clubs set up (Admin › Clubs).'
      : failed.length ? failed.map(c => `${c.label || c.name}: ${tests[c.slug]?.message || 'not tested'}`).join(' · ')
        : settings.woo_last_error ? `Last order fetch failed: ${settings.woo_last_error}`
          : clubs.map(c => `${c.label || c.name}: ${tests[c.slug].message}`).join(' · '),
    last: settings.woo_synced_at,
  };
  // Webhook messages keep payments up to date between bookmark syncs; payouts still need a sync now and then
  const synced = age(settings.pp_synced_at), heard = age(lastEventAt);
  const pp = {
    ok: synced <= 2 || (heard <= 2 && synced <= 7),
    detail: [
      !settings.pp_synced_at ? 'Never synced.' : synced <= 2 ? 'Synced in the last 2 days.'
        : synced <= 7 && heard <= 2 ? 'Payments arriving from PonchoPay; run the sync bookmark this week for payouts.'
          : 'Not synced for over 2 days: run the Fun Fest sync bookmark on PonchoPay.',
      lastEventAt ? `Last message from PonchoPay: ${when(lastEventAt)}.` : '',
    ].filter(Boolean).join(' '),
    last: settings.pp_synced_at,
  };
  const bankAge = lastBankDate ? (now - new Date(lastBankDate + 'T23:59:59Z')) / DAY : Infinity;
  const bank = {
    ok: bankAge <= 4,
    detail: lastBankDate ? `Latest transaction: ${day(lastBankDate)}.${bankAge <= 4 ? '' : ' Download a new HSBC statement into the bank folder, then Refresh.'}` : 'No bank statements read yet.',
    last: settings.bank_synced_at,
  };
  return { wp, pp, bank };
}

