// On PonchoPay: in the tab the extension opened, reads the payments and payouts through PonchoPay's own pages' API (as the
// PonchoPay Sync bookmark did; read only) and hands them to the extension, which passes them to Fun Fest Hub. In any
// other PonchoPay tab it does nothing, except notice that the person has signed in when a load is waiting for it.
(async () => {
  const send = m => chrome.runtime.sendMessage({ from: 'pp', m }), wait = ms => new Promise(r => setTimeout(r, ms));
  const get = async (path, offset, limit = 100) => {
    const r = await fetch(`${path}${path.includes('?') ? '&' : '?'}limit=${limit}&offset=${offset}`, { credentials: 'include' });
    if (r.status === 401 || r.status === 403) throw Object.assign(Error('signed out'), { out: true });
    if (!r.ok) throw Error(`PonchoPay answered ${r.status}`);
    return r.json();
  };
  const PAYMENTS = '/api/payment/search?guaranteed=true', PAYOUTS = '/api/payout/search';
  const hello = await send({ type: 'hello' }).catch(() => null);
  if (!hello?.go) {
    for (let i = 0; hello?.signIn && i < 120; i++) {   // up to 10 minutes on the sign-in page
      if (await get(PAYMENTS, 0, 1).then(() => true, () => false)) return void send({ type: 'signed-in' }).catch(() => {});
      await wait(5000);
    }
    return;
  }
  // PonchoPay lists newest first: reading stops at the first page that is all older than `from` (none: reads everything)
  const all = async (path, from, key, step) => {
    const out = [];
    for (;;) {
      const j = await get(path, out.length), res = j.results || [];
      out.push(...res);
      await send({ type: 'ff-progress', step, read: out.length, total: j.total, oldest: res.length ? res[res.length - 1][key] : null });
      if (out.length >= j.total || !res.length) return out;
      const d = res.map(x => Date.parse(x[key])).filter(Number.isFinite);
      if (from && d.length && d.every((n, i) => !i || n <= d[i - 1]) && d[d.length - 1] < Date.parse(from)) return out;
    }
  };
  try {
    const s = hello.since || {};
    for (let i = 0; ; i++) {   // the page may be renewing the sign-in: give it 15 seconds
      try { await get(PAYMENTS, 0, 1); break; } catch (e) { if (!e.out || i >= 5) throw e; await wait(3000); }
    }
    const payments = await all(PAYMENTS, s.payments, 'createdDate', 'payments'), payouts = await all(PAYOUTS, s.payouts, 'bookingDate', 'payouts');
    await send({ type: 'ff-ponchopay', v: 2, payments, payouts, partial: !!(s.payments || s.payouts) });
  } catch (e) { send(e.out ? { type: 'ff-signedout' } : { type: 'ff-failed', message: e.message }).catch(() => {}); }
})();
