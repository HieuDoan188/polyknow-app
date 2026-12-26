// Languages: focus / keep / pause per language, progress, chapters, sentences, basics course.
import { S, save, settings, deckCards, log } from '../store.js';
import { langDecks, loadLang, loadBasics, deckId, studyOrder } from '../data.js';
import { status } from '../core/fsrs.js';
import { key } from '../core/queue.js';
import * as BC from '../core/basics.js';
import { esc, glyph, tts, ICON, pct, toast } from '../ui.js';

const low = (s) => String(s).replace(/^Tiếng/, 'tiếng');
const MODES = [['focus', 'Trọng tâm'], ['keep', 'Duy trì'], ['pause', 'Tạm dừng']];

function modeOf(id) {
  const conf = S.settings.decks[id];
  return (conf && conf.mode) || 'keep';
}

function counts(book) {
  const cards = deckCards(deckId(book.id));
  const c = { new: 0, learning: 0, young: 0, mature: 0 };
  for (const ch of book.chapters) for (const it of ch.items) c[status(cards[key(deckId(book.id), String(it.n), 'r')])] += 1;
  return c;
}

function bar(c, total) {
  return `<div class="bar" role="img" aria-label="${c.mature} vững, ${c.young} đang nhớ, ${c.learning} đang học, ${c.new} chưa học">
    <span class="k-mature" style="width:${pct(c.mature, total)}%"></span><span class="k-young" style="width:${pct(c.young, total)}%"></span><span class="k-learn" style="width:${pct(c.learning, total)}%"></span></div>`;
}

const LEGEND = '<div class="legend"><span><i class="k-mature"></i>Vững (≥ 21 ngày)</span><span><i class="k-young"></i>Đang nhớ</span><span><i class="k-learn"></i>Đang học</span><span><i class="k-new"></i>Chưa học</span></div>';

export function render(app) {
  const metas = langDecks();
  app.innerHTML = `<div class="row spread"><div><h1>Ngôn ngữ</h1><p class="muted" style="max-width:640px">Chọn tối đa 2 ngôn ngữ <b>trọng tâm</b> để nhận câu mới mỗi ngày. Ngôn ngữ <b>duy trì</b> chỉ ôn lại câu đã học, nên không bị quên mà cũng không làm phiên học phình ra.</p></div><a class="btn" href="#pack">Thêm gói câu với Claude</a></div>
    ${LEGEND}<div id="list"><p class="muted">Đang tải…</p></div>`;
  (async () => {
    const books = await Promise.all(metas.map((m) => loadLang(m.id).catch(() => null)));
    const list = app.querySelector('#list');
    list.innerHTML = metas.map((m, i) => {
      const b = books[i];
      if (!b) return '';
      const c = counts(b);
      const total = c.new + c.learning + c.young + c.mature;
      const mode = modeOf(m.id, i);
      return `<div class="lang">
        ${glyph(m)}
        <div><div class="row" style="gap:8px"><h3 style="margin:0">${esc(m.language)}</h3><span class="small muted">${esc(m.title)}</span></div>
          ${bar(c, total)}<div class="small muted" style="margin-top:4px">${total - c.new}/${total} câu đã gặp · ${c.mature} câu vững</div></div>
        <div class="row" style="justify-content:flex-end">
          <div class="seg" role="group" aria-label="Chế độ ${esc(m.language)}">${MODES.map(([k, l]) => `<button data-id="${esc(m.id)}" data-m="${k}" class="${mode === k ? 'on' : ''}" aria-pressed="${mode === k}">${l}</button>`).join('')}</div>
          <button class="btn small ghost" data-open="${esc(m.id)}">Chương và câu</button>
        </div></div>`;
    }).join('');
    list.querySelectorAll('[data-m]').forEach((b) => (b.onclick = () => {
      const decks = Object.assign({}, S.settings.decks);
      decks[b.dataset.id] = Object.assign({}, decks[b.dataset.id], { mode: b.dataset.m });
      const focus = Object.values(decks).filter((d) => d.mode === 'focus').length;
      if (focus > 2) toast('Đang có ' + focus + ' ngôn ngữ trọng tâm. Câu mới sẽ chia nhỏ cho cả ' + focus + ', mỗi thứ tiến chậm hơn.', 5000);
      settings({ decks });
      render(app);
    }));
    list.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => { S.ui.lang = b.dataset.open; location.hash = 'lang'; }));
  })();
  return { remote: () => render(app) };
}

