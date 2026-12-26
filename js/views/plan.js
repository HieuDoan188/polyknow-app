// Builds today's plan from every deck.
import { S, allCards, today } from '../store.js';
import { langDecks, loadLang, studyOrder, deckId } from '../data.js';
import { buildDaily } from '../core/queue.js';

export async function decks() {
  const metas = langDecks();
  const books = await Promise.all(metas.map((m) => loadLang(m.id).catch(() => null)));
  const out = [];
  metas.forEach((m, i) => {
    const b = books[i];
    if (!b || !b.chapters) return;
    const conf = S.settings.decks[m.id] || {};
    const mode = conf.mode || 'keep';
    out.push({ id: deckId(m.id), book: b, meta: m, kind: 'lang', lang: m.lang, focus: mode === 'focus', paused: mode === 'pause', items: studyOrder(b) });
  });
  const kn = Object.keys(S.kcards).filter((k) => !S.kcards[k].del).sort((a, b) => (S.kcards[a].t || 0) - (S.kcards[b].t || 0));
  out.push({ id: 'kn', kind: 'kn', items: kn });
  return out;
}

export async function plan(extraNew = 0) {
  const ds = await decks();
  const d = today();
  const p = buildDaily(ds, allCards(), Date.now(), Object.assign({}, S.settings, { extraNew }), {
    newTotal: d.newCards || 0, unlockTotal: d.unlock || 0, knNew: d.knNew || 0,
  });
  p.decks = ds;
  return p;
}
