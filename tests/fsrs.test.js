import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../js/core/fsrs.js';

const T0 = new Date(2026, 11, 26, 9, 0).getTime();

test('a new card answered Good goes through a 10 minute step then graduates', () => {
  let c = F.schedule(F.newCard(), F.GOOD, T0);
  assert.equal(c.st, 'learn');
  assert.equal(c.due - T0, 10 * F.MIN);
  c = F.schedule(c, F.GOOD, T0 + 10 * F.MIN);
  assert.equal(c.st, 'review');
  assert.ok(c.ivl >= 1 && c.ivl <= 5, 'first interval ' + c.ivl);
});

test('Easy on a new card graduates at once with a longer interval', () => {
  const c = F.schedule(F.newCard(), F.EASY, T0);
  assert.equal(c.st, 'review');
  assert.ok(c.ivl >= 10, 'easy interval ' + c.ivl);
});

test('Again on a new card repeats in a minute', () => {
  const c = F.schedule(F.newCard(), F.AGAIN, T0);
  assert.equal(c.st, 'learn');
  assert.equal(c.due - T0, F.MIN);
});

test('intervals grow with repeated Good answers and order Hard < Good < Easy', () => {
  let c = F.schedule(F.schedule(F.newCard(), F.GOOD, T0), F.GOOD, T0 + 10 * F.MIN);
  let t = c.due;
  const ivls = [c.ivl];
  for (let i = 0; i < 5; i++) { c = F.schedule(c, F.GOOD, t); ivls.push(c.ivl); t = c.due; }
  for (let i = 1; i < ivls.length; i++) assert.ok(ivls[i] > ivls[i - 1], ivls.join(','));
  const h = F.schedule(c, F.HARD, t).ivl, g = F.schedule(c, F.GOOD, t).ivl, e = F.schedule(c, F.EASY, t).ivl;
  assert.ok(h < g && g < e, [h, g, e].join(' '));
});

test('a lapse sends a mature card to relearning with lower stability', () => {
  let c = { st: 'review', step: 0, s: 40, d: 5, ivl: 40, due: T0, last: T0 - 40 * F.DAY, reps: 6, lapses: 0 };
  const r = F.schedule(c, F.AGAIN, T0);
  assert.equal(r.st, 'relearn');
  assert.equal(r.lapses, 1);
  assert.ok(r.s < 40 && r.s > 0, 'stability ' + r.s);
  const back = F.schedule(r, F.GOOD, T0 + 10 * F.MIN);
  assert.equal(back.st, 'review');
  assert.ok(back.ivl < 40);
});

test('difficulty stays in 1..10 and retrievability is 0.9 at the interval', () => {
  let c = F.newCard();
  let t = T0;
  for (let i = 0; i < 30; i++) { c = F.schedule(c, F.AGAIN, t); t += F.MIN; }
  assert.ok(c.d <= 10 && c.d >= 1);
  const r = F.retrievability(F.intervalFor(12, 0.9), 12);
  assert.ok(Math.abs(r - 0.9) < 1e-9);
});

test('LangTrack SM-2 cards convert to review cards', () => {
  const c = F.fromSm2({ reps: 4, interval: 30, ease: 2.5, due: T0, lapses: 1, last: T0 - 30 * F.DAY });
  assert.equal(c.st, 'review');
  assert.equal(c.s, 30);
  assert.ok(c.d > 1 && c.d < 10);
  assert.equal(F.fromSm2({ reps: 0 }), null);
});

test('preview labels', () => {
  assert.equal(F.preview(null, F.AGAIN, T0), '1 ph');
  assert.match(F.preview(null, F.EASY, T0), /ng$/);
});
