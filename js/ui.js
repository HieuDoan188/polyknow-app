// Small UI helpers shared by the views.
import { S } from './store.js';

export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];

export function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

export function plural(n, w) { return n + ' ' + w; }

export const ICON = {
  play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 8.5a4.5 4.5 0 0 1 0 7M18.5 6a8 8 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  today: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/></svg>',
  langs: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 5h9M8.5 3v2M6 5c1 4 4 7 7 8M11 5c-1 4-4 7-7 8"/><path d="M13 21l4-9 4 9M14.5 18h5"/></svg>',
  lib: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 4h4v16H5zM10 4h4v16h-4zM15.5 4.5l3.5 1-3.8 15-3.5-1z"/></svg>',
  graph: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="6" cy="7" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="12" cy="18" r="2.5"/><path d="M8.3 8.2l2.6 7.5M15.8 7.6l-2.7 8.1M8.5 6.8l7-.6"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/></svg>',
};

const GLYPH = { ko: '한', ja: 'あ', 'zh-CN': '中', zh: '中', ru: 'Я', es: 'Ñ', en: 'En', fr: 'Fr', de: 'De', it: 'It', th: 'ไ', pt: 'Pt' };
export function glyph(b) {
  const g = GLYPH[b.lang] || (b.language || '?').slice(0, 2);
  return '<span class="gly" aria-hidden="true" style="display:inline-grid;place-items:center;width:40px;height:40px;border-radius:50%;background:var(--hl);color:var(--on-hl);font-weight:700;border:2px solid var(--on-hl)">' + esc(g) + '</span>';
}

let toastT = null;
export function toast(msg, ms = 3200) {
  let el = $('#toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { el.hidden = true; }, ms);
}

// In-page dialog (alert/confirm/prompt are blocked in the frame).
export function dialog({ title, body = '', input, ok = 'Đồng ý', cancel = 'Thôi', danger }) {
  return new Promise((res) => {
    const wrap = document.createElement('div');
    wrap.className = 'dialog';
    wrap.innerHTML = '<div role="dialog" aria-modal="true" aria-labelledby="dlgT"><h3 id="dlgT"></h3><p class="muted"></p>' +
      (input != null ? '<textarea id="dlgI"></textarea>' : '') +
      '<div class="row" style="justify-content:flex-end"><button class="btn ghost" data-x="0"></button><button class="btn primary" data-x="1"></button></div></div>';
    $('#dlgT', wrap).textContent = title;
    $('p', wrap).textContent = body;
    const [b0, b1] = $$('button', wrap);
    b0.textContent = cancel; b1.textContent = ok;
    if (danger) b1.style.background = 'var(--bad)';
    if (!cancel) b0.hidden = true;
    const inp = $('#dlgI', wrap);
    if (inp) inp.value = input;
    const done = (v) => { wrap.remove(); res(v); };
    b0.onclick = () => done(input != null ? null : false);
    b1.onclick = () => done(input != null ? inp.value : true);
    wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(input != null ? null : false); });
    document.body.appendChild(wrap);
    (inp || b1).focus();
  });
}

// ---------- speech ----------
export const tts = {
  ok: typeof window !== 'undefined' && 'speechSynthesis' in window,
  voice(lang) {
    const vs = speechSynthesis.getVoices();
    const l = lang.toLowerCase();
    return vs.find((v) => v.lang.toLowerCase() === l) || vs.find((v) => v.lang.toLowerCase().startsWith(l.slice(0, 2)));
  },
  has(lang) { return this.ok && !!this.voice(lang); },
  speak(text, lang, rate) {
    if (!this.ok || !text) return false;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(String(text).replace(/~/g, ''));
      u.lang = lang;
      const v = this.voice(lang);
      if (v) u.voice = v;
      u.rate = rate || S.settings.ttsRate || 0.9;
      speechSynthesis.speak(u);
      return true;
    } catch (e) { return false; }
  },
  stop() { try { if (this.ok) speechSynthesis.cancel(); } catch (e) { /* ignore */ } },
};
if (tts.ok) { try { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => {}; } catch (e) { tts.ok = false; } }

// ---------- content blocks ----------
function runs(el, r) {
  for (const [t, f] of r || []) {
    let node = document.createTextNode(t);
    if (f) {
      const tag = f & 4 ? 'code' : f & 1 ? 'strong' : 'em';
      const w = document.createElement(tag);
      w.appendChild(node);
      if (f & 1 && f & 2) { const e2 = document.createElement('em'); e2.appendChild(w); node = e2; } else node = w;
    }
    el.appendChild(node);
  }
}

// Renders blocks into `root` with text nodes only. Each block gets data-b=index.
export function renderBlocks(root, blocks) {
  root.textContent = '';
  let list = null, listTag = '';
  blocks.forEach((b, i) => {
    let el;
    if (b.k === 'li' || b.k === 'oli') {
      const tag = b.k === 'li' ? 'ul' : 'ol';
      if (!list || listTag !== tag) { list = document.createElement(tag); listTag = tag; root.appendChild(list); }
      el = document.createElement('li');
      runs(el, b.r);
      el.dataset.b = i;
      list.appendChild(el);
      return;
    }
    list = null;
    if (b.k === 'pre') { el = document.createElement('pre'); el.textContent = b.x; }
    else if (b.k === 'table') {
      el = document.createElement('div');
      el.className = 'scroll';
      const t = document.createElement('table');
      b.rows.forEach((r, ri) => {
        const tr = document.createElement('tr');
        r.forEach((c) => { const td = document.createElement(ri === 0 && b.head ? 'th' : 'td'); td.textContent = c; tr.appendChild(td); });
        t.appendChild(tr);
      });
      el.appendChild(t);
    } else {
      el = document.createElement(b.k === 'quote' ? 'blockquote' : ['h2', 'h3', 'h4'].includes(b.k) ? b.k : 'p');
      runs(el, b.r);
    }
    el.dataset.b = i;
    root.appendChild(el);
  });
}

export function fmtDate(ts) {
  const d = new Date(ts);
  return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

export function safeUrl(u) { return typeof u === 'string' && /^https:\/\//.test(u) ? u : ''; }
