// Library shelves, search, Drive folders, and the reader with highlights, notes,
// review cards, related chapters and concepts.
import { S, save, log, stamp } from '../store.js';
import { D, CATS, library, bookMeta, loadBook, chapterKey, splitKey } from '../data.js';
import { related, chapterConcepts } from '../core/graph.js';
import { fold, blockText } from '../core/text.js';
import { esc, toast, renderBlocks, fmtDate, safeUrl, dialog } from '../ui.js';
import * as Drive from '../drive.js';
import * as AI from '../ai.js';

const COLORS = [['y', 'Vàng'], ['g', 'Xanh lá'], ['b', 'Xanh dương'], ['p', 'Hồng']];
const COLOR_CSS = { y: 'var(--mark-y)', g: 'var(--mark-g)', b: 'var(--mark-b)', p: 'var(--mark-p)' };

function readCount(b) {
  let n = 0;
  for (let i = 0; i < (b.chapters || 0); i++) if (S.read[b.id + '#' + i] && !S.read[b.id + '#' + i].del) n++;
  return n;
}

function cover(b) {
  const c = (CATS[b.cat] || CATS.mind).c;
  return `<span class="cover" style="background:${c}" aria-hidden="true">${esc(b.abbr || b.title.slice(0, 14))}</span>`;
}

function bookCard(b) {
  const n = readCount(b);
  return `<button class="book" data-book="${esc(b.id)}">${cover(b)}<span><h3>${esc(b.title)}</h3><p>${esc(b.desc || (b.path ? 'Drive › ' + b.path : ''))}</p>
    <span class="tiny muted">${b.chapters ? b.chapters + ' chương' : 'chưa mở'}${n ? ' · đã đọc ' + n : ''}</span></span></button>`;
}

export function openBook(id, ch = null) {
  const last = S.ui.lastCh || {};
  S.ui.reading = { book: id, ch: ch != null ? ch : last[id] || 0 };
  save();
  location.hash = 'read';
}

// ---------- Drive folders ----------
export async function scanDrive(onMsg) {
  const folders = (S.drive && S.drive.folders) || [];
  if (!folders.length) return 0;
  const seen = new Set();
  let added = 0;
  for (const f of folders) {
    onMsg && onMsg('Đang quét ' + f.name + '…');
    const files = await Drive.listFolder(f, 2, (n) => onMsg && onMsg('Đang quét ' + f.name + '… ' + n + ' tài liệu'));
    for (const x of files) {
      const id = 'drv-' + x.id;
      seen.add(id);
      const old = S.books[id];
      if (!old || old.del || old.mod !== x.mod || old.title !== x.title.replace(/\.(pdf|docx?|txt|md|odt)$/i, '')) {
        S.books[id] = Object.assign({}, old && !old.del ? old : {}, {
          kind: 'drive', fileId: x.id, title: x.title.replace(/\.(pdf|docx?|txt|md|odt)$/i, ''), mime: x.mime, mod: x.mod, url: x.url, path: (f.name + (x.path ? ' › ' + x.path : '')), parent: x.parent || f.id, folder: f.id, t: Date.now(),
        });
        if (!old || old.del) added++;
      }
    }
  }
  // files no longer in the chosen folders leave the shelf
  for (const id in S.books) if (S.books[id].kind === 'drive' && !S.books[id].del && !seen.has(id)) S.books[id] = { del: 1, t: Date.now() };
  S.drive = Object.assign({}, S.drive, { scanned: Date.now(), t: Date.now() });
  save('books');
  save('drive');
  return added;
}

