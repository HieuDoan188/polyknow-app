// Loading content: sentence books, the knowledge library, the graph, and the
// person's own books (from Drive, written by Claude, sentence packs).
import { S, getContent } from './store.js';
import { createGraph, addVectors, addBook } from './core/graph.js';
import { txtBlocks, mdBlocks, htmlBlocks, chapters as splitChapters } from './core/text.js';
import { buildGraph, htmlToText } from './core/build-graph.js';
import { blockText } from './core/text.js';
import * as Drive from './drive.js';

export const D = {
  langIndex: [], lang: {}, basics: {}, catalog: [], graph: null, stop: new Set(), generic: new Set(),
  book: {}, // id -> {title, chapters}
  ready: false,
  graphState: 'none', // none | building | ready
  graphMsg: '',
};
const graphSubs = new Set();
export function onGraph(fn) { graphSubs.add(fn); return () => graphSubs.delete(fn); }
function graphEmit() { graphSubs.forEach((f) => { try { f(); } catch (e) { console.error(e); } }); }

export async function fetchJson(url, onBytes) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(url + ' ' + res.status);
  if (!onBytes || !res.body) return res.json();
  const reader = res.body.getReader();
  const parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    n += value.length;
    onBytes(n);
  }
  const all = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { all.set(p, o); o += p.length; }
  return JSON.parse(new TextDecoder().decode(all));
}

export const CATS = {
  tech: { name: 'Công nghệ & dữ liệu', c: 'var(--c1)' },
  mind: { name: 'Tư duy & lịch sử', c: 'var(--c2)' },
  exam: { name: 'Ôn thi', c: 'var(--c3)' },
  life: { name: 'Gia đình & sức khỏe', c: 'var(--c4)' },
  biz: { name: 'Dự án & kinh doanh', c: 'var(--c5)' },
  drive: { name: 'Từ Google Drive', c: 'var(--c6)' },
  ai: { name: 'Claude soạn cho bạn', c: 'var(--c7)' },
};

// Library books come either pre-built (data/library/books, from scripts/build_library.py)
// or as Tủ sách Quick Learning's own files (data/ql), converted in the browser.
const bookUrls = (id) => ['data/library/books/' + id + '.json', 'data/ql/' + id + '.json'];
const abs = (u) => new URL(u, location.href).href;

function useGraph(g) {
  D.graph = createGraph(g, D.stop);
  for (const id in S.books) {
    const b = S.books[id];
    if (!b.del && b.vec && b.vec.length && !b.vstale) addVectors(D.graph, id, b.vec);
  }
}

// Links one of the person's own books into the graph and keeps its vectors.
// Before the library's graph exists, vectors would be poor, so they wait.
export function linkOwn(id, chapters) {
  const b = S.books[id];
  if (!b) return;
  if (D.graphState !== 'ready') { S.books[id] = Object.assign({}, b, { vstale: 1, t: Date.now() }); return; }
  const vec = addBook(D.graph, id, chapters);
  const nb = Object.assign({}, b, { vec, chapters: chapters.length, toc: chapters.map((c) => c.t), t: Date.now() });
  delete nb.vstale;
  S.books[id] = nb;
}

async function relinkStale() {
  let any = false;
  for (const id in S.books) {
    const b = S.books[id];
    if (b.del || !b.vstale) continue;
    let chs = D.book[id] && D.book[id].chapters;
    if (!chs && b.kind === 'ai') chs = ((await getContent(id, b.chapters)) || []).filter(Boolean);
    if (chs && chs.length) { linkOwn(id, chs); any = true; }
  }
  if (any) (await import('./store.js')).save('books');
}

function graphSig() { return 'graph:' + D.catalog.map((b) => b.id + ':' + b.chapters).join('|'); }

