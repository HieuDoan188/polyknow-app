// App state: a copy on this device (localStorage) and the person's private
// copy on their claude.ai account (db capability), merged both ways.
import { mergeCards, mergeStamped, mergeNotes, sumLogs } from './core/merge.js';
import { record, dateKey } from './core/tracker.js';

const LS_KEY = 'polyknow.v1';

export const DEFAULTS = {
  minutes: 20, // daily time budget
  maxNew: 15, // new sentences per day, all languages together
  knNew: 8, // new knowledge cards per day
  retention: 0.9,
  listen: true, // open listening cards
  recall: true, // open recall (speak / type) cards
  autoplay: true,
  showRom: true,
  ttsRate: 0.9,
  typeAnswer: false,
  decks: {}, // deckId -> {mode:'focus'|'keep'|'pause', start: chapterId}
};

function lsGet(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }

const deviceId = (() => {
  let id = lsGet('polyknow.device', null);
  if (!id) { id = 'd' + Math.random().toString(36).slice(2, 10); lsSet('polyknow.device', id); }
  return id;
})();

function blank() {
  return {
    settings: Object.assign({}, DEFAULTS, { decks: {} }),
    cards: {}, // deckId -> {key: card}
    logs: {}, // deviceId -> {day: stats}
    notes: {}, // bookId -> {ch: {...}}
    kcards: {}, // id -> {q, a, src:{book,ch}, t, del}
    books: {}, // own books (Drive, Claude, sentence packs): id -> meta {..., t, del}
    drive: { folders: [], notesFolder: null, t: 0 },
    basics: { letters: {}, lessons: {}, t: 0 },
    read: {}, // 'book#ch' -> {t}
    ui: {},
  };
}

export const S = Object.assign(blank(), lsGet(LS_KEY, {}));
S.settings = Object.assign({}, DEFAULTS, S.settings);
for (const k of Object.keys(blank())) if (S[k] == null) S[k] = blank()[k];

// ---------- compact card storage ----------
const ST = ['new', 'learn', 'review', 'relearn'];
const pack = (c) => [ST.indexOf(c.st), +(c.s || 0).toFixed(3), +(c.d || 0).toFixed(3), c.due || 0, c.last || 0, c.reps || 0, c.lapses || 0, c.ivl || 0, c.step || 0];
const unpack = (a) => ({ st: ST[a[0]] || 'new', s: a[1], d: a[2], due: a[3], last: a[4], reps: a[5], lapses: a[6], ivl: a[7], step: a[8] });
// Cards are kept as {item|type: [...]} and split over SHARDS documents per deck (256 KiB cap each).
const SHARDS = 4;
function shardOf(k) { let h = 0; for (let i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) | 0; return Math.abs(h) % SHARDS; }
function packShard(deckId, m, shard) {
  const o = {}, pre = deckId + '|';
  for (const k in m) {
    const short = k.startsWith(pre) ? k.slice(pre.length) : k;
    if (shardOf(short) === shard) o[short] = pack(m[k]);
  }
  return o;
}
function unpackShard(deckId, o) { const m = {}; for (const k in o) m[deckId + '|' + k] = Array.isArray(o[k]) ? unpack(o[k]) : o[k]; return m; }

// ---------- listeners ----------
const subs = new Set();
export function onChange(fn) { subs.add(fn); return () => subs.delete(fn); }
function emit(what) { subs.forEach((f) => { try { f(what); } catch (e) { console.error(e); } }); }

// ---------- sync ----------
export const sync = { db: null, uid: null, state: 'local', at: 0, error: '', ready: false };
const dirty = new Set();
let timer = null;

const docId = (s) => String(s).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 120);

function docFor(part, id) {
  if (part === 'notes') return 'notes-' + docId(id);
  if (part === 'logs') return 'logs-' + deviceId;
  return part;
}

