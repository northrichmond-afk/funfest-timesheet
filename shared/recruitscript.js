// Recruitment emails loaded automatically: the Google Apps Script that runs in the club's Google account
// (Setup › Recruitment › Automatic recruitment emails makes it, with the franchisee's key), and the small functions
// it uses (pure, tested in tests/recruitscript.test.js). Database side: supabase/078_recruit_inbox.sql.
import { replyText } from './sendscript.js';

/** A reply to the app's "Reference request: <name>" email (not our own request). */
export const isRefReply = subject => /reference request\s*:/i.test(String(subject || ''));

/** "Fun Fest Recruitment" emails from the website's form: Name / Email / Phone lines → { name, email, phone } or null. */
export function parseWebsiteForm(body) {
  const t = String(body || '').replace(/\r/g, '');
  const v = re => { const m = re.exec(t); return m ? m[1].trim() : ''; };
  const email = v(/^\s*e-?mail(?: address)?\s*:\s*(\S+@\S+)/im).replace(/[<>()]/g, '');
  if (!email) return null;
  const name = v(/^\s*(?:full\s+)?name\s*:\s*(.+)$/im) || [v(/^\s*first\s*name\s*:\s*(.+)$/im), v(/^\s*(?:last\s*name|surname)\s*:\s*(.+)$/im)].filter(Boolean).join(' ');
  return { name, email: email.toLowerCase(), phone: v(/^\s*(?:phone|mobile|telephone|tel|contact number)[^:\n]*:\s*(.+)$/im) };
}

/** An email with a CV attached (a file named CV / résumé, or a job email with a document attached). */
export function isCvEmail(subject, fileNames = []) {
  const files = (fileNames || []).filter(n => /\.(pdf|docx?|odt|rtf|pages)$/i.test(n));
  if (!files.length) return false;
  if (files.some(n => /\b(cv|resume|résumé|curriculum)\b/i.test(n.replace(/[_\-.]+/g, ' ')))) return true;
  return /\b(cv|resume|résumé|job|vacanc\w*|position|role|apply|applying|application|work|employment|play ?worker|play ?leader)\b/i.test(String(subject || ''))
    && !/\b(invoice|receipt|order|booking|payment|statement|remittance|reference request)\b/i.test(String(subject || ''));
}

/** "Name <a@b.c>" → { name, email }. */
export function splitFrom(from) {
  const s = String(from || '').trim();
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(s);
  return m ? { name: m[1].trim(), email: m[2].trim().toLowerCase() } : { name: '', email: s.toLowerCase() };
}

/** A Google Form answer [{q, a}] → { name, email, phone } from the questions' titles. */
export function formFields(qas = []) {
  const find = (re, not) => (qas.find(x => re.test(x.q) && !(not && not.test(x.q)) && String(x.a || '').trim()) || {}).a || '';
  const email = String(find(/e-?mail/i) || '').trim().toLowerCase();
  const full = find(/^(full\s+)?name\b|your name|applicant.?s name|name in full/i, /school|referee|company|employer|emergency|next of kin|contact|parent/i);
  const first = find(/first\s*name|forename|given name/i), last = find(/surname|last\s*name|family name/i);
  return { name: String(full || [first, last].filter(Boolean).join(' ')).trim(), email, phone: String(find(/phone|mobile|telephone|contact number/i, /referee|emergency|next of kin/i) || '').trim() };
}

/** The answers as a text file's contents. */
export const answersText = (title, qas = [], when = '') => `${title}${when ? `\n${when}` : ''}\n\n${qas.map(x => `${x.q}\n${String(x.a ?? '').trim() || '—'}`).join('\n\n')}\n`;

