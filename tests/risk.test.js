import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { activityKey, uniqueActivities, formsFor, everyDayForms, dayRisks, reviewState, readFileName, formProblem, riskChecks, recordProblem, filedFor, doneFor, templatesFor, filedLate, searchRecords, dayTasks, riskPdf } from '../shared/risk.js';

const sql = readFileSync(new URL('../supabase/105_risk_assessments.sql', import.meta.url), 'utf8');
const names = [...sql.split('insert into activities (name) values')[1].split('on conflict')[0].matchAll(/\('((?:[^']|'')+)'\)/g)].map(m => m[1].replace(/''/g, "'"));
const known = uniqueActivities(names), clubs = [{ slug: 'north', name: 'North Town', label: 'North' }, { slug: 'west', name: 'West Town', label: 'West' }];
const form = (title, x = {}) => ({ id: title, title, activities: [title], clubs: null, every_day: false, review_on: null, archived_at: null, ...x });

test('activities: the same one at another age group or time is one', () => {
  for (const n of ['Around The World', 'Around The World ASC', 'Around the World (Nursery - Yr2)']) assert.equal(activityKey(n), 'around the world');
  assert.equal(activityKey('Track & Field'), activityKey('Track and Field (Nursery-Yr6)'));
  assert.equal(activityKey('Fun Fest Boot Camp (Yrs 3-6)'), activityKey('Fun Fest Bootcamp 15:00-16:30'));
  assert.notEqual(activityKey('Fun Day Friday'), activityKey('Fun Day Friday & Water fight'));
  assert.ok(names.length > 240 && !names.some(n => /auto-draft/i.test(n)));
  assert.equal(new Set(names.map(n => n.toLowerCase())).size, names.length);
  assert.equal(known.filter(a => a.key === 'around the world').length, 1);
});
test('forms: the club’s own and every-club ones, else another club’s, marked', () => {
  const forms = [form('Archery', { clubs: ['west'] }), form('Archery', { id: 'n', clubs: ['north'] }), form('Pottery', { clubs: ['west'] }), form('Hockey', { archived_at: 'x' }), form('Site', { activities: [], every_day: true, clubs: ['north'] })];
  assert.deepEqual(formsFor('Archery', forms, 'north').forms.map(f => f.id), ['n']);
  const p = formsFor('Pottery (yrs 3-6)', forms, 'north'); assert.deepEqual([p.forms.length, p.other], [1, true]);
  assert.deepEqual(formsFor('Hockey', forms, 'north'), { forms: [], other: false });
  assert.deepEqual([everyDayForms(forms, 'north').length, everyDayForms(forms, 'west').length], [1, 0]);
  const d = dayRisks([{ activity: 'Pottery', slot: 'PM', child_id: '1' }, { activity: 'Archery', slot: 'AM', child_id: '1' }, { activity: 'Archery', slot: 'PM', child_id: '2' }, { activity: 'Archery', slot: 'PM', child_id: '1' }, { activity: '', child_id: '3' }], forms, 'north');
  assert.deepEqual(d.map(r => [r.name, r.sessions.join(), r.kids, r.forms.length, r.other]), [['Archery', 'AM,PM', 2, 1, false], ['Pottery', 'PM', 1, 1, true]]);
});
test('templates: only the ones not there yet; another version for one club isn’t ticked', () => {
  const t = (title, acts, clubs = null) => ({ id: title, title, activities: acts, clubs, risks: 1 });
  const all = [t('Archery', ['Archery']), t('Cooks A', ['Creative Cooks', 'Cupcake Heaven'], ['west']), t('Cooks B', ['Creative Cooks', 'Master Chef'], ['north']), t('Gardens A', ['Summer Gardens'], ['north']), t('Gardens B', ['Summer Gardens (Yrs 3-6)'], ['west']), t('Heat Wave', [])];
  const on = forms => templatesFor(all, forms).map(x => `${x.title}:${x.on}`);
  assert.deepEqual(on([]), ['Archery:true', 'Cooks A:true', 'Cooks B:true', 'Gardens A:true', 'Gardens B:false', 'Heat Wave:true']);
  assert.deepEqual(on([form('archery'), form('Mine', { activities: ['Summer Gardens'] }), form('Heat Wave', { archived_at: 'x' })]), ['Cooks A:true', 'Cooks B:true', 'Gardens A:false', 'Gardens B:false', 'Heat Wave:true']);
});
test('files are matched by name', () => {
  const r = f => { const { activities, clubs: c, every_day, old, unknown } = readFileName(f, known, clubs); return [activities.join('|'), c, every_day, old, unknown.length]; };
  assert.deepEqual(r('Archery - West Town.pdf'), ['Archery', ['west'], false, false, 0]);
  assert.deepEqual(r('Lights, Camera, Action - North.doc'), ['Lights, Camera, Action', ['north'], false, false, 0]);
  assert.deepEqual(r('Autumn Gardens + Winter Gardens.pdf'), ['Autumn Gardens|Winter Gardens', null, false, false, 0]);
  assert.deepEqual(r('Sand Fest (Salt Painting) - North Town.pdf'), ['Sand Fest', ['north'], false, false, 0]);
  assert.deepEqual(r('Fun Day Friday & Water fight.pdf')[0], 'Fun Day Friday & Water fight');
  assert.deepEqual(r('Old - Archery - West.docx'), ['Archery', ['west'], false, true, 0]);
  assert.deepEqual(r('Site Risk Assessment - North Town.pdf'), ['', ['north'], true, false, 0]);
  assert.deepEqual(readFileName('Archery - North Town.pdf', known, [{ slug: 'northtown', name: 'Town', label: 'Town' }]).clubs, ['northtown']);
  assert.equal(r('All ball games Risk Assessment.pdf')[4], 1);
  assert.match(formProblem({ title: 'A', unknown: ['X'] }), /X/); assert.equal(formProblem({ title: 'A', clubs: null }), '');
});
test('review dates', () => {
  const s = d => reviewState({ review_on: d }, '2027-01-02');
  assert.deepEqual([s(null), s('2026-12-31'), s('2027-01-31'), s('2027-04-30')], ['none', 'overdue', 'soon', 'ok']);
});

