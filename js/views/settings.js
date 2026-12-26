// Settings: daily budget, card types, voice, Drive, import from LangTrack, backup.
import { S, save, settings, sync, exportJson, deckCards } from '../store.js';
import { fromSm2 } from '../core/fsrs.js';
import { key } from '../core/queue.js';
import { esc, toast, dialog, fmtDate, safeUrl } from '../ui.js';
import * as Drive from '../drive.js';

export function render(app) {
  const st = S.settings;
  const dr = S.drive || {};
  app.innerHTML = `<h1>Cài đặt</h1>
  <div class="grid" style="align-items:start">
    <section class="card form">
      <h2>Nhịp học mỗi ngày</h2>
      <label>Thời gian mỗi ngày: <span id="minV">${st.minutes}</span> phút<input type="range" id="minutes" min="5" max="90" step="5" value="${st.minutes}"><small>App tự bớt câu mới khi thẻ ôn đã chiếm hết thời gian này.</small></label>
      <label>Câu mới tối đa mỗi ngày (mọi ngôn ngữ cộng lại)<input type="number" id="maxNew" min="0" max="60" value="${st.maxNew}"><small>Mỗi câu mới kéo theo khoảng 8 đến 10 lượt ôn trong tháng đầu.</small></label>
      <label>Thẻ kiến thức mới tối đa mỗi ngày<input type="number" id="knNew" min="0" max="50" value="${st.knNew}"></label>
      <label>Độ nhớ mục tiêu: <span id="retV">${Math.round(st.retention * 100)}</span>%<input type="range" id="retention" min="80" max="95" step="1" value="${Math.round(st.retention * 100)}"><small>Cao hơn thì nhớ chắc hơn nhưng ôn nhiều hơn. 90% là mức cân bằng.</small></label>
    </section>
    <section class="card form">
      <h2>Loại thẻ và giọng đọc</h2>
      <label style="display:flex;gap:10px;align-items:center"><input type="checkbox" id="listen" style="width:auto" ${st.listen ? 'checked' : ''}> Mở thẻ nghe hiểu khi câu đã nhận diện vững</label>
      <label style="display:flex;gap:10px;align-items:center"><input type="checkbox" id="recall" style="width:auto" ${st.recall ? 'checked' : ''}> Mở thẻ nói lại (từ nghĩa Việt ra câu)</label>
      <label style="display:flex;gap:10px;align-items:center"><input type="checkbox" id="typeAnswer" style="width:auto" ${st.typeAnswer ? 'checked' : ''}> Gõ câu trả lời ở thẻ nói lại và so từng chữ</label>
      <label style="display:flex;gap:10px;align-items:center"><input type="checkbox" id="autoplay" style="width:auto" ${st.autoplay ? 'checked' : ''}> Tự đọc câu</label>
      <label style="display:flex;gap:10px;align-items:center"><input type="checkbox" id="showRom" style="width:auto" ${st.showRom ? 'checked' : ''}> Hiện phiên âm ở mặt trước</label>
      <label>Tốc độ đọc: <span id="rateV">${st.ttsRate}</span><input type="range" id="ttsRate" min="0.5" max="1.2" step="0.05" value="${st.ttsRate}"></label>
    </section>
    <section class="card">
      <h2>Lưu trữ và đồng bộ</h2>
      <p class="small">${sync.db ? (sync.state === 'synced' ? 'Tiến độ, ghi chú và sách tự soạn được lưu vào tài khoản claude.ai của bạn' + (sync.at ? ', lần cuối lúc ' + fmtDate(sync.at) : '') + '. Mở app trên máy khác sẽ thấy cùng dữ liệu.' : esc(sync.error || 'Đang kết nối tài khoản…')) : 'Đang lưu trên máy này. Mở app trong claude.ai để lưu vào tài khoản và dùng được trên nhiều máy.'}</p>
      <h3>Google Drive</h3>
      <p class="small">${(dr.folders || []).length ? 'Thư mục đọc sách: ' + dr.folders.map((f) => esc(f.name)).join(', ') + '.' : 'Chưa chọn thư mục đọc sách (thêm ở Tủ sách).'} ${dr.app ? 'Ghi chú và sách tự soạn lưu vào thư mục PolyKnow.' : ''}</p>
      <div class="row"><button class="btn small" id="backup">Sao lưu tiến độ lên Drive</button>${(dr.folders || []).length ? '<button class="btn small ghost" id="clearF">Bỏ các thư mục Drive</button>' : ''}</div>
      <p class="tiny muted" id="bmsg">${dr.backup ? 'Bản sao lưu gần nhất: ' + fmtDate(dr.backup.at) : ''}</p>
      <h3>Chuyển từ LangTrack</h3>
      <p class="small">Trong LangTrack, vào Settings, bấm Export progress để tải file, mở file đó, sao chép toàn bộ nội dung rồi dán vào đây. Lịch ôn các câu đã học được giữ nguyên.</p>
      <button class="btn small" id="imp">Nhập dữ liệu LangTrack</button>
      <h3>Sao chép dữ liệu</h3>
      <div class="row"><button class="btn small ghost" id="copy">Sao chép toàn bộ dữ liệu</button></div>
    </section>
  </div>
  <p class="tiny muted" style="margin-top:24px">PolyKnow dùng thuật toán lập lịch FSRS-5 với tham số mặc định. Dữ liệu câu từ LangTrack, sách từ Tủ sách Quick Learning.</p>`;

  const num = (id, f) => app.querySelector('#' + id).addEventListener('change', (e) => settings({ [id]: f(e.target) }));
  num('maxNew', (t) => Math.max(0, Math.min(60, +t.value || 0)));
  num('knNew', (t) => Math.max(0, Math.min(50, +t.value || 0)));
  ['listen', 'recall', 'typeAnswer', 'autoplay', 'showRom'].forEach((id) => num(id, (t) => t.checked));
  const range = (id, out, f, label) => {
    const el = app.querySelector('#' + id);
    el.addEventListener('input', () => { app.querySelector('#' + out).textContent = label(el.value); });
    el.addEventListener('change', () => settings({ [id]: f(el.value) }));
  };
  range('minutes', 'minV', (v) => +v, (v) => v);
  range('retention', 'retV', (v) => +v / 100, (v) => v);
  range('ttsRate', 'rateV', (v) => +v, (v) => v);

  app.querySelector('#copy').onclick = async () => {
    try { await navigator.clipboard.writeText(exportJson()); toast('Đã sao chép. Dán vào một file để giữ.'); } catch (e) { toast('Trình duyệt không cho sao chép. Dùng Sao lưu lên Drive.'); }
  };
  app.querySelector('#backup').onclick = async (ev) => {
    ev.target.disabled = true;
    const m = app.querySelector('#bmsg');
    m.textContent = 'Đang sao lưu…';
    try {
      if (!S.drive.app) { S.drive = Object.assign({}, S.drive, { app: await Drive.appFolder(), t: Date.now() }); }
      const old = S.drive.backup;
      const f = await Drive.createText('PolyKnow · sao lưu.json', S.drive.app.id, exportJson(), true);
      S.drive = Object.assign({}, S.drive, { backup: { id: f.id, url: f.url, at: Date.now() }, t: Date.now() });
      save('drive');
      if (old && old.id && old.id !== f.id) Drive.trash(old.id);
      m.textContent = 'Đã sao lưu lên Drive, thư mục PolyKnow.';
      if (safeUrl(f.url)) { const a = document.createElement('a'); a.href = safeUrl(f.url); a.target = '_blank'; a.rel = 'noopener'; a.textContent = ' Mở file'; m.appendChild(a); }
    } catch (e) { m.textContent = Drive.message(e); }
    ev.target.disabled = false;
  };
  const cf = app.querySelector('#clearF');
  if (cf) cf.onclick = async () => {
    if (!(await dialog({ title: 'Bỏ các thư mục Drive?', body: 'Sách từ Drive sẽ rời Tủ sách. File trên Drive không bị đụng tới, ghi chú của bạn vẫn giữ.', ok: 'Bỏ thư mục' }))) return;
    for (const id in S.books) if (S.books[id].kind === 'drive') S.books[id] = { del: 1, t: Date.now() };
    S.drive = Object.assign({}, S.drive, { folders: [], t: Date.now() });
    save('books'); save('drive');
    render(app);
  };
  app.querySelector('#imp').onclick = async () => {
    const txt = await dialog({ title: 'Dán dữ liệu LangTrack', body: 'Nội dung bắt đầu bằng dấu {.', input: '', ok: 'Nhập' });
    if (!txt) return;
    try {
      const j = JSON.parse(txt);
      const data = j.cards ? j : j.data || j.state || j;
      let n = 0;
      for (const k in data.cards || {}) {
        // LangTrack card key: "<bookId>:<n>" or "<bookId>:<n>:<dir>"
        const parts = k.split(':');
        const bookId = parts[0], item = parts[1];
        if (!bookId || !item) continue;
        const c = fromSm2(data.cards[k]);
        if (!c) continue;
        const deck = 'lang:' + bookId;
        const kk = key(deck, item, 'r');
        const cur = deckCards(deck)[kk];
        if (!cur || (cur.last || 0) < (c.last || 0)) { deckCards(deck)[kk] = c; n++; }
      }
      for (const d in S.cards) save('cards', d);
      if (data.logs) {
        const dev = 'langtrack';
        S.logs[dev] = Object.assign({}, S.logs[dev], data.logs);
        save('logs');
      }
      toast('Đã nhập ' + n + ' câu từ LangTrack.', 5000);
    } catch (e) { toast('Nội dung dán vào không đọc được. Hãy sao chép lại toàn bộ bản Export.', 5000); }
  };
  return { remote: () => render(app) };
}
