// Turns WooCommerce orders into the list of children booked on one day (for the register).
// Each booking line item carries meta: Date (YYYY-MM-DD), Timeslot (AM/PM), Timetable (age
// group), Child (name) and _child_id (the booking system's id for the child).

const meta = (li, key) => {
  const m = (li.meta_data || []).find(x => x.key === key || x.display_key === key);
  return m ? String(m.display_value ?? m.value ?? '').trim() : '';
};
const SLOT_ORDER = s => (/^am|morning/i.test(s) ? 0 : /^pm|afternoon/i.test(s) ? 1 : 2);

export function childrenOnDay(orders, day) {
  const kids = new Map();
  for (const o of orders || []) {
    if (['cancelled', 'refunded', 'failed', 'trash', 'pending'].includes(o.status)) continue;
    const refundedItems = new Set((o.refunds || []).flatMap(r => (r.line_items || []).map(l => l.id)));
    for (const li of o.line_items || []) {
      if (meta(li, 'Date') !== day || refundedItems.has(li.id)) continue;
      const name = meta(li, 'Child') || 'Unnamed child';
      const key = meta(li, '_child_id') || name.toLowerCase().replace(/\s+/g, ' ');
      const k = kids.get(key) || {
        key, name, ageGroups: new Set(), slots: new Set(), activities: [], orders: new Set(),
        parent: { name: [o.billing?.first_name, o.billing?.last_name].filter(Boolean).join(' '), phone: o.billing?.phone || '', email: o.billing?.email || '' },
        socialWorker: '',
      };
      const slot = meta(li, 'Timeslot');
      if (slot) k.slots.add(slot.toUpperCase());
      const tt = meta(li, 'Timetable'); if (tt) k.ageGroups.add(tt);
      k.activities.push({ slot, name: li.name });
      k.orders.add(String(o.number ?? o.id));
      const sw = meta(li, '_child_social_worker'); if (sw) k.socialWorker = sw;
      kids.set(key, k);
    }
  }
  return [...kids.values()].map(k => {
    const slots = [...k.slots].sort((a, b) => SLOT_ORDER(a) - SLOT_ORDER(b));
    return {
      key: k.key, name: k.name, parent: k.parent, socialWorker: k.socialWorker,
      ageGroup: [...k.ageGroups].join(', '),
      slots,
      session: slots.length > 1 ? 'All day' : slots[0] || 'Day',
      activities: k.activities.sort((a, b) => SLOT_ORDER(a.slot) - SLOT_ORDER(b.slot)).map(a => (a.slot ? `${a.slot}: ` : '') + a.name),
      orders: [...k.orders],
    };
  }).sort((a, b) => a.ageGroup.localeCompare(b.ageGroup, 'en', { numeric: true }) || a.name.localeCompare(b.name));
}

const DEAD = ['cancelled', 'refunded', 'failed', 'trash', 'pending'];

// The days in `days` on which the club has at least one live booking (its opening days)
export async function openDays(db, club, days) {
  const per = await Promise.all(days.map(d =>
    db.from('booking_lines').select('day,order_id').eq('site', club).eq('day', d).eq('refunded', false).limit(300)));
  const lines = per.flatMap(r => r.data || []);
  if (!lines.length) return [];
  const { data: ords } = await db.from('recon_orders').select('order_id,status').eq('site', club).in('order_id', [...new Set(lines.map(l => l.order_id))]);
  const live = new Set((ords || []).filter(o => !DEAD.includes(o.status)).map(o => o.order_id));
  const open = new Set(lines.filter(l => live.has(l.order_id)).map(l => l.day));
  return days.filter(d => open.has(d));
}


// ── Children per age group and the staff they need (the rota's day headings) ──

/** The rota's age groups, youngest first. */
export const AGE_GROUPS = ['3-4', '5-7', '8-12'];
/** "3-4 Years" → '3-4'; "5-7 Years" → '5-7'; every older timetable (7-12, 8-12 …), or none → '8-12'. */
export const ageGroup = timetable => {
  const t = String(timetable || '');
  if (/^\s*3\s*[-–]\s*4\b/.test(t)) return '3-4';
  if (/^\s*5\s*[-–]\s*7\b/.test(t)) return '5-7';
  return '8-12';
};

/**
 * Children booked per day and age group, from booking lines [{ day, child, child_id, slot, timetable, order_id }]
 * of live orders. Each child counts once a day; `am` / `pm` are the children there in each session (a booking
 * without a slot counts in both) and `peak` the larger. Returns { [day]: { '3-4': { children, am, pm, peak }, '5-7': { … }, '8-12': { … } } }.
 */
export function childrenByGroup(lines = []) {
  const out = {};
  for (const l of lines) {
    const g = ageGroup(l.timetable);
    const d = (out[l.day] ||= Object.fromEntries(AGE_GROUPS.map(x => [x, { all: new Set(), am: new Set(), pm: new Set() }])))[g];
    const kid = l.child_id || String(l.child || '').toLowerCase().replace(/\s+/g, ' ') || `line ${l.line_id}`;
    d.all.add(kid);
    const slot = String(l.slot || '');
    if (!/^pm|afternoon/i.test(slot)) d.am.add(kid);
    if (!/^am|morning/i.test(slot)) d.pm.add(kid);
  }
  for (const day of Object.keys(out)) for (const g of AGE_GROUPS) {
    const d = out[day][g];
    out[day][g] = { children: d.all.size, am: d.am.size, pm: d.pm.size, peak: Math.max(d.am.size, d.pm.size) };
  }
  return out;
}

/** Staff needed for `children` at one staff member per `ratio` children (0 children → 0 staff). */
export const staffNeeded = (children, ratio) => (children > 0 ? Math.ceil(children / Math.max(1, ratio || 1)) : 0);

/** Booking lines of live orders for a club on these days (for childrenByGroup). */
export async function liveLines(db, club, days) {
  if (!days.length) return [];
  const { data: lines, error } = await db.from('booking_lines').select('day,line_id,order_id,child,child_id,slot,timetable')
    .eq('site', club).in('day', days).eq('refunded', false).limit(5000);
  if (error) throw new Error(error.message);
  if (!lines?.length) return [];
  const { data: ords } = await db.from('recon_orders').select('order_id,status').eq('site', club).in('order_id', [...new Set(lines.map(l => l.order_id))]);
  const live = new Set((ords || []).filter(o => !DEAD.includes(o.status)).map(o => o.order_id));
  return lines.filter(l => live.has(l.order_id));
}