function driveBar(el, rerender) {
  const st = S.drive || {};
  const folders = st.folders || [];
  el.innerHTML = `<span>${folders.length ? 'Thư mục Drive: ' + folders.map((f) => esc(f.name)).join(', ') + (st.scanned ? ' · quét lúc ' + fmtDate(st.scanned) : '') : 'Kết nối thư mục Google Drive để tài liệu trong đó hiện thành sách đọc được, ghi chú lưu ngược lên Drive.'}</span>
    <button class="btn small" id="addF">Thêm thư mục</button>${folders.length ? '<button class="btn small ghost" id="scan">Quét lại</button>' : ''}<div id="fpick" style="flex-basis:100%"></div>`;
  el.querySelector('#addF').onclick = () => {
    const box = el.querySelector('#fpick');
    box.innerHTML = '<div class="row" style="margin-top:8px"><input id="fq" placeholder="Tên thư mục, ví dụ: Thư viện" style="flex:1;min-width:200px"><button class="btn small primary" id="fgo">Tìm</button></div><div id="fres" class="hits"></div>';
    const go = async () => {
      const q = box.querySelector('#fq').value.trim();
      if (!q) return;
      const res = box.querySelector('#fres');
      res.textContent = 'Đang tìm trên Drive…';
      try {
        const list = await Drive.findFolders(q);
        res.textContent = '';
        if (!list.length) { res.textContent = 'Không thấy thư mục nào có tên chứa "' + q + '".'; return; }
        for (const f of list) {
          const b = document.createElement('button');
          b.className = 'hit';
          b.textContent = f.name;
          const sm = document.createElement('small');
          sm.textContent = folders.some((x) => x.id === f.id) ? 'Đã thêm' : 'Bấm để thêm vào tủ sách';
          b.appendChild(sm);
          b.onclick = async () => {
            if (folders.some((x) => x.id === f.id)) return;
            S.drive = Object.assign({}, S.drive, { folders: folders.concat([{ id: f.id, name: f.name }]), t: Date.now() });
            save('drive');
            res.textContent = 'Đang quét ' + f.name + '…';
            try { const n = await scanDrive((m) => (res.textContent = m)); toast('Đã thêm ' + n + ' tài liệu từ Drive.'); } catch (e) { toast(Drive.message(e), 6000); }
            rerender();
          };
          res.appendChild(b);
        }
      } catch (e) { res.textContent = Drive.message(e); }
    };
    box.querySelector('#fgo').onclick = go;
    box.querySelector('#fq').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    box.querySelector('#fq').focus();
  };
  const sc = el.querySelector('#scan');
  if (sc) sc.onclick = async () => {
    sc.disabled = true;
    const span = el.querySelector('span');
    try { const n = await scanDrive((m) => (span.textContent = m)); toast(n ? 'Có ' + n + ' tài liệu mới từ Drive.' : 'Drive không có tài liệu mới.'); } catch (e) { toast(Drive.message(e), 6000); }
    rerender();
  };
}

