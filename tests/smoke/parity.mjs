import { readFileSync } from 'node:fs';
const R = process.argv[2];
const { terms, vector, cosine, blockText } = await import(R + '/js/core/text.js');
const g = JSON.parse(readFileSync(R + '/data/library/graph.json'));
const stop = new Set(JSON.parse(readFileSync(R + '/data/stopwords.json')));
let maxIdf = Math.max(...Object.values(g.idf));
const sims = [];
for (const slug of ['toan-hoc', 'atlas-ai', 'tre-3-7']) {
  const b = JSON.parse(readFileSync(R + '/data/library/books/' + slug + '.json'));
  b.chapters.slice(0, 6).forEach((c, i) => {
    const v = vector(terms(c.t + '\n' + c.b.map(blockText).join('\n'), stop, g.idf), g.idf, maxIdf);
    sims.push(cosine(v, g.vec[slug + '#' + i]));
  });
}
console.log('JS vs Python chapter vectors cosine: min', Math.min(...sims).toFixed(3), 'avg', (sims.reduce((a, b) => a + b) / sims.length).toFixed(3));
