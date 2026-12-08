import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appFormHTML, readAppForm, appMissing, appViewHTML, refFormHTML, readRefForm, refMissing, refTicks, refConcerns, refViewHTML, REF_QUESTIONS } from '../shared/recruitment.js';

// A tiny stand-in for the browser: the form's inputs and text areas, read from the HTML
const unesc = x => x.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
function doc(html) {
  const els = [];
  for (const m of html.matchAll(/<input\b([^>]*)>|<textarea\b([^>]*)>([\s\S]*?)<\/textarea>/g)) {
    const attrs = m[1] ?? m[2];
    const at = k => { const r = attrs.match(new RegExp(`\\b${k}="([^"]*)"`)); return r ? unesc(r[1]) : undefined; };
    const type = m[1] !== undefined ? (at('type') || 'text') : 'textarea';
    els.push({ name: at('name') || '', type, value: m[1] !== undefined ? (at('value') ?? (type === 'radio' || type === 'checkbox' ? 'on' : '')) : unesc(m[3]), checked: /\bchecked\b/.test(attrs) });
  }
  const form = { querySelectorAll: () => els };
  return { querySelector: () => form };
}

const sample = {
  job_title: 'Playworker', full_name: 'Sam Example', address: '1 Test Road', mobile: '07000 000000', email: 'sam@example.com',
  email_ok: 'Yes', history: [{ employer: 'Acme Ltd', dates: '2020-2024', job: 'Assistant', reason: 'Moved' }],
  quals: [{ qualification: 'Level 3 Childcare', grade: 'Pass', date: '2019' }], training: [],
  referees: [{ name: 'Ref One', email: 'one@example.com', organisation: 'Acme Ltd' }, { name: 'Ref Two', email: 'two@example.com' }, { name: 'Ref Three', email: 'three@example.com' }],
  convictions: 'No', consent: [true, true, true], name_caps: 'SAM EXAMPLE',
};

test('application form: every answer comes back the same after filling in', () => {
  const d = readAppForm(doc(appFormHTML(sample)).querySelector('#appForm'));
  assert.equal(d.full_name, 'Sam Example');
  assert.equal(d.email_ok, 'Yes');
  assert.deepEqual(d.history, [{ employer: 'Acme Ltd', dates: '2020-2024', job: 'Assistant', reason: 'Moved' }]);
  assert.equal(d.quals[0].qualification, 'Level 3 Childcare');
  assert.deepEqual(d.training, []);
  assert.equal(d.referees[1].email, 'two@example.com');
  assert.equal(d.referees[2].email, 'three@example.com');
  assert.deepEqual(d.consent, [true, true, true]);
  assert.deepEqual(appMissing(d, true), []);
});

test('application form: what is missing before it can be sent', () => {
  const d = readAppForm(doc(appFormHTML({ full_name: 'Sam', convictions: 'Yes' })).querySelector('#appForm'));
  const m = appMissing(d, false).join('; ');
  for (const x of ['address', 'mobile', 'email', 'first referee', 'second referee', 'third referee', 'caution or conviction', 'data protection', 'capitals', 'signature']) assert.match(m, new RegExp(x));
});

test('application view escapes what applicants type', () => {
  const html = appViewHTML({ ...sample, full_name: '<script>x</script>' }, { submittedAt: '2026-12-05T10:00:00Z' });
  assert.ok(!html.includes('<script>x'));
  assert.match(html, /Sam Example|&lt;script&gt;/);
});

test('reference form: answers, missing details, concerns', () => {
  const page = doc(refFormHTML({ applicant: 'Sam Example', post: 'Playworker' }));
  const a = readRefForm(page.querySelector('#refForm'));
  assert.equal(a.applicant, 'Sam Example');
  assert.match(refMissing(a, false).join('; '), /question 2.*question 9.*name.*signature/);
  const ok = { name: 'R', position: 'Manager', how_know: 'Line manager', q2: 'No', q3: 'No', q4: 'No', q5: 'No', q9: 'Yes' };
  assert.deepEqual(refMissing(ok, true), []);
  assert.match(refMissing({ ...ok, q3: 'Yes' }, true).join(), /details for question 3/);
  assert.deepEqual(refConcerns({ ...ok, q3: 'Yes', q9: 'No' }), [3, 9]);
  assert.equal(REF_QUESTIONS.length, 9);
  assert.match(refViewHTML(ok, { referee: { name: 'R' } }), /Manager/);
});

test('reference ticks: 3 needed', () => {
  assert.equal(refTicks([]).label, '○○○ 0/3');
  const t = refTicks([{ submitted_at: 'x' }, { sent_at: 'y' }, { submitted_at: 'z' }]);
  assert.equal(t.label, '✓✓○ 2/3'); assert.equal(t.sent, 1); assert.equal(t.complete, false);
  assert.equal(refTicks([{ submitted_at: 1 }, { submitted_at: 1 }, { submitted_at: 1 }, { submitted_at: 1 }]).complete, true);
});
