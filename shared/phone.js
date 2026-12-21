// Mobile phone hand-in at reception (staff app › Today; table phone_events, migration 068). Pure helpers, tested.
import { localTime } from './hours.js';

/** The message staff see when they start a shift. */
export const PHONE_ASK = 'Due to Ofsted policy, please hand your mobile phone in at reception before you start working with the children.';

export const PHONE_EVENT = {
  asked_yes: 'Phone handed in at the start of the shift',
  asked_no: 'Phone not handed in at the start of the shift',
  check_in: 'Phone handed in at reception',
  check_out: 'Phone taken out from reception',
};

const ordered = events => [...(events || [])].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0) || String(a.at).localeCompare(String(b.at)));

/** Where the phone is now: { status: 'in' (at reception) | 'out' (with them) | null (not asked yet), since, answered } */
export function phoneStatus(events) {
  const list = ordered(events), last = list[list.length - 1];
  if (!last) return { status: null, since: null, answered: false };
  return { status: ['asked_yes', 'check_in'].includes(last.event) ? 'in' : 'out', since: last.at, answered: true };
}

/** One line for Timesheets / My hours / the CSV: "📱 Handed in 08:02 · out 12:30 · in 12:45" ('' when nothing recorded). */
export function phoneLabel(events) {
  const list = ordered(events);
  if (!list.length) return '';
  const word = { asked_yes: 'Handed in', asked_no: 'Not handed in (said No)', check_in: 'in', check_out: 'out' };
  return '📱 ' + list.map((e, i) => `${i === 0 ? word[e.event] : (e.event === 'check_in' ? 'handed in' : e.event === 'check_out' ? 'taken out' : word[e.event])} ${localTime(e.at)}`).join(' · ');
}

/** Group rows by time_entry_id. */
export const phoneByEntry = rows => (rows || []).reduce((m, e) => ((m[e.time_entry_id] ||= []).push(e), m), {});
