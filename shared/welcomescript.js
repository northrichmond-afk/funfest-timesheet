// The automatic welcome email ("Fun Fest Important Information" with the family's QR code): the Google Apps Script that
// runs in each club's Google account (Setup › Email › Automatic emails › Welcome email makes it, with the club's key),
// and the functions that write the email, which go into the script as they are (no imports) and are tested against
// the app's own renderTemplate in tests/welcome.test.js. Database side: supabase/056_welcome_email.sql.

/** Replace {name}; unknown or empty ones are left as they are. */
export function wsFill(text, vars) {
  return String(text == null ? '' : text).replace(/\{([a-z_]+)\}/g, (m, k) => (k in vars && vars[k] != null ? String(vars[k]) : m));
}
/** Fill, leaving out lines whose {placeholders} are all empty. */
export function wsFillLines(text, vars) {
  return String(text == null ? '' : text).split('\n').filter(line => {
    const keys = [...line.matchAll(/\{([a-z_]+)\}/g)].map(m => m[1]).filter(k => k in vars);
    return !keys.length || keys.some(k => String(vars[k] == null ? '' : vars[k]).trim());
  }).map(line => wsFill(line, vars)).join('\n');
}
/** Plain text as HTML: line breaks kept, links clickable. */
export function wsHtml(text) {
  const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;white-space:pre-wrap">'
    + esc(text).replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)]/g, u => '<a href="' + u + '">' + u + '</a>') + '</div>';
}
/**
 * The email for one family. cfg = welcome_pending()'s answer, def = the standard wording { subject, body, signature, logo }.
 * Returns { subject, text, html }; '%%QRCODE%%' marks where the QR picture goes.
 */
export function wsEmail(cfg, def) {
  const c = cfg.club || {}, d = c.details || {}, own = cfg.templates || {};
  const pick = (k, f) => (own[k] && String(own[k][f] || '').trim() ? own[k][f] : null);
  const clubBody = String(d.welcomeBody || '').trim() ? d.welcomeBody : null;   // the club's own wording (Edit club › Parent information)
  const subjectT = (clubBody && String(d.welcomeSubject || '').trim()) || pick('parent_info', 'subject') || def.subject;
  const bodyT = clubBody || pick('parent_info', 'body') || def.body, sigT = pick('signature', 'body') || def.signature;
  const site = String(c.website || '').replace(/\/+$/, '');
  const vars = {
    brand: cfg.brand || 'Fun Fest', qr_code: '%%QRCODE%%', club: c.name || cfg.brand || '', venue: d.venue || c.premises || '', whatsapp: d.whatsapp || '',
    hours_phone: d.hoursPhone || d.phone || '', club_email: d.email || '', club_website: site ? site + '/' : '',
    signed_by: d.signName || '', signer_role: d.signRole || '', club_phone: d.phone || cfg.business_phone || '',
  };
  const body = wsFillLines(bodyT, vars).replace(/\s+$/, ''), sig = wsFillLines(sigT, vars).trim();
  const text = sig ? body + '\n\n' + sig : body;
  const logo = cfg.logo_off ? '' : (cfg.logo || def.logo || '');
  const html = wsHtml(text).replace('%%QRCODE%%', '<img src="cid:qrcode" alt="Your QR check-in code" width="200" style="display:block;width:200px;height:200px;margin:8px 0">')
    + (logo ? '<div><img src="' + logo + '" alt="logo" width="150" style="display:block;width:150px;max-width:150px;height:auto;border:0;margin:18px 0 0"></div>' : '');
  return { subject: wsFill(subjectT, vars), text: text.replace('%%QRCODE%%', '(Your QR code is attached to this email.)'), html };
}

