#!/usr/bin/env python3
"""Build data/library/ from Tủ sách Quick Learning book files.

Usage:  python3 -I scripts/build_library.py SRC_DIR OUT_DIR

SRC_DIR holds one <slug>.json per book ({slug, chapters:[{t,g,html,...}]})
plus _meta.json (list of {slug,title,cat,abbr,desc,...}).
OUT_DIR gets:
  catalog.json        list of books (no Drive ids)
  books/<slug>.json   {slug,title,chapters:[{t,g,b:[blocks]}]}
  graph.json          idf table, top terms per chapter, related chapters,
                      shared concepts and book-to-book links

The tokenizer below must stay in step with js/core/text.js (terms()).
data/library/ is personal content: it is git-ignored and only published
inside the artifact.
"""
import json, math, os, re, sys, unicodedata
from html.parser import HTMLParser
from collections import Counter, defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
STOP = set(json.load(open(os.path.join(HERE, "..", "data", "stopwords.json"), encoding="utf8")))

WORD = re.compile(r"[^\W\d_]+", re.UNICODE)
TOP_TERMS = 24
GENERIC = set(json.load(open(os.path.join(HERE, "..", "data", "generic-terms.json"), encoding="utf8")))


def norm(s):
    return unicodedata.normalize("NFC", s).lower()


def tokens(text):
    return WORD.findall(norm(text))


def content(t):
    return t not in STOP and (len(t) >= 3 if t.isascii() else len(t) >= 2)


def learn_compounds(texts, min_count=4, ratio=0.28):
    """Two-word units (dữ liệu, nông nghiệp, knowledge graph) found by how
    strongly the two words stick together across the whole library."""
    uni, bi = Counter(), Counter()
    for text in texts:
        toks = tokens(text)
        uni.update(toks)
        for a, b in zip(toks, toks[1:]):
            if content(a) and content(b):
                bi[a + " " + b] += 1
    out = {}
    for ab, c in bi.items():
        if c < min_count:
            continue
        a, b = ab.split(" ")
        r = c / min(uni[a], uni[b])
        if r >= ratio:
            out[ab] = c * r
    return out


def terms(text, comp):
    """Greedy left-to-right segmentation with the compound list, as in
    js/core/text.js. Compounds count 1.4, single content words 0.6."""
    toks = tokens(text)
    out = Counter()
    i = 0
    while i < len(toks):
        a = toks[i]
        if i + 1 < len(toks):
            ab = a + " " + toks[i + 1]
            if ab in comp:
                # prefer the stronger of two overlapping compounds
                if i + 2 < len(toks):
                    bc = toks[i + 1] + " " + toks[i + 2]
                    if bc in comp and comp[bc] > comp[ab] * 1.5 and not content(a):
                        i += 1
                        continue
                out[ab] += 1.4
                i += 2
                continue
        if content(a):
            out[a] += 0.6
        i += 1
    return out


