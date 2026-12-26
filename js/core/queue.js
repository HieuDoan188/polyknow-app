// One daily queue across every language and the knowledge deck.
// Pure functions, shared by the browser and the Node tests.

export const SEC_REVIEW = 8;
export const SEC_NEW = 25;
export const SEC_UNLOCK = 14;
export const UNLOCK_S = 4; // days of stability before the next card type opens

export const key = (deck, item, type) => deck + '|' + item + '|' + type;

export function parseKey(k) {
  const [deck, item, type] = k.split('|');
  return { deck, item, type };
}

// Card types of a sentence, in the order they open.
export function chain(settings) {
  const out = ['r'];
  if (settings.listen !== false) out.push('l');
  if (settings.recall !== false) out.push('p');
  return out;
}

function solid(card) {
  return !!card && card.st === 'review' && card.s >= UNLOCK_S;
}

// Spreads `b` evenly through `a`.
function weave(a, b) {
  if (!b.length) return a.slice();
  if (!a.length) return b.slice();
  const out = [];
  const step = (a.length + b.length) / b.length;
  let next = step / 2, j = 0;
  for (let i = 0; i < a.length + b.length; i++) {
    if (j < b.length && i >= next - 1) { out.push(b[j++]); next += step; }
    else out.push(a[i - j]);
  }
  return out;
}

// Round-robin over groups so consecutive cards change language.
function interleave(groups) {
  const lists = groups.filter((g) => g.length).map((g) => g.slice());
  const out = [];
  while (lists.some((l) => l.length)) for (const l of lists) if (l.length) out.push(l.shift());
  return out;
}

/*
  decks: [{id, kind:'lang'|'kn', focus, paused, items:[id,...]}]  (items in study order)
  cards: {key: card}
  done:  {newByDeck:{deckId:n}, newTotal, unlockTotal} already studied today
  settings: {minutes, maxNew, knNew, listen, recall}
  Returns {list:[{deck,item,type,isNew}], due, fresh, unlock, estMin, newAllowed, overloaded}
*/
export function buildDaily(decks, cards, now, settings, done = {}) {
  const types = chain(settings);
  const dueByDeck = [], unlocks = [], freshByDeck = [];
  let dueCount = 0;
  for (const deck of decks) {
    if (deck.paused) continue;
    const due = [], fresh = [];
    if (deck.kind === 'kn') {
      for (const it of deck.items) {
        const c = cards[key(deck.id, it, 'q')];
        if (!c || c.st === 'new') fresh.push({ deck: deck.id, item: it, type: 'q', isNew: true });
        else if (c.due <= now) due.push({ deck: deck.id, item: it, type: 'q', due: c.due });
      }
    } else {
      for (const it of deck.items) {
        let prevSolid = true;
        for (const t of types) {
          const c = cards[key(deck.id, it, t)];
          if (c && c.st !== 'new') {
            if (c.due <= now) due.push({ deck: deck.id, item: it, type: t, due: c.due });
            prevSolid = solid(c);
            continue;
          }
          if (!prevSolid) break;
          if (t === 'r') fresh.push({ deck: deck.id, item: it, type: 'r', isNew: true });
          else unlocks.push({ deck: deck.id, item: it, type: t, isNew: true, lang: deck.lang });
          break;
        }
      }
    }
    due.sort((a, b) => a.due - b.due);
    dueCount += due.length;
    dueByDeck.push(due);
    freshByDeck.push({ deck, fresh });
  }

  const budget = Math.max(0, (settings.minutes || 20) * 60 - dueCount * SEC_REVIEW);
  const overloaded = dueCount * SEC_REVIEW > (settings.minutes || 20) * 60;
  const maxNew = Math.max(0, (settings.maxNew ?? 15) - (done.newTotal || 0));
  let newAllowed = Math.min(maxNew, Math.floor(budget / SEC_NEW));
  if (settings.extraNew) newAllowed += settings.extraNew;

  // New sentences: only focus languages, shared round-robin.
  const focus = freshByDeck.filter((x) => x.deck.kind === 'lang' && x.deck.focus && x.fresh.length);
  const pickedNew = [];
  const idx = focus.map(() => 0);
  while (pickedNew.length < newAllowed && focus.some((x, i) => idx[i] < x.fresh.length)) {
    focus.forEach((x, i) => {
      if (pickedNew.length < newAllowed && idx[i] < x.fresh.length) pickedNew.push(x.fresh[idx[i]++]);
    });
  }
  // Knowledge cards the person made: own small cap.
  const kn = freshByDeck.filter((x) => x.deck.kind === 'kn').flatMap((x) => x.fresh)
    .slice(0, Math.max(0, (settings.knNew ?? 8) - (done.knNew || 0)));
  // Next card types that opened: their own cap, focus languages first.
  const unlockCap = Math.max(0, (settings.maxNew ?? 15) - (done.unlockTotal || 0));
  const focusLangs = new Set(decks.filter((d) => d.focus).map((d) => d.id));
  const unlock = unlocks.sort((a, b) => (focusLangs.has(b.deck) ? 1 : 0) - (focusLangs.has(a.deck) ? 1 : 0))
    .slice(0, overloaded ? 0 : unlockCap);

  const reviews = interleave(dueByDeck);
  const fresh = interleave([pickedNew, kn, unlock]);
  const list = weave(reviews, fresh);
  const sec = reviews.length * SEC_REVIEW + pickedNew.length * SEC_NEW + kn.length * SEC_NEW + unlock.length * SEC_UNLOCK;
  return {
    list, due: reviews.length, fresh: pickedNew.length + kn.length, unlock: unlock.length,
    estMin: Math.max(list.length ? 1 : 0, Math.round(sec / 60)), newAllowed, overloaded,
  };
}

// Where a card answered "again" or still in short steps goes back into today's session.
export function requeue(list, pos, entry, card, now) {
  if (!card || card.st === 'review' || card.due - now > 30 * 60 * 1000) return list;
  const out = list.slice();
  const at = Math.min(out.length, pos + 1 + (card.step ? 6 : 3));
  out.splice(at, 0, Object.assign({}, entry, { isNew: false, again: true }));
  return out;
}

// Rough review load over the next `days` days, for the planner chart.
export function forecast(cards, now, days = 14) {
  const out = new Array(days).fill(0);
  const DAYMS = 864e5;
  const start = new Date(now); start.setHours(0, 0, 0, 0);
  for (const c of Object.values(cards)) {
    if (!c || c.st === 'new') continue;
    const i = Math.floor((c.due - start.getTime()) / DAYMS);
    if (i < days) out[Math.max(0, i)] += 1;
  }
  return out;
}
