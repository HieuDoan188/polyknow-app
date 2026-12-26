// FSRS-5 spaced-repetition scheduler with short learning steps.
// Pure functions, shared by the browser and the Node tests.
// Reference: the open FSRS algorithm (open-spaced-repetition), default weights of FSRS-5.

export const W = [0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192,
  1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621];
export const AGAIN = 1, HARD = 2, GOOD = 3, EASY = 4;
export const MIN = 60 * 1000;
export const DAY = 24 * 60 * MIN;
const DECAY = -0.5;
const FACTOR = 19 / 81;
const LEARN_STEPS = [1 * MIN, 10 * MIN];
const RELEARN_STEPS = [10 * MIN];
const MAX_IVL = 36500;

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export function newCard() {
  return { st: 'new', step: 0, s: 0, d: 0, due: 0, last: 0, reps: 0, lapses: 0 };
}

export function startOfDay(ts) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

// Probability of recalling a card `t` days after the last review.
export function retrievability(t, s) {
  return s > 0 ? Math.pow(1 + FACTOR * t / s, DECAY) : 0;
}

// Days until recall probability falls to `r`.
export function intervalFor(s, r) {
  return (s / FACTOR) * (Math.pow(r, 1 / DECAY) - 1);
}

const initS = (g) => Math.max(0.1, W[g - 1]);
const initD = (g) => clamp(W[4] - Math.exp(W[5] * (g - 1)) + 1, 1, 10);

function nextD(d, g) {
  const delta = -W[6] * (g - 3);
  const d1 = d + delta * (10 - d) / 9; // linear damping (FSRS-5)
  return clamp(W[7] * initD(EASY) + (1 - W[7]) * d1, 1, 10);
}

function recallS(d, s, r, g) {
  const hard = g === HARD ? W[15] : 1;
  const easy = g === EASY ? W[16] : 1;
  return s * (1 + Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) * hard * easy);
}

function forgetS(d, s, r) {
  return Math.min(s, W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r)));
}

const shortS = (s, g) => s * Math.exp(W[17] * (g - 3 + W[18]));

function graduate(c, now, retention, bonus) {
  const ivl = clamp(Math.round(intervalFor(c.s, retention) * (bonus || 1)), 1, MAX_IVL);
  c.st = 'review';
  c.step = 0;
  c.ivl = ivl;
  c.due = startOfDay(now) + ivl * DAY + 4 * 60 * MIN; // ready from 4 am on the due day
  return c;
}

// Returns a new card state after answering `g` (1-4) at time `now`.
export function schedule(card, g, now, retention = 0.9) {
  const c = Object.assign(newCard(), card);
  const elapsed = c.last ? Math.max(0, (now - c.last) / DAY) : 0;
  c.reps += 1;

  if (c.st === 'new') {
    c.s = initS(g);
    c.d = initD(g);
    c.last = now;
    if (g === EASY) return graduate(c, now, retention);
    c.st = 'learn';
    c.step = g === GOOD ? 1 : 0;
    c.due = now + (g === HARD ? (LEARN_STEPS[0] + LEARN_STEPS[1]) / 2 : LEARN_STEPS[c.step]);
    return c;
  }

  if (c.st === 'learn' || c.st === 'relearn') {
    c.s = shortS(c.s, g);
    c.d = nextD(c.d, g);
    c.last = now;
    const steps = c.st === 'learn' ? LEARN_STEPS : RELEARN_STEPS;
    if (g === AGAIN) { c.step = 0; c.due = now + steps[0]; return c; }
    if (g === HARD) { c.due = now + steps[c.step]; return c; }
    if (g === EASY || c.step + 1 >= steps.length) return graduate(c, now, retention, g === EASY ? 1.3 : 1);
    c.step += 1;
    c.due = now + steps[c.step];
    return c;
  }

  // review
  const oldD = c.d || 5, oldS = c.s || 1;
  const r = retrievability(elapsed, oldS);
  c.last = now;
  if (elapsed < 0.5 && g !== AGAIN) {
    // reviewed again on the same day: short-term update only
    c.s = shortS(c.s, g);
    c.d = nextD(c.d, g);
    return graduate(c, now, retention);
  }
  c.d = nextD(c.d, g);
  if (g === AGAIN) {
    c.s = forgetS(oldD, oldS, r);
    c.lapses += 1;
    c.st = 'relearn';
    c.step = 0;
    c.due = now + RELEARN_STEPS[0];
    return c;
  }
  c.s = recallS(oldD, oldS, r, g);
  return graduate(c, now, retention);
}

// "new" never seen, "learning" in short steps, "young" interval < 21 d, "mature" >= 21 d.
export function status(card) {
  if (!card || card.st === 'new') return 'new';
  if (card.st === 'learn' || card.st === 'relearn') return 'learning';
  return (card.ivl || 0) >= 21 ? 'mature' : 'young';
}

export function isDue(card, now) {
  return !!card && card.st !== 'new' && card.due <= now;
}

// Short label for the interval a grade would give ("10 phút", "3 ngày").
export function preview(card, g, now, retention = 0.9) {
  const n = schedule(card || newCard(), g, now, retention);
  if (n.st !== 'review') return Math.max(1, Math.round((n.due - now) / MIN)) + ' ph';
  const d = n.ivl;
  if (d < 30) return d + ' ng';
  if (d < 365) return Math.round(d / 30) + ' th';
  return (d / 365).toFixed(1) + ' n';
}

// Converts a LangTrack SM-2 card ({reps, interval, ease, due, lapses, last}) to FSRS.
export function fromSm2(old) {
  if (!old || !old.reps) {
    if (old && old.last) return Object.assign(newCard(), { st: 'relearn', s: 0.5, d: 7, due: old.due || 0, last: old.last, reps: 1, lapses: old.lapses || 0 });
    return null;
  }
  const ivl = Math.max(1, old.interval || 1);
  const d = clamp(11 - ((old.ease || 2.5) - 1.3) / (3.2 - 1.3) * 9, 1, 10);
  return { st: 'review', step: 0, s: ivl, d, ivl, due: old.due || Date.now(), last: old.last || Date.now() - ivl * DAY, reps: old.reps, lapses: old.lapses || 0 };
}
