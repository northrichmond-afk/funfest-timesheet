import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { VIEWS, bodyMapHTML, viewSVG, cleanMarks, toggleMark } from '../shared/bodymap.js';

test('body map: every picture of the Body Map form is there', () => {
  assert.deepEqual(VIEWS.map(v => v.id), ['body', 'head_front_back', 'head_sides', 'hands_back', 'palms', 'feet_outer', 'feet_inner', 'feet_top_soles']);
  for (const v of VIEWS) assert.ok(existsSync(new URL(`../shared/bodymap/${v.file}`, import.meta.url)), v.file);
});

test('body map: marks stay on a known picture, inside it, and a tap on a dot removes it', () => {
  assert.deepEqual(cleanMarks([{ v: 'body', x: 10.4, y: 20.6 }, { v: 'nope', x: 5, y: 5 }, { v: 'feet_inner', x: 5, y: 999 }, { x: 1, y: 1 }, null]), [{ v: 'body', x: 10, y: 21 }]);
  assert.deepEqual(cleanMarks('nope'), []);
  let m = toggleMark([], 'body', 100, 120);
  m = toggleMark(m, 'palms', 300, 200);
  m = toggleMark(m, 'palms', 100, 120);   // same spot, other picture: a new dot
  assert.equal(m.length, 3);
  m = toggleMark(m, 'body', 108, 126);    // near the first dot: removes it
  assert.deepEqual(m.map(p => p.v), ['palms', 'palms']);
});

test('body map: only the marked pictures are shown, dots numbered across the map', () => {
  const marks = [{ v: 'body', x: 100, y: 120 }, { v: 'palms', x: 300, y: 80 }, { v: 'body', x: 400, y: 300 }];
  const html = bodyMapHTML(marks);
  assert.match(html, />Body</);
  assert.match(html, />Palms</);
  assert.doesNotMatch(html, />Head</);
  const svg = viewSVG('body', marks);
  assert.equal((svg.match(/data-mark=/g) || []).length, 2);
  assert.match(svg, />3</);   // the third mark keeps its number on the body picture
  assert.equal((bodyMapHTML([], { all: true }).match(/<figure/g) || []).length, 8);
});
