import { readFileSync, readdirSync } from 'node:fs';
const R = process.argv[2];
const { buildGraph, htmlToText } = await import(R + '/js/core/build-graph.js');
const stop = new Set(JSON.parse(readFileSync(R + '/data/stopwords.json')));
const generic = new Set(JSON.parse(readFileSync(R + '/data/generic-terms.json')));
const cat = JSON.parse(readFileSync(R + '/data/library/catalog.json'));
const chapters = [];
for (const b of cat) { const d = JSON.parse(readFileSync((process.argv[3] || 'library-src') + '/' + b.id + '.json')); d.chapters.forEach((c, j) => chapters.push({ key: b.id + '#' + j, book: b.id, text: (c.t || '') + '\n' + htmlToText(c.html) })); }
const t0 = Date.now();
const g = buildGraph(chapters, stop, generic);
const py = JSON.parse(readFileSync(R + '/data/library/graph.json'));
const rel = Object.values(g.related).filter((v) => v.length).length;
let same = 0, tot = 0;
for (const k in py.related) { const a = new Set((py.related[k] || []).slice(0, 3).map((x) => x[0])); const b = (g.related[k] || []).slice(0, 3).map((x) => x[0]); for (const x of b) { tot++; if (a.has(x)) same++; } }
console.log('JS build', Date.now() - t0, 'ms; chapters', g.n, 'related', rel, 'links', g.links.length, 'concepts', g.concepts.length, '| top-3 related agreement with Python', (same / tot * 100).toFixed(0) + '%');
