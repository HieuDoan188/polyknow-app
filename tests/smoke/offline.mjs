// Smoke test: runs PolyKnow's modules in jsdom with local files served to fetch.
import { JSDOM, ResourceLoader } from 'jsdom';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.argv[2];
const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
class Local extends ResourceLoader { fetch(url) { const p = join(ROOT, url.replace(/^https:\/\/example\.test\//, '')); if (url.includes('/js/') || !existsSync(p)) return Promise.resolve(Buffer.from('')); return Promise.resolve(readFileSync(p)); } }
const dom = new JSDOM(html.replace(/<script type="module"[^>]*><\/script>/, '').replace(/<link rel="stylesheet" href="https:[^>]*>/, ''), { url: 'https://example.test/', pretendToBeVisual: true, runScripts: 'dangerously', resources: new Local() });
const { window } = dom;
const errors = [];
window.console.error = (...a) => { errors.push(a.map(String).join(' ')); };
window.addEventListener('error', (e) => errors.push('window error: ' + e.message));
for (const k of ['DOMParser', 'window', 'document', 'localStorage', 'location', 'navigator', 'HTMLElement', 'Node', 'NodeFilter', 'MutationObserver', 'getComputedStyle', 'MessageEvent', 'Event', 'KeyboardEvent']) {
  try { globalThis[k] = window[k]; } catch (e) { Object.defineProperty(globalThis, k, { value: window[k], configurable: true }); }
}
globalThis.window = window;
window.IntersectionObserver = globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
window.ResizeObserver = globalThis.ResizeObserver = class { observe() {} disconnect() {} };
window.scrollTo = () => {};
window.Range.prototype.getBoundingClientRect = () => ({ top: 0, bottom: 10, left: 0, right: 10 });
window.HTMLElement.prototype.focus = function () {};
const serve = async (url) => {
  const p = join(ROOT, String(url).replace(/^https:\/\/example\.test\//, ''));
  if (!existsSync(p)) return { ok: false, status: 404, json: async () => { throw new Error('404 ' + url); } };
  const buf = readFileSync(p);
  return { ok: true, status: 200, body: null, json: async () => JSON.parse(buf.toString('utf8')), text: async () => buf.toString('utf8') };
};
globalThis.fetch = window.fetch = serve;

const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 4000) {
  const t = Date.now();
  while (Date.now() - t < ms) { if (fn()) return true; await tick(25); }
  return false;
}
const $ = (s) => window.document.querySelector(s);
const go = async (h) => { window.location.hash = h; await tick(60); };
const check = (name, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + name); if (!ok) process.exitCode = 1; };

await import(join(ROOT, 'js/app.js'));
check('boot shows today', await waitFor(() => $('#nCards') && /\d/.test($('#nCards').textContent)));
console.log('  today cards:', $('#nCards').textContent, '|', $('#estLine').textContent);
console.log('  mix:', $('#mixLine').textContent);

$('#start').click();
await tick(80);
check('study opens a card', await waitFor(() => $('#flash')));
let graded = 0;
for (let i = 0; i < 8; i++) {
  if (!$('#reveal')) break;
  $('#reveal').click();
  await tick(20);
  const g = window.document.querySelector('#grades button[data-g="' + (i % 4 === 0 ? 1 : 3) + '"]');
  if (!g) break;
  g.click();
  graded++;
  await waitFor(() => $('#flash') || /Xong/.test(window.document.body.textContent), 1500);
}
check('graded 8 cards', graded === 8);
const S = (await import(join(ROOT, 'js/store.js'))).S;
const cardsN = Object.values(S.cards).reduce((a, d) => a + Object.keys(d).length, 0);
check('cards saved in state', cardsN >= 3);
console.log('  cards in state:', cardsN, 'decks:', Object.keys(S.cards).join(','));
$('#undo') && !$('#undo').hidden && $('#undo').click();
await tick(40);

await go('langs');
check('languages list', await waitFor(() => window.document.querySelectorAll('.lang').length >= 5));
window.document.querySelector('[data-m="focus"][data-id="japanese-1000"]').click();
await tick(60);
check('japanese set to focus', S.settings.decks['japanese-1000'] && S.settings.decks['japanese-1000'].mode === 'focus');
await go('langs');
await waitFor(() => window.document.querySelector('[data-open]'));
window.document.querySelector('[data-open="korean-1000"]').click();
await tick(80);
check('language detail', await waitFor(() => /Chương/.test(window.document.body.textContent) && $('#basics')));
window.document.querySelector('[data-ch]').click();
await tick(30);
check('sentences listed', window.document.querySelectorAll('.sent').length > 5);
$('#basics').click();
await tick(100);
check('basics home', await waitFor(() => window.document.querySelector('[data-prac]')));
window.document.querySelector('[data-prac]').click();
await tick(40);
const ch = window.document.querySelector('[data-o]');
check('practice question', !!ch);
ch && ch.click();
await tick(30);
check('practice answer recorded', Object.keys(S.basics.letters).length >= 1);
$('#home').click();
await waitFor(() => window.document.querySelector('[data-les]'));
window.document.querySelector('[data-les]').click();
await tick(30);
check('lesson opens', /Tự kiểm tra/.test(window.document.body.textContent));

await go('library');
check('library shelves', await waitFor(() => window.document.querySelectorAll('[data-book]').length >= 10));
$('#q').value = 'nhân quả';
$('#q').dispatchEvent(new window.Event('input'));
await tick(20);
console.log('  quick search hits:', window.document.querySelectorAll('#hits .hit').length);
window.document.querySelector('[data-book="toan-hoc"]').click();
await tick(100);
check('reader opens', await waitFor(() => $('#art') && $('#art').children.length > 3));
console.log('  related:', window.document.querySelectorAll('#rel > div').length, 'concepts:', [...window.document.querySelectorAll('#cons .chip')].map((x) => x.textContent).join(', '));
// highlight a piece of text
const p = [...$('#art').querySelectorAll('[data-b]')].find((x) => x.firstChild && x.firstChild.nodeType === 3 && x.firstChild.nodeValue.length > 25) || [...$('#art').querySelectorAll('[data-b]')].find((x) => x.textContent.length > 25);
console.log('  art blocks:', $('#art').querySelectorAll('[data-b]').length);
const r = window.document.createRange();
r.setStart(p.firstChild.nodeType === 3 ? p.firstChild : p.firstChild.firstChild, 0);
r.setEnd(p.firstChild.nodeType === 3 ? p.firstChild : p.firstChild.firstChild, 20);
const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
$('#art').dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }));
await tick(20);
check('selection bar', !!$('#selbar'));
$('#selbar [data-c="g"]') && $('#selbar [data-c="g"]').click();
await tick(60);
check('highlight painted', !!$('#art mark'));
$('#cnote').value = 'Ghi chú thử';
$('#cnote').dispatchEvent(new window.Event('input'));
await tick(700);
check('chapter note saved', S.notes['toan-hoc'] && S.notes['toan-hoc'].ch[0] && S.notes['toan-hoc'].ch[0].n === 'Ghi chú thử');
$('#next').click();
await tick(40);
check('next chapter', S.ui.reading.ch === 1 && S.read['toan-hoc#0']);

await go('graph');
check('graph svg', await waitFor(() => window.document.querySelectorAll('#svg g').length >= 10));
console.log('  graph nodes:', window.document.querySelectorAll('#svg g').length, 'links:', window.document.querySelectorAll('#svg line').length, 'concepts:', window.document.querySelectorAll('.concepts > .chip').length);
window.document.querySelector('#svg g').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
await tick(30);
check('graph panel', /Nối với/.test($('#panel').textContent));
const cchip = window.document.querySelector('.concepts > .chip');
cchip.click();
await tick(60);
check('concept page', await waitFor(() => /chương ở/.test(window.document.body.textContent)));

await go('create');
check('create form', !!$('#topic'));
await go('pack');
check('pack form', !!$('#lang'));
await go('settings');
check('settings', !!$('#minutes'));
await go('today');
await waitFor(() => /\d/.test(($('#nCards') || {}).textContent || ''));
console.log('  today after study:', $('#nCards').textContent, '|', $('#estLine').textContent);

console.log('errors:', errors.length ? errors.join('\n') : 'none');
if (errors.length) process.exitCode = 1;
process.exit();
