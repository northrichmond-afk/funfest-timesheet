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
/** The new part of a parent's emailed reply: drops quoted lines ("> …"), everything from "On … wrote:" or an
 *  "-----Original Message-----" / "From:" header on, and signature-only tails (pure, tested; also in the script). */
export function replyText(body) {
  const lines = String(body || '').replace(/\r/g, '').split('\n');
  const out = [];
  for (const l of lines) {
    if (/^\s*On .{4,200}wrote:\s*$/i.test(l) || /^-{2,}\s*Original Message/i.test(l) || /^\s*From:\s.+/i.test(l) && out.length) break;
    if (/^\s*>/.test(l)) continue;
    if (/^\s*Sent from my (iPhone|iPad|Android|Samsung|mobile)/i.test(l)) break;
    out.push(l);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
/** Is this email about the child's needs? (its subject, or a reply to our SEND email) (pure, tested). */
export const aboutNeeds = (subject, requestSubject = '') => /\b(send|sen|special needs|medical|medic|medicine|allerg|epi ?pen|asthma|inhaler|ehcp|needs)\b/i.test(String(subject || ''))
  || (() => { const head = String(requestSubject || '').split('{')[0].trim().toLowerCase().slice(0, 40);
    return head.length >= 8 && String(subject || '').toLowerCase().includes(head); })();

export function appsScript({ url, anon, key }) {
  return `// Fun Fest: SEND bookings — emails parents for details (made by the Fun Fest Hub app, Admin › Setup)
// 1. Paste all of this into a new project at https://script.google.com (signed in as the club's Google account).
// 2. Choose the function "setup" at the top and press Run. Allow it to use Gmail when Google asks.
// From then on it checks every 15 minutes and runs once a day at the time set in the app (or straight away
// after "Run now"). It only looks at SEND Booking emails that arrive from the day you run setup.
// Every 15 minutes it also reads emails from parents who were asked for SEND details (about SEND / medical needs,
// or replies to the request) and adds them to the children's records in the app.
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
  try { readReplies(cfg); } catch (e) { Logger.log('Replies: ' + e.message); }
}

// Parents asked for SEND details: their emailed replies (or any email from them about SEND / medical needs) go
// into the children's records in the app. Each email is saved once (the app keeps its message id).
function readReplies(cfg) {
  const parents = rpc('send_parents_waiting', { p_key: FF.key }) || [];
  for (let i = 0; i < parents.length; i += 20) {
    const q = 'from:(' + parents.slice(i, i + 20).join(' OR ') + ') newer_than:60d';
    GmailApp.search(q, 0, 50).forEach(t => t.getMessages().forEach(m => {
      const from = (m.getFrom().match(/<([^>]+)>/) || [null, m.getFrom()])[1].trim().toLowerCase();
      if (parents.indexOf(from) < 0 || !aboutNeeds(m.getSubject(), cfg.subject)) return;
      const text = replyText(m.getPlainBody());
      if (text) rpc('send_reply_save', { p_key: FF.key, p_msg_id: m.getId(), p_from: from, p_subject: m.getSubject(), p_text: text, p_received_at: m.getDate().toISOString() });
    }));
  }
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

${replyText.toString()}

const aboutNeeds = ${aboutNeeds.toString()};
`;
}
