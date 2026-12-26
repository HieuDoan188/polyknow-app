// Making new knowledge with Claude: topic books for the library, sentence packs for languages.
import { S, save, putContent, settings } from '../store.js';
import { D, library } from '../data.js';
import { addBook, bookLinks } from '../core/graph.js';
import { mdBlocks, toMarkdown } from '../core/text.js';
import { esc, toast, renderBlocks, safeUrl } from '../ui.js';
import * as AI from '../ai.js';
import * as Drive from '../drive.js';
import { openBook } from './library.js';

function suggestions() {
  const lib = library();
  const have = new Set(lib.map((b) => b.title.toLowerCase()));
  return (D.graph.concepts || []).filter(([t, bs]) => bs.length >= 3 && !D.generic.has(t) && ![...have].some((h) => h.includes(t))).slice(0, 6).map(([t]) => t);
}

export function render(app) {
  const g = S.ui.gen || (S.ui.gen = { o: Object.assign({ topic: '', kind: 'book', chapters: 8, reader: '', notes: '', web: false }, S.ui.draft || {}) });
  if (S.ui.draft) { Object.assign(g.o, S.ui.draft); S.ui.draft = null; }
  let abort = null;

  function form() {
    const sug = suggestions();
    app.innerHTML = `<p class="small"><a href="#library">← Tủ sách</a></p><h1>Soạn sách chủ đề mới</h1>
      <p class="muted" style="max-width:680px">Claude lập đề cương để bạn sửa, rồi viết từng chương. Sách mới vào Tủ sách, tự nối với các sách đang có, và lưu được lên Google Drive.</p>
      <form class="form" id="f">
        <label>Chủ đề<input id="topic" required placeholder="Ví dụ: Dinh dưỡng khoáng cho cây thủy canh" value="${esc(g.o.topic)}"></label>
        ${sug.length ? `<div class="row small"><span class="muted">Gợi ý từ khái niệm chung trong tủ sách:</span>${sug.map((t) => `<button type="button" class="chip" data-s="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : ''}
        <label>Loại sách<select id="kind">${Object.entries(AI.BOOK_KINDS).map(([k, v]) => `<option value="${k}" ${g.o.kind === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
        <label>Số chương<select id="chapters">${[5, 8, 12].map((n) => `<option ${+g.o.chapters === n ? 'selected' : ''}>${n}</option>`).join('')}</select><small>Mỗi chương khoảng 1000 từ. 8 chương mất chừng 5 đến 10 phút.</small></label>
        <label>Người đọc<input id="reader" placeholder="người tự học, trình độ đại học" value="${esc(g.o.reader)}"></label>
        <label>Yêu cầu thêm<textarea id="notes" placeholder="Ví dụ: có ví dụ ở Việt Nam, có bảng so sánh">${esc(g.o.notes)}</textarea></label>
        <label style="display:flex;gap:10px;align-items:center;font-weight:500"><input type="checkbox" id="web" style="width:auto" ${g.o.web ? 'checked' : ''}> Cho Claude tra cứu nguồn trên web khi viết (chậm hơn, có danh sách nguồn)</label>
        <div class="row"><button class="btn primary" type="submit">Lập đề cương</button><span class="small muted" id="msg"></span></div>
      </form>`;
    app.querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => { app.querySelector('#topic').value = b.dataset.s; }));
    AI.limits().then((l) => { if (!l.webSearch) { const w = app.querySelector('#web'); if (w) { w.checked = false; w.disabled = true; w.parentElement.title = 'Chế độ xem này chưa tra cứu web được'; } } });
    app.querySelector('#f').onsubmit = async (e) => {
      e.preventDefault();
      const o = { topic: app.querySelector('#topic').value.trim(), kind: app.querySelector('#kind').value, chapters: +app.querySelector('#chapters').value, reader: app.querySelector('#reader').value.trim(), notes: app.querySelector('#notes').value.trim(), web: app.querySelector('#web').checked };
      if (!o.topic) return;
      g.o = o;
      save();
      const msg = app.querySelector('#msg');
      msg.textContent = 'Claude đang lập đề cương…';
      const sub = app.querySelector('#f button[type=submit]');
      sub.disabled = true;
      abort = new AbortController();
      try {
        const plan = await AI.outline(Object.assign({}, o, { known: library().map((b) => b.title).slice(0, 40) }), abort.signal);
        if (!plan || !Array.isArray(plan.chapters) || !plan.chapters.length) throw { code: 'empty' };
        g.plan = { title: String(plan.title || o.topic), summary: String(plan.summary || ''), chapters: plan.chapters.map((c) => ({ title: String(c.title || ''), summary: String(c.summary || ''), concepts: (c.concepts || []).map(String) })) };
        g.done = [];
        save();
        outline();
      } catch (err) { msg.textContent = err && err.code === 'empty' ? 'Claude chưa trả về đề cương. Thử lại.' : AI.message(err); sub.disabled = false; }
    };
  }

  function outline() {
    const p = g.plan;
    app.innerHTML = `<p class="small"><button class="link" id="back">← Sửa yêu cầu</button></p><h1>Đề cương</h1><p class="muted">Sửa tên chương hay nội dung nếu cần, rồi bấm Viết sách.</p>
      <div class="form outline"><label>Tên sách<input id="ptitle" value="${esc(p.title)}"></label><label>Tóm tắt<textarea id="psum">${esc(p.summary)}</textarea></label></div>
      <div id="chs" style="max-width:760px">${p.chapters.map((c, i) => `<div class="oc"><b>${i + 1}.</b><div><input data-t="${i}" value="${esc(c.title)}" style="font-weight:600"><textarea data-s="${i}" style="min-height:60px;margin-top:6px">${esc(c.summary)}</textarea><div class="tiny muted">${esc((c.concepts || []).join(' · '))}</div></div><button class="link" data-x="${i}" aria-label="Bỏ chương ${i + 1}">Bỏ</button></div>`).join('')}</div>
      <div class="row" style="margin-top:14px"><button class="btn small ghost" id="add">Thêm chương</button><button class="btn primary" id="write">Viết sách (${p.chapters.length} chương)</button></div>`;
    const sync = () => {
      p.title = app.querySelector('#ptitle').value.trim() || p.title;
      p.summary = app.querySelector('#psum').value.trim();
      app.querySelectorAll('[data-t]').forEach((x) => (p.chapters[+x.dataset.t].title = x.value.trim()));
      app.querySelectorAll('[data-s]').forEach((x) => (p.chapters[+x.dataset.s].summary = x.value.trim()));
      save();
    };
    app.querySelector('#back').onclick = () => { sync(); form(); };
    app.querySelectorAll('[data-x]').forEach((b) => (b.onclick = () => { sync(); p.chapters.splice(+b.dataset.x, 1); outline(); }));
    app.querySelector('#add').onclick = () => { sync(); p.chapters.push({ title: 'Chương mới', summary: '', concepts: [] }); outline(); };
    app.querySelector('#write').onclick = () => { sync(); p.chapters = p.chapters.filter((c) => c.title); g.done = []; save(); write(); };
  }

  async function write() {
    const p = g.plan;
    g.done = g.done || [];
    g.sources = g.sources || [];
    app.innerHTML = `<h1>${esc(p.title)}</h1><p class="muted">Claude đang viết. Bạn có thể rời màn hình này: phần đã viết được giữ lại, quay lại sẽ viết tiếp.</p>
      <div class="steps" id="steps"></div><div class="row"><button class="btn ghost" id="stop">Dừng</button></div>
      <h3 style="margin-top:20px" id="nowT"></h3><article class="card" id="live" style="max-height:50vh;overflow:auto;font-size:15px"></article>`;
    const steps = app.querySelector('#steps');
    const paint = (cur) => { steps.innerHTML = p.chapters.map((c, i) => `<div class="${g.done[i] ? 'ok' : i === cur ? 'now' : ''}"><i></i>${i + 1}. ${esc(c.title)}</div>`).join(''); };
    abort = new AbortController();
    app.querySelector('#stop').onclick = () => { abort.abort(); };
    for (let i = 0; i < p.chapters.length; i++) {
      if (g.done[i]) continue;
      paint(i);
      app.querySelector('#nowT').textContent = 'Đang viết: ' + p.chapters[i].title;
      const live = app.querySelector('#live');
      let last = 0;
      try {
        const r = await AI.chapter({ plan: p, kind: g.o.kind, reader: g.o.reader, notes: g.o.notes, web: g.o.web }, i, (t) => {
          if (Date.now() - last > 400) { last = Date.now(); renderBlocks(live, mdBlocks(t)); live.scrollTop = live.scrollHeight; }
        }, abort.signal);
        g.done[i] = { t: p.chapters[i].title, g: '', b: mdBlocks(r.text) };
        for (const s of r.sources || []) if (safeUrl(s.url) && !g.sources.some((x) => x.url === s.url)) g.sources.push({ url: s.url, title: String(s.title || s.url) });
        save();
      } catch (e) {
        paint(-1);
        app.querySelector('#nowT').textContent = AI.message(e);
        app.querySelector('#stop').outerHTML = '<button class="btn primary" id="resume">Viết tiếp</button>';
        app.querySelector('#resume').onclick = write;
        return;
      }
    }
    paint(-1);
    await finish();
  }

  async function finish() {
    const p = g.plan;
    const id = g.id || (g.id = 'ai-' + Date.now().toString(36));
    const chapters = g.done.filter(Boolean).slice();
    if (g.sources && g.sources.length) chapters.push({ t: 'Nguồn tham khảo', g: '', b: g.sources.map((s) => ({ k: 'li', r: [[s.title + ' — ' + s.url]] })) });
    app.innerHTML = '<p class="muted">Đang lưu sách và nối vào mạng kiến thức…</p>';
    try { await putContent(id, chapters); } catch (e) { toast('Chưa lưu được nội dung lên tài khoản. Sách vẫn ở máy này.', 6000); }
    const vec = addBook(D.graph, id, chapters);
    D.book[id] = { title: p.title, chapters };
    S.books[id] = { kind: 'ai', title: p.title, desc: p.summary, abbr: p.title.split(/\s+/).slice(0, 3).join(' '), chapters: chapters.length, toc: chapters.map((c) => c.t), vec, topic: g.o.topic, t: Date.now() };
    save('books');
    const links = bookLinks(D.graph, 0.15).filter((l) => l[0] === id || l[1] === id).slice(0, 5);
    const lib = library();
    app.innerHTML = `<h1>Xong: ${esc(p.title)}</h1><p class="muted">${chapters.length} chương đã vào Tủ sách.</p>
      <div class="card" style="max-width:720px"><h3>Nối với sách đang có</h3>${links.length ? '<div class="rel">' + links.map((l) => { const o = l[0] === id ? l[1] : l[0]; const b = lib.find((x) => x.id === o); return b ? `<button data-o="${esc(o)}">${esc(b.title)}<small>độ gần ${l[2]}</small></button>` : ''; }).join('') + '</div>' : '<p class="small muted">Chủ đề này còn mới với tủ sách, chưa nối mạnh với cuốn nào.</p>'}</div>
      <div class="row" style="margin-top:16px"><button class="btn primary" id="open">Đọc sách</button><button class="btn" id="drive">Lưu lên Google Drive</button><button class="btn ghost" id="again">Soạn cuốn khác</button></div><p class="small muted" id="dmsg"></p>`;
    app.querySelectorAll('[data-o]').forEach((b) => (b.onclick = () => openBook(b.dataset.o)));
    app.querySelector('#open').onclick = () => { S.ui.gen = null; save(); openBook(id, 0); };
    app.querySelector('#again').onclick = () => { S.ui.gen = null; save(); render(app); };
    app.querySelector('#drive').onclick = async (ev) => {
      ev.target.disabled = true;
      const m = app.querySelector('#dmsg');
      m.textContent = 'Đang lưu lên Drive…';
      try {
        if (!S.drive.app) { S.drive = Object.assign({}, S.drive, { app: await Drive.appFolder(), t: Date.now() }); save('drive'); }
        const f = await Drive.createText(p.title, S.drive.app.id, toMarkdown({ title: p.title, chapters }));
        S.books[id] = Object.assign({}, S.books[id], { url: f.url, driveId: f.id, t: Date.now() });
        save('books');
        m.textContent = 'Đã lưu thành Google Doc trong thư mục PolyKnow trên Drive.';
      } catch (e) { m.textContent = Drive.message(e); ev.target.disabled = false; }
    };
  }

  if (g.plan && g.done && g.done.length && g.done.filter(Boolean).length >= g.plan.chapters.length) finish();
  else if (g.plan && g.done && g.done.some(Boolean)) write();
  else if (g.plan) outline();
  else form();
  return { leave() { if (abort) abort.abort(); } };
}

// ---------- sentence packs ----------
const LANGS = [
  ['Tiếng Anh', 'en', 'en-US'], ['Tiếng Hàn', 'ko', 'ko-KR'], ['Tiếng Nhật', 'ja', 'ja-JP'], ['Tiếng Trung', 'zh-CN', 'zh-CN'],
  ['Tiếng Nga', 'ru', 'ru-RU'], ['Tiếng Tây Ban Nha', 'es', 'es-ES'], ['Tiếng Pháp', 'fr', 'fr-FR'], ['Tiếng Đức', 'de', 'de-DE'],
  ['Tiếng Ý', 'it', 'it-IT'], ['Tiếng Bồ Đào Nha', 'pt', 'pt-BR'], ['Tiếng Thái', 'th', 'th-TH'], ['Tiếng Indonesia', 'id', 'id-ID'],
];

export function renderPack(app) {
  let abort = null;
  app.innerHTML = `<p class="small"><a href="#langs">← Ngôn ngữ</a></p><h1>Gói câu mới với Claude</h1>
    <p class="muted" style="max-width:680px">Claude soạn câu thông dụng kèm phiên âm và nghĩa Việt. Gói câu thành một bộ thẻ, ôn chung trong phiên mỗi ngày. Hợp để học câu theo đúng việc của bạn, ví dụ nông nghiệp hay dữ liệu.</p>
    <form class="form" id="f">
      <label>Ngôn ngữ<select id="lang">${LANGS.map(([n, l], i) => `<option value="${i}">${esc(n)}</option>`).join('')}</select></label>
      <label>Chủ đề<input id="topic" placeholder="Ví dụ: nói chuyện với khách mua dâu tây, họp dự án dữ liệu"></label>
      <label>Trình độ<select id="level"><option>sơ cấp</option><option selected>sơ cấp đến trung cấp</option><option>trung cấp</option><option>trung cao cấp</option></select></label>
      <label>Số câu<select id="n"><option>25</option><option selected>50</option><option>100</option></select></label>
      <label style="display:flex;gap:10px;align-items:center;font-weight:500"><input type="checkbox" id="focus" style="width:auto" checked> Đưa vào học ngay (ngôn ngữ trọng tâm)</label>
      <div class="row"><button class="btn primary" type="submit">Soạn gói câu</button><span id="msg" class="small muted"></span></div>
    </form><div id="prev" style="max-width:760px;margin-top:18px"></div>`;
  app.querySelector('#f').onsubmit = async (e) => {
    e.preventDefault();
    const [language, lang, ttsLang] = LANGS[+app.querySelector('#lang').value];
    const topic = app.querySelector('#topic').value.trim();
    const total = +app.querySelector('#n').value;
    const level = app.querySelector('#level').value;
    const msg = app.querySelector('#msg');
    const prev = app.querySelector('#prev');
    const sub = app.querySelector('#f button[type=submit]');
    sub.disabled = true;
    abort = new AbortController();
    const chapters = [];
    let n = 0;
    try {
      while (n < total) {
        msg.textContent = 'Claude đang soạn câu… ' + n + '/' + total;
        const r = await AI.sentences({ language: language.replace('Tiếng ', 'tiếng '), topic, n: Math.min(25, total - n), level }, chapters.flatMap((c) => c.items.map((x) => x.text)), abort.signal);
        const items = ((r && r.items) || []).filter((x) => x && x.text && x.meaning).map((x) => ({ n: ++n, text: String(x.text), rom: String(x.rom || ''), meaning: String(x.meaning) }));
        if (!items.length) throw { code: 'empty' };
        chapters.push({ id: chapters.length + 1, title: String((r && r.chapter) || topic || 'Nhóm ' + (chapters.length + 1)), items });
        prev.innerHTML = chapters.map((c) => `<h3>${esc(c.title)}</h3>${c.items.map((it) => `<div class="sent" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr)"><div lang="${esc(lang)}"><b>${esc(it.text)}</b>${it.rom ? `<div class="small muted">${esc(it.rom)}</div>` : ''}</div><div class="small">${esc(it.meaning)}</div></div>`).join('')}`).join('');
      }
      const id = 'pack-' + Date.now().toString(36);
      const title = (topic ? topic.slice(0, 60) : 'Câu thông dụng') + ' · ' + language;
      await putContent(id, chapters).catch(() => toast('Chưa lưu được lên tài khoản. Gói câu vẫn ở máy này.', 6000));
      S.books[id] = { kind: 'pack', title, subtitle: n + ' câu do Claude soạn', language, lang, ttsLang, chapters: chapters.length, items: n, t: Date.now() };
      save('books');
      if (app.querySelector('#focus').checked) settings({ decks: Object.assign({}, S.settings.decks, { [id]: { mode: 'focus' } }) });
      msg.textContent = 'Xong ' + n + ' câu. Gói câu đã vào mục Ngôn ngữ.';
      toast('Đã thêm gói ' + n + ' câu ' + language.replace('Tiếng ', 'tiếng ') + '.');
    } catch (err) {
      msg.textContent = err && err.code === 'empty' ? 'Claude chưa trả về câu nào. Thử lại.' : AI.message(err);
      sub.disabled = false;
    }
  };
  return { leave() { if (abort) abort.abort(); } };
}
