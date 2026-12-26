// Today: one session button, the mix of today's cards, streak, calendar, forecast, continue reading.
import { S, logs, allCards } from '../store.js';
import { streak, calendar, dateKey } from '../core/tracker.js';
import { forecast } from '../core/queue.js';
import { library, splitKey, D } from '../data.js';
import { related } from '../core/graph.js';
import { esc } from '../ui.js';
import { plan } from './plan.js';

function level(day) {
  if (!day) return '';
  const n = (day.reviews || 0) + (day.newCards || 0) + (day.read || 0) * 5;
  return n === 0 ? '' : n < 10 ? 'l1' : n < 30 ? 'l2' : n < 60 ? 'l3' : 'l4';
}

export function render(app) {
  const L = logs();
  const now = Date.now();
  const td = L[dateKey(now)] || {};
  const cards = allCards();
  const fc = forecast(cards, now, 7);
  const fmax = Math.max(1, ...fc);
  const cal = calendar(L, now, 18);
  const lastRead = S.ui.reading;
  const lib = library();
  const rb = lastRead && lib.find((b) => b.id === lastRead.book);
  const rel = rb ? related(D.graph, lastRead.book + '#' + lastRead.ch, 1)[0] : null;
  const relInfo = rel ? (() => { const k = splitKey(rel[0]); const b = lib.find((x) => x.id === k.book); return b ? { b, ch: k.ch, t: b.toc[k.ch] } : null; })() : null;
  const weekday = new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'numeric' });

  app.innerHTML = `
  <section class="hero">
    <div class="go">
      <div class="small" style="font-weight:600">${esc(weekday)}</div>
      <h1 style="margin:0">Phiên hôm nay</h1>
      <div><span class="big" id="nCards">…</span> <span style="font-size:22px;font-weight:700">thẻ</span></div>
      <div id="mixLine" class="mix"></div>
      <p id="estLine" style="margin:0;font-weight:600"></p>
      <button class="btn" id="start" disabled>Bắt đầu</button>
      <div id="extra"></div>
    </div>
    <div class="side">
      <div class="figs">
        <div><b>${streak(L, now)}</b><span class="small muted">ngày liên tiếp</span></div>
        <div><b>${(td.reviews || 0) + (td.newCards || 0)}</b><span class="small muted">thẻ đã ôn hôm nay</span></div>
        <div><b>${Math.round((td.seconds || 0) / 60)}</b><span class="small muted">phút hôm nay</span></div>
      </div>
      <div>
        <div class="small muted" style="margin-bottom:6px">18 tuần gần đây</div>
        <div class="heat" role="img" aria-label="Lịch học 18 tuần">${cal.map((c) => `<i class="${c.future ? 'f' : level(c.day)}" title="${c.key}"></i>`).join('')}</div>
      </div>
      <div>
        <div class="small muted" style="margin-bottom:6px">Thẻ đến hạn 7 ngày tới (cột xanh là hôm nay)</div>
        <div class="fc" role="img" aria-label="Dự báo thẻ đến hạn">${fc.map((n, i) => `<div style="height:${Math.max(3, (n / fmax) * 100)}%" title="${n} thẻ"></div>`).join('')}</div>
        <div class="row spread tiny muted"><span>hôm nay ${fc[0]}</span><span>+6 ngày ${fc[6]}</span></div>
      </div>
    </div>
  </section>
  <section class="grid">
    ${rb ? `<a class="card" href="#read" style="text-decoration:none;color:var(--ink)">
      <div class="small muted">Đọc tiếp</div>
      <h3 style="margin:.2em 0">${esc(rb.toc[lastRead.ch] || rb.title)}</h3>
      <div class="small muted">${esc(rb.title)}</div></a>` : `<a class="card" href="#library" style="text-decoration:none;color:var(--ink)"><div class="small muted">Tủ sách</div><h3 style="margin:.2em 0">Mở một cuốn sách để bắt đầu đọc</h3><div class="small muted">${lib.length} cuốn sẵn sàng</div></a>`}
    ${relInfo ? `<button class="card" id="relGo" style="text-align:start;border:0;cursor:pointer;color:var(--ink)">
      <div class="small muted">Liên quan tới chương bạn vừa đọc</div>
      <h3 style="margin:.2em 0">${esc(relInfo.t || '')}</h3>
      <div class="small muted">${esc(relInfo.b.title)}</div></button>` : ''}
    <a class="card" href="#create" style="text-decoration:none;color:var(--ink)"><div class="small muted">Tạo kiến thức mới</div><h3 style="margin:.2em 0">Nhờ Claude soạn một cuốn sách chủ đề</h3><div class="small muted">Sách mới tự nối vào mạng kiến thức</div></a>
  </section>`;

  if (relInfo) app.querySelector('#relGo').onclick = () => { S.ui.reading = { book: relInfo.b.id, ch: relInfo.ch }; location.hash = 'read'; };

  let extra = 0;
  const fill = async () => {
    const p = await plan(extra);
    const n = p.list.length;
    app.querySelector('#nCards').textContent = n;
    const mix = {};
    for (const e of p.list) mix[e.deck] = (mix[e.deck] || 0) + 1;
    const names = Object.fromEntries(p.decks.map((d) => [d.id, d.kind === 'kn' ? 'Kiến thức' : d.meta.language]));
    const ml = app.querySelector('#mixLine');
    ml.textContent = '';
    for (const id in mix) { const s = document.createElement('span'); s.textContent = names[id] + ' ' + mix[id]; ml.appendChild(s); }
    app.querySelector('#estLine').textContent = n
      ? `Khoảng ${p.estMin} phút · ${p.due} thẻ ôn, ${p.fresh} câu mới${p.unlock ? ', ' + p.unlock + ' thẻ nghe hoặc nói mới mở' : ''}`
      : 'Bạn đã ôn xong mọi thẻ đến hạn hôm nay.';
    const btn = app.querySelector('#start');
    btn.disabled = !n;
    btn.onclick = () => { S.ui.session = { list: p.list, pos: 0, at: Date.now(), done: 0, ok: 0 }; location.hash = 'study'; };
    const ex = app.querySelector('#extra');
    ex.innerHTML = (p.overloaded ? '<p class="small" style="margin:0">Hôm nay nhiều thẻ ôn hơn ngân sách thời gian, nên app tạm không thêm câu mới. Ôn hết lượt này trước là cách nhanh nhất để nhẹ lại.</p>' : '') +
      (!p.decks.some((d) => d.focus) ? '<p class="small" style="margin:0">Chưa có ngôn ngữ trọng tâm nên không có câu mới. <a href="#langs">Chọn ngôn ngữ</a></p>' : '') +
      (p.decks.some((d) => d.focus) ? '<button class="link" id="more" style="color:var(--on-hl)">Thêm 5 câu mới</button>' : '');
    const more = ex.querySelector('#more');
    if (more) more.onclick = () => { extra += 5; fill(); };
    if (S.ui.session && S.ui.session.pos < S.ui.session.list.length && S.ui.session.at > Date.now() - 6 * 3600e3) {
      const r = document.createElement('button');
      r.className = 'link'; r.style.color = 'var(--on-hl)';
      r.textContent = 'Học tiếp phiên đang dở (' + (S.ui.session.list.length - S.ui.session.pos) + ' thẻ)';
      r.onclick = () => { location.hash = 'study'; };
      ex.appendChild(r);
    }
  };
  fill();
  return { remote: fill };
}
