// Knowledge map: books as nodes, shared ideas as links; concept pages across books.
import { S, save } from '../store.js';
import { D, CATS, library, splitKey, loadBook } from '../data.js';
import { bookLinks, conceptChapters, bookOf } from '../core/graph.js';
import { blockText } from '../core/text.js';
import { esc, toast, renderBlocks } from '../ui.js';
import { mdBlocks } from '../core/text.js';
import { openBook } from './library.js';
import * as AI from '../ai.js';

const W = 820, H = 600;

function layout(nodes, links) {
  const byCat = {};
  nodes.forEach((n) => (byCat[n.cat] = (byCat[n.cat] || 0) + 1));
  const cats = Object.keys(byCat);
  nodes.forEach((n, i) => {
    const a = (cats.indexOf(n.cat) / cats.length) * Math.PI * 2 + i * 0.37;
    n.x = W / 2 + Math.cos(a) * 220 + ((i * 53) % 40);
    n.y = H / 2 + Math.sin(a) * 180 + ((i * 31) % 40);
    n.vx = 0; n.vy = 0;
  });
  const idx = Object.fromEntries(nodes.map((n, i) => [n.id, i]));
  const L = links.filter((l) => idx[l[0]] != null && idx[l[1]] != null);
  const maxW = Math.max(1, ...L.map((l) => l[2]));
  for (let it = 0; it < 320; it++) {
    const t = 1 - it / 320;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i], b = nodes[j];
        let dx = a.x - b.x, dy = a.y - b.y;
        const d2 = Math.max(80, dx * dx + dy * dy);
        const f = 5200 / d2;
        const d = Math.sqrt(d2);
        dx /= d; dy /= d;
        a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f;
      }
    }
    for (const [x, y, w] of L) {
      const a = nodes[idx[x]], b = nodes[idx[y]];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const target = 170 - 90 * (w / maxW);
      const f = (d - target) * 0.012 * (0.4 + w / maxW);
      a.vx += (dx / d) * f; a.vy += (dy / d) * f; b.vx -= (dx / d) * f; b.vy -= (dy / d) * f;
    }
    for (const n of nodes) {
      n.vx += (W / 2 - n.x) * 0.004; n.vy += (H / 2 - n.y) * 0.004;
      n.x += Math.max(-14, Math.min(14, n.vx)) * t; n.y += Math.max(-14, Math.min(14, n.vy)) * t;
      n.vx *= 0.6; n.vy *= 0.6;
      n.x = Math.max(40, Math.min(W - 40, n.x)); n.y = Math.max(30, Math.min(H - 30, n.y));
    }
  }
  return L;
}

