// Reports › Children by Year Group: how many different children attended the club picked in the header, by year group,
// for each term of a school year or for each school year (sums in shared/yearreport.js, tested). Counts only: no names.
import { esc, download } from '../shared/ui.js';
import { toCSV } from '../shared/hours.js';
import { fileBrand } from '../shared/org.js';
import { remember } from '../shared/keep.js';
import { attendedDays, yearReport, yearsIn, yearLabel } from '../shared/yearreport.js';

const pick = { view: 'term', year: null, by: 'group' };
remember('yearGroups', () => pick, v => Object.assign(pick, v));

// Every row (Supabase returns at most 1000 a time): the first page with the count, then the rest together
async function all(q) {
  const first = await q({ count: 'exact' }).range(0, 999);
  if (first.error) throw first.error;
  const pages = Math.ceil((first.count ?? first.data.length) / 1000);
  const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => q().range((i + 1) * 1000, (i + 2) * 1000 - 1)));
  const bad = rest.find(r => r.error);
  if (bad) throw bad.error;
  return [first, ...rest].flatMap(r => r.data);
}

/** ctx = { sb, club, clubLabel } */
export async function yearGroupsPane(box, { sb, club, clubLabel }) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
  let got;
  try {
    const [lines, orders, attendance, details] = await Promise.all([
      all(o => sb.from('booking_lines').select('order_id,day,child,child_id,timetable,refunded', o).eq('site', club).lte('day', today).order('line_id')),
      all(o => sb.from('recon_orders').select('order_id,status,email', o).eq('site', club).order('order_id')),
      all(o => sb.from('attendance').select('day,child_key,arrived_at,absent_at', o).eq('club', club).order('day').order('child_key')),
      all(o => sb.from('child_details').select('child_key,date_of_birth', o).eq('club', club).not('date_of_birth', 'is', null).order('child_key')),
    ]);
    got = attendedDays({ lines, orders, attendance, details, today });
  } catch (e) { box.innerHTML = `<div class="card"><div class="msg bad">${esc(e.message || String(e))}</div></div>`; return; }
  const years = yearsIn(got.rows), name = clubLabel(club) || 'this club';
  if (!years.length) { box.innerHTML = `<div class="card"><h2>Children by Year Group</h2><p class="muted">No children have attended ${esc(name)} yet.</p></div>`; return; }

  const draw = () => {
    if (!years.includes(pick.year)) pick.year = years[0];
    const r = yearReport(got.rows, pick), term = pick.view === 'term';
    const head = pick.by === 'school' ? 'School year' : 'Year group';
    const n = v => v ? v : '<span class="muted">–</span>';
    box.innerHTML = `<div class="card">
      <h2>Children by Year Group: ${esc(name)}</h2>
      <div class="toolbar">
        <label>Show<select id="ygView"><option value="term">By term</option><option value="year">By year</option></select></label>
        ${term ? `<label>School year<select id="ygYear">${years.map(y => `<option value="${y}" ${y === pick.year ? 'selected' : ''}>${yearLabel(y)}</option>`).join('')}</select></label>` : ''}
        <label>Group children by<select id="ygBy"><option value="group">Booking age group</option><option value="school">School year (Reception, Year 1…)</option></select></label>
        <button id="ygCsv">⬇ Export CSV</button><button id="ygPrint">Print</button>
      </div>
      <div class="table-wrap"><table>
        <tr><th>${head}</th>${r.cols.map(c => `<th class="num">${esc(c.label)}</th>`).join('')}</tr>
        ${r.groups.map(g => `<tr><td>${esc(g.group)}</td>${g.counts.map(v => `<td class="num">${n(v)}</td>`).join('')}</tr>`).join('')}
        <tr class="total-row"><td><strong>All children</strong></td>${r.totals.map(v => `<td class="num"><strong>${n(v)}</strong></td>`).join('')}</tr>
        <tr><td class="small muted">Days open</td>${r.cols.map(c => `<td class="num small muted">${c.days || '–'}</td>`).join('')}</tr>
      </table></div>
      <p class="small muted">Each child is counted once in each column, however many days they came, in the group they were last in.${term ? ' So the whole year is less than the terms added up: many children come in more than one.' : ''}
        ${got.days.register ? `<b>${got.days.register}</b> day${got.days.register === 1 ? '' : 's'} so far ${got.days.register === 1 ? 'is' : 'are'} counted from the Register (children signed in). ` : ''}${got.days.booked ? `${got.days.register ? 'On the other' : 'On all'} <b>${got.days.booked}</b> days the Register wasn’t in use, so children booked are counted (not cancelled or refunded).` : ''}
        ${pick.by === 'school' ? 'School years come from dates of birth: children without one are shown as not known. Add them on Dashboard › Child details, or with the Booking Data Sync bookmark.' : ''}</p>
    </div>`;
    const $ = id => box.querySelector(id);
    $('#ygView').value = pick.view; $('#ygBy').value = pick.by;
    $('#ygView').onchange = e => { pick.view = e.target.value; draw(); };
    $('#ygBy').onchange = e => { pick.by = e.target.value; draw(); };
    if (term) $('#ygYear').onchange = e => { pick.year = +e.target.value; draw(); };
    $('#ygPrint').onclick = () => window.print();
    $('#ygCsv').onclick = () => download(`${fileBrand()}-children-by-year-group-${club}-${term ? yearLabel(pick.year).replace('/', '-') : 'all-years'}.csv`, toCSV([
      [head, ...r.cols.map(c => c.label)], ...r.groups.map(g => [g.group, ...g.counts]), ['All children', ...r.totals], ['Days open', ...r.cols.map(c => c.days)]]));
  };
  draw();
}