function buildInBackground() {
  if (!D.catalog.length || D.graphState === 'building') return;
  D.graphState = 'building';
  D.graphMsg = 'Đang dựng mạng kiến thức lần đầu…';
  graphEmit();
  const sig = graphSig();
  const done = async (g) => { cachePut(sig, g); useGraph(g); D.graphState = 'ready'; D.graphMsg = ''; await relinkStale(); graphEmit(); };
  const books = D.catalog.map((b) => ({ id: b.id, urls: bookUrls(b.id).map(abs) }));
  let w = null;
  try { w = new Worker(new URL('./graph-worker.js', import.meta.url), { type: 'module' }); } catch (e) { w = null; }
  const fallback = async () => {
    // no worker: build on the main thread
    const chapters = [];
    for (const b of books) {
      let d = null;
      for (const u of b.urls) { try { d = await fetchJson(u); break; } catch (e) { /* next */ } }
      if (d) d.chapters.forEach((c, j) => chapters.push({ key: b.id + '#' + j, book: b.id, text: (c.t || '') + '\n' + (c.html != null ? htmlToText(c.html) : (c.b || []).map(blockText).join('\n')) }));
    }
    done(buildGraph(chapters, D.stop, D.generic));
  };
  if (!w) { fallback(); return; }
  w.onmessage = (e) => {
    const m = e.data || {};
    if (m.progress) { D.graphMsg = 'Đang dựng mạng kiến thức lần đầu… ' + m.progress + '/' + m.total + ' sách'; graphEmit(); }
    if (m.step === 'links') { D.graphMsg = 'Đang nối các chương với nhau…'; graphEmit(); }
    if (m.graph) { w.terminate(); done(m.graph); }
    if (m.error) { w.terminate(); fallback(); }
  };
  w.onerror = () => { w.terminate(); fallback(); };
  w.postMessage({ books, stopUrl: abs('data/stopwords.json'), genericUrl: abs('data/generic-terms.json') });
}

export async function init(onBytes) {
  const [idx, stop, generic] = await Promise.all([
    fetchJson('data/lang/index.json'),
    fetchJson('data/stopwords.json'),
    fetchJson('data/generic-terms.json').catch(() => []),
  ]);
  D.langIndex = idx;
  // first run: the first language is the focus until the person chooses
  if (!Object.keys(S.settings.decks || {}).length && idx[0]) S.settings.decks = { [idx[0].id]: { mode: 'focus' } };
  D.stop = new Set(stop);
  D.generic = new Set(generic);
  try { D.catalog = await fetchJson('data/library/catalog.json'); } catch (e) { D.catalog = []; }
  let g = null;
  try { g = await fetchJson('data/library/graph.json', onBytes); } catch (e) { g = null; }
  if (!g) g = await cacheGet(graphSig());
  useGraph(g);
  D.graphState = g || !D.catalog.length ? 'ready' : 'none';
  D.ready = true;
  if (D.graphState === 'ready') relinkStale();
  if (!g) setTimeout(buildInBackground, 300);
}

// ---------- sentence decks ----------
const VN = { ko: 'Tiếng Hàn', ja: 'Tiếng Nhật', 'zh-CN': 'Tiếng Trung', zh: 'Tiếng Trung', ru: 'Tiếng Nga', es: 'Tiếng Tây Ban Nha' };
const vn = (b) => Object.assign({}, b, { language: VN[b.lang] || b.language });

export function langMeta(id) {
  const own = S.books[id];
  if (own && !own.del && own.kind === 'pack') return own;
  const b = D.langIndex.find((x) => x.id === id);
  return b && vn(b);
}

// LangTrack's own data files register themselves on window.LT_BOOKS / LT_BASICS.
const scripts = {};
function loadScript(src) {
  if (!scripts[src]) scripts[src] = new Promise((res, rej) => {
    const el = document.createElement('script');
    el.src = src; el.onload = res; el.onerror = () => rej(new Error(src));
    document.head.appendChild(el);
  });
  return scripts[src];
}
const LT_FILE = { 'zh-CN': 'zh' };

export async function loadLang(id) {
  if (D.lang[id]) return D.lang[id];
  const own = S.books[id];
  if (own && own.kind === 'pack') {
    const chs = (await getContent(id, own.chapters)) || [];
    D.lang[id] = Object.assign({}, own, { chapters: chs.filter(Boolean) });
    return D.lang[id];
  }
  try { D.lang[id] = await fetchJson('data/lang/books/' + id + '.json'); } catch (e) {
    await loadScript('data/lt/books/' + id + '.js');
    D.lang[id] = (window.LT_BOOKS || []).find((b) => b.id === id);
    if (!D.lang[id]) throw new Error('book ' + id);
  }
  return D.lang[id];
}

