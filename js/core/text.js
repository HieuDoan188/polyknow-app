// Text tools: search folding, term extraction (same rules as scripts/build_library.py),
// Markdown or plain text -> safe content blocks, blocks -> chapters.

const WORD = /[\p{L}\p{M}]+/gu;

export function fold(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}

export function tokens(text) {
  return String(text || '').normalize('NFC').toLowerCase().match(WORD) || [];
}

const isAscii = (t) => /^[\x00-\x7f]*$/.test(t);

export function makeContent(stop) {
  return (t) => !stop.has(t) && (isAscii(t) ? t.length >= 3 : t.length >= 2);
}

// comp: Map or object of two-word units -> strength (the idf table keys with a space work too).
export function terms(text, stop, comp) {
  const content = makeContent(stop);
  const has = (k) => (comp instanceof Map ? comp.has(k) : Object.prototype.hasOwnProperty.call(comp, k));
  const val = (k) => (comp instanceof Map ? comp.get(k) : comp[k]);
  const toks = tokens(text);
  const out = new Map();
  const add = (t, w) => out.set(t, (out.get(t) || 0) + w);
  let i = 0;
  while (i < toks.length) {
    const a = toks[i];
    if (i + 1 < toks.length) {
      const ab = a + ' ' + toks[i + 1];
      if (has(ab)) {
        if (i + 2 < toks.length) {
          const bc = toks[i + 1] + ' ' + toks[i + 2];
          if (has(bc) && val(bc) > val(ab) * 1.5 && !content(a)) { i += 1; continue; }
        }
        add(ab, 1.4);
        i += 2;
        continue;
      }
    }
    if (content(a)) add(a, 0.6);
    i += 1;
  }
  return out;
}

// Top weighted terms as a unit vector [[term, weight], ...].
export function vector(counts, idf, maxIdf, k = 24) {
  const w = [];
  for (const [t, v] of counts) {
    const x = idf[t] != null ? idf[t] : (t.includes(' ') ? maxIdf : 0);
    if (x > 0) w.push([t, (1 + Math.log(1 + v)) * x * (t.includes(' ') ? 1.6 : 1)]);
  }
  w.sort((a, b) => b[1] - a[1]);
  const top = w.slice(0, k);
  const n = Math.sqrt(top.reduce((s, [, x]) => s + x * x, 0)) || 1;
  return top.map(([t, x]) => [t, Math.round((x / n) * 1e4) / 1e4]);
}

export function cosine(a, b) {
  const m = new Map(a);
  let s = 0;
  for (const [t, x] of b) if (m.has(t)) s += m.get(t) * x;
  return s;
}

// ---------- Markdown -> blocks ----------
// Block: {k:'h2'|'h3'|'h4'|'p'|'li'|'oli'|'quote', r:[[text, flags?]]} | {k:'pre', x} | {k:'table', rows, head}
// Flags: 1 bold, 2 italic, 4 code.