export function render(app) {
  const all = library();
  app.innerHTML = `<div class="row spread"><div><h1>Tủ sách</h1><p class="muted">${all.length} cuốn · đọc, đánh dấu, ghi chú và biến ý quan trọng thành thẻ ôn.</p></div><a class="btn hl" href="#create">Nhờ Claude soạn sách mới</a></div>
    <div class="row"><input id="q" type="search" placeholder="Tìm tên sách hoặc chương" style="flex:1;min-width:220px" value="${esc(S.ui.libq || '')}"><button class="btn small ghost" id="deep">Tìm trong nội dung</button></div>
    <div id="hits" class="hits"></div>
    <div class="drivebar" id="drive"></div>
    <div id="shelves"></div>`;
  const shelves = app.querySelector('#shelves');
  const groups = {};
  for (const b of all) (groups[b.cat] = groups[b.cat] || []).push(b);
  const order = ['ai', 'tech', 'mind', 'exam', 'biz', 'life', 'drive'];
  shelves.innerHTML = order.filter((c) => groups[c]).concat(Object.keys(groups).filter((c) => !order.includes(c)))
    .map((c) => `<section class="shelf"><h2><i style="background:${(CATS[c] || CATS.mind).c}"></i>${esc((CATS[c] || { name: c }).name)}</h2><div class="grid">${groups[c].map(bookCard).join('')}</div></section>`).join('') ||
    '<p class="muted">Tủ sách đang trống. Thêm thư mục Drive hoặc nhờ Claude soạn một cuốn.</p>';
  app.querySelectorAll('[data-book]').forEach((b) => (b.onclick = () => openBook(b.dataset.book)));
  driveBar(app.querySelector('#drive'), () => render(app));

  const hits = app.querySelector('#hits');
  const quick = () => {
    const q = fold(app.querySelector('#q').value.trim());
    S.ui.libq = app.querySelector('#q').value;
    hits.textContent = '';
    if (q.length < 2) return;
    const out = [];
    for (const b of all) {
      if (fold(b.title).includes(q)) out.push({ b, ch: null, t: b.title });
      (b.toc || []).forEach((t, i) => { if (fold(t).includes(q)) out.push({ b, ch: i, t }); });
    }
    out.slice(0, 30).forEach((h) => addHit(h.b, h.ch, h.t, h.ch == null ? 'Sách' : h.b.title));
    if (!out.length) hits.innerHTML = '<p class="small muted">Không có tên sách hay chương nào khớp. Thử "Tìm trong nội dung".</p>';
  };
  function addHit(b, ch, title, sub) {
    const el = document.createElement('button');
    el.className = 'hit';
    el.textContent = title;
    const s = document.createElement('small');
    s.textContent = sub;
    el.appendChild(s);
    el.onclick = () => openBook(b.id, ch);
    hits.appendChild(el);
  }
  app.querySelector('#q').addEventListener('input', quick);
  app.querySelector('#deep').onclick = async () => {
    const raw = app.querySelector('#q').value.trim();
    const q = fold(raw);
    if (q.length < 3) { toast('Gõ ít nhất 3 chữ cái.'); return; }
    hits.textContent = 'Đang tìm trong nội dung…';
    const found = [];
    const books = all.filter((b) => b.src === 'bundled' || b.src === 'ai' || D.book[b.id]);
    for (const b of books) {
      try {
        const bk = await loadBook(b.id);
        bk.chapters.forEach((c, i) => {
          for (const blk of c.b) {
            const t = blockText(blk);
            const at = fold(t).indexOf(q);
            if (at >= 0) { found.push({ b, i, title: c.t, snip: t.slice(Math.max(0, at - 50), at + 90) }); break; }
          }
        });
      } catch (e) { /* skip a book that fails */ }
      hits.textContent = 'Đang tìm… ' + found.length + ' chương khớp';
    }
    hits.textContent = '';
    if (!found.length) { hits.innerHTML = '<p class="small muted">Không thấy trong nội dung các sách đã có chữ. Sách Drive chưa mở lần nào thì chưa tìm được.</p>'; return; }
    found.slice(0, 40).forEach((f) => addHit(f.b, f.i, f.title + ' · ' + f.b.title, '…' + f.snip + '…'));
  };
  if (S.ui.libq) quick();
  return { remote: () => render(app) };
}

// ---------- reader ----------
function notesOf(book) { return S.notes[book] || (S.notes[book] = { ch: {} }); }
function chNotes(book, i) { const n = notesOf(book); return n.ch[i] || (n.ch[i] = { n: '', t: 0, h: {} }); }

function markdownNotes(meta, book) {
  const n = notesOf(meta.id);
  const lines = ['# Ghi chú · ' + meta.title, '', 'PolyKnow tạo file này từ ghi chú trong app, cập nhật ' + new Date().toLocaleString('vi-VN') + '. Sửa ghi chú trong app, vì file được thay ở lần đồng bộ sau.', ''];
  let count = 0;
  Object.keys(n.ch).map(Number).sort((a, b) => a - b).forEach((i) => {
    const c = n.ch[i];
    const hs = Object.values(c.h || {}).filter((h) => !h.del).sort((a, b) => a.b - b.b);
    if (!c.n && !hs.length) return;
    lines.push('## ' + ((book && book.chapters[i] && book.chapters[i].t) || meta.toc[i] || 'Chương ' + (i + 1)), '');
    if (c.n) lines.push('**Ghi chú chương:** ' + c.n.trim(), '');
    for (const h of hs) {
      count++;
      lines.push('- “' + h.q.replace(/\s+/g, ' ').trim() + '”' + (h.n ? '\n  - ' + h.n.replace(/\n+/g, ' / ') : ''));
    }
    lines.push('');
  });
  return { md: lines.join('\n'), count };
}

