import test from 'node:test';
import assert from 'node:assert/strict';
import * as Q from '../js/core/queue.js';
import * as F from '../js/core/fsrs.js';

const now = new Date(2026, 11, 26, 9, 0).getTime();
const items = (n) => Array.from({ length: n }, (_, i) => String(i + 1));
const deck = (id, lang, focus, n = 50) => ({ id, kind: 'lang', lang, focus, items: items(n) });
const S = { minutes: 20, maxNew: 15, listen: true, recall: true };

test('new sentences come only from focus languages, shared evenly', () => {
  const q = Q.buildDaily([deck('lang:ko', 'ko', true), deck('lang:ja', 'ja', true), deck('lang:es', 'es', false)], {}, now, S);
  const by = {};
  q.list.forEach((e) => (by[e.deck] = (by[e.deck] || 0) + 1));
  assert.equal(q.fresh, 15);
  assert.ok(Math.abs(by['lang:ko'] - by['lang:ja']) <= 1);
  assert.equal(by['lang:es'], undefined);
});

test('a heavy review load cuts new cards and is flagged', () => {
  const cards = {};
  for (let i = 1; i <= 200; i++) cards[Q.key('lang:ko', String(i), 'r')] = { st: 'review', s: 2, d: 5, ivl: 2, due: now - 1, last: now - 2 * F.DAY, reps: 2 };
  const q = Q.buildDaily([deck('lang:ko', 'ko', true, 300)], cards, now, S);
  assert.equal(q.due, 200);
  assert.equal(q.fresh, 0);
  assert.equal(q.overloaded, true);
});

test('listening and recall cards open only after recognition is solid', () => {
  const cards = {
    [Q.key('lang:ko', '1', 'r')]: { st: 'review', s: 10, d: 5, ivl: 10, due: now + F.DAY, last: now - F.DAY, reps: 3 },
    [Q.key('lang:ko', '2', 'r')]: { st: 'review', s: 1, d: 5, ivl: 1, due: now + F.DAY, last: now - F.DAY, reps: 1 },
  };
  const q = Q.buildDaily([deck('lang:ko', 'ko', true, 2)], cards, now, S);
  const types = q.list.map((e) => e.item + e.type);
  assert.ok(types.includes('1l'));
  assert.ok(!types.includes('2l'));
  assert.ok(!types.includes('1p'));
});

test('reviews alternate between languages', () => {
  const cards = {};
  for (const l of ['ko', 'ja']) for (let i = 1; i <= 4; i++) cards[Q.key('lang:' + l, String(i), 'r')] = { st: 'review', s: 3, d: 5, ivl: 3, due: now - i, last: now - 3 * F.DAY, reps: 2 };
  const q = Q.buildDaily([deck('lang:ko', 'ko', false, 4), deck('lang:ja', 'ja', false, 4)], cards, now, S);
  for (let i = 1; i < q.list.length; i++) assert.notEqual(q.list[i].deck, q.list[i - 1].deck);
});

test('knowledge cards join the same queue', () => {
  const q = Q.buildDaily([deck('lang:ko', 'ko', true, 5), { id: 'kn', kind: 'kn', items: ['a', 'b'] }], {}, now, S);
  assert.ok(q.list.some((e) => e.deck === 'kn' && e.type === 'q'));
});

test('an Again card comes back a few cards later', () => {
  const list = [1, 2, 3, 4, 5, 6].map((i) => ({ deck: 'd', item: String(i), type: 'r' }));
  const c = F.schedule(F.newCard(), F.AGAIN, now);
  const out = Q.requeue(list, 0, list[0], c, now);
  assert.equal(out.length, 7);
  assert.equal(out[4].item, '1');
});

test('paused decks are skipped and forecast counts due days', () => {
  const q = Q.buildDaily([Object.assign(deck('lang:ko', 'ko', true, 5), { paused: true })], {}, now, S);
  assert.equal(q.list.length, 0);
  const f = Q.forecast({ a: { st: 'review', due: now }, b: { st: 'review', due: now + 2 * 864e5 } }, now, 5);
  assert.deepEqual(f, [1, 0, 1, 0, 0]);
});
