// Builds the knowledge graph from chapter texts, in the browser or in Node.
// Same method as scripts/build_library.py: learned two-word units, TF-IDF top terms
// per chapter, related chapters across books, book links and shared concepts.
import { tokens, makeContent, terms } from './text.js';

const TOP = 24;

export function learnCompounds(texts, stop, minCount = 4, ratio = 0.28) {
  const content = makeContent(stop);
  const uni = new Map(), bi = new Map();
  for (const text of texts) {
    const t = tokens(text);
    for (let i = 0; i < t.length; i++) {
      uni.set(t[i], (uni.get(t[i]) || 0) + 1);
      if (i + 1 < t.length && content(t[i]) && content(t[i + 1])) {
        const ab = t[i] + ' ' + t[i + 1];
        bi.set(ab, (bi.get(ab) || 0) + 1);
      }
    }
  }
  const out = new Map();
  for (const [ab, c] of bi) {
    if (c < minCount) continue;
    const [a, b] = ab.split(' ');
    const r = c / Math.min(uni.get(a), uni.get(b));
    if (r >= ratio) out.set(ab, c * r);
  }
  return out;
}

// chapters: [{key:'book#i', book, text}]
export function buildGraph(chapters, stop, generic = new Set(), onStep) {
  const comp = learnCompounds(chapters.map((c) => c.text), stop);
  onStep && onStep('terms');
  const tf = new Map();
  for (const c of chapters) tf.set(c.key, terms(c.text, stop, comp));
  const df = new Map();
  for (const m of tf.values()) for (const t of m.keys()) df.set(t, (df.get(t) || 0) + 1);
  const n = chapters.length;
  const idf = new Map();
  for (const [t, v] of df) if (v >= 2 && v <= n * 0.35) idf.set(t, Math.log((n + 1) / (v + 0.5)));
  const vec = {};
  for (const [k, m] of tf) {
    const w = [];
    for (const [t, v] of m) if (idf.has(t)) w.push([t, (1 + Math.log(1 + v)) * idf.get(t) * (t.includes(' ') ? 1.6 : 1)]);
    w.sort((a, b) => b[1] - a[1]);
    const top = w.slice(0, TOP);
    const norm = Math.sqrt(top.reduce((s, [, x]) => s + x * x, 0)) || 1;
    vec[k] = top.map(([t, x]) => [t, Math.round((x / norm) * 1e4) / 1e4]);
  }
  onStep && onStep('links');
  const bookOf = {};
  for (const c of chapters) bookOf[c.key] = c.book;
  const inv = new Map();
  for (const k in vec) for (const [t, x] of vec[k]) { let l = inv.get(t); if (!l) inv.set(t, (l = [])); l.push([k, x]); }
  const related = {}, pair = new Map();
  for (const k in vec) {
    const score = new Map();
    for (const [t, x] of vec[k]) for (const [k2, x2] of inv.get(t)) if (bookOf[k2] !== bookOf[k]) score.set(k2, (score.get(k2) || 0) + x * x2);
    const top = [...score].filter(([, s]) => s >= 0.08).sort((a, b) => b[1] - a[1]).slice(0, 6);
    related[k] = top.map(([k2, s]) => [k2, Math.round(s * 1000) / 1000]);
    for (const [k2, s] of top.slice(0, 3)) {
      const [a, b] = [bookOf[k], bookOf[k2]].sort();
      const id = a + '\u0000' + b;
      pair.set(id, (pair.get(id) || 0) + s);
    }
  }
  const links = [...pair].filter(([, s]) => s >= 0.3).map(([id, s]) => [...id.split('\u0000'), Math.round(s * 100) / 100]).sort((x, y) => y[2] - x[2]);
  const cbooks = new Map(), cw = new Map();
  for (const k in vec) {
    for (const [t, x] of vec[k].slice(0, 12)) {
      if (!t.includes(' ') || df.get(t) > n * 0.06 || generic.has(t)) continue;
      if (!cbooks.has(t)) cbooks.set(t, new Set());
      cbooks.get(t).add(bookOf[k]);
      cw.set(t, (cw.get(t) || 0) + x);
    }
  }
  const concepts = [...cbooks].filter(([, b]) => b.size >= 2).map(([t, b]) => [t, [...b].sort()])
    .sort((x, y) => y[1].length - x[1].length || cw.get(y[0]) - cw.get(x[0])).slice(0, 220);
  // idf table kept for linking new books: frequent terms, every vector term and every compound
  const keep = {};
  [...idf].sort((a, b) => df.get(b[0]) - df.get(a[0])).slice(0, 8000).forEach(([t, x]) => (keep[t] = Math.round(x * 1000) / 1000));
  for (const k in vec) for (const [t] of vec[k]) keep[t] = Math.round(idf.get(t) * 1000) / 1000;
  for (const t of comp.keys()) if (idf.has(t)) keep[t] = Math.round(idf.get(t) * 1000) / 1000;
  return { n, idf: keep, vec, related, links, concepts };
}

// Plain text of a Quick Learning chapter's HTML, without markup (also works in a worker).
export function htmlToText(html) {
  return String(html || '')
    .replace(/<(script|style|button|select|textarea|svg)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<input[^>]*>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|h[1-6]|li|tr|div|pre)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ');
}
