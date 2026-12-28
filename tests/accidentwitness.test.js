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