test('filled in on the day: what must be answered, who counts as done, and the search', () => {
  const yes = riskChecks(true).map(q => ({ q, a: 'yes', note: '' }));
  assert.equal(riskChecks(false).length, riskChecks(true).length - 2); assert.equal(riskChecks(true, true).length, riskChecks(true).length);
  assert.deepEqual([filedLate({ day: '2026-12-21', done_at: '2027-01-02T10:00:00Z' }), filedLate({ day: '2026-12-21', done_at: '2026-12-21T23:50:00Z' })], [true, false]);
  assert.equal(recordProblem({ checks: yes, risks: [] }, true), '');
  assert.match(recordProblem({ checks: yes, risks: [] }, false), /at least one risk/);
  assert.match(recordProblem({ checks: [{ q: 'x', a: 'no', note: '' }], risks: [] }, true), /problem/);
  assert.match(recordProblem({ checks: yes, risks: [{ risk: 'Wet grass', level: '', action: 'Moved' }] }, true), /how high/);
  const rec = (id, key, f, t, x) => ({ id, activity_key: key, form_id: f, done_at: t, activity: key, staff_name: 'Ann Example', signers: ['Ann Example', 'Bob Sample'], day: '2026-12-21', risks: [], checks: [], ...x });
  const rs = [rec('1', 'archery', 'f1', '09'), rec('2', 'archery', 'f1', '10', { voided_at: 'x' }), rec('3', 'pottery', null, '11', { risks: [{ risk: 'Hot kiln', level: 'H', action: 'Roped off' }] })];
  assert.equal(filedFor(rs, 'archery', 'f1').id, '1'); assert.equal(filedFor(rs, 'archery', 'f2'), null); assert.equal(filedFor(rs, 'pottery', undefined).id, '3');
  const ids = q => searchRecords(rs, q).map(r => r.id).join('');
  assert.deepEqual([ids(''), ids('kiln'), ids('bob december'), ids('monday archery'), ids('zebra')], ['123', '3', '123', '12', '']);
  const t = dayTasks(dayRisks([{ activity: 'Archery', slot: 'AM' }, { activity: 'Hockey', slot: 'PM' }], [form('Archery'), form('Archery', { id: 'b' })], 'north'), [form('Site')]);
  assert.deepEqual(t.map(x => [x.name, x.form?.id || null]), [['Site', 'Site'], ['Archery', 'Archery'], ['Archery', 'b'], ['Hockey', null]]);
});
test('filled-in assessments as a PDF, and the staff app keeps the files for no signal', () => {
  const texts = []; class Doc { constructor() { return new Proxy(this, { get: (_, k) => (k === 'splitTextToSize' ? t => [t] : (...a) => { if (k === 'text') texts.push(a[0]); }) }); } }
  riskPdf(Doc, [{ activity: 'Archery', day: '2026-12-21', form_title: 'Archery - North', checks: [{ q: 'Area is safe', a: 'no', note: 'Wet' }], risks: [{ risk: 'Wind', level: 'M', action: 'Moved in' }], signatures: [{ name: 'Ann Example', signed_at: '2026-12-21T09:00:00Z', signature: 'data:image/png;base64,AA' }] }], { club: 'North', printed: 'now' });
  const all = texts.join('|'); for (const w of ['Archery: Monday', 'Problem: Wet', 'Medium: Wind', 'Signed: Ann Example']) assert.ok(all.includes(w), w);
  const sw = readFileSync(new URL('../app/sw.js', import.meta.url), 'utf8'); for (const f of ['./risk.js', '../shared/risk.js', '../shared/riskform.js']) assert.ok(sw.includes(`'${f}'`), f);
});

test('a day filed on a form that has since been changed still counts as filed', () => {
  const rec = (form_id, x) => ({ id: form_id, activity_key: 'archery', form_id, form_title: 'Archery', done_at: '2026-12-21T09:00:00Z', ...x }), t = id => ({ key: 'archery', form: { id, title: 'Archery' } });
  const one = [t('v2')]; assert.equal(doneFor([rec('v1')], one[0], one).id, 'v1'); assert.equal(doneFor([rec('v1', { voided_at: 'x' })], one[0], one), null);
  assert.equal(doneFor([rec('v1'), rec('v2')], one[0], one).id, 'v2'); assert.equal(doneFor([rec(null)], one[0], one), null);
  const two = [t('v2'), { key: 'archery', form: { id: 'x', title: 'Archery outdoors' } }]; assert.equal(doneFor([rec('v1')], two[0], two).id, 'v1'); assert.equal(doneFor([rec('v1')], two[1], two), null);
  assert.equal(doneFor([rec('x')], two[0], two), null);
});