/** The whole Apps Script, ready to paste into script.google.com (the key is only ever shown to the admin). */
export function recruitScript({ url, anon, key }) {
  return `// Fun Fest Hub: recruitment emails (made by the Fun Fest Hub app, Setup › Recruitment)
// 1. Paste all of this into a new project at https://script.google.com, signed in as the club's Google account
//    (the one that sends the reference requests and gets the applications).
// 2. Choose the function "setup" at the top and press Run. Allow it to use Gmail, Drive and Forms when Google asks.
// From then on it checks every 15 minutes:
//  • replies to "Reference request: <name>" → the reference is marked received in the app, with the email and any file;
//  • new answers to your Google Form "Application for Employment…", "Fun Fest Recruitment" emails from the website
//    and emails with a CV attached → a new person on Employees › Pending, with the answers / CV in their files.
// Applications count from the day you run setup; reference replies from the last 4 months.
const FF = { url: ${JSON.stringify(url)}, anon: ${JSON.stringify(anon)}, key: ${JSON.stringify(key)} };
const MAX_FILE = 5 * 1024 * 1024;

function setup() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('check').timeBased().everyMinutes(15).create();
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('since')) props.setProperty('since', String(Date.now()));
  rpc('recruit_config', { p_key: FF.key });   // checks the key works
  Logger.log('Set up. Applications from ' + new Date(+props.getProperty('since')) + ' on will be added to Employees › Pending.');
  check();
}

function check() {
  const cfg = rpc('recruit_config', { p_key: FF.key });
  const seen = {}; (cfg.seen || []).forEach(id => { seen[id] = true; });
  const since = +(PropertiesService.getScriptProperties().getProperty('since') || Date.now());
  const n = { refs: 0, apps: 0, other: 0 }, errors = [];
  const step = (name, fn) => { try { fn(); } catch (e) { errors.push(name + ': ' + String(e.message || e).slice(0, 150)); } };
  step('references', () => references(seen, n));
  step('form', () => formAnswers(seen, since, n));
  step('website', () => websiteForms(seen, since, n));
  step('cv', () => cvEmails(seen, since, n));
  const result = n.refs + ' reference' + (n.refs === 1 ? '' : 's') + ', ' + n.apps + ' application' + (n.apps === 1 ? '' : 's') + (n.other ? ', ' + n.other + ' not matched' : '') + (errors.length ? '. ' + errors.join('; ') : '');
  rpc('recruit_done', { p_key: FF.key, p_result: result });
}

const me = () => Session.getEffectiveUser().getEmail().toLowerCase();
const fromOf = m => splitFrom(m.getFrom());
const day = d => Utilities.formatDate(d, 'Europe/London', 'yyyy/MM/dd');
const textFile = (name, text, kind) => ({ name: name, type: 'text/plain', kind: kind, b64: Utilities.base64Encode(text, Utilities.Charset.UTF_8) });
function files(m, kind) {
  return m.getAttachments({ includeInlineImages: false }).filter(a => a.getSize() <= MAX_FILE
    && (/\\.(pdf|docx?|odt|rtf|txt|pages)$/i.test(a.getName()) || (/^image\\//.test(a.getContentType()) && a.getSize() > 60000)))
    .map(a => ({ name: a.getName(), type: a.getContentType(), kind: kind, b64: Utilities.base64Encode(a.getBytes()) }));
}

// Referees' replies to "Reference request: <name>"
function references(seen, n) {
  GmailApp.search('subject:"Reference request" -from:me newer_than:120d', 0, 100).forEach(t => t.getMessages().forEach(m => {
    if (seen[m.getId()] || !isRefReply(m.getSubject())) return;
    const f = fromOf(m); if (f.email === me()) return;
    const text = replyText(m.getPlainBody());
    const att = files(m, 'Reference');
    const all = (text ? [textFile('Reference email from ' + (f.name || f.email) + ' (' + day(m.getDate()).replace(/\\//g, '-') + ').txt', 'From: ' + m.getFrom() + '\\nDate: ' + m.getDate() + '\\nSubject: ' + m.getSubject() + '\\n\\n' + text, 'Reference')] : []).concat(att);
    const r = rpc('recruit_reference', { p_key: FF.key, p_msg_id: m.getId(), p_from: f.email, p_subject: m.getSubject(), p_text: text, p_received_at: m.getDate().toISOString(), p_files: all });
    seen[m.getId()] = true;
    if (r && r.outcome === 'reference received') n.refs++; else if (r && r.outcome === 'not matched') n.other++;
  }));
}

// Answers to the club's Google Form(s) "Application for Employment…"
function formAnswers(seen, since, n) {
  const it = DriveApp.searchFiles('title contains "Application for Employment" and mimeType = "application/vnd.google-apps.form" and trashed = false');
  while (it.hasNext()) {
    const file = it.next(); let form;
    try { form = FormApp.openById(file.getId()); } catch (e) { continue; }
    form.getResponses(new Date(since)).forEach(r => {
      const id = 'form:' + r.getId(); if (seen[id]) return;
      const qas = r.getItemResponses().map(x => ({ q: x.getItem().getTitle(), a: [].concat(x.getResponse()).join(', ') }));
      const f = formFields(qas); if (!f.email && r.getRespondentEmail) f.email = String(r.getRespondentEmail() || '').toLowerCase();
      const when = r.getTimestamp();
      const out = rpc('recruit_application', { p_key: FF.key, p_msg_id: id, p_source: 'google form', p_name: f.name, p_email: f.email, p_phone: f.phone,
        p_subject: form.getTitle(), p_received_at: when.toISOString(), p_files: [textFile('Application form answers (' + day(when).replace(/\\//g, '-') + ').txt', answersText(form.getTitle(), qas, String(when)), 'Application')] });
      seen[id] = true;
      if (out && /applicant|existing/.test(out.outcome)) n.apps++; else n.other++;
    });
  }
}

// "Fun Fest Recruitment" emails from the website's form
function websiteForms(seen, since, n) {
  GmailApp.search('subject:"Fun Fest Recruitment" after:' + day(new Date(since - 864e5)), 0, 50).forEach(t => t.getMessages().forEach(m => {
    if (seen[m.getId()] || m.getDate().getTime() < since) return;
    const p = parseWebsiteForm(m.getPlainBody()); if (!p) return;
    const out = rpc('recruit_application', { p_key: FF.key, p_msg_id: m.getId(), p_source: 'website', p_name: p.name, p_email: p.email, p_phone: p.phone,
      p_subject: m.getSubject(), p_received_at: m.getDate().toISOString(), p_files: [textFile('Website recruitment form (' + day(m.getDate()).replace(/\\//g, '-') + ').txt', m.getPlainBody(), 'Application')].concat(files(m, 'CV')) });
    seen[m.getId()] = true;
    if (out && /applicant|existing/.test(out.outcome)) n.apps++; else n.other++;
  }));
}

// Emails with a CV attached
function cvEmails(seen, since, n) {
  GmailApp.search('has:attachment -from:me -subject:"Reference request" -subject:"Fun Fest Recruitment" after:' + day(new Date(since - 864e5)), 0, 100).forEach(t => t.getMessages().forEach(m => {
    if (seen[m.getId()] || m.getDate().getTime() < since) return;
    const names = m.getAttachments({ includeInlineImages: false }).map(a => a.getName());
    if (!isCvEmail(m.getSubject(), names)) return;
    const f = fromOf(m); if (f.email === me()) return;
    const text = replyText(m.getPlainBody());
    const out = rpc('recruit_application', { p_key: FF.key, p_msg_id: m.getId(), p_source: 'cv', p_name: f.name, p_email: f.email, p_phone: '',
      p_subject: m.getSubject(), p_received_at: m.getDate().toISOString(),
      p_files: files(m, 'CV').concat(text ? [textFile('Application email (' + day(m.getDate()).replace(/\\//g, '-') + ').txt', 'From: ' + m.getFrom() + '\\nSubject: ' + m.getSubject() + '\\n\\n' + text, 'Application')] : []) });
    seen[m.getId()] = true;
    if (out && /applicant|existing/.test(out.outcome)) n.apps++; else n.other++;
  }));
}

function rpc(name, body) {
  const r = UrlFetchApp.fetch(FF.url + '/rest/v1/rpc/' + name, { method: 'post', contentType: 'application/json',
    headers: { apikey: FF.anon, Authorization: 'Bearer ' + FF.anon }, payload: JSON.stringify(body), muteHttpExceptions: true });
  if (r.getResponseCode() >= 300) throw new Error(name + ': ' + r.getContentText());
  const t = r.getContentText();
  return t ? JSON.parse(t) : null;
}

const isRefReply = ${isRefReply.toString()};
const formFields = ${formFields.toString()};
const answersText = ${answersText.toString()};
${parseWebsiteForm.toString()}
${isCvEmail.toString()}
${splitFrom.toString()}
${replyText.toString()}
`;
}