export async function loadBasics(lang) {
  if (D.basics[lang] !== undefined) return D.basics[lang];
  try { D.basics[lang] = await fetchJson('data/lang/basics/' + lang + '.json'); } catch (e) {
    try {
      await loadScript('data/lt/basics/' + (LT_FILE[lang] || lang) + '.js');
      D.basics[lang] = (window.LT_BASICS || {})[lang] || null;
    } catch (e2) { D.basics[lang] = null; }
  }
  return D.basics[lang];
}

export function langDecks() {
  const out = D.langIndex.map((b) => Object.assign({ kind: 'lang', bundled: true }, vn(b)));
  for (const id in S.books) {
    const b = S.books[id];
    if (!b.del && b.kind === 'pack') out.push(Object.assign({ kind: 'lang' }, b, { id }));
  }
  return out;
}

export const deckId = (bookId) => 'lang:' + bookId;

// Sentence item ids in study order; a chosen chapter goes first.
export function studyOrder(book) {
  const conf = S.settings.decks[book.id] || {};
  const chs = book.chapters.slice();
  if (conf.start != null) {
    const i = chs.findIndex((c) => String(c.id) === String(conf.start));
    if (i > 0) chs.unshift(...chs.splice(i, 1));
  }
  return chs.flatMap((c) => c.items.map((it) => String(it.n)));
}

export function findItem(book, n) {
  for (const c of book.chapters) {
    for (const it of c.items) if (String(it.n) === String(n)) return { it, ch: c };
  }
  return null;
}

// ---------- knowledge library ----------
export function library() {
  const own = [];
  for (const id in S.books) {
    const b = S.books[id];
    if (b.del || (b.kind !== 'drive' && b.kind !== 'ai')) continue;
    own.push({ id, title: b.title, cat: b.kind, abbr: b.abbr || '', desc: b.desc || '', chapters: b.chapters || 0, toc: b.toc || [], src: b.kind, url: b.url, path: b.path });
  }
  return D.catalog.concat(own);
}

export function bookMeta(id) { return library().find((b) => b.id === id); }

const IDB = 'polyknow-cache';
function idb() {
  return new Promise((res) => {
    try {
      const r = indexedDB.open(IDB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('f');
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    } catch (e) { res(null); }
  });
}
async function cacheGet(k) {
  const db = await idb();
  if (!db) return null;
  return new Promise((res) => { try { const q = db.transaction('f').objectStore('f').get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); } catch (e) { res(null); } });
}
async function cachePut(k, v) {
  const db = await idb();
  if (!db) return;
  try { db.transaction('f', 'readwrite').objectStore('f').put(v, k); } catch (e) { /* cache only */ }
}

export function textToChapters(text, mime, title) {
  const isMd = /^#{1,6}\s+\S/m.test(text) || /^\|.+\|\s*$/m.test(text) || /markdown|google-apps\.document/.test(mime || '');
  const blocks = isMd ? mdBlocks(text) : txtBlocks(text);
  return splitChapters(blocks, title || 'Nội dung');
}

export async function loadBook(id) {
  if (D.book[id]) return D.book[id];
  const own = S.books[id];
  if (own && own.kind === 'drive') {
    const key = 'drive:' + own.fileId + ':' + (own.mod || '');
    let chs = await cacheGet(key);
    if (!chs) {
      const text = await Drive.readText(own.fileId);
      chs = textToChapters(text, own.mime, own.title);
      cachePut(key, chs);
    }
    D.book[id] = { title: own.title, chapters: chs };
    // first read: link it into the graph and remember its vectors
    if (!own.vec || own.vstale || own.chapters !== chs.length) {
      linkOwn(id, chs);
      (await import('./store.js')).save('books');
    }
  } else if (own && own.kind === 'ai') {
    const chs = ((await getContent(id, own.chapters)) || []).filter(Boolean);
    D.book[id] = { title: own.title, chapters: chs };
  } else {
    let d = null;
    try { d = await fetchJson(bookUrls(id)[0]); } catch (e) {
      const raw = await fetchJson(bookUrls(id)[1]);
      const meta = D.catalog.find((b) => b.id === id) || {};
      d = { slug: id, title: meta.title || id, chapters: raw.chapters.map((c) => ({ t: c.t || '', g: c.g || '', b: htmlBlocks(c.html) })) };
    }
    D.book[id] = d;
  }
  return D.book[id];
}

export const chapterKey = (book, i) => book + '#' + i;
export function splitKey(k) { const i = k.lastIndexOf('#'); return { book: k.slice(0, i), ch: +k.slice(i + 1) }; }
