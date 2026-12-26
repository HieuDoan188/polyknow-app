# PolyKnow

Học nhiều ngoại ngữ và một tủ sách tri thức có liên kết, trong cùng một app.

- **Một phiên ôn mỗi ngày** cho mọi ngôn ngữ và thẻ kiến thức, lập lịch bằng FSRS-5, giới hạn theo số phút bạn chọn.
- **Ngôn ngữ trọng tâm / duy trì / tạm dừng**: chỉ ngôn ngữ trọng tâm nhận câu mới, các ngôn ngữ khác chỉ ôn để không quên.
- **3 loại thẻ mở dần** cho mỗi câu: nhận diện → nghe hiểu → nói lại (có thể gõ và so từng chữ).
- **Nhập môn** chữ cái, phát âm, ngữ pháp cho tiếng Hàn, Nhật, Trung, Nga, Tây Ban Nha (từ LangTrack).
- **Tủ sách** đọc theo chương, đánh dấu 4 màu, ghi chú, biến đoạn quan trọng thành thẻ ôn.
- **Mạng kiến thức**: chương liên quan ở sách khác, khái niệm chung, bản đồ sách; Claude giải thích vì sao hai chương liên quan.
- **Claude soạn sách chủ đề** (đề cương sửa được, viết từng chương) và **gói câu** cho ngôn ngữ mới hoặc chủ đề riêng.
- **Google Drive**: chọn thư mục để đọc tài liệu, ghi chú lưu thành Google Doc, sao lưu tiến độ.

## Chạy

App là trang tĩnh, không cần build. Mở trong claude.ai (artifact) để có đồng bộ tài khoản, Google Drive và Claude. Mở ở nơi khác vẫn học được, dữ liệu lưu trên máy.

```bash
python3 -m http.server 8000     # rồi mở http://localhost:8000
```

## Dữ liệu tủ sách (không có trong repo)

Nội dung sách tri thức là dữ liệu cá nhân nên không đưa lên repo công khai. Tạo lại từ các file JSON của Tủ sách Quick Learning:

```bash
mkdir library-src   # đặt <slug>.json của từng sách và _meta.json vào đây
npm run build:library
```

Thiếu thư mục `data/library/`, app vẫn chạy: tủ sách lấy từ Drive và sách Claude soạn. Trong artifact, app đọc thẳng file gốc của Tủ sách ở `data/ql/` và dữ liệu LangTrack ở `data/lt/`, rồi tự dựng mạng kiến thức trên máy ở lần mở đầu.

## Kiểm tra

```bash
npm test                                   # 21 test: FSRS, hàng đợi, tách từ, đồ thị, gộp dữ liệu
npm i --no-save jsdom@24
node tests/smoke/offline.mjs "$PWD"        # chạy thử giao diện (cần data/library)
node tests/smoke/capabilities.mjs "$PWD"   # giả lập db, Google Drive, Claude
```

## Tài liệu

- `docs/DESIGN.md`: phân tích hai app cũ, nguyên tắc trải nghiệm, kiến trúc, dữ liệu.
- `docs/AUDIT.md`: tự audit sau từng bước, lỗi đã sửa, giới hạn còn lại.

---

**English.** PolyKnow is a static web app for learning several languages with one daily FSRS review queue and a linked personal knowledge library. It runs inside claude.ai as an artifact (account sync through the `db` capability, Google Drive through the user's connector, Claude through `sample`). Library content is personal and is git-ignored; rebuild it with `npm run build:library`. Run `npm test` for unit tests.