export function render(app) {
  if (D.graphState !== 'ready') {
    app.innerHTML = '<h1>Mạng kiến thức</h1><p class="muted" id="graphMsg"></p><p class="small muted">Việc này chỉ chạy một lần trên máy này, mất khoảng nửa phút. Bạn có thể sang màn khác, app làm tiếp phía sau.</p>';
    app.querySelector('#graphMsg').textContent = D.graphMsg || 'Đang chuẩn bị…';
    return { graph: () => render(app) };
  }
  const lib = library();
  const known = new Set(lib.map((b) => b.id));
  const links = bookLinks(D.graph, 0.3).filter((l) => known.has(l[0]) && known.has(l[1]));
  const linked = new Set(links.flatMap((l) => [l[0], l[1]]));
  const nodes = lib.filter((b) => linked.has(b.id) || b.src !== 'drive' || b.chapters).map((b) => ({ id: b.id, title: b.title, abbr: b.abbr || b.title.split(/\s+/).slice(0, 2).join(' '), cat: b.cat, n: b.chapters || 4 }));
  const L = layout(nodes, links);
  const maxW = Math.max(1, ...L.map((l) => l[2]));
  const pos = Object.fromEntries(nodes.map((n) => [n.id, n]));
  const concepts = (D.graph.concepts || []).filter(([t, bs]) => !D.generic.has(t) && bs.filter((b) => known.has(b)).length >= 2).slice(0, 60);
  let pick = S.ui.gpick && pos[S.ui.gpick] ? S.ui.gpick : null;

  app.innerHTML = `<h1>Mạng kiến thức</h1><p class="muted" style="max-width:720px">${nodes.length} cuốn sách, ${L.length} mối nối. Hai cuốn nối nhau khi có nhiều chương bàn cùng ý. Bấm một cuốn để xem nó nối với đâu.</p>
  <div class="gwrap"><div><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Bản đồ liên kết giữa các sách" id="svg">
    ${L.map(([a, b, w]) => `<line data-a="${esc(a)}" data-b="${esc(b)}" x1="${pos[a].x.toFixed(1)}" y1="${pos[a].y.toFixed(1)}" x2="${pos[b].x.toFixed(1)}" y2="${pos[b].y.toFixed(1)}" stroke-width="${(1 + 5 * (w / maxW)).toFixed(1)}"/>`).join('')}
    ${nodes.map((n) => `<g data-id="${esc(n.id)}" tabindex="0" role="button" aria-label="${esc(n.title)}"><circle cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="${(9 + Math.sqrt(n.n) * 2.2).toFixed(1)}" fill="${(CATS[n.cat] || CATS.mind).c}"/><text x="${n.x.toFixed(1)}" y="${(n.y + 14 + Math.sqrt(n.n) * 2.2 + 8).toFixed(1)}" text-anchor="middle">${esc(n.abbr.slice(0, 18))}</text></g>`).join('')}
  </svg><div class="legend" style="margin-top:8px">${Object.entries(CATS).filter(([k]) => nodes.some((n) => n.cat === k)).map(([, c]) => `<span><i style="background:${c.c}"></i>${esc(c.name)}</span>`).join('')}</div></div>
  <div class="card" id="panel"></div></div>
  <h2 style="margin-top:26px">Khái niệm chung giữa các sách</h2><p class="small muted">Những ý xuất hiện đậm ở nhiều cuốn. Bấm để xem chúng nằm ở đâu.</p>
  <div class="concepts">${concepts.map(([t, bs]) => `<button class="chip" data-t="${esc(t)}">${esc(t)} <span class="muted">${bs.filter((b) => known.has(b)).length}</span></button>`).join('')}</div>`;

  const panel = app.querySelector('#panel');
  function show(id) {
    pick = id;
    S.ui.gpick = id;
    app.querySelectorAll('#svg g').forEach((g) => g.classList.toggle('on', g.dataset.id === id));
    app.querySelectorAll('#svg line').forEach((l) => l.classList.toggle('on', l.dataset.a === id || l.dataset.b === id));
    if (!id) { panel.innerHTML = '<h3>Chọn một cuốn sách</h3><p class="small muted">Đường càng đậm, hai cuốn càng nhiều chương bàn cùng ý.</p>'; return; }
    const b = lib.find((x) => x.id === id);
    const mine = L.filter((l) => l[0] === id || l[1] === id).map((l) => [l[0] === id ? l[1] : l[0], l[2]]).sort((x, y) => y[1] - x[1]);
    // strongest chapter pair for each linked book
    const pairs = {};
    for (const [k, rel] of D.graph.related) {
      if (bookOf(k) !== id) continue;
      for (const [k2, s] of rel) {
        const ob = bookOf(k2);
        if (!pairs[ob] || pairs[ob].s < s) pairs[ob] = { a: k, b: k2, s };
      }
    }
    const bc = concepts.filter(([, bs]) => bs.includes(id)).slice(0, 10);
    panel.innerHTML = `<h3>${esc(b.title)}</h3><p class="small muted">${esc(b.desc || '')}</p><button class="btn small primary" id="open">Mở sách</button>
      <h3 style="margin-top:16px;font-size:16px">Nối với</h3><div class="rel">${mine.length ? mine.map(([o]) => {
        const ob = lib.find((x) => x.id === o); const p = pairs[o];
        const ta = p ? (b.toc[splitKey(p.a).ch] || '') : '', tb = p ? (ob.toc[splitKey(p.b).ch] || '') : '';
        return `<button data-go="${esc(p ? p.b : o + '#0')}">${esc(ob.title)}<small>${p ? esc(ta) + ' ↔ ' + esc(tb) : ''}</small></button>`;
      }).join('') : '<p class="small muted">Chưa có mối nối đủ mạnh.</p>'}</div>
      ${bc.length ? `<h3 style="margin-top:16px;font-size:16px">Khái niệm chung</h3><div class="concepts">${bc.map(([t]) => `<button class="chip" data-t="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : ''}`;
    panel.querySelector('#open').onclick = () => openBook(id);
    panel.querySelectorAll('[data-go]').forEach((x) => (x.onclick = () => { const k = splitKey(x.dataset.go); openBook(k.book, k.ch); }));
    panel.querySelectorAll('[data-t]').forEach(bindConcept);
  }
  function bindConcept(x) { x.onclick = () => { S.ui.concept = x.dataset.t; location.hash = 'concept'; }; }
  app.querySelectorAll('#svg g').forEach((g) => {
    g.onclick = () => show(g.dataset.id);
    g.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(g.dataset.id); } };
  });
  app.querySelectorAll('.concepts > [data-t]').forEach(bindConcept);
  show(pick);
  return { graph: () => render(app) };
}