export function renderLang(app) {
  const id = S.ui.lang;
  const m = langDecks().find((x) => x.id === id);
  if (!m) { location.hash = 'langs'; return null; }
  app.innerHTML = '<p class="muted">Đang tải…</p>';
  let open = null;
  (async () => {
    const b = await loadLang(id);
    const cards = deckCards(deckId(id));
    const conf = S.settings.decks[id] || {};
    const basics = await loadBasics(m.lang);
    const draw = () => {
      app.innerHTML = `<p class="small"><a href="#langs">← Ngôn ngữ</a></p>
      <div class="row" style="gap:14px">${glyph(m)}<div><h1 style="margin:0">${esc(m.language)}</h1><div class="muted">${esc(b.title)}</div></div></div>
      ${basics ? `<div class="card" style="margin:18px 0"><div class="row spread"><div><h3 style="margin:0">Nhập môn ${esc(low(m.language))}</h3><p class="small muted" style="margin:0">Chữ cái, phát âm và ngữ pháp cốt lõi, có bài kiểm tra.</p></div><button class="btn small primary" id="basics">Mở nhập môn</button></div></div>` : ''}
      <h2 style="margin-top:20px">Chương</h2>
      <p class="small muted">Câu mới đi theo thứ tự chương. Chọn "Học trước" để đưa một chương lên đầu.</p>
      ${LEGEND}
      <div>${b.chapters.map((ch) => {
        const c = { new: 0, learning: 0, young: 0, mature: 0 };
        ch.items.forEach((it) => c[status(cards[key(deckId(id), String(it.n), 'r')])]++);
        const first = String(conf.start) === String(ch.id);
        return `<div class="lang" style="grid-template-columns:minmax(0,1fr) auto">
          <div><div class="row" style="gap:8px"><h3 style="margin:0;font-size:16px">${esc(ch.title)}</h3><span class="small muted" lang="${esc(m.lang)}">${esc(ch.titleNative || '')}</span>${first ? '<span class="chip on" style="min-height:0;padding:0 8px">học trước</span>' : ''}</div>
          ${bar(c, ch.items.length)}<div class="tiny muted">${ch.items.length - c.new}/${ch.items.length} câu đã gặp</div></div>
          <div class="row"><button class="btn small ghost" data-first="${esc(ch.id)}">${first ? 'Bỏ học trước' : 'Học trước'}</button><button class="btn small ghost" data-ch="${esc(ch.id)}">${open === String(ch.id) ? 'Đóng' : 'Xem câu'}</button></div>
          ${open === String(ch.id) ? `<div style="grid-column:1/-1">${ch.items.map((it) => `<div class="sent"><button class="play" data-say="${esc(it.n)}" aria-label="Nghe">${ICON.play}</button><div><div lang="${esc(m.lang)}" style="font-size:19px;font-weight:600">${esc(it.text)}</div>${it.rom ? `<div class="small muted">${esc(it.rom)}</div>` : ''}<div class="small">${esc(it.meaning)}</div></div><span class="tiny muted">${({ new: 'chưa học', learning: 'đang học', young: 'đang nhớ', mature: 'vững' })[status(cards[key(deckId(id), String(it.n), 'r')])]}</span></div>`).join('')}</div>` : ''}
        </div>`;
      }).join('')}</div>`;
      const bb = app.querySelector('#basics');
      if (bb) bb.onclick = () => { S.ui.basics = { lang: m.lang, deck: id }; location.hash = 'basics'; };
      app.querySelectorAll('[data-ch]').forEach((x) => (x.onclick = () => { open = open === x.dataset.ch ? null : x.dataset.ch; draw(); }));
      app.querySelectorAll('[data-first]').forEach((x) => (x.onclick = () => {
        const decks = Object.assign({}, S.settings.decks);
        const cur = decks[id] || {};
        decks[id] = Object.assign({}, cur, { start: String(cur.start) === x.dataset.first ? null : x.dataset.first });
        settings({ decks });
        Object.assign(conf, decks[id]);
        draw();
      }));
      app.querySelectorAll('[data-say]').forEach((x) => (x.onclick = () => {
        const it = b.chapters.flatMap((c) => c.items).find((y) => String(y.n) === x.dataset.say);
        if (!tts.speak(it.text, m.ttsLang || b.ttsLang)) toast('Máy này chưa phát được giọng đọc.');
      }));
    };
    draw();
  })();
  return null;
}