/** Steps 3–7: adding the script in the club's Google account (shown by “❓ How to add it”). */
export function howToSteps(clubName, account) {
  return [
    `Go to <a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">script.google.com</a>, signed in as <b>${account}</b>. The emails come from whichever account you are signed in as: if you use several Google accounts, check the picture at the top right.`,
    `Delete the sample code that is there, paste the script (<b>Make the script</b> › <b>Copy the script</b>) and save with Ctrl+S (Cmd+S on a Mac). Name the project “${clubName} welcome email”.`,
    'In the list of functions at the top, choose <b>setup</b>, then press <b>▶ Run</b>.',
    'Google asks for permission: <b>Review permissions</b> › choose the club’s account › <b>Allow</b>. If it says “Google hasn’t verified this app”, click <b>Advanced</b> › <b>Go to … (unsafe)</b>: that is normal for your own script.',
    `The log at the bottom says “Set up for ${clubName}…”. From then on it runs every hour by itself, and <b>Last run</b> here shows what it did.`,
  ].map((t, i) => `<li value="${i + 3}">${t}</li>`).join('');
}

/** The whole Apps Script, ready to paste into script.google.com (the key is only shown to the admin). */
export function welcomeScript({ url, anon, key, club, clubName, def, qrLib }) {
  return `// ${clubName}: automatic welcome email (Fun Fest Important Information + QR code). Made by the Fun Fest Hub app,
// Setup › Email › Automatic emails › Welcome email.
// 1. Paste all of this into a new project at https://script.google.com, signed in as ${clubName}'s Google account
//    (the emails are sent from it).
// 2. Choose "setup" at the top and press Run. Allow it to use Gmail and connect to an external service when Google asks.
// From then on it runs every hour: each new family with a booking at ${clubName} gets the email once, with their QR code.
// The switch in the app turns it on and off; the wording is the app's (Setup › Email › Templates).
const FF = { url: ${JSON.stringify(url)}, anon: ${JSON.stringify(anon)}, key: ${JSON.stringify(key)}, club: ${JSON.stringify(club)} };
const DEF = ${JSON.stringify(def)};

function setup() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('run').timeBased().everyHours(1).create();
  const cfg = rpc('welcome_pending', { p_key: FF.key });   // checks the key works
  Logger.log('Set up for ' + (cfg.club && cfg.club.name) + '. Switched ' + (cfg.on ? 'on' : 'off') + ' in the app; ' + cfg.families.length + ' to send now.');
}

function run() {
  const cfg = rpc('welcome_pending', { p_key: FF.key });
  if (!cfg.on) { rpc('welcome_done', { p_key: FF.key, p_items: [], p_result: 'Switched off in the app' }); return; }
  const items = []; let sent = 0, failed = 0;
  (cfg.families || []).forEach(f => {
    try {
      const m = wsEmail(cfg, DEF);
      const qr = qrcode(0, 'M'); qr.addData('FFH:' + f.code); qr.make();
      const b64 = qr.createDataURL(8, 32).split(',')[1];
      const img = Utilities.newBlob(Utilities.base64Decode(b64), 'image/gif', 'check-in-code.gif');
      GmailApp.sendEmail(f.email, m.subject, m.text, { htmlBody: m.html, inlineImages: { qrcode: img }, attachments: [img.copyBlob()], name: (cfg.club && cfg.club.name) || cfg.brand });
      items.push({ family_key: f.family_key, email: f.email, ok: true }); sent++;
    } catch (e) { items.push({ family_key: f.family_key, email: f.email, ok: false, error: String(e.message || e).slice(0, 200) }); failed++; }
  });
  rpc('welcome_done', { p_key: FF.key, p_items: items, p_result: sent + ' sent' + (failed ? ', ' + failed + ' not sent' : '') });
}

function rpc(name, body) {
  const r = UrlFetchApp.fetch(FF.url + '/rest/v1/rpc/' + name, { method: 'post', contentType: 'application/json',
    headers: { apikey: FF.anon, Authorization: 'Bearer ' + FF.anon }, payload: JSON.stringify(body), muteHttpExceptions: true });
  if (r.getResponseCode() >= 300) throw new Error(name + ': ' + r.getContentText());
  const t = r.getContentText();
  return t ? JSON.parse(t) : null;
}

${wsFill.toString()}

${wsFillLines.toString()}

${wsHtml.toString()}

${wsEmail.toString()}

// QR code generator (qrcode-generator by Kazuhiko Arase, MIT licence)
${qrLib}
`;
}
