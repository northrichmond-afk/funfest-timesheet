import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { witnessToAsk, witnessCard, witnessItem } from '../shared/accidents.js';
import { renderTemplate } from '../shared/templates.js';
import { notificationsHTML } from '../shared/notifications.js';

const staff = [{ id: 'a', name: 'Ann Example', status: 'active' }, { id: 'b', name: 'Bob Example', status: 'active' }, { id: 'c', name: 'Cat Example', status: 'archived' }];

test('ask staff to sign: suggests the person on the form who can still sign in', () => {
  assert.equal(witnessToAsk({ witnesses: 'bob example', reported_by: 'a' }, staff), 'b');
  assert.equal(witnessToAsk({ staff_ids: ['c', 'a'], witnesses: 'Cat Example, Ann Example' }, staff), 'a');
  assert.equal(witnessToAsk({ witness_asked_id: 'a', staff_ids: ['b'] }, staff), 'a');
  assert.equal(witnessToAsk({ witnesses: 'Someone Else' }, staff), '');
});

test('the email to staff says where and how, never the child', () => {
  const m = renderTemplate('accident_witness', { first_name: 'Ann', date: '23rd December 2026', club: 'Test Club', app_link: 'https://x/app/' });
  assert.match(m.text, /https:\/\/x\/app\//); assert.match(m.text, /from home/); assert.doesNotMatch(`${m.subject}${m.text}`, /\{|child/i);
});

test('staff app: the card and the bell item', () => {
  assert.equal(witnessCard([]), '');
  const f = [{ id: 'f1', child_name: 'Sam <Test>', club: 'Richmond', occurred_at: '2026-12-23T10:00:00Z' }];
  assert.match(witnessCard(f), /data-witness="f1"/); assert.match(witnessCard(f), /Sam &lt;Test&gt;/);
  assert.match(notificationsHTML([witnessItem(f)]), /data-go="witness">Open the accident form/);
});

test('migration 101: staff never get the parent’s or the manager’s part', () => {
  const sql = readFileSync(new URL('../supabase/101_accident_witness.sql', import.meta.url), 'utf8');
  const fn = sql.slice(sql.indexOf('function staff_witness_forms'), sql.indexOf('function staff_witness_sign'));
  assert.doesNotMatch(fn, /parent_|manager_|office_action|_reportable/);
});

test('staff corrections: only what changed, never the name or date of birth; admins see the answers before', async () => {
  const { changedAnswers, witnessChanges, accidentFormHTML, WITNESS_FIXED } = await import('../shared/accidents.js');
  const b = { child_name: 'A', location: null, first_aid: 'ice', head_info_shared: false, body_map: [] };
  assert.deepEqual(changedAnswers(b, { ...b }), {});
  assert.deepEqual(changedAnswers(b, { ...b, child_name: 'B', date_of_birth: '2020-01-01', location: 'Hall', body_map: [{ v: 'body', x: 1, y: 2 }] }), { location: 'Hall', body_map: [{ v: 'body', x: 1, y: 2 }] });
  const html = accidentFormHTML({ child_name: 'A' }, { clubs: false, skip: WITNESS_FIXED });
  assert.doesNotMatch(html, /name="(child_name|date_of_birth|manager_name|club)"/); assert.match(html, /name="what_happened"/);
  const [c] = witnessChanges({ witness_changes: [{ at: '2026-12-28T10:00:00Z', by: 's1', before: { first_aid: null, head_info_shared: false } }] });
  assert.deepEqual(c.items.map(i => i[1]), ['(empty)', 'No']); assert.deepEqual(witnessChanges({}), []);
});

test('the parent’s email has the link; their page is private and read only', () => {
  const m = renderTemplate('accident_sign', { first_name: 'Pat', child: 'Sam', date: '23rd December 2026', sign_link: 'LINK', until: '10 January 2027' });
  assert.match(m.text, /LINK/); assert.doesNotMatch(m.text, /\{/);
  const page = readFileSync(new URL('../app/parent/index.html', import.meta.url), 'utf8'), js = readFileSync(new URL('../app/parent/parent.js', import.meta.url), 'utf8');
  assert.match(page, /noindex/); assert.match(page, /no-referrer/); assert.doesNotMatch(js, /accidentFormHTML|p_changes/);
  const sql = readFileSync(new URL('../supabase/102_accident_parent_link.sql', import.meta.url), 'utf8');
  const form = sql.slice(sql.indexOf('function accident_form_json'), sql.indexOf('function staff_witness_forms'));
  assert.doesNotMatch(form, /parent_|manager_|office_action|_reportable|_signature/);
});