// ---------- basics (alphabet charts, practice rounds, lessons) ----------
export function renderBasics(app) {
  const ctx = S.ui.basics;
  if (!ctx) { location.hash = 'langs'; return null; }
  const meta = langDecks().find((x) => x.id === ctx.deck) || {};
  const ttsLang = meta.ttsLang || ctx.lang;
  let view = { k: 'home' };
  let B = null;
  const letters = () => S.basics.letters || (S.basics.letters = {});
  const lessons = () => S.basics.lessons || (S.basics.lessons = {});

  function home() {
    const groups = B.groups.map((g) => ({ g, p: BC.groupProgress(ctx.lang, g, letters()) }));
    app.innerHTML = `<p class="small"><a href="#lang">← ${esc(meta.language || '')}</a></p><h1>Nhập môn ${esc(low(meta.language || ''))}</h1><p class="muted" style="max-width:680px">${esc(B.intro || '')}</p>
      <h2>Chữ cái và âm</h2><div class="grid">${groups.map(({ g, p }) => `<div class="card"><h3 style="margin:0">${esc(g.title)} <span class="small muted" lang="${esc(ctx.lang)}">${esc(g.native || '')}</span></h3>
        <p class="small muted">${esc(g.desc || '')}</p><div class="bar"><span class="k-mature" style="width:${pct(p.known, p.total)}%"></span></div><div class="tiny muted">${p.known}/${p.total} đã thuộc</div>
        <div class="row" style="margin-top:10px"><button class="btn small" data-chart="${esc(g.id)}">Bảng chữ</button><button class="btn small primary" data-prac="${esc(g.id)}">Luyện 10 câu</button></div></div>`).join('')}</div>
      <h2 style="margin-top:26px">Bài học</h2><div>${B.lessons.map((l) => `<div class="lang" style="grid-template-columns:minmax(0,1fr) auto"><div><h3 style="margin:0;font-size:16px">${esc(l.title)}</h3><div class="small muted">${l.kind === 'grammar' ? 'Ngữ pháp' : 'Phát âm và đọc'} · ${esc(l.summary || '')}</div></div><div class="row">${lessons()[ctx.lang + ':' + l.id] ? '<span class="small" style="color:var(--good)">Xong</span>' : ''}<button class="btn small" data-les="${esc(l.id)}">Học</button></div></div>`).join('')}</div>`;
    app.querySelectorAll('[data-chart]').forEach((b) => (b.onclick = () => { view = { k: 'chart', g: b.dataset.chart }; draw(); }));
    app.querySelectorAll('[data-prac]').forEach((b) => (b.onclick = () => startPractice(b.dataset.prac)));
    app.querySelectorAll('[data-les]').forEach((b) => (b.onclick = () => startLesson(b.dataset.les)));
  }

  function chart(gid) {
    const g = B.groups.find((x) => x.id === gid);
    app.innerHTML = `<p class="small"><button class="link" id="back">← Nhập môn</button></p><h2>${esc(g.title)}</h2><p class="muted">${esc(g.desc || '')} Bấm một chữ để nghe.</p>
      <div class="letters">${g.items.map((it, i) => `<button data-i="${i}" class="${BC.isKnown(letters()[BC.itemKey(ctx.lang, g.id, it)]) ? 'known' : ''}"><b lang="${esc(ctx.lang)}">${esc(it.ch)}</b><span class="small">${esc(it.rom)}</span>${it.name ? `<span class="tiny muted" lang="${esc(ctx.lang)}" style="display:block">${esc(it.name)}</span>` : ''}</button>`).join('')}</div>
      <div id="note" class="small muted" style="margin-top:12px"></div><button class="btn primary" style="margin-top:14px" id="prac">Luyện nhóm này</button>`;
    app.querySelector('#back').onclick = () => { view = { k: 'home' }; draw(); };
    app.querySelector('#prac').onclick = () => startPractice(gid);
    app.querySelectorAll('[data-i]').forEach((b) => (b.onclick = () => {
      const it = g.items[+b.dataset.i];
      tts.speak(it.say || it.ch, ttsLang);
      app.querySelector('#note').textContent = it.note || '';
    }));
  }

  function startPractice(gid) {
    const g = B.groups.find((x) => x.id === gid);
    const qs = BC.buildPractice(g, letters(), { lang: ctx.lang, length: 10, canListen: tts.has(ttsLang) });
    view = { k: 'prac', g, qs, i: 0, ok: 0, picked: null, at: Date.now() };
    draw();
  }

  function practice() {
    const v = view;
    if (v.i >= v.qs.length) {
      app.innerHTML = `<div class="study"><div class="flash" style="min-height:0"><h2>Xong lượt luyện</h2><p>${v.ok}/${v.qs.length} câu đúng.</p><div class="row"><button class="btn primary" id="again">Luyện tiếp</button><button class="btn" id="home">Về nhập môn</button></div></div></div>`;
      app.querySelector('#again').onclick = () => startPractice(v.g.id);
      app.querySelector('#home').onclick = () => { view = { k: 'home' }; draw(); };
      return;
    }
    const q = v.qs[v.i];
    app.innerHTML = `<div class="study"><div class="prog"><button class="link" id="home">Dừng</button><div class="bar"><span style="width:${(v.i / v.qs.length) * 100}%;background:var(--ink)"></span></div><span class="small muted">${v.i}/${v.qs.length}</span></div>
      <div class="flash" style="min-height:0;align-items:center">${q.type === 'read' ? `<div class="target" lang="${esc(ctx.lang)}" style="font-size:72px">${esc(q.item.ch)}</div><p class="muted">Đọc là gì?</p>` : `<button class="say" id="say" aria-label="Nghe">${ICON.play}</button><p class="muted">Chữ nào vừa đọc?</p>`}
      <div class="choices" style="width:100%">${q.options.map((o, i) => `<button class="choice ${v.picked != null ? (i === q.answer ? 'ok' : i === v.picked ? 'no' : '') : ''}" data-o="${i}" ${v.picked != null ? 'disabled' : ''} lang="${q.field === 'ch' ? esc(ctx.lang) : 'vi'}">${esc(o[q.field])}</button>`).join('')}</div>
      ${v.picked != null ? `<p class="small">${esc(q.item.ch)} · ${esc(q.item.rom)}${q.item.note ? ' · ' + esc(q.item.note) : ''}</p><button class="btn primary" id="next">Tiếp</button>` : ''}</div></div>`;
    app.querySelector('#home').onclick = () => { view = { k: 'home' }; draw(); };
    const say = app.querySelector('#say');
    if (say) { say.onclick = () => tts.speak(q.item.say || q.item.ch, ttsLang); if (v.picked == null) tts.speak(q.item.say || q.item.ch, ttsLang); }
    app.querySelectorAll('[data-o]').forEach((b) => (b.onclick = () => {
      v.picked = +b.dataset.o;
      const ok = v.picked === q.answer;
      if (ok) v.ok++;
      const k = BC.itemKey(ctx.lang, v.g.id, q.item);
      letters()[k] = Object.assign(BC.recordAnswer(letters()[k], ok), { t: Date.now() });
      log({ quiz: 1, quizCorrect: ok ? 1 : 0, seconds: Math.min(30, Math.round((Date.now() - v.at) / 1000)) });
      S.basics.t = Date.now();
      save('basics');
      if (q.type === 'read') tts.speak(q.item.say || q.item.ch, ttsLang);
      draw();
    }));
    const next = app.querySelector('#next');
    if (next) { next.onclick = () => { v.i++; v.picked = null; v.at = Date.now(); draw(); }; next.focus(); }
  }

  function startLesson(id) {
    const l = B.lessons.find((x) => x.id === id);
    view = { k: 'les', l, picks: l.quiz.map(() => null), order: l.quiz.map((q) => q.o.map((_, i) => i).sort(() => Math.random() - 0.5)) };
    draw();
  }

  function lesson() {
    const { l, picks, order } = view;
    const done = picks.every((p, i) => p != null && order[i][p] === l.quiz[i].a);
    app.innerHTML = `<p class="small"><button class="link" id="back">← Nhập môn</button></p><div style="max-width:760px"><h1>${esc(l.title)}</h1><p class="muted">${esc(l.summary || '')}</p>
      ${l.body.map((p) => `<p>${esc(p)}</p>`).join('')}
      ${(l.patterns || []).map((p) => `<div class="card" style="padding:10px 14px;margin:6px 0" lang="${esc(ctx.lang)}">${esc(p)}</div>`).join('')}
      ${(l.tables || []).map((t) => `<h3>${esc(t.title)}</h3><div class="scroll"><table><tr>${t.head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>${t.rows.map((r) => `<tr>${r.map((c) => `<td lang="${esc(ctx.lang)}">${esc(c)}</td>`).join('')}</tr>`).join('')}</table></div>`).join('')}
      <h2 style="margin-top:20px">Ví dụ</h2>${l.examples.map((e, i) => `<div class="sent"><button class="play" data-ex="${i}" aria-label="Nghe">${ICON.play}</button><div><div lang="${esc(ctx.lang)}" style="font-size:19px;font-weight:600">${esc(e.t)}</div>${e.r ? `<div class="small muted">${esc(e.r)}</div>` : ''}</div><span class="small">${esc(e.v)}</span></div>`).join('')}
      <h2 style="margin-top:20px">Tự kiểm tra</h2>${l.quiz.map((q, qi) => `<div style="margin:14px 0"><p><b>${qi + 1}.</b> ${esc(q.q)}</p><div class="choices">${order[qi].map((oi, pos) => `<button class="choice ${picks[qi] != null ? (oi === q.a ? 'ok' : pos === picks[qi] ? 'no' : '') : ''}" data-q="${qi}" data-p="${pos}" ${picks[qi] != null ? 'disabled' : ''}>${esc(q.o[oi])}</button>`).join('')}</div></div>`).join('')}
      ${picks.every((p) => p != null) ? (done ? '<p style="color:var(--good);font-weight:600">Đúng hết, bài học đã xong.</p>' : '<p>Còn câu sai. <button class="link" id="retry">Làm lại</button></p>') : ''}</div>`;
    app.querySelector('#back').onclick = () => { view = { k: 'home' }; draw(); };
    app.querySelectorAll('[data-ex]').forEach((b) => (b.onclick = () => tts.speak(l.examples[+b.dataset.ex].t, ttsLang)));
    app.querySelectorAll('[data-q]').forEach((b) => (b.onclick = () => {
      const qi = +b.dataset.q;
      picks[qi] = +b.dataset.p;
      const ok = order[qi][picks[qi]] === l.quiz[qi].a;
      log({ quiz: 1, quizCorrect: ok ? 1 : 0 });
      if (picks.every((p, i) => p != null && order[i][p] === l.quiz[i].a)) {
        lessons()[ctx.lang + ':' + l.id] = { done: 1, t: Date.now() };
        S.basics.t = Date.now();
        save('basics');
      }
      const y = window.scrollY; draw(); window.scrollTo(0, y);
    }));
    const r = app.querySelector('#retry');
    if (r) r.onclick = () => startLesson(l.id);
  }

  function draw() {
    if (view.k === 'home') home();
    else if (view.k === 'chart') chart(view.g);
    else if (view.k === 'prac') practice();
    else if (view.k === 'les') lesson();
  }

  app.innerHTML = '<p class="muted">Đang tải…</p>';
  loadBasics(ctx.lang).then((b) => { B = b; if (!B) { app.innerHTML = '<p>Ngôn ngữ này chưa có khóa nhập môn.</p>'; return; } draw(); });
  return { leave() { tts.stop(); } };
}

export { studyOrder };