# ---------- HTML -> blocks ----------
class Blocks(HTMLParser):
    SKIP = {"button", "input", "select", "textarea", "script", "style", "svg", "img"}
    FLAG = {"strong": 1, "b": 1, "em": 2, "i": 2, "code": 4}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out = []
        self.cur = None  # current text block {k, r}
        self.flags = []
        self.skip = 0
        self.table = None
        self.row = None
        self.cell = None
        self.pre = None
        self.list = []

    def start_block(self, k):
        self.end_block()
        self.cur = {"k": k, "r": []}

    def end_block(self):
        if self.cur:
            runs = merge_runs(self.cur["r"])
            if runs:
                self.cur["r"] = runs
                self.out.append(self.cur)
        self.cur = None

    def handle_starttag(self, tag, attrs):
        if tag in self.SKIP:
            self.skip += 1
            return
        if self.skip:
            return
        if tag in ("h1", "h2", "h3", "h4", "h5"):
            self.start_block({"h1": "h2", "h5": "h4"}.get(tag, tag))
        elif tag == "p":
            if self.cell is None:
                self.start_block("quote" if self.list and self.list[-1] == "bq" else "p")
        elif tag in ("ul", "ol"):
            self.end_block()
            self.list.append(tag)
        elif tag == "blockquote":
            self.end_block()
            self.list.append("bq")
        elif tag == "li":
            self.start_block("oli" if self.list and self.list[-1] == "ol" else "li")
        elif tag == "pre":
            self.end_block()
            self.pre = []
        elif tag == "table":
            self.end_block()
            self.table = {"k": "table", "rows": []}
        elif tag == "tr" and self.table is not None:
            self.row = []
        elif tag in ("td", "th") and self.row is not None:
            self.cell = []
            if tag == "th" and not self.table["rows"]:
                self.table["head"] = 1
        elif tag == "br":
            self.text("\n")
        elif tag in self.FLAG:
            self.flags.append(self.FLAG[tag])

    def handle_endtag(self, tag):
        if tag in self.SKIP:
            self.skip = max(0, self.skip - 1)
            return
        if self.skip:
            return
        if tag in ("h1", "h2", "h3", "h4", "h5", "p", "li"):
            if self.cell is None:
                self.end_block()
        elif tag in ("ul", "ol", "blockquote"):
            self.end_block()
            if self.list:
                self.list.pop()
        elif tag == "pre" and self.pre is not None:
            x = "".join(self.pre).strip("\n")
            if x.strip():
                self.out.append({"k": "pre", "x": x})
            self.pre = None
        elif tag in ("td", "th") and self.cell is not None:
            self.row.append(re.sub(r"\s+", " ", "".join(self.cell)).strip())
            self.cell = None
        elif tag == "tr" and self.row is not None:
            if any(self.row):
                self.table["rows"].append(self.row)
            self.row = None
        elif tag == "table" and self.table is not None:
            if self.table["rows"]:
                self.out.append(self.table)
            self.table = None
        elif tag in self.FLAG and self.flags:
            self.flags.pop()
        elif tag == "div":
            self.end_block()

    def text(self, data):
        if self.skip:
            return
        if self.pre is not None:
            self.pre.append(data)
            return
        if self.cell is not None:
            self.cell.append(data)
            return
        if self.cur is None:
            if not data.strip():
                return
            self.start_block("p")
        f = 0
        for x in self.flags:
            f |= x
        self.cur["r"].append([data, f])

    def handle_data(self, data):
        self.text(data)


def merge_runs(runs):
    out = []
    for t, f in runs:
        t = re.sub(r"[ \t\r\f\v]+", " ", t)
        if not t:
            continue
        if out and out[-1][1] == f:
            out[-1][0] += t
        else:
            out.append([t, f])
    if out:
        out[0][0] = out[0][0].lstrip()
        out[-1][0] = out[-1][0].rstrip()
    out = [r for r in out if r[0]]
    return [r if r[1] else [r[0]] for r in out]


def html_blocks(html):
    p = Blocks()
    p.feed(html)
    p.close()
    p.end_block()
    return p.out


def block_text(b):
    if b["k"] == "table":
        return "\n".join(" ".join(r) for r in b["rows"])
    if b["k"] == "pre":
        return b["x"]
    return "".join(r[0] for r in b["r"])