// [docName, body] pairs a changed part writes.
function writes(part, id) {
  const t = Date.now();
  if (part === 'cards') {
    const out = [];
    for (let i = 0; i < SHARDS; i++) out.push(['cards-' + docId(id) + '-' + i, { deck: id, c: packShard(id, S.cards[id] || {}, i) }]);
    return out;
  }
  if (part === 'notes') return [[docFor(part, id), { book: id, n: S.notes[id] || { ch: {} } }]];
  if (part === 'logs') return [[docFor(part), { dev: deviceId, l: S.logs[deviceId] || {} }]];
  if (part === 'settings') return [['settings', { s: S.settings, t: S.ui.settingsT || t }]];
  return [[part, { v: S[part] }]];
}
const written = {}; // docName -> last body written (skip unchanged writes)

export function saveLocal() {
  const ok = lsSet(LS_KEY, S);
  if (!ok && !sync.db) sync.error = 'Máy này không lưu được dữ liệu (bộ nhớ trình duyệt đầy hoặc bị chặn).';
}

// Marks a part changed: saved on this device now and to the account shortly after.
export function save(part, id) {
  saveLocal();
  if (part) dirty.add(part + (id != null ? '\u0000' + id : ''));
  clearTimeout(timer);
  timer = setTimeout(flush, 1500);
  emit(part);
}

let writing = false;
async function flush() {
  if (!sync.db || writing || !dirty.size) return;
  if (!sync.ready) return;
  writing = true;
  const list = [...dirty];
  dirty.clear();
  try {
    for (const d of list) {
      const [part, id] = d.split('\u0000');
      for (const [name, body] of writes(part, id)) {
        const json = JSON.stringify(body);
        if (written[name] === json) continue;
        await sync.db.doc('data/users/' + sync.uid + '/' + name).set(JSON.parse(json));
        written[name] = json;
      }
    }
    sync.state = 'synced';
    sync.at = Date.now();
    sync.error = '';
  } catch (e) {
    list.forEach((d) => dirty.add(d));
    sync.state = 'error';
    sync.error = 'Chưa lưu được lên tài khoản (' + ((e && e.code) || 'lỗi') + '). Dữ liệu vẫn ở máy này, app sẽ thử lại.';
    setTimeout(flush, 15000);
  }
  writing = false;
  emit('sync');
  if (dirty.size) { clearTimeout(timer); timer = setTimeout(flush, 1500); }
}

function mergeIn(name, data) {
  if (!data) return false;
  if (name.startsWith('cards-')) {
    const id = data.deck;
    if (!id) return false;
    const r = mergeCards(S.cards[id] || {}, unpackShard(id, data.c || {}));
    S.cards[id] = r.out;
    return r.changed;
  }
  if (name.startsWith('notes-')) {
    const id = data.book;
    if (!id) return false;
    const r = mergeNotes(S.notes[id] || { ch: {} }, data.n || {});
    S.notes[id] = r.out;
    return r.changed;
  }
  if (name.startsWith('logs-')) {
    const dev = data.dev;
    if (!dev || dev === deviceId) return false;
    const before = JSON.stringify(S.logs[dev] || {});
    S.logs[dev] = data.l || {};
    return JSON.stringify(S.logs[dev]) !== before;
  }
  if (name === 'settings') {
    if ((data.t || 0) <= (S.ui.settingsT || 0)) return false;
    S.settings = Object.assign({}, DEFAULTS, data.s);
    S.ui.settingsT = data.t;
    return true;
  }
  if (['kcards', 'books', 'read'].includes(name)) {
    const r = mergeStamped(S[name] || {}, data.v || {});
    S[name] = r.out;
    return r.changed;
  }
  if (['drive', 'basics'].includes(name)) {
    const v = data.v || {};
    if ((v.t || 0) > ((S[name] && S[name].t) || 0)) { S[name] = v; return true; }
    if (name === 'basics') {
      const a = mergeStamped(S.basics.letters || {}, v.letters || {});
      const b = mergeStamped(S.basics.lessons || {}, v.lessons || {});
      S.basics.letters = a.out; S.basics.lessons = b.out;
      return a.changed || b.changed;
    }
  }
  return false;
}