export async function syncNotesToDrive(bookId, book) {
  const meta = bookMeta(bookId);
  if (!meta) return null;
  const { md, count } = markdownNotes(meta, book);
  if (!count && !Object.values(notesOf(bookId).ch).some((c) => c.n)) throw { code: 'nothing' };
  const own = S.books[bookId];
  let parent = own && own.kind === 'drive' ? own.parent || own.folder : null;
  if (!parent) {
    if (!S.drive.app) { S.drive = Object.assign({}, S.drive, { app: await Drive.appFolder(), t: Date.now() }); save('drive'); }
    parent = S.drive.app.id;
  }
  const files = Object.assign({}, S.drive.notes);
  const old = files[bookId];
  const f = await Drive.createText('Ghi chú · ' + meta.title, parent, md);
  files[bookId] = { id: f.id, url: f.url, at: Date.now() };
  S.drive = Object.assign({}, S.drive, { notes: files, t: Date.now() });
  save('drive');
  if (old && old.id && old.id !== f.id) Drive.trash(old.id);
  return files[bookId];
}

export function renderReader(app) {
  const pos = S.ui.reading;
  const meta = pos && bookMeta(pos.book);
  if (!meta) { location.hash = 'library'; return null; }
  let book = null, ch = Math.max(0, pos.ch | 0), sel = null, io = null, driveTimer = null;
  const K = () => chapterKey(meta.id, ch);

  app.innerHTML = `<p class="muted">Đang mở ${esc(meta.title)}…</p>`;
  loadBook(meta.id).then((b) => { book = b; ch = Math.min(ch, b.chapters.length - 1); draw(); }).catch((e) => {
    app.innerHTML = `<p class="small"><a href="#library">← Tủ sách</a></p><h2>${esc(meta.title)}</h2><p></p>${safeUrl(meta.url) ? `<a class="btn" href="${esc(safeUrl(meta.url))}" target="_blank" rel="noopener">Mở trên Google Drive</a>` : ''}`;
    app.querySelector('p:not(.small)').textContent = e && e.code ? Drive.message(e) : 'Không mở được sách này.';
  });

  function draw() {
    const c = book.chapters[ch];
    S.ui.reading = { book: meta.id, ch };
    S.ui.lastCh = Object.assign({}, S.ui.lastCh, { [meta.id]: ch });
    const done = S.read[K()] && !S.read[K()].del;
    app.innerHTML = `<div class="reader">
      <div>
        <div class="crumbs"><a href="#library">Tủ sách</a> › ${esc(meta.title)}${c.g ? ' › ' + esc(c.g) : ''}</div>
        <h1 style="font-size:clamp(26px,4vw,38px)">${esc(c.t)}</h1>
        <div class="row small muted" style="margin-bottom:10px">Chương ${ch + 1}/${book.chapters.length}${done ? ' · <span style="color:var(--good)">đã đọc</span>' : ''} · chọn một đoạn chữ để đánh dấu, ghi chú hoặc tạo thẻ ôn</div>
        <article id="art" lang="vi"></article>
        <div class="pager" id="end">
          ${ch > 0 ? '<button class="btn ghost" id="prev">← Chương trước</button>' : '<span></span>'}
          ${done ? '' : '<button class="btn" id="done">Đã đọc xong</button>'}
          ${ch < book.chapters.length - 1 ? '<button class="btn primary" id="next">Chương sau →</button>' : '<a class="btn" href="#library">Về tủ sách</a>'}
        </div>
      </div>
      <aside>
        <div class="card"><h3>Liên quan ở sách khác</h3><div class="rel" id="rel"></div></div>
        <div class="card"><h3>Khái niệm</h3><div class="concepts" id="cons"></div><p class="tiny muted" style="margin:8px 0 0">Bấm một khái niệm để xem mọi chương nhắc tới nó.</p></div>
        <div class="card"><h3>Ghi chú chương</h3><textarea id="cnote" placeholder="Ý của bạn về chương này"></textarea>
          <div id="hlist"></div>
          <div class="row" style="margin-top:8px"><button class="btn small" id="mk">Claude soạn 5 thẻ ôn</button></div>
          <p class="tiny muted" id="dstat" style="margin:8px 0 0"></p><button class="link" id="dsync">Lưu ghi chú lên Drive</button></div>
        <div class="card"><h3>Mục lục</h3><div class="toc" id="toc"></div></div>
      </aside></div>`;
    renderBlocks(app.querySelector('#art'), c.b);
    paintMarks();
    app.querySelector('#toc').innerHTML = book.chapters.map((x, i) => `<button data-i="${i}" class="${i === ch ? 'on' : ''} ${S.read[chapterKey(meta.id, i)] && !S.read[chapterKey(meta.id, i)].del ? 'done' : ''}">${i + 1}. ${esc(x.t)}</button>`).join('');
    app.querySelectorAll('#toc [data-i]').forEach((b) => (b.onclick = () => goCh(+b.dataset.i)));
    const prev = app.querySelector('#prev'), next = app.querySelector('#next'), dn = app.querySelector('#done');
    if (prev) prev.onclick = () => goCh(ch - 1);
    if (next) next.onclick = () => { markRead(); goCh(ch + 1); };
    if (dn) dn.onclick = () => { markRead(); draw(); };
    const cn = app.querySelector('#cnote');
    cn.value = chNotes(meta.id, ch).n || '';
    let t = null;
    cn.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { const x = chNotes(meta.id, ch); x.n = cn.value; x.t = Date.now(); notesChanged(); }, 600); });
    sidePanels();
    hlList();
    driveStatus();
    app.querySelector('#dsync').onclick = () => pushDrive(true);
    app.querySelector('#mk').onclick = aiCards;
    if (io) io.disconnect();
    io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting) && window.scrollY > 300) markRead(); }, { threshold: 1 });
    io.observe(app.querySelector('#end'));
    const art = app.querySelector('#art');
    art.addEventListener('mouseup', onSelect);
    art.addEventListener('touchend', () => setTimeout(onSelect, 30));
    art.addEventListener('click', onMarkClick);
    save();
  }

  function goCh(i) { ch = i; hideBar(); draw(); window.scrollTo(0, 0); }

  function markRead() {
    if (S.read[K()] && !S.read[K()].del) return;
    stamp('read', K(), {});
    log({ read: 1 });
    const dn = app.querySelector('#done');
    if (dn) dn.remove();
  }

  function notesChanged() {
    save('notes', meta.id);
    if ((S.drive.notes || {})[meta.id] || (S.drive.folders || []).length) {
      clearTimeout(driveTimer);
      driveTimer = setTimeout(() => { driveTimer = null; pushDrive(false); }, 60000);
    }
    driveStatus();
  }

  function driveStatus() {
    const el = app.querySelector('#dstat');
    if (!el) return;
    const f = (S.drive.notes || {})[meta.id];
    el.textContent = 'Ghi chú lưu trên tài khoản của bạn.' + (f ? ' Bản trên Drive cập nhật lúc ' + fmtDate(f.at) + '.' : '');
    if (f && safeUrl(f.url)) {
      const a = document.createElement('a');
      a.href = safeUrl(f.url); a.target = '_blank'; a.rel = 'noopener'; a.textContent = ' Mở trên Drive';
      el.appendChild(a);
    }
  }

  async function pushDrive(manual) {
    const btn = app.querySelector('#dsync');
    if (btn) { btn.disabled = true; btn.textContent = 'Đang lưu lên Drive…'; }
    try {
      await syncNotesToDrive(meta.id, book);
      if (manual) toast('Đã lưu ghi chú lên Google Drive.');
    } catch (e) {
      if (e && e.code === 'nothing') { if (manual) toast('Chưa có ghi chú hay đoạn đánh dấu nào để lưu.'); } else if (manual) toast(Drive.message(e), 6000);
    }
    if (btn) { btn.disabled = false; btn.textContent = 'Lưu ghi chú lên Drive'; }
    driveStatus();
  }

  function sidePanels() {
    if (!app.querySelector('#rel')) return;
    if (D.graphState !== 'ready') {
      app.querySelector('#rel').innerHTML = '<p class="small muted" style="margin:0" id="graphMsg"></p>';
      app.querySelector('#graphMsg').textContent = D.graphMsg || 'Đang dựng mạng kiến thức…';
      app.querySelector('#cons').textContent = '';
      return;
    }
    const rel = related(D.graph, K(), 5);
    const lib = library();
    const box = app.querySelector('#rel');
    box.textContent = '';
    if (!rel.length) box.innerHTML = '<p class="small muted" style="margin:0">Chưa thấy chương nào ở sách khác đủ gần.</p>';
    const max = rel.length ? rel[0][1] : 1;
    rel.forEach(([k2, s]) => {
      const { book: b2, ch: c2 } = splitKey(k2);
      const m2 = lib.find((x) => x.id === b2);
      if (!m2) return;
      const wrap = document.createElement('div');
      const btn = document.createElement('button');
      btn.innerHTML = `${esc(m2.toc[c2] || 'Chương ' + (c2 + 1))}<small>${esc(m2.title)}</small><div class="s" style="width:${Math.round((s / max) * 100)}%"></div>`;
      btn.onclick = () => openBook(b2, c2);
      const why = document.createElement('button');
      why.className = 'link tiny';
      why.textContent = 'Vì sao liên quan?';
      why.style.padding = '2px 0';
      const out = document.createElement('div');
      why.onclick = async () => {
        why.disabled = true; why.textContent = 'Claude đang đọc hai chương…';
        try {
          const other = await loadBook(b2);
          const r = await AI.linkWhy(
            { title: book.chapters[ch].t, book: meta.title, text: book.chapters[ch].b.map(blockText).join('\n') },
            { title: other.chapters[c2].t, book: m2.title, text: other.chapters[c2].b.map(blockText).join('\n') });
          out.className = 'ai small'; out.textContent = r.text; why.remove();
        } catch (e) { why.disabled = false; why.textContent = 'Vì sao liên quan?'; toast(AI.message(e)); }
      };
      wrap.append(btn, why, out);
      box.appendChild(wrap);
    });
    const cons = app.querySelector('#cons');
    cons.textContent = '';
    const list = chapterConcepts(D.graph, K(), 8).filter((t) => !D.generic.has(t));
    if (!list.length) cons.innerHTML = '<span class="small muted">Chưa có.</span>';
    for (const t of list) {
      const b = document.createElement('button');
      b.className = 'chip'; b.textContent = t;
      b.onclick = () => { S.ui.concept = t; location.hash = 'concept'; };
      cons.appendChild(b);
    }
  }

  // ---------- highlights ----------
  function hls() { return Object.entries(chNotes(meta.id, ch).h || {}).filter(([, h]) => !h.del); }

  function wrapText(el, q, id, color) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let text = '';
    while (walker.nextNode()) { nodes.push([walker.currentNode, text.length]); text += walker.currentNode.nodeValue; }
    const at = text.indexOf(q);
    if (at < 0) return false;
    const end = at + q.length;
    for (const [node, start] of nodes) {
      const nEnd = start + node.nodeValue.length;
      if (nEnd <= at || start >= end) continue;
      const a = Math.max(0, at - start), b = Math.min(node.nodeValue.length, end - start);
      const range = document.createRange();
      range.setStart(node, a); range.setEnd(node, b);
      const m = document.createElement('mark');
      m.dataset.h = id;
      if (color !== 'y') m.className = color;
      range.surroundContents(m);
    }
    return true;
  }

  function paintMarks() {
    const art = app.querySelector('#art');
    for (const [id, h] of hls()) {
      const el = art.querySelector('[data-b="' + h.b + '"]');
      if (el) wrapText(el, h.q, id, h.c || 'y');
    }
  }

  function hlList() {
    const box = app.querySelector('#hlist');
    box.textContent = '';
    for (const [id, h] of hls().sort((a, b) => a[1].b - b[1].b)) {
      const d = document.createElement('div');
      d.className = 'hnote';
      d.style.borderLeft = '4px solid ' + COLOR_CSS[h.c || 'y'];
      d.textContent = '“' + h.q.slice(0, 140) + (h.q.length > 140 ? '…' : '') + '”';
      if (h.n) { const n = document.createElement('div'); n.className = 'tiny muted'; n.textContent = h.n; d.appendChild(n); }
      d.onclick = () => editMark(id);
      box.appendChild(d);
    }
  }

  function hideBar() { const b = document.getElementById('selbar'); if (b) b.remove(); sel = null; }

  function onSelect() {
    const s = window.getSelection();
    if (!s || s.isCollapsed || !s.rangeCount) { hideBar(); return; }
    const r = s.getRangeAt(0);
    const art = app.querySelector('#art');
    if (!art.contains(r.commonAncestorContainer)) return;
    const startEl = (r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement).closest('[data-b]');
    if (!startEl) return;
    let q = s.toString().replace(/\s+/g, ' ').trim();
    const blockTxt = startEl.textContent.replace(/\s+/g, ' ');
    if (!blockTxt.includes(q)) {
      // selection runs over several blocks: keep the part inside the first one
      const r2 = document.createRange();
      r2.setStart(r.startContainer, r.startOffset);
      r2.setEndAfter(startEl.lastChild || startEl);
      q = r2.toString().replace(/\s+/g, ' ').trim();
    }
    if (q.length < 2) return;
    sel = { b: +startEl.dataset.b, q: q.slice(0, 1200) };
    hideBar();
    sel = { b: +startEl.dataset.b, q: q.slice(0, 1200) };
    const rect = r.getBoundingClientRect();
    const bar = document.createElement('div');
    bar.className = 'selbar';
    bar.id = 'selbar';
    bar.innerHTML = COLORS.map(([c, n]) => `<button class="dot" data-c="${c}" aria-label="Đánh dấu ${n}" style="background:${COLOR_CSS[c]}"></button>`).join('') + '<button data-a="note">Ghi chú</button><button data-a="card">Thẻ ôn</button>';
    bar.style.top = (window.scrollY + rect.bottom + 8) + 'px';
    bar.style.left = Math.max(8, Math.min(window.innerWidth - 330, rect.left + window.scrollX)) + 'px';
    document.body.appendChild(bar);
    bar.addEventListener('mousedown', (e) => e.preventDefault());
    bar.querySelectorAll('[data-c]').forEach((b) => (b.onclick = () => addMark(b.dataset.c)));
    bar.querySelector('[data-a=note]').onclick = async () => { const id = addMark('y'); if (id) editMark(id, true); };
    bar.querySelector('[data-a=card]').onclick = () => { const s2 = sel; hideBar(); makeCard(s2.q); };
  }

  function addMark(color, note = '') {
    if (!sel) return null;
    const id = 'h' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    const c = chNotes(meta.id, ch);
    c.h = Object.assign({}, c.h, { [id]: { b: sel.b, q: sel.q, c: color, n: note, t: Date.now() } });
    window.getSelection().removeAllRanges();
    hideBar();
    notesChanged();
    const y = window.scrollY;
    draw();
    window.scrollTo(0, y);
    return id;
  }

  function onMarkClick(e) {
    const m = e.target.closest('mark[data-h]');
    if (m && window.getSelection().isCollapsed) editMark(m.dataset.h);
  }

  async function editMark(id, isNew) {
    const c = chNotes(meta.id, ch);
    const h = c.h[id];
    if (!h) return;
    const wrap = document.createElement('div');
    wrap.className = 'dialog';
    wrap.innerHTML = `<div role="dialog" aria-modal="true"><h3>Đoạn đánh dấu</h3><blockquote style="margin:0;border-left:4px solid ${COLOR_CSS[h.c || 'y']};padding-left:12px" id="mq"></blockquote>
      <label class="small">Ghi chú của bạn<textarea id="mn"></textarea></label>
      <div class="row" style="justify-content:space-between"><div class="row"><button class="btn small ghost" id="mdel">Xóa</button><button class="btn small ghost" id="mcard">Tạo thẻ ôn</button></div><button class="btn primary" id="mok">Lưu</button></div></div>`;
    wrap.querySelector('#mq').textContent = h.q;
    wrap.querySelector('#mn').value = h.n || '';
    document.body.appendChild(wrap);
    wrap.querySelector('#mn').focus();
    const close = () => wrap.remove();
    wrap.querySelector('#mok').onclick = () => { c.h = Object.assign({}, c.h, { [id]: Object.assign({}, h, { n: wrap.querySelector('#mn').value, t: Date.now() }) }); close(); notesChanged(); const y = window.scrollY; draw(); window.scrollTo(0, y); };
    wrap.querySelector('#mdel').onclick = () => { c.h = Object.assign({}, c.h, { [id]: { del: 1, t: Date.now() } }); close(); notesChanged(); const y = window.scrollY; draw(); window.scrollTo(0, y); };
    wrap.querySelector('#mcard').onclick = () => { close(); makeCard(h.q, h.n); };
    wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    if (isNew) wrap.querySelector('#mn').placeholder = 'Vì sao đoạn này quan trọng với bạn?';
  }

  // ---------- review cards ----------
  function addCard(q, a) {
    const id = 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    stamp('kcards', id, { q, a, src: { book: meta.id, ch } });
    return id;
  }

  function makeCard(quote, note) {
    const wrap = document.createElement('div');
    wrap.className = 'dialog';
    wrap.innerHTML = `<div role="dialog" aria-modal="true"><h3>Tạo thẻ ôn</h3><p class="small muted" style="margin:0">Thẻ vào hàng đợi chung, ôn cùng các câu ngoại ngữ.</p>
      <label class="small">Câu hỏi<textarea id="kq" placeholder="Tự hỏi gì để nhớ lại ý này?"></textarea></label>
      <label class="small">Đáp án<textarea id="ka"></textarea></label>
      <div class="row" style="justify-content:space-between"><button class="btn small ghost" id="kai">Để Claude đặt câu hỏi</button><div class="row"><button class="btn ghost" id="kx">Thôi</button><button class="btn primary" id="kok">Thêm thẻ</button></div></div></div>`;
    wrap.querySelector('#ka').value = quote + (note ? '\n(' + note + ')' : '');
    document.body.appendChild(wrap);
    wrap.querySelector('#kq').focus();
    wrap.querySelector('#kx').onclick = () => wrap.remove();
    wrap.querySelector('#kok').onclick = () => {
      const q = wrap.querySelector('#kq').value.trim(), a = wrap.querySelector('#ka').value.trim();
      if (!q || !a) { toast('Cần cả câu hỏi và đáp án.'); return; }
      addCard(q, a);
      wrap.remove();
      toast('Đã thêm thẻ ôn. Thẻ sẽ có trong phiên hôm nay.');
    };
    wrap.querySelector('#kai').onclick = async (ev) => {
      ev.target.disabled = true; ev.target.textContent = 'Claude đang đặt câu hỏi…';
      try {
        const r = await AI.cards(book.chapters[ch].t, quote, 1);
        const c = Array.isArray(r) ? r[0] : r;
        if (c && c.q) { wrap.querySelector('#kq').value = c.q; if (c.a) wrap.querySelector('#ka').value = c.a; }
      } catch (e) { toast(AI.message(e)); }
      ev.target.disabled = false; ev.target.textContent = 'Để Claude đặt câu hỏi';
    };
  }

  async function aiCards() {
    const btn = app.querySelector('#mk');
    btn.disabled = true; btn.textContent = 'Claude đang soạn thẻ…';
    try {
      const c = book.chapters[ch];
      const list = await AI.cards(c.t, c.b.map(blockText).join('\n'), 5);
      const arr = (Array.isArray(list) ? list : list.cards || []).filter((x) => x && x.q && x.a).slice(0, 8);
      if (!arr.length) throw { code: 'empty' };
      const ok = await dialog({ title: 'Thêm ' + arr.length + ' thẻ ôn?', body: arr.map((x, i) => (i + 1) + '. ' + x.q + ' → ' + x.a).join('\n\n'), ok: 'Thêm vào hàng đợi' });
      if (ok) { arr.forEach((x) => addCard(String(x.q), String(x.a))); toast('Đã thêm ' + arr.length + ' thẻ ôn từ chương này.'); }
    } catch (e) { toast(e && e.code === 'empty' ? 'Claude chưa soạn được thẻ cho chương này.' : AI.message(e)); }
    btn.disabled = false; btn.textContent = 'Claude soạn 5 thẻ ôn';
  }

  return {
    graph() { if (book) sidePanels(); },
    leave() { hideBar(); if (io) io.disconnect(); if (driveTimer) { clearTimeout(driveTimer); driveTimer = null; pushDrive(false); } },
    key(e) {
      if (!book) return;
      if (e.key === 'ArrowRight' && ch < book.chapters.length - 1) goCh(ch + 1);
      else if (e.key === 'ArrowLeft' && ch > 0) goCh(ch - 1);
    },
  };
}