export function inline(s) {
  const out = [];
  const re = /(\*\*|__)(.+?)\1|(\*|_)(?!\s)(.+?)\3|`([^`]+)`/g;
  let last = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push([s.slice(last, m.index)]);
    if (m[2] != null) out.push([m[2], 1]);
    else if (m[4] != null) out.push([m[4], 2]);
    else out.push([m[5], 4]);
    last = re.lastIndex;
  }
  if (last < s.length) out.push([s.slice(last)]);
  return out.filter((r) => r[0]);
}

export function mdBlocks(md) {
  const lines = String(md || '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let para = [];
  const flush = () => {
    if (para.length) { out.push({ k: 'p', r: inline(para.join(' ').trim()) }); para = []; }
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    if (!t) { flush(); continue; }
    if (/^```/.test(t)) {
      flush();
      const buf = [];
      while (++i < lines.length && !/^```/.test(lines[i].trim())) buf.push(lines[i]);
      out.push({ k: 'pre', x: buf.join('\n') });
      continue;
    }
    let m;
    if ((m = /^(#{1,6})\s+(.*)$/.exec(t))) {
      flush();
      const lvl = Math.min(4, Math.max(2, m[1].length));
      out.push({ k: 'h' + lvl, r: inline(m[2].replace(/\s+#+$/, '')) });
      continue;
    }
    if (/^\|.*\|$/.test(t)) {
      flush();
      const rows = [];
      let head = 0;
      for (; i < lines.length && /^\|.*\|$/.test(lines[i].trim()); i++) {
        const cells = lines[i].trim().slice(1, -1).split('|').map((c) => c.trim().replace(/\*\*/g, ''));
        if (cells.every((c) => /^:?-{2,}:?$/.test(c))) { head = 1; continue; }
        rows.push(cells);
      }
      i--;
      out.push(head ? { k: 'table', rows, head: 1 } : { k: 'table', rows });
      continue;
    }
    if ((m = /^[-*+•]\s+(.*)$/.exec(t))) { flush(); out.push({ k: 'li', r: inline(m[1]) }); continue; }
    if ((m = /^\d+[.)]\s+(.*)$/.exec(t))) { flush(); out.push({ k: 'oli', r: inline(m[1]) }); continue; }
    if ((m = /^>\s?(.*)$/.exec(t))) { flush(); out.push({ k: 'quote', r: inline(m[1]) }); continue; }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) { flush(); continue; }
    para.push(t);
  }
  flush();
  return out.filter((b) => b.k === 'pre' || b.k === 'table' || (b.r && b.r.length));
}

// Plain text (from a PDF or Word file) -> blocks: short lines in capitals or numbered become headings.
export function txtBlocks(text) {
  const out = [];
  const paras = String(text || '').replace(/\r\n?/g, '\n').split(/\n\s*\n/);
  for (const p of paras) {
    const t = p.replace(/\s*\n\s*/g, ' ').trim();
    if (!t) continue;
    const short = t.length < 90 && !/[.,;:]$/.test(t);
    const heading = short && (/^(chương|phần|chapter|part|bài|mục)\b/i.test(t) || /^[IVXLC]+\.\s/.test(t) || /^\d+(\.\d+)*\.?\s+\S/.test(t) || (t === t.toUpperCase() && /\p{L}/u.test(t)));
    out.push(heading ? { k: /^\d+\.\d+/.test(t) ? 'h3' : 'h2', r: [[t]] } : { k: 'p', r: [[t]] });
  }
  return out;
}

export function blockText(b) {
  if (b.k === 'table') return b.rows.map((r) => r.join(' ')).join('\n');
  if (b.k === 'pre') return b.x;
  return (b.r || []).map((r) => r[0]).join('');
}

// Splits blocks into chapters at each h2 (or h3 if there is no h2).
export function chapters(blocks, fallbackTitle = 'Nội dung') {
  const lvl = blocks.some((b) => b.k === 'h2') ? 'h2' : blocks.some((b) => b.k === 'h3') ? 'h3' : null;
  const out = [];
  let cur = null;
  for (const b of blocks) {
    if (lvl && b.k === lvl) {
      cur = { t: blockText(b).slice(0, 140), g: '', b: [] };
      out.push(cur);
      continue;
    }
    if (!cur) { cur = { t: fallbackTitle, g: '', b: [] }; out.push(cur); }
    cur.b.push(b);
  }
  const kept = out.filter((c, i) => c.b.length || i > 0 || out.length === 1);
  // a very long chapter is cut into reading parts of about 1800 words
  if (kept.length === 1) {
    const words = kept[0].b.reduce((s, b) => s + blockText(b).split(/\s+/).length, 0);
    if (words > 2500) {
      const parts = Math.ceil(words / 1800), size = Math.ceil(kept[0].b.length / parts), res = [];
      for (let i = 0; i < kept[0].b.length; i += size) res.push({ t: 'Phần đọc ' + (res.length + 1), g: '', b: kept[0].b.slice(i, i + size) });
      return res;
    }
  }
  return kept;
}

export function toMarkdown(book) {
  const md = ['# ' + book.title, ''];
  for (const c of book.chapters) {
    md.push('## ' + c.t, '');
    for (const b of c.b) {
      const txt = (b.r || []).map(([t, f]) => (f & 1 ? '**' + t + '**' : f & 2 ? '*' + t + '*' : f & 4 ? '`' + t + '`' : t)).join('');
      if (b.k === 'h3') md.push('### ' + txt, '');
      else if (b.k === 'h4') md.push('#### ' + txt, '');
      else if (b.k === 'li') md.push('- ' + txt);
      else if (b.k === 'oli') md.push('1. ' + txt);
      else if (b.k === 'quote') md.push('> ' + txt, '');
      else if (b.k === 'pre') md.push('```', b.x, '```', '');
      else if (b.k === 'table') {
        b.rows.forEach((r, i) => {
          md.push('| ' + r.join(' | ') + ' |');
          if (i === 0 && b.head) md.push('|' + r.map(() => ' --- ').join('|') + '|');
        });
        md.push('');
      } else md.push(txt, '');
    }
  }
  return md.join('\n');
}

// ---------- HTML (Quick Learning chapters) -> blocks, browser only ----------
const SKIP = new Set(['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'SCRIPT', 'STYLE', 'SVG', 'IMG', 'IFRAME', 'OBJECT']);
const FLAG = { STRONG: 1, B: 1, EM: 2, I: 2, CODE: 4 };

function mergeRuns(acc) {
  const out = [];
  for (const [t0, f] of acc) {
    const t = t0.replace(/[ \t\r\f\v]+/g, ' ');
    if (!t) continue;
    if (out.length && (out[out.length - 1][1] || 0) === f) out[out.length - 1][0] += t;
    else out.push([t, f]);
  }
  if (out.length) { out[0][0] = out[0][0].replace(/^\s+/, ''); out[out.length - 1][0] = out[out.length - 1][0].replace(/\s+$/, ''); }
  return out.filter((r) => r[0]).map((r) => (r[1] ? r : [r[0]]));
}

function inlineRuns(el, flags = 0, acc = [], stopAt) {
  for (const n of el.childNodes) {
    if (n.nodeType === 3) acc.push([n.nodeValue, flags]);
    else if (n.nodeType === 1 && !SKIP.has(n.tagName) && !(stopAt && stopAt.has(n.tagName))) {
      if (n.tagName === 'BR') acc.push(['\n', flags]);
      else inlineRuns(n, flags | (FLAG[n.tagName] || 0), acc, stopAt);
    }
  }
  return acc;
}

export function htmlBlocks(html) {
  const doc = new DOMParser().parseFromString('<!DOCTYPE html><body>' + String(html || '') + '</body>', 'text/html');
  const out = [];
  const push = (k, el, stopAt) => { const r = mergeRuns(inlineRuns(el, 0, [], stopAt)); if (r.length) out.push({ k, r }); };
  const LISTS = new Set(['UL', 'OL']);
  function walk(el, quote) {
    for (const n of el.childNodes) {
      if (n.nodeType === 3) { if (n.nodeValue.trim()) out.push({ k: quote ? 'quote' : 'p', r: mergeRuns([[n.nodeValue, 0]]) }); continue; }
      if (n.nodeType !== 1 || SKIP.has(n.tagName)) continue;
      const t = n.tagName;
      if (/^H[1-6]$/.test(t)) push(t === 'H1' ? 'h2' : +t[1] >= 4 ? 'h4' : t.toLowerCase(), n);
      else if (t === 'P') push(quote ? 'quote' : 'p', n);
      else if (LISTS.has(t)) {
        for (const li of n.children) {
          if (li.tagName !== 'LI') continue;
          push(t === 'OL' ? 'oli' : 'li', li, LISTS);
          for (const sub of li.children) if (LISTS.has(sub.tagName)) walk({ childNodes: [sub] }, quote);
        }
      } else if (t === 'BLOCKQUOTE') walk(n, true);
      else if (t === 'PRE') { const x = n.textContent.replace(/^\n+|\n+$/g, ''); if (x.trim()) out.push({ k: 'pre', x }); }
      else if (t === 'TABLE') {
        const rows = [...n.querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => c.textContent.replace(/\s+/g, ' ').trim())).filter((r) => r.some(Boolean));
        if (rows.length) out.push(n.querySelector('tr th') ? { k: 'table', rows, head: 1 } : { k: 'table', rows });
      } else if (FLAG[t] || t === 'SPAN' || t === 'A') push(quote ? 'quote' : 'p', n);
      else walk(n, quote);
    }
  }
  walk(doc.body, false);
  return out;
}
