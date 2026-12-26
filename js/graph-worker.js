// Builds the knowledge graph off the main thread.
import { buildGraph, htmlToText } from './core/build-graph.js';
import { blockText } from './core/text.js';

async function json(url) { const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); }

self.onmessage = async (e) => {
  const { books, stopUrl, genericUrl } = e.data;
  try {
    const stop = new Set(await json(stopUrl));
    const generic = new Set(await json(genericUrl).catch(() => []));
    const chapters = [];
    let i = 0;
    for (const b of books) {
      let d = null;
      for (const u of b.urls) { try { d = await json(u); break; } catch (err) { /* next format */ } }
      i++;
      if (d && d.chapters) {
        d.chapters.forEach((c, j) => chapters.push({ key: b.id + '#' + j, book: b.id, text: (c.t || '') + '\n' + (c.html != null ? htmlToText(c.html) : (c.b || []).map(blockText).join('\n')) }));
      }
      self.postMessage({ progress: i, total: books.length });
    }
    const graph = buildGraph(chapters, stop, generic, (step) => self.postMessage({ step }));
    self.postMessage({ graph });
  } catch (err) {
    self.postMessage({ error: String((err && err.message) || err) });
  }
};