def main(src, out):
    meta = json.load(open(os.path.join(src, "_meta.json"), encoding="utf8"))
    os.makedirs(os.path.join(out, "books"), exist_ok=True)
    catalog, chapters = [], []  # chapters: (key, slug, text)
    for m in meta:
        p = os.path.join(src, m["slug"] + ".json")
        if not os.path.exists(p):
            print("missing", m["slug"])
            continue
        d = json.load(open(p, encoding="utf8"))
        chs = []
        for i, c in enumerate(d["chapters"]):
            blocks = html_blocks(c.get("html", ""))
            chs.append({"t": c.get("t", ""), "g": c.get("g", ""), "b": blocks})
            chapters.append((f"{m['slug']}#{i}", m["slug"], c.get("t", "") + "\n" + "\n".join(block_text(b) for b in blocks)))
        book = {"slug": m["slug"], "title": m["title"], "chapters": chs}
        with open(os.path.join(out, "books", m["slug"] + ".json"), "w", encoding="utf8") as f:
            json.dump(book, f, ensure_ascii=False, separators=(",", ":"))
        catalog.append({
            "id": m["slug"], "title": m["title"], "cat": m.get("cat", ""), "abbr": m.get("abbr", ""),
            "desc": m.get("desc", ""), "chapters": len(chs), "words": m.get("words", 0),
            "toc": [c["t"] for c in chs], "src": "bundled",
        })
    # ---------- graph ----------
    comp = learn_compounds(t for _, _, t in chapters)
    tf = {k: terms(t, comp) for k, _, t in chapters}
    df = Counter()
    for c in tf.values():
        df.update(c.keys())
    n = len(tf)
    idf = {t: math.log((n + 1) / (v + 0.5)) for t, v in df.items() if v >= 2 and v <= n * 0.35}
    vec = {}
    for k, c in tf.items():
        w = {t: (1 + math.log(1 + v)) * idf[t] * (1.6 if " " in t else 1) for t, v in c.items() if t in idf}
        top = sorted(w.items(), key=lambda x: -x[1])[:TOP_TERMS]
        norm2 = math.sqrt(sum(x * x for _, x in top)) or 1
        vec[k] = [[t, round(x / norm2, 4)] for t, x in top]
    book_of = {k: s for k, s, _ in chapters}
    inv = defaultdict(list)
    for k, v in vec.items():
        for t, x in v:
            inv[t].append((k, x))
    related, pair = {}, defaultdict(float)
    for k, v in vec.items():
        score = defaultdict(float)
        for t, x in v:
            for k2, x2 in inv[t]:
                if book_of[k2] != book_of[k]:
                    score[k2] += x * x2
        top = sorted(((k2, s) for k2, s in score.items() if s >= 0.08), key=lambda x: -x[1])[:6]
        related[k] = [[k2, round(s, 3)] for k2, s in top]
        for k2, s in top[:3]:
            a, b = sorted((book_of[k], book_of[k2]))
            pair[(a, b)] += s
    links = sorted(([a, b, round(s, 2)] for (a, b), s in pair.items() if s >= 0.3), key=lambda x: -x[2])
    # shared concepts: specific multi-word terms that rank high in chapters of >= 2 books
    cbooks, cw = defaultdict(set), Counter()
    for k, v in vec.items():
        for t, x in v[:12]:
            if " " in t and df[t] <= n * 0.06 and t not in GENERIC:
                cbooks[t].add(book_of[k])
                cw[t] += x
    concepts = sorted(([t, sorted(b)] for t, b in cbooks.items() if len(b) >= 2), key=lambda x: (-len(x[1]), -cw[x[0]]))[:220]
    keep = {t for v in vec.values() for t, _ in v}
    top_idf = sorted(idf.items(), key=lambda x: -df[x[0]])[:8000]
    idf_out = {t: round(x, 3) for t, x in top_idf}
    for t in keep:
        idf_out[t] = round(idf[t], 3)
    for t in comp:
        if t in idf:
            idf_out[t] = round(idf[t], 3)
    graph = {"n": n, "idf": idf_out, "vec": vec, "related": related, "links": links, "concepts": concepts}
    with open(os.path.join(out, "graph.json"), "w", encoding="utf8") as f:
        json.dump(graph, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(out, "catalog.json"), "w", encoding="utf8") as f:
        json.dump(catalog, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(catalog)} books, {n} chapters, {len(idf_out)} idf terms, {len(links)} book links, {len(concepts)} concepts")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
