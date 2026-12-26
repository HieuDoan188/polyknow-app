// Knowledge graph: chapters linked across books by shared weighted terms.
// Pure functions, shared by the browser and the Node tests.
import { terms, vector, cosine, blockText } from './text.js';

export const MIN_SCORE = 0.08;

// g: graph.json {n, idf, vec, related, links, concepts}
export function createGraph(g, stop) {
  const idf = (g && g.idf) || {};
  let maxIdf = 0;
  for (const k in idf) if (idf[k] > maxIdf) maxIdf = idf[k];
  const G = {
    stop, idf, maxIdf: maxIdf || 6,
    vec: new Map(Object.entries((g && g.vec) || {})),
    related: new Map(Object.entries((g && g.related) || {})),
    concepts: (g && g.concepts) || [],
    inv: new Map(),
  };
  for (const [k, v] of G.vec) index(G, k, v);
  return G;
}

function index(G, k, v) {
  for (const [t] of v) {
    let l = G.inv.get(t);
    if (!l) G.inv.set(t, (l = []));
    if (!l.includes(k)) l.push(k);
  }
}

export const bookOf = (k) => k.slice(0, k.lastIndexOf('#'));

export function chapterVectors(G, chapters) {
  return chapters.map((c) => vector(terms(c.t + '\n' + c.b.map(blockText).join('\n'), G.stop, G.idf), G.idf, G.maxIdf));
}

// Adds (or replaces) a book's chapters: [{t, b:[blocks]}]. Links both ways. Returns the vectors.
export function addBook(G, bookId, chapters) {
  const vecs = chapterVectors(G, chapters);
  addVectors(G, bookId, vecs);
  return vecs;
}

// Adds a book from vectors saved earlier (no need to load its text).
export function addVectors(G, bookId, vecs) {
  removeBook(G, bookId);
  const fresh = [];
  vecs.forEach((v, i) => {
    const k = bookId + '#' + i;
    G.vec.set(k, v);
    index(G, k, v);
    fresh.push(k);
  });
  for (const k of fresh) {
    const v = G.vec.get(k);
    const score = new Map();
    for (const [t, x] of v) {
      for (const k2 of G.inv.get(t) || []) {
        if (bookOf(k2) === bookId) continue;
        const v2 = G.vec.get(k2);
        const x2 = (v2.find((e) => e[0] === t) || [0, 0])[1];
        score.set(k2, (score.get(k2) || 0) + x * x2);
      }
    }
    const top = [...score].filter(([, s]) => s >= MIN_SCORE).sort((a, b) => b[1] - a[1]).slice(0, 6)
      .map(([k2, s]) => [k2, Math.round(s * 1000) / 1000]);
    G.related.set(k, top);
    for (const [k2, s] of top) {
      const l = (G.related.get(k2) || []).filter((e) => e[0] !== k);
      l.push([k, s]);
      l.sort((a, b) => b[1] - a[1]);
      G.related.set(k2, l.slice(0, 8));
    }
  }
  return fresh;
}

export function removeBook(G, bookId) {
  const pre = bookId + '#';
  for (const k of [...G.vec.keys()]) {
    if (!k.startsWith(pre)) continue;
    for (const [t] of G.vec.get(k)) {
      const l = G.inv.get(t);
      if (l) G.inv.set(t, l.filter((x) => x !== k));
    }
    G.vec.delete(k);
    G.related.delete(k);
  }
  for (const [k, l] of G.related) {
    if (l.some((e) => e[0].startsWith(pre))) G.related.set(k, l.filter((e) => !e[0].startsWith(pre)));
  }
}

export function related(G, k, n = 5) {
  return (G.related.get(k) || []).slice(0, n);
}

// The chapter's own specific concepts (multi-word terms first).
export function chapterConcepts(G, k, n = 6) {
  const v = G.vec.get(k) || [];
  const multi = v.filter(([t]) => t.includes(' '));
  const pick = (multi.length >= 3 ? multi : v).slice(0, n);
  return pick.map(([t]) => t);
}

// Chapters where a concept is a key term, strongest first.
export function conceptChapters(G, term) {
  const l = G.inv.get(term) || [];
  return l.map((k) => [k, (G.vec.get(k).find((e) => e[0] === term) || [0, 0])[1]]).sort((a, b) => b[1] - a[1]);
}

// Book-to-book link strength from chapter links: [[a, b, score]].
export function bookLinks(G, minScore = 0.3) {
  const pair = new Map();
  for (const [k, l] of G.related) {
    const a = bookOf(k);
    for (const [k2, s] of l.slice(0, 3)) {
      const b = bookOf(k2);
      if (a === b) continue;
      const id = a < b ? a + '\u0000' + b : b + '\u0000' + a;
      pair.set(id, (pair.get(id) || 0) + s);
    }
  }
  return [...pair].filter(([, s]) => s >= minScore).map(([id, s]) => [...id.split('\u0000'), Math.round(s * 100) / 100])
    .sort((x, y) => y[2] - x[2]);
}

export { cosine };
