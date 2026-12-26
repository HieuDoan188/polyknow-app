// Claude inside the page (sample capability). Every call is memoryless,
// so each prompt carries its own instructions, data and output format.

let sP = null;
export function sampler() {
  if (!sP) sP = (window.claude && window.claude.use ? window.claude.use('sample') : Promise.resolve(null)).catch(() => null);
  return sP;
}

export async function limits() {
  const s = await sampler();
  try { return (s && s.limits && (await s.limits())) || {}; } catch (e) { return {}; }
}

export function message(e) {
  const c = e && e.code;
  if (c === 'not_granted') return 'Chế độ xem này chưa dùng được Claude. Mở app trong claude.ai.';
  if (c === 'rate_limited') return 'Claude đang bận vì đã dùng nhiều. Thử lại sau ít phút.';
  if (c === 'aborted' || (e && e.name === 'AbortError')) return 'Đã dừng.';
  return 'Claude chưa trả lời được (' + (c || (e && e.message) || 'lỗi') + ').';
}

function parseJson(text) {
  const t = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const a = t.indexOf('{'), b = t.indexOf('[');
  const start = a < 0 ? b : b < 0 ? a : Math.min(a, b);
  const end = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
  return JSON.parse(t.slice(start, end + 1));
}

async function json(prompt, opts = {}) {
  const s = await sampler();
  if (!s) throw { code: 'not_granted' };
  if (typeof s.json === 'function') {
    try { return await s.json(prompt, opts); } catch (e) { if (e && e.code) throw e; }
  }
  const r = await s(prompt, opts);
  return parseJson(r.text);
}

async function text(prompt, opts = {}) {
  const s = await sampler();
  if (!s) throw { code: 'not_granted' };
  const r = await s(prompt, opts);
  return { text: r.text || '', sources: r.sources || [] };
}

const KINDS = {
  book: 'sách chuyên đề',
  handbook: 'cẩm nang thực hành (handbook)',
  map: 'bản đồ tri thức (giải thích nhân quả giữa các khái niệm)',
  course: 'giáo trình có bài tập',
  timeline: 'dòng thời gian (các mốc, nguyên nhân và hệ quả)',
};
export const BOOK_KINDS = KINDS;

const STYLE = `Viết bằng tiếng Việt chuẩn, rõ, giọng người thầy giỏi giảng cho người tự học.
Đi từ vấn đề thực tế đến khái niệm, rồi đến ví dụ cụ thể và cách áp dụng. Giải thích vì sao, không chỉ cái gì.
Không bịa số liệu, tên người, tên tổ chức hay trích dẫn. Khi không chắc một con số, nói khoảng và ghi "ước tính".`;

export function outline(o, signal) {
  const prompt = `Bạn soạn đề cương cho một ${KINDS[o.kind] || KINDS.book} trong thư viện cá nhân.
Chủ đề: ${o.topic}
Người đọc: ${o.reader || 'người tự học, trình độ đại học'}
Số chương: ${o.chapters}
${o.notes ? 'Yêu cầu thêm: ' + o.notes : ''}
${o.known && o.known.length ? 'Thư viện đã có các sách: ' + o.known.join('; ') + '. Tránh lặp lại, và chỉ ra chỗ nối với các sách đó khi hợp lý.' : ''}
${STYLE}
Trả về JSON đúng dạng:
{"title": "tên sách", "summary": "2 câu nói sách giúp người đọc làm được gì", "chapters": [{"title": "tên chương", "summary": "1-2 câu nội dung chính", "concepts": ["3-6 khái niệm then chốt"]}]}`;
  return json(prompt, { signal });
}