export async function startSync() {
  if (!window.claude || !window.claude.use) return;
  try {
    const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
    if (!db || !user) return;
    const uid = await user.id();
    if (!uid) return;
    sync.db = db; sync.uid = uid; sync.state = 'loading'; emit('sync');
    const col = db.collection('data/users/' + uid);
    let first = true;
    const guard = setTimeout(() => { if (sync.state === 'loading') { sync.state = 'error'; sync.error = 'Tài khoản phản hồi chậm. Dữ liệu vẫn lưu ở máy này.'; emit('sync'); } }, 10000);
    col.onSnapshot((snap) => {
      clearTimeout(guard);
      let changed = false;
      const seen = new Set();
      for (const d of snap.docs) {
        const name = d.id || (d.ref && d.ref.id) || '';
        seen.add(name);
        if (mergeIn(name, d.data())) changed = true;
      }
      if (first && !(snap.metadata && snap.metadata.fromCache)) {
        first = false;
        sync.ready = true;
        // now that the account's copy is merged in, write back what this device adds
        for (const id in S.cards) dirty.add('cards\u0000' + id);
        for (const id in S.notes) dirty.add('notes\u0000' + id);
        for (const p of ['logs', 'kcards', 'books', 'read', 'drive', 'basics', 'settings']) dirty.add(p);
        setTimeout(flush, 500);
      }
      sync.state = 'synced';
      sync.at = Date.now();
      if (changed) saveLocal();
      emit(changed ? 'remote' : 'sync');
    }, (e) => {
      sync.state = 'error';
      sync.error = 'Không đọc được dữ liệu trên tài khoản (' + ((e && e.code) || 'lỗi') + ').';
      emit('sync');
    });
  } catch (e) { /* stays local */ }
}

// ---------- own books' content (Claude-written books, sentence packs) ----------
export async function putContent(bookId, chapters) {
  const key = 'polyknow.content.' + bookId;
  lsSet(key, chapters);
  if (!sync.db) return;
  const col = 'data/users/' + sync.uid + '/lists/content';
  for (let i = 0; i < chapters.length; i++) {
    await sync.db.doc(col + '/' + docId(bookId) + '~' + i).set(JSON.parse(JSON.stringify({ book: bookId, i, c: chapters[i] })));
  }
}

export async function getContent(bookId, n) {
  const local = lsGet('polyknow.content.' + bookId, null);
  if (local && local.length >= n) return local;
  if (!sync.db) return local;
  const col = 'data/users/' + sync.uid + '/lists/content';
  const out = [];
  for (let i = 0; i < n; i++) {
    const s = await sync.db.doc(col + '/' + docId(bookId) + '~' + i).get();
    if (s.exists) out[i] = s.data().c;
  }
  if (out.filter(Boolean).length) lsSet('polyknow.content.' + bookId, out);
  return out;
}

export async function dropContent(bookId, n) {
  try { localStorage.removeItem('polyknow.content.' + bookId); } catch (e) { /* ignore */ }
  if (!sync.db) return;
  const col = 'data/users/' + sync.uid + '/lists/content';
  for (let i = 0; i < n; i++) await sync.db.doc(col + '/' + docId(bookId) + '~' + i).delete().catch(() => {});
}

// ---------- helpers ----------
export function deckCards(deckId) { return S.cards[deckId] || (S.cards[deckId] = {}); }

export function allCards() {
  const out = {};
  for (const d in S.cards) Object.assign(out, S.cards[d]);
  return out;
}

export function logs() { return sumLogs(S.logs); }

export function log(delta, ts = Date.now()) {
  const mine = S.logs[deviceId] || (S.logs[deviceId] = {});
  record(mine, ts, delta);
  save('logs');
}

export function today() { return logs()[dateKey(Date.now())] || {}; }

export function settings(patch) {
  Object.assign(S.settings, patch);
  S.ui.settingsT = Date.now();
  save('settings');
}

export function stamp(part, id, value) {
  S[part][id] = Object.assign({}, value, { t: Date.now() });
  save(part);
}

export function exportJson() {
  const out = Object.assign({}, S);
  delete out.ui;
  return JSON.stringify({ app: 'polyknow', v: 1, at: new Date().toISOString(), data: out });
}

export { deviceId, lsGet, lsSet };
