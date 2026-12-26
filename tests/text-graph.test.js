import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from '../js/core/text.js';
import * as G from '../js/core/graph.js';
import { mergeCards, mergeNotes, sumLogs } from '../js/core/merge.js';

const stop = new Set(JSON.parse(readFileSync(new URL('../data/stopwords.json', import.meta.url))));

test('Vietnamese compounds are kept together', () => {
  const comp = { 'dữ liệu': 5, 'nông nghiệp': 5 };
  const t = T.terms('Dữ liệu nông nghiệp và dữ liệu thời tiết', stop, comp);
  assert.equal(t.get('dữ liệu'), 2.8);
  assert.equal(t.get('nông nghiệp'), 1.4);
  assert.ok(!t.has('và'));
});

test('fold removes Vietnamese marks for search', () => {
  assert.equal(T.fold('Đồng bằng Sông Cửu Long'), 'dong bang song cuu long');
});

test('markdown becomes safe blocks and back', () => {
  const md = '# Sách\n\n## Chương 1\n\nĐoạn **đậm** và *nghiêng* với `mã`.\n\n- ý một\n- ý hai\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n```\ncode\n```\n\n## Chương 2\n\n> trích';
  const b = T.mdBlocks(md);
  const ch = T.chapters(b);
  assert.equal(ch.length, 2); // a title with no text is dropped
  const c1 = ch.find((c) => c.t === 'Chương 1');
  assert.deepEqual(c1.b[0].r, [['Đoạn '], ['đậm', 1], [' và '], ['nghiêng', 2], [' với '], ['mã', 4], ['.']]);
  assert.equal(c1.b.filter((x) => x.k === 'li').length, 2);
  assert.deepEqual(c1.b.find((x) => x.k === 'table'), { k: 'table', rows: [['A', 'B'], ['1', '2']], head: 1 });
  const back = T.toMarkdown({ title: 'Sách', chapters: ch });
  assert.match(back, /\*\*đậm\*\*/);
  assert.match(back, /\| A \| B \|/);
});

test('plain text from a PDF gets headings', () => {
  const b = T.txtBlocks('CHƯƠNG 1. ĐẤT\n\nĐất là nền tảng.\n\n1.1 Cấu trúc đất\n\nĐất có nhiều tầng.');
  assert.equal(b[0].k, 'h2');
  assert.equal(b[2].k, 'h3');
});

test('a new book links to existing chapters on the same subject', () => {
  const g = {
    n: 3,
    idf: { 'dữ liệu': 2, 'kho dữ': 0, 'thủy canh': 3, 'dinh dưỡng': 2.5, 'cây trồng': 2 },
    vec: { 'a#0': [['thủy canh', 0.8], ['dinh dưỡng', 0.6]], 'b#0': [['dữ liệu', 1]] },
    related: {}, concepts: [],
  };
  const graph = G.createGraph(g, stop);
  G.addBook(graph, 'new', [{ t: 'Thủy canh cho dưa lưới', b: [{ k: 'p', r: [['Dung dịch dinh dưỡng thủy canh cho cây trồng']] }] }]);
  const r = G.related(graph, 'new#0');
  assert.equal(r[0][0], 'a#0');
  assert.ok(G.related(graph, 'a#0').some((e) => e[0] === 'new#0'));
  assert.ok(G.conceptChapters(graph, 'thủy canh').some((e) => e[0] === 'new#0'));
  G.removeBook(graph, 'new');
  assert.ok(!G.related(graph, 'a#0').some((e) => e[0] === 'new#0'));
});

test('merge keeps the newest card and highlight', () => {
  const m = mergeCards({ x: { last: 1 }, y: { last: 5 } }, { x: { last: 3 }, y: { last: 2 }, z: { last: 1 } });
  assert.deepEqual(m.out, { x: { last: 3 }, y: { last: 5 }, z: { last: 1 } });
  const n = mergeNotes({ ch: { 0: { n: 'cũ', t: 1, h: { a: { q: 'A', t: 1 } } } } }, { ch: { 0: { n: 'mới', t: 2, h: { b: { q: 'B', t: 1 } } } } });
  assert.equal(n.out.ch[0].n, 'mới');
  assert.deepEqual(Object.keys(n.out.ch[0].h).sort(), ['a', 'b']);
  assert.deepEqual(sumLogs({ d1: { '2026-12-26': { reviews: 2 } }, d2: { '2026-12-26': { reviews: 3 } } }), { '2026-12-26': { reviews: 5 } });
});
