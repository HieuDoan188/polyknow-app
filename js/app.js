// PolyKnow: one daily review queue for many languages + a linked knowledge library.
import { S, sync, onChange, startSync } from './store.js';
import { init, D, onGraph } from './data.js';
import { $, $$, ICON, esc } from './ui.js';
import * as Today from './views/today.js';
import * as Study from './views/study.js';
import * as Langs from './views/langs.js';
import * as Library from './views/library.js';
import * as GraphV from './views/graphv.js';
import * as Create from './views/create.js';
import * as Settings from './views/settings.js';

const $app = $('#app');
const ROUTES = {
  today: [Today.render, 'today'],
  study: [Study.render, 'today'],
  langs: [Langs.render, 'langs'],
  lang: [Langs.renderLang, 'langs'],
  basics: [Langs.renderBasics, 'langs'],
  pack: [Create.renderPack, 'langs'],
  library: [Library.render, 'library'],
  read: [Library.renderReader, 'library'],
  concept: [GraphV.renderConcept, 'graph'],
  graph: [GraphV.render, 'graph'],
  create: [Create.render, 'library'],
  settings: [Settings.render, 'settings'],
};
let current = null;

$$('[data-i]').forEach((el) => { el.innerHTML = ICON[el.dataset.i]; });

export function go(name) {
  if (location.hash === '#' + name) route();
  else location.hash = name;
}
window.PK = { go };

function route() {
  if (!D.ready) return;
  const name = (location.hash || '#today').slice(1);
  const r = ROUTES[name] || ROUTES.today;
  if (current && current.leave) current.leave();
  $$('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === r[1]));
  window.scrollTo(0, 0);
  try {
    current = r[0]($app) || null;
  } catch (e) {
    console.error(e);
    $app.innerHTML = '<div class="card"><h2>Có lỗi khi mở màn hình này</h2><p class="muted"></p><a class="btn" href="#today">Về Hôm nay</a></div>';
    $('p', $app).textContent = String(e && e.message || e);
  }
  $app.focus({ preventScroll: true });
}

function paintSync() {
  const el = $('#sync');
  const t = $('span', el);
  el.className = 'sync' + (sync.state === 'synced' ? ' ok' : sync.state === 'error' ? ' err' : '');
  t.textContent = sync.state === 'synced' ? 'Đã lưu vào tài khoản' : sync.state === 'loading' ? 'Đang tải từ tài khoản' : sync.state === 'error' ? 'Chưa lưu được' : 'Lưu trên máy này';
  el.title = sync.error || (sync.db ? 'Tiến độ đồng bộ giữa các thiết bị qua tài khoản claude.ai' : 'Mở trong claude.ai để đồng bộ giữa các thiết bị');
}

onGraph(() => {
  const m = document.getElementById('graphMsg');
  if (m) m.textContent = D.graphMsg;
  if (D.graphState === 'ready' && current && current.graph) current.graph();
});

onChange((what) => {
  paintSync();
  if (what === 'remote' && current && current.remote) current.remote();
});

document.addEventListener('keydown', (e) => {
  if (e.target.closest('input,textarea,select,[contenteditable]')) return;
  if (current && current.key) current.key(e);
});

window.addEventListener('hashchange', route);

(async function boot() {
  paintSync();
  const msg = $('#bootMsg');
  try {
    await init((n) => { msg.textContent = 'Đang tải mạng kiến thức… ' + Math.round(n / 1024) + ' KB'; });
  } catch (e) {
    $app.innerHTML = '<div class="card"><h2>Không tải được dữ liệu</h2><p class="muted">Kiểm tra kết nối rồi tải lại trang.</p></div>';
    return;
  }
  route();
  startSync();
})();

export { esc };