export function renderConcept(app) {
  if (D.graphState !== 'ready') {
    app.innerHTML = '<p class="small"><a href="#graph">← Mạng kiến thức</a></p><p class="muted" id="graphMsg"></p>';
    app.querySelector('#graphMsg').textContent = D.graphMsg || 'Đang chuẩn bị…';
    return { graph: () => renderConcept(app) };
  }
  const t = S.ui.concept;
  if (!t) { location.hash = 'graph'; return null; }
  const lib = library();
  const hits = conceptChapters(D.graph, t).filter(([k]) => lib.some((b) => b.id === bookOf(k)));
  const byBook = {};
  for (const [k, w] of hits) (byBook[bookOf(k)] = byBook[bookOf(k)] || []).push([splitKey(k).ch, w]);
  app.innerHTML = `<p class="small"><a href="#graph">← Mạng kiến thức</a></p><h1>${esc(t)}</h1>
    <p class="muted">${hits.length} chương ở ${Object.keys(byBook).length} cuốn bàn đậm về khái niệm này.</p>
    <div class="row"><button class="btn primary" id="syn">Claude tổng hợp qua các sách</button><button class="btn" id="mk">Soạn sách riêng về khái niệm này</button></div>
    <div id="synOut" style="margin:14px 0"></div>
    <div class="grid" style="margin-top:12px">${Object.entries(byBook).map(([bid, chs]) => {
      const b = lib.find((x) => x.id === bid);
      return `<div class="card"><h3>${esc(b.title)}</h3><div class="rel">${chs.map(([c]) => `<button data-b="${esc(bid)}" data-c="${c}">${esc(b.toc[c] || 'Chương ' + (c + 1))}</button>`).join('')}</div></div>`;
    }).join('')}</div>`;
  app.querySelectorAll('[data-b]').forEach((x) => (x.onclick = () => openBook(x.dataset.b, +x.dataset.c)));
  app.querySelector('#mk').onclick = () => { S.ui.draft = Object.assign({}, S.ui.draft, { topic: t }); save(); location.hash = 'create'; };
  app.querySelector('#syn').onclick = async (ev) => {
    const btn = ev.target;
    btn.disabled = true; btn.textContent = 'Claude đang đọc các chương…';
    try {
      const top = hits.slice(0, 4);
      const parts = [];
      for (const [k] of top) {
        const { book, ch } = splitKey(k);
        const bk = await loadBook(book);
        const m = lib.find((x) => x.id === book);
        parts.push('Sách "' + m.title + '", chương "' + bk.chapters[ch].t + '":\n' + bk.chapters[ch].b.map(blockText).join('\n').slice(0, 2200));
      }
      const s = await (await AI.sampler());
      if (!s) throw { code: 'not_granted' };
      const r = await s(`Khái niệm "${t}" xuất hiện trong các chương sau ở thư viện cá nhân của một người.\n\n${parts.join('\n\n---\n\n')}\n\nBằng tiếng Việt, khoảng 250 từ, dùng Markdown: (1) khái niệm này nghĩa là gì, nói gọn; (2) mỗi sách nhìn nó từ góc nào, ghi tên sách; (3) chỗ các góc nhìn bổ sung hoặc mâu thuẫn nhau; (4) một việc cụ thể nên làm để áp dụng. Chỉ dựa trên nội dung được đưa.`);
      const out = app.querySelector('#synOut');
      out.className = 'ai';
      renderBlocks(out, mdBlocks(r.text));
      btn.remove();
    } catch (e) { btn.disabled = false; btn.textContent = 'Claude tổng hợp qua các sách'; toast(AI.message(e)); }
  };
  return { graph: () => renderConcept(app) };
}
