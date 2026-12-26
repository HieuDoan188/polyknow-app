// The study session: one card at a time from today's mixed queue.
import { S, save, log, deckCards } from '../store.js';
import { schedule, preview, AGAIN, HARD, GOOD, EASY } from '../core/fsrs.js';
import { key, requeue } from '../core/queue.js';
import { loadLang, langMeta, findItem, splitKey, bookMeta } from '../data.js';
import { esc, tts, ICON, toast, renderBlocks } from '../ui.js';
import { mdBlocks } from '../core/text.js';
import * as AI from '../ai.js';

const KIND = { r: 'Nhận diện', l: 'Nghe hiểu', p: 'Nói lại', q: 'Kiến thức' };
const GRADES = [[AGAIN, 'Quên'], [HARD, 'Khó'], [GOOD, 'Nhớ'], [EASY, 'Dễ']];

// Character diff for typed answers (LCS on short strings).
function diff(a, b) {
  const A = [...a], B = [...b];
  if (A.length * B.length > 40000) return esc(b);
  const dp = Array.from({ length: A.length + 1 }, () => new Array(B.length + 1).fill(0));
  for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  let i = 0, j = 0, out = '';
  while (i < A.length && j < B.length) {
    if (A[i] === B[j]) { out += esc(A[i]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { out += '<del>' + esc(A[i]) + '</del>'; i++; }
    else { out += '<ins>' + esc(B[j]) + '</ins>'; j++; }
  }
  while (i < A.length) out += '<del>' + esc(A[i++]) + '</del>';
  while (j < B.length) out += '<ins>' + esc(B[j++]) + '</ins>';
  return out;
}
const norm = (s) => String(s).toLowerCase().replace(/[\s.,!?¿¡。、？！，~'"’]+/g, '');

export function render(app) {
  const ses = S.ui.session;
  let shown = false, shownAt = Date.now(), undo = null, abort = null;
  if (!ses || !ses.list || !ses.list.length) { location.hash = 'today'; return null; }

  async function content(e) {
    if (e.deck === 'kn') {
      const c = S.kcards[e.item];
      if (!c || c.del) return null;
      const src = c.src && bookMeta(c.src.book);
      return { kind: 'kn', q: c.q, a: c.a, src: src ? src.title + (src.toc[c.src.ch] ? ' · ' + src.toc[c.src.ch] : '') : '', srcRef: c.src };
    }
    const bookId = e.deck.slice(5);
    const book = await loadLang(bookId);
    const f = findItem(book, e.item);
    if (!f) return null;
    const m = langMeta(bookId) || book;
    return { kind: 'lang', book, meta: m, it: f.it, ch: f.ch, lang: m.ttsLang || book.ttsLang || m.lang };
  }

  function speak(c) { if (c && c.kind === 'lang') tts.speak(c.it.text, c.lang); }

  async function show() {
    if (ses.pos >= ses.list.length) return finish();
    const e = ses.list[ses.pos];
    const c = await content(e);
    if (!c) { ses.pos++; save(); return show(); }
    shown = false;
    shownAt = Date.now();
    const card = deckCards(e.deck)[key(e.deck, e.item, e.type)];
    const total = ses.list.length;
    const front = e.type === 'q' ? `<div class="q">${esc(c.q)}</div>`
      : e.type === 'r' ? `<div class="target" lang="${esc(c.meta.lang)}">${esc(c.it.text)}</div>${S.settings.showRom && c.it.rom ? `<div class="rom">${esc(c.it.rom)}</div>` : ''}<p class="muted" style="margin:0">Câu này nghĩa là gì?</p>`
      : e.type === 'l' ? `<button class="say" id="say" aria-label="Nghe lại">${ICON.play}</button><p class="muted" style="margin:0;text-align:center">Nghe và hiểu nghĩa. Bấm để nghe lại.</p>`
      : `<div class="mean">${esc(c.it.meaning)}</div><p class="muted" style="margin:0">Nói to câu này bằng ${esc(String(c.meta.language).toLowerCase())}${S.settings.typeAnswer ? ' hoặc gõ ra' : ''}.</p>${S.settings.typeAnswer ? `<input id="typed" lang="${esc(c.meta.lang)}" autocomplete="off" placeholder="Gõ câu trả lời">` : ''}`;
    app.innerHTML = `<div class="study">
      <div class="prog"><button class="link" id="quit">Dừng</button><div class="bar" role="progressbar" aria-valuenow="${ses.pos}" aria-valuemax="${total}"><span style="width:${(ses.pos / total) * 100}%"></span></div><span class="small muted">${ses.pos}/${total}</span></div>
      <div class="flash" id="flash">
        <div class="kind">${c.kind === 'lang' ? esc(c.meta.language) : 'Thẻ kiến thức'} <em>${KIND[e.type]}</em>${e.isNew ? '<span class="muted">mới</span>' : ''}${e.again ? '<span class="muted">ôn lại</span>' : ''}</div>
        ${front}
        <div id="back" hidden></div>
      </div>
      <button class="btn primary reveal" id="reveal">Hiện đáp án</button>
      <div class="grades" id="grades" hidden>${GRADES.map(([g, l]) => `<button data-g="${g}">${l}<small>${preview(card, g, Date.now(), S.settings.retention)}</small></button>`).join('')}</div>
      <div class="row spread" style="margin-top:10px"><button class="link" id="undo" ${undo ? '' : 'hidden'}>Hoàn tác thẻ trước</button><span class="keys">Phím: Space hiện đáp án · 1 Quên · 2 Khó · 3 Nhớ · 4 Dễ · R nghe</span></div>
    </div>`;
    app.querySelector('#quit').onclick = () => { location.hash = 'today'; };
    app.querySelector('#reveal').onclick = () => reveal(e, c);
    app.querySelectorAll('#grades button').forEach((b) => (b.onclick = () => grade(e, +b.dataset.g)));
    const u = app.querySelector('#undo');
    if (u) u.onclick = doUndo;
    const say = app.querySelector('#say');
    if (say) say.onclick = () => speak(c);
    if (e.type === 'l' && S.settings.autoplay) speak(c);
    if (e.type === 'l' && !tts.has(c.lang)) {
      const p = document.createElement('p');
      p.className = 'small';
      p.textContent = 'Máy này chưa có giọng đọc ' + String(c.meta.language).toLowerCase() + ', nên thẻ nghe chưa phát được. Bấm Hiện đáp án và đọc câu thay vì nghe.';
      app.querySelector('#flash').appendChild(p);
    }
    const typed = app.querySelector('#typed');
    if (typed) { typed.focus(); typed.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); reveal(e, c); } }); }
    current = { e, c };
  }
  let current = null;

  function reveal(e, c) {
    if (shown) return;
    shown = true;
    const back = app.querySelector('#back');
    let html = '<hr class="sep">';
    if (c.kind === 'kn') {
      html += `<div style="font-size:18px">${esc(c.a)}</div>${c.src ? `<button class="link" id="openSrc">Mở chương: ${esc(c.src)}</button>` : ''}`;
    } else {
      const typed = app.querySelector('#typed');
      if (e.type !== 'r') html += `<div class="row" style="gap:12px"><button class="play" id="play" aria-label="Nghe">${ICON.play}</button><div><div class="target" lang="${esc(c.meta.lang)}" style="font-size:clamp(24px,5vw,36px)">${esc(c.it.text)}</div>${c.it.rom ? `<div class="rom">${esc(c.it.rom)}</div>` : ''}</div></div>`;
      if (typed && typed.value.trim()) {
        const same = norm(typed.value) === norm(c.it.text);
        html += `<p class="diff small">${same ? '<b style="color:var(--good)">Đúng</b>' : 'Bạn gõ, so với câu gốc: ' + diff(typed.value.trim(), c.it.text)}</p>`;
      }
      if (e.type !== 'p') html += `<div class="mean">${esc(c.it.meaning)}</div>`;
      if (e.type === 'r') html += `<button class="play" id="play" aria-label="Nghe">${ICON.play}</button>`;
      html += `<div class="small muted">${esc(c.ch.title)}${c.ch.titleNative ? ' · ' + esc(c.ch.titleNative) : ''} · câu ${esc(c.it.n)}</div>
        <div><button class="link" id="why">Giải thích câu này</button></div><div id="whyOut"></div>`;
    }
    back.innerHTML = html;
    back.hidden = false;
    app.querySelector('#reveal').hidden = true;
    app.querySelector('#grades').hidden = false;
    const play = app.querySelector('#play');
    if (play) play.onclick = () => speak(c);
    if (c.kind === 'lang' && e.type !== 'l' && S.settings.autoplay) speak(c);
    const why = app.querySelector('#why');
    if (why) why.onclick = async () => {
      why.disabled = true;
      why.textContent = 'Claude đang giải thích…';
      abort = new AbortController();
      try {
        const r = await AI.explain(c.meta.language, c.it, abort.signal);
        const out = app.querySelector('#whyOut');
        out.className = 'ai';
        renderBlocks(out, mdBlocks(r.text));
        why.hidden = true;
      } catch (err) { why.disabled = false; why.textContent = 'Giải thích câu này'; toast(AI.message(err)); }
    };
    const os = app.querySelector('#openSrc');
    if (os) os.onclick = () => { S.ui.reading = { book: c.srcRef.book, ch: c.srcRef.ch }; location.hash = 'read'; };
  }

  function grade(e, g) {
    if (!shown) return;
    const now = Date.now();
    const deck = deckCards(e.deck);
    const k = key(e.deck, e.item, e.type);
    const prev = deck[k];
    const next = schedule(prev, g, now, S.settings.retention);
    undo = { k, deckId: e.deck, prev, pos: ses.pos, list: ses.list, done: ses.done, ok: ses.ok };
    deck[k] = next;
    const wasNew = !prev || prev.st === 'new';
    const sec = Math.min(60, Math.round((now - shownAt) / 1000));
    const delta = { seconds: sec, correct: g > AGAIN ? 1 : 0, again: g === AGAIN ? 1 : 0 };
    if (wasNew) {
      if (e.type === 'r') delta.newCards = 1;
      else if (e.type === 'q') { delta.newCards = 1; delta.knNew = 1; }
      else { delta.unlock = 1; delta.reviews = 1; }
    } else delta.reviews = 1;
    log(delta, now);
    ses.list = requeue(ses.list, ses.pos, e, next, now);
    ses.pos += 1;
    ses.done += 1;
    if (g > AGAIN) ses.ok += 1;
    save('cards', e.deck);
    show();
  }

  function doUndo() {
    if (!undo) return;
    const deck = deckCards(undo.deckId);
    if (undo.prev) deck[undo.k] = undo.prev; else delete deck[undo.k];
    Object.assign(ses, { pos: undo.pos, list: undo.list, done: undo.done, ok: undo.ok });
    undo = null;
    save('cards', ses.list[ses.pos].deck);
    toast('Đã hoàn tác. Thẻ trước hiện lại để bạn chấm lại.');
    show();
  }

  function finish() {
    const min = Math.max(1, Math.round((Date.now() - ses.at) / 60000));
    const acc = ses.done ? Math.round((ses.ok / ses.done) * 100) : 0;
    app.innerHTML = `<div class="study"><div class="flash" style="min-height:0">
      <h1>Xong phiên hôm nay</h1>
      <div class="figs"><div><b>${ses.done}</b><span class="small muted">lượt chấm</span></div><div><b>${acc}%</b><span class="small muted">nhớ được</span></div><div><b>${min}</b><span class="small muted">phút</span></div></div>
      <p class="muted">${acc >= 85 ? 'Trí nhớ đang vững. Mai app sẽ đưa đúng những thẻ sắp quên.' : acc >= 70 ? 'Tốt. Những thẻ quên sẽ quay lại sớm hơn để củng cố.' : 'Hôm nay quên khá nhiều, chuyện bình thường khi mới học. Cân nhắc giảm số câu mới mỗi ngày trong Cài đặt.'}</p>
      <div class="row"><a class="btn primary" href="#today">Về Hôm nay</a><a class="btn" href="#library">Đọc sách</a></div></div></div>`;
    S.ui.session = null;
    save();
  }

  show();
  return {
    key(ev) {
      if (!current) return;
      if ((ev.key === ' ' || ev.key === 'Enter') && !shown) { ev.preventDefault(); reveal(current.e, current.c); }
      else if (shown && ['1', '2', '3', '4'].includes(ev.key)) grade(current.e, +ev.key);
      else if (ev.key === 'r' || ev.key === 'R') speak(current.c);
      else if ((ev.key === 'z' || ev.key === 'u') && undo) doUndo();
    },
    leave() { tts.stop(); if (abort) abort.abort(); },
  };
}

export { splitKey };
