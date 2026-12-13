// SEND bookings: the Google Apps Script that runs in the club's Google account (Admin › Setup › Email › Automatic emails › SEND emails
// makes it, with the club's key), and the small functions it uses (also tested in tests/send.test.js).
// See supabase/034_send_bookings.sql for the database side.

/** "<Club> SEND Booking - 2919" + its text → { club, number, ehcp, dates } (null if not one). */
export function parseSendEmail(subject, body) {
  const m = /^\s*(.+?)\s+SEND Booking\s*[-–]\s*#?(\d+)\s*$/i.exec(String(subject || ''));
  if (!m || /^(re|fw|fwd)\s*:/i.test(m[1])) return null;
  const text = String(body || '');
  const e = /^\s*EHCP:[ \t]*(.*)$/im.exec(text);
  const dates = text.split(/\r?\n/).map(l => l.trim()).filter(l => /^\d{4}-\d{2}-\d{2}\s+\S/.test(l));
  return { club: m[1].trim(), number: m[2], ehcp: e ? e[1].trim() : '', dates: dates.join('\n') };
}

/** Fill {placeholders} in the template; unknown ones are left as they are. */
export function fillTemplate(tpl, vars) {
  return String(tpl || '').replace(/\{(\w+)\}/g, (all, k) => (vars[k] != null && vars[k] !== '' ? String(vars[k]) : all));
}

/** The values a template can use, for one order. */
export function templateVars({ parent = '', children = '', number = '', club = '', dates = '', ehcp = '' } = {}) {
  const first = String(parent || '').trim().split(/\s+/)[0] || 'Parent/Guardian';
  const kids = String(children || '').split(',').map(s => s.trim()).filter(Boolean);
  const names = kids.length > 1 ? `${kids.slice(0, -1).join(', ')} and ${kids[kids.length - 1]}` : (kids[0] || 'your child');
  return { parent_first_name: first, parent_name: parent || 'Parent/Guardian', children: names, order: number, club, dates: dates || '(see your booking)', ehcp };
}

export const TEMPLATE_HELP = '{parent_first_name}, {parent_name}, {children}, {order}, {club}, {dates}, {ehcp}';

/** The whole Apps Script, ready to paste into script.google.com (the key is only ever shown to the admin). */
export function appsScript({ url, anon, key }) {
  return `// Fun Fest: SEND bookings — emails parents for details (made by the Fun Fest Hub app, Admin › Setup)
// 1. Paste all of this into a new project at https://script.google.com (signed in as the club's Google account).
// 2. Choose the function "setup" at the top and press Run. Allow it to use Gmail when Google asks.
// From then on it checks every 15 minutes and runs once a day at the time set in the app (or straight away
// after "Run now"). It only looks at SEND Booking emails that arrive from the day you run setup.
const FF = { url: ${JSON.stringify(url)}, anon: ${JSON.stringify(anon)}, key: ${JSON.stringify(key)} };
const DONE_LABEL = 'FF SEND done';

function setup() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('check').timeBased().everyMinutes(15).create();
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('since')) props.setProperty('since', Utilities.formatDate(new Date(), 'Europe/London', 'yyyy/MM/dd'));
  rpc('send_script_config', { p_key: FF.key });   // checks the key works
  Logger.log('Set up. SEND Booking emails from ' + props.getProperty('since') + ' on will be handled.');
}

function check() {
  const cfg = rpc('send_script_config', { p_key: FF.key });
  if (cfg.due) runNow(cfg);
}

function runNow(cfg) {
  cfg = cfg || rpc('send_script_config', { p_key: FF.key });
  const since = PropertiesService.getScriptProperties().getProperty('since') || Utilities.formatDate(new Date(), 'Europe/London', 'yyyy/MM/dd');
  const label = GmailApp.getUserLabelByName(DONE_LABEL) || GmailApp.createLabel(DONE_LABEL);
  const threads = GmailApp.search('subject:"SEND Booking" -label:"' + DONE_LABEL + '" after:' + since, 0, 100);
  const found = [];
  threads.forEach(t => {
    const m = t.getMessages()[0];
    const p = parseSendEmail(m.getSubject(), m.getPlainBody());
    if (p) found.push(Object.assign(p, { thread: t, when: m.getDate() }));
  });
  if (!found.length) { rpc('send_log', { p_key: FF.key, p_items: [], p_result: 'No new SEND bookings' }); return; }
  const info = rpc('send_orders', { p_key: FF.key, p_refs: found.map(f => ({ club: f.club, number: f.number })) });
  const items = []; let emailed = 0, waiting = 0, failed = 0;
  found.forEach((f, i) => {
    const o = info[i] || {};
    if (o.done) { f.thread.addLabel(label); return; }
    const base = { site: o.site || '', number: f.number, order_id: o.order_id, parent: o.parent, email: o.email, children: o.children, dates: f.dates, ehcp: f.ehcp };
    if (!o.found) {
      // not copied from the website yet (it is copied every morning): try again next time, for up to 3 days
      if (o.site && (Date.now() - f.when.getTime()) > 3 * 864e5) { items.push(Object.assign(base, { emailed: false, error: 'Order not found in the app' })); f.thread.addLabel(label); failed++; }
      else waiting++;
      return;
    }
    if (!o.email) { items.push(Object.assign(base, { emailed: false, error: 'No parent email on the order' })); f.thread.addLabel(label); failed++; return; }
    const club = ((cfg.clubs || []).find(c => c.slug === o.site) || {}).name || f.club;
    const vars = templateVars({ parent: o.parent, children: o.children, number: f.number, club: club, dates: f.dates, ehcp: f.ehcp });
    try {
      GmailApp.sendEmail(o.email, fillTemplate(cfg.subject, vars), fillTemplate(cfg.body, vars), { name: club });
      items.push(Object.assign(base, { emailed: true })); emailed++;
    } catch (e) { items.push(Object.assign(base, { emailed: false, error: String(e.message || e).slice(0, 200) })); failed++; }
    f.thread.addLabel(label);
  });
  const result = emailed + ' parent' + (emailed === 1 ? '' : 's') + ' emailed' + (waiting ? ', ' + waiting + ' waiting for the order to reach the app' : '') + (failed ? ', ' + failed + ' not sent' : '');
  rpc('send_log', { p_key: FF.key, p_items: items, p_result: result });
}

function rpc(name, body) {
  const r = UrlFetchApp.fetch(FF.url + '/rest/v1/rpc/' + name, { method: 'post', contentType: 'application/json',
    headers: { apikey: FF.anon, Authorization: 'Bearer ' + FF.anon }, payload: JSON.stringify(body), muteHttpExceptions: true });
  if (r.getResponseCode() >= 300) throw new Error(name + ': ' + r.getContentText());
  const t = r.getContentText();
  return t ? JSON.parse(t) : null;
}

${parseSendEmail.toString()}

${fillTemplate.toString()}

${templateVars.toString()}
`;
}
