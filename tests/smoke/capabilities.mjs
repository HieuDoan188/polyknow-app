// Smoke test with mocked claude.ai capabilities: db + user, Google Drive (mcp), Claude (sample).
import { JSDOM, ResourceLoader } from 'jsdom';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.argv[2];
class Local extends ResourceLoader { fetch(url) { const p = join(ROOT, url.replace(/^https:\/\/example\.test\//, '')); if (url.includes('/js/') || !existsSync(p)) return Promise.resolve(Buffer.from('')); return Promise.resolve(readFileSync(p)); } }
const dom = new JSDOM(readFileSync(join(ROOT, 'index.html'), 'utf8').replace(/<script type="module"[^>]*><\/script>/, '').replace(/<link rel="stylesheet" href="https:[^>]*>/, ''), { url: 'https://example.test/', pretendToBeVisual: true, runScripts: 'dangerously', resources: new Local() });
const { window } = dom;
const errors = [];
window.console.error = (...a) => errors.push(a.map((x) => (x && x.stack) || String(x)).join(' '));
window.addEventListener('error', (e) => errors.push('window error: ' + e.message));
for (const k of ['DOMParser', 'document', 'localStorage', 'location', 'navigator', 'HTMLElement', 'Node', 'NodeFilter', 'MutationObserver']) {
  try { globalThis[k] = window[k]; } catch (e) { Object.defineProperty(globalThis, k, { value: window[k], configurable: true }); }
}
globalThis.window = window;
window.IntersectionObserver = globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
window.scrollTo = () => {};
window.Range.prototype.getBoundingClientRect = () => ({ top: 0, bottom: 10, left: 0, right: 10 });
window.HTMLElement.prototype.focus = function () {};
globalThis.fetch = window.fetch = async (url) => {
  const p = join(ROOT, String(url).replace(/^https:\/\/example\.test\//, ''));
  if (!existsSync(p)) return { ok: false, status: 404 };
  const buf = readFileSync(p);
  return { ok: true, status: 200, body: null, json: async () => JSON.parse(buf.toString('utf8')) };
};

// ---------- db mock ----------
const store = new Map(); // path -> body
const listeners = new Map(); // collection path -> [fn]
const colOf = (p) => p.slice(0, p.lastIndexOf('/'));
function snapCol(cp) {
  const docs = [...store].filter(([p]) => colOf(p) === cp).map(([p, b]) => ({ id: p.slice(p.lastIndexOf('/') + 1), exists: true, data: () => JSON.parse(JSON.stringify(b)), metadata: { fromCache: false } }));
  return { docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false, hasPendingWrites: false }, docChanges: () => [] };
}
function notify(cp) { for (const fn of listeners.get(cp) || []) setTimeout(() => fn(snapCol(cp)), 5); }
let writes = 0;
const db = {
  doc(path) {
    if (path.split('/').length % 2) throw new TypeError('doc path parity ' + path);
    return {
      id: path.slice(path.lastIndexOf('/') + 1), path,
      async set(b) { if (JSON.stringify(b).length > 256 * 1024) throw { code: 'invalid_argument', message: 'too big' }; writes++; store.set(path, JSON.parse(JSON.stringify(b))); notify(colOf(path)); },
      async get() { const b = store.get(path); return { id: path, exists: !!b, data: () => b, metadata: { fromCache: false } }; },
      async delete() { store.delete(path); notify(colOf(path)); },
    };
  },
  collection(path) {
    if (!(path.split('/').length % 2)) throw new TypeError('collection path parity ' + path);
    return { path, onSnapshot(next) { const l = listeners.get(path) || []; l.push(next); listeners.set(path, l); setTimeout(() => next(snapCol(path)), 10); return () => {}; } };
  },
};
const user = { id: async () => 'u1' };

// ---------- Drive mock ----------
const driveCalls = [];
let nid = 0;
const HYDRO = `# Thủy canh căn bản\n\n## Dung dịch dinh dưỡng\n\nDung dịch dinh dưỡng thủy canh cần cân bằng đạm, lân, kali và vi lượng. Độ dẫn điện EC và độ pH quyết định khả năng hút khoáng của rễ. Cây trồng thủy canh như dưa lưới cần EC thay đổi theo giai đoạn.\n\n## Quản lý rễ và oxy\n\nRễ cây cần oxy hòa tan; nhiệt độ dung dịch cao làm giảm oxy và tăng nguy cơ thối rễ. Nông nghiệp công nghệ cao dùng máy sục khí.`;
const mcp = {
  async callTool(server, tool, input) {
    driveCalls.push([tool, input]);
    if (server !== 'Google Drive') throw { code: 'server_not_connected' };
    if (tool === 'search_files') {
      if (/title contains 'Thư viện'/.test(input.query)) return { payload: { files: [{ id: 'F1', title: 'Thư viện nông nghiệp', mimeType: 'application/vnd.google-apps.folder' }] } };
      if (/parentId = 'F1'/.test(input.query)) return { payload: { files: [{ id: 'D1', title: 'Thủy canh căn bản.pdf', mimeType: 'application/pdf', modifiedTime: '2026-12-01', viewUrl: 'https://drive.google.com/file/d/D1/view' }, { id: 'F2', title: 'Phụ', mimeType: 'application/vnd.google-apps.folder' }] } };
      if (/parentId = 'F2'/.test(input.query)) return { payload: { files: [{ id: 'D2', title: 'Ghi chú · cũ', mimeType: 'application/vnd.google-apps.document' }] } };
      if (/title = 'PolyKnow'/.test(input.query)) return { payload: { files: [] } };
      return { payload: { files: [] } };
    }
    if (tool === 'read_file_content') return { payload: { fileContent: HYDRO } };
    if (tool === 'create_file') return { payload: { id: 'N' + ++nid, viewUrl: 'https://docs.google.com/document/d/N' + nid + '/edit' } };
    if (tool === 'trash_file') return { payload: {} };
    throw { code: 'tool_error' };
  },
};

// ---------- Claude mock ----------
const prompts = [];
const sample = Object.assign(async (prompt, opts = {}) => {
  prompts.push(prompt.slice(0, 60));
  let text = 'Câu trả lời mẫu.';
  if (/Bạn đang viết chương/.test(prompt)) text = '### Mục một\n\nDinh dưỡng khoáng cho cây thủy canh gồm đạm, lân, kali. Dung dịch dinh dưỡng cần đo EC.\n\n- Ý một\n- Ý hai\n\n### Tự kiểm tra\n\n1. EC là gì?\n\n### Ý chính\n\n- EC quyết định hút khoáng';
  if (opts.onText) opts.onText({ text, delta: text });
  return { text, truncated: false, sources: [] };
}, {
  async json(prompt) {
    prompts.push(prompt.slice(0, 60));
    if (/đề cương/.test(prompt)) return { title: 'Dinh dưỡng khoáng thủy canh', summary: 'Hiểu và pha dung dịch.', chapters: [{ title: 'Nguyên tố đa lượng', summary: 'N P K', concepts: ['đạm', 'lân'] }, { title: 'EC và pH', summary: 'đo và chỉnh', concepts: ['EC'] }] };
    if (/thẻ ôn tập/.test(prompt)) return [{ q: 'EC đo gì?', a: 'Nồng độ muối hòa tan.' }, { q: 'pH tối ưu?', a: 'Khoảng 5.5 đến 6.5.' }];
    if (/câu .* thông dụng/.test(prompt)) { const n = +/Tạo (\d+)/.exec(prompt)[1]; return { chapter: 'Ở chợ', items: Array.from({ length: n }, (_, i) => ({ text: 'Hello ' + i, rom: '', meaning: 'Xin chào ' + i })) }; }
    return {};
  },
  async limits() { return { webSearch: true }; },
});

window.claude = { use: async (n) => ({ db, user, mcp, sample }[n] || null) };

const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 5000) { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await tick(25); } return false; }
const $ = (s) => window.document.querySelector(s);
const go = async (h) => { window.location.hash = h; await tick(80); };
const check = (name, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + name); if (!ok) process.exitCode = 1; };

await import(join(ROOT, 'js/app.js'));
const ST = await import(join(ROOT, 'js/store.js'));
const S = ST.S;
check('sync ready', await waitFor(() => ST.sync.ready && ST.sync.state === 'synced'));

// Drive folder
await go('library');
await waitFor(() => $('#addF'));
$('#addF').click();
$('#fq').value = 'Thư viện';
$('#fgo').click();
await waitFor(() => window.document.querySelector('#fres .hit'));
window.document.querySelector('#fres .hit').click();
check('drive book on shelf', await waitFor(() => window.document.querySelector('[data-book="drv-D1"]')));
check('notes file in subfolder skipped', !S.books['drv-D2']);
window.document.querySelector('[data-book="drv-D1"]').click();
check('drive book read', await waitFor(() => $('#art') && /EC/.test($('#art').textContent)));
check('drive book linked into graph', await waitFor(() => !!(S.books['drv-D1'].vec && S.books['drv-D1'].vec.length && !S.books['drv-D1'].vstale), 30000));
await waitFor(() => window.document.querySelectorAll('#rel > div').length > 0, 3000);
console.log('  related for drive book:', window.document.querySelectorAll('#rel > div').length, [...window.document.querySelectorAll('#rel > div > button:first-child')].map((b) => b.textContent.slice(0, 50)).join(' | '));
$('#cnote').value = 'Nhớ đo EC mỗi sáng';
$('#cnote').dispatchEvent(new window.Event('input'));
await tick(700);
$('#dsync').click();
check('notes saved to Drive', await waitFor(() => driveCalls.some(([t, i]) => t === 'create_file' && /Ghi chú · Thủy canh/.test(i.title) && i.parentId === 'F1')));
const md = driveCalls.find(([t, i]) => t === 'create_file' && /Ghi chú/.test(i.title))[1].textContent;
check('notes markdown has note', /Nhớ đo EC mỗi sáng/.test(md));
// AI cards from chapter
$('#mk').click();
await waitFor(() => window.document.querySelector('.dialog'));
window.document.querySelector('.dialog [data-x="1"]').click();
await tick(50);
check('knowledge cards added', Object.keys(S.kcards).length === 2);

// Create a book with Claude
await go('create');
$('#topic').value = 'Dinh dưỡng khoáng cho cây thủy canh';
$('#f').dispatchEvent(new window.Event('submit', { cancelable: true }));
check('outline shown', await waitFor(() => $('#write')));
$('#write').click();
check('book written', await waitFor(() => /Xong:/.test(window.document.body.textContent), 6000));
const aiId = Object.keys(S.books).find((k) => k.startsWith('ai-'));
check('ai book saved', !!aiId && S.books[aiId].chapters === 2);
check('ai content in db', [...store.keys()].some((k) => k.includes('/lists/content/' + aiId)));
console.log('  ai book links:', window.document.querySelectorAll('.rel [data-o]').length);
$('#drive').click();
check('ai book saved to Drive', await waitFor(() => driveCalls.some(([t, i]) => t === 'create_file' && i.title === 'Dinh dưỡng khoáng thủy canh')));
check('app folder created', driveCalls.some(([t, i]) => t === 'create_file' && i.title === 'PolyKnow'));

// Sentence pack
await go('pack');
$('#lang').value = '0';
$('#topic').value = 'chợ';
$('#n').value = '25';
$('#f').dispatchEvent(new window.Event('submit', { cancelable: true }));
check('pack created', await waitFor(() => Object.values(S.books).some((b) => b.kind === 'pack')));

// Today includes knowledge + pack
await go('today');
await waitFor(() => /\d/.test(($('#nCards') || {}).textContent || ''));
console.log('  today:', $('#nCards').textContent, '|', $('#mixLine').textContent);
check('queue has knowledge cards', /Kiến thức/.test($('#mixLine').textContent));
check('queue has pack language', /Tiếng Anh/.test($('#mixLine').textContent));
$('#start').click();
await tick(100);
for (let i = 0; i < 30 && $('#reveal'); i++) { $('#reveal').click(); await tick(5); window.document.querySelector('#grades button[data-g="3"]').click(); await tick(20); }
await tick(1800);
const keys = [...store.keys()].map((k) => k.replace('data/users/u1/', ''));
console.log('  db docs:', keys.filter((k) => !k.startsWith('lists')).sort().join(', '));
check('cards written in shards', keys.some((k) => /^cards-lang_korean-1000-\d$/.test(k)) && keys.some((k) => /^cards-lang_pack/.test(k)));
check('logs per device', keys.some((k) => k.startsWith('logs-')));
check('notes doc', keys.includes('notes-drv-D1'));
check('kcards doc', keys.includes('kcards'));

// another device grades a card later: merges in
const shard = keys.find((k) => /^cards-lang_korean-1000-\d$/.test(k));
const body = store.get('data/users/u1/' + shard);
const k1 = Object.keys(body.c)[0];
const newer = body.c[k1].slice(); newer[4] = Date.now() + 1000; newer[5] = 99;
store.set('data/users/u1/' + shard, { deck: body.deck, c: Object.assign({}, body.c, { [k1]: newer }) });
notify('data/users/u1');
await tick(80);
check('remote card merged', S.cards['lang:korean-1000']['lang:korean-1000|' + k1].reps === 99);
console.log('  db writes:', writes, 'drive calls:', driveCalls.length, 'claude calls:', prompts.length);
console.log('errors:', errors.length ? errors.join('\n') : 'none');
if (errors.length) process.exitCode = 1;
process.exit();