export function chapter(o, i, onText, signal) {
  const ch = o.plan.chapters[i];
  const toc = o.plan.chapters.map((c, j) => (j + 1) + '. ' + c.title).join('\n');
  const prompt = `Bạn đang viết chương ${i + 1}/${o.plan.chapters.length} của ${KINDS[o.kind] || KINDS.book} "${o.plan.title}".
Mục lục cả sách:
${toc}

Chương này: ${ch.title}
Nội dung chính: ${ch.summary}
Khái niệm cần giải thích: ${(ch.concepts || []).join(', ')}
Người đọc: ${o.reader || 'người tự học, trình độ đại học'}
${o.notes ? 'Yêu cầu thêm: ' + o.notes : ''}
${STYLE}
Viết chương bằng Markdown, khoảng 900-1400 từ:
- Không viết lại tên chương ở đầu (app tự thêm).
- Dùng tiêu đề ### cho các mục, đoạn văn ngắn, gạch đầu dòng khi liệt kê, một bảng nếu so sánh giúp hiểu nhanh.
- Kết thúc bằng mục "### Tự kiểm tra" với 3 câu hỏi ngắn và mục "### Ý chính" với 3-5 gạch đầu dòng.`;
  return text(prompt, { signal, onText: onText ? ({ text: t }) => onText(t) : undefined, webSearch: !!o.web });
}

export function linkWhy(a, b, signal) {
  const prompt = `Hai chương sau nằm ở hai cuốn sách khác nhau trong thư viện của một người.
A. "${a.title}" (sách "${a.book}"): ${a.text.slice(0, 2500)}
B. "${b.title}" (sách "${b.book}"): ${b.text.slice(0, 2500)}
Bằng tiếng Việt, trong tối đa 120 từ: nói hai chương nối với nhau ở ý nào, một ví dụ cụ thể cho thấy hiểu A giúp hiểu hoặc áp dụng B, và một câu hỏi nên tự trả lời để nối hai ý. Viết đoạn văn ngắn, không tiêu đề.`;
  return text(prompt, { signal });
}

export function cards(title, body, n = 5, signal) {
  const prompt = `Soạn ${n} thẻ ôn tập (active recall) từ chương "${title}" dưới đây.
Mỗi thẻ hỏi một ý quan trọng, câu hỏi ngắn, tự trả lời được mà không cần nhìn sách; đáp án 1-3 câu, đúng theo nội dung chương. Tránh câu hỏi có/không.
Nội dung:
${body.slice(0, 9000)}
Trả về JSON: [{"q": "câu hỏi", "a": "đáp án"}]`;
  return json(prompt, { signal });
}

export function explain(lang, item, signal) {
  const prompt = `Giải thích câu ${lang} sau cho người Việt đang học, bằng tiếng Việt, ngắn gọn (tối đa 150 từ):
Câu: ${item.text}
${item.rom ? 'Phiên âm: ' + item.rom : ''}
Nghĩa: ${item.meaning}
Gồm: tách từng từ hoặc cụm và nghĩa của nó; điểm ngữ pháp chính và cách dùng; một câu ví dụ mới cùng mẫu (kèm phiên âm và nghĩa). Dùng Markdown với gạch đầu dòng, không tiêu đề lớn.`;
  return text(prompt, { signal });
}

export function sentences(o, have, signal) {
  const prompt = `Tạo ${o.n} câu ${o.language} thông dụng ${o.topic ? 'về chủ đề "' + o.topic + '"' : 'trong đời sống hằng ngày'}, trình độ ${o.level || 'sơ cấp đến trung cấp'}, cho người Việt học.
Câu ngắn (3-12 từ), tự nhiên như người bản ngữ nói, đi từ dễ đến khó, không trùng ý.
${have && have.length ? 'Đã có các câu sau, đừng lặp lại: ' + have.slice(-60).join(' | ') : ''}
Mỗi câu kèm phiên âm Latinh (để trống nếu ngôn ngữ đã dùng chữ Latinh) và nghĩa tiếng Việt tự nhiên.
Trả về JSON: {"chapter": "tên nhóm câu bằng tiếng Việt", "items": [{"text": "...", "rom": "...", "meaning": "..."}]}`;
  return json(prompt, { signal });
}
