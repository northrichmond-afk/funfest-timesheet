// The top bar's ● Status button: green when the club websites' orders are up to date (fetched within a day, no error), red otherwise.
import { ordersFresh } from '../shared/connstatus.js';

export function setStatusColour(ok) {
  const b = document.getElementById('statusBtn');
  if (!b) return;
  b.classList.toggle('status-ok', !!ok);
  b.classList.toggle('status-bad', !ok);
  b.title = ok ? 'Status: website orders up to date' : 'Status: needs attention (website orders not fetched in the last day, or the fetch failed)';
}

/** At page load: colour from the last order fetch (no website tests, so it's quick). */
export async function loadStatusColour(sb) {
  try {
    const { data } = await sb.from('recon_settings').select('woo_synced_at,woo_last_error').maybeSingle();
    setStatusColour(ordersFresh(data || {}));
  } catch { /* leave it plain */ }
}
