// Fun Fest Hub side of the head office dates-of-birth bookmark (shared/dobsync.js): opened as #dob-import,
// it says it's ready, takes the children's names and D.O.B.s and keeps them in child_details (migration 073)
// for children who don't have a date of birth yet.
import { sb } from '../shared/supabase.js';
import { esc, toast } from '../shared/ui.js';
import { clubsLoaded } from '../shared/clubs.js';
import { HO_ORIGIN, HO_REGISTERS, HO_BY, registerDay, clubForLocation, mergeChildDetails, dobBookmarklet } from '../shared/dobsync.js';

const clubList = () => clubsLoaded.flatMap(c => [[c.slug, c.name], [c.slug, c.label]]).filter(([, n]) => n);

export function listenForDobs(onDone) {
  let done = false;
  window.addEventListener('message', async e => {
    if (e.origin !== HO_ORIGIN || done || e.data?.type !== 'ff-dob') return;
    done = true;
    const box = document.getElementById('view');
    try {
      const list = Array.isArray(e.data.children) ? e.data.children : [];
      const club = clubForLocation(e.data.location, clubList());
      const day = registerDay(e.data.title);
      if (!club) throw new Error(`No club here matches head office's location “${e.data.location || '?'}”`);
      box.innerHTML = `<div class="card"><p>Saving dates of birth for ${list.length} children…</p></div>`;
      const [{ data: kids }, { data: have, error: e1 }] = await Promise.all([
        day ? sb.from('booking_lines').select('child,child_id').eq('site', club).eq('day', day).eq('refunded', false) : { data: [] },
        sb.from('child_details').select('*').eq('club', club),
      ]);
      if (e1) throw new Error(e1.message);
      const rows = mergeChildDetails(list, kids, club, new Map((have || []).map(r => [r.child_key, r])));
      if (rows.length) {
        const { error } = await sb.from('child_details').upsert(rows, { onConflict: 'org_id,club,child_key' });
        if (error) throw new Error(error.message);
      }
      e.source?.postMessage({ type: 'ff-done', saved: rows.length }, HO_ORIGIN);
      box.innerHTML = `<div class="card"><h2>Dates of birth from head office</h2>
        <p>${esc(e.data.location || club)}${day ? `, ${esc(day)}` : ''}: read ${list.length} children; <b>${rows.length}</b> children's records filled in (date of birth, medical and SEND notes that weren't known yet;
        nothing already known is overwritten). Accident forms and the registers show them from now on.</p></div>`;
      toast(`${rows.length} children's details saved ✓`, 6000);
    } catch (err) {
      e.source?.postMessage({ type: 'ff-error', message: err.message }, HO_ORIGIN);
      box.innerHTML = `<div class="card msg bad">Head office dates of birth: ${esc(err.message)}</div>`;
    }
    onDone?.();
  });
  const ping = () => { if (done) return; try { window.opener?.postMessage('ff-ready', HO_ORIGIN); } catch { /* opener gone */ } setTimeout(ping, 1500); };
  ping();
}

/** Setup › Connections card: how to use the bookmark, and how many dates of birth came from head office. */
export async function dobCardHtml() {
  const [{ count }, { data: last }] = await Promise.all([
    sb.from('child_details').select('*', { count: 'exact', head: true }).eq('updated_by', HO_BY),
    sb.from('child_details').select('updated_at').eq('updated_by', HO_BY).order('updated_at', { ascending: false }).limit(1),
  ]);
  const when = last?.[0]?.updated_at ? new Date(last[0].updated_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : 'never';
  return `<details class="card" id="hoDob">
    <summary><b>Head office registers</b> <span class="small muted">children's dates of birth, medical and SEND notes · ${count || 0} saved · last ${esc(when)}</span></summary>
    <div class="stack" style="max-width:720px;margin-top:.8rem">
      <p class="small muted">Head office's management site has the children's dates of birth, but no way for the app to read it. A bookmark does it for you:
        it reads each child's <b>name</b>, <b>date of birth</b>, <b>medical notes</b> and <b>SEND notes</b> from that day's registers (never security words or contacts)
        and fills in what the child's record doesn't have yet (nothing typed in or taken from an email is overwritten), so accident forms and the registers show it.</p>
      <ol class="small">
        <li>Add the bookmark once by dragging this to your bookmarks bar: <a class="btn small" id="hoBm" href="#">⭐ Fun Fest Hub: dates of birth</a></li>
        <li>Open <a href="${HO_REGISTERS}" target="_blank" rel="noopener">head office Registers</a> (signed in), pick the <b>location</b> top left and the <b>day</b>
          (after new orders come in, the day those children start).</li>
        <li>Click the bookmark. It opens each register in turn, then opens Fun Fest Hub and saves the dates of birth (keep both tabs open until it says done).
          Use the browser you're <b>signed in to Fun Fest Hub</b> in, and allow pop-ups for the head office site: the bookmark warns you if either stops it.</li>
      </ol>
      <div><a class="btn" href="${HO_REGISTERS}" target="_blank" rel="noopener">Open head office Registers</a></div>
    </div></details>`;
}
export function bindDobCard(root) {
  const a = root.querySelector('#hoBm');
  if (!a) return;
  a.href = dobBookmarklet(`${location.origin}${location.pathname}#dob-import`, location.origin);
  a.onclick = e => { e.preventDefault(); toast('Drag this button onto your bookmarks bar, then click it on the head office Registers page.', 6000); };
}
