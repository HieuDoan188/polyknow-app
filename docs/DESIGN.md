# PolyKnow — thiết kế trải nghiệm và kiến trúc

PolyKnow gộp hai app cũ thành một chỗ học mỗi ngày:

- **LangTrack**: 5 sách 1000 câu (Hàn, Nhật, Trung, Nga, Tây Ban Nha), khóa nhập môn chữ cái + phát âm + ngữ pháp, SRS kiểu SM-2, quiz, nhật ký học.
- **Tủ sách Quick Learning**: 19 sách tri thức (HTML theo chương), đọc, đánh dấu, ghi chú, đồng bộ ghi chú lên Google Drive, đọc tài liệu trực tiếp từ các thư mục Drive.

## 1. Phân tích hai app cũ (bước 1)

| | Làm tốt | Vấn đề |
|---|---|---|
| LangTrack | Dữ liệu câu tốt (câu + phiên âm + nghĩa Việt + chương chủ đề), khóa nhập môn có bài kiểm tra, code thuần dễ sửa | Mỗi lần chỉ học **một** sách, phải đổi ngôn ngữ bằng tay; 5 ngôn ngữ × 10 câu mới/ngày dễ thành 50 câu mới mỗi ngày và hàng trăm thẻ ôn sau vài tuần; SM-2 rút gọn không điều chỉnh theo trí nhớ thật; tiến độ chỉ nằm trong localStorage của một thiết bị |
| Tủ sách | Nội dung giàu, trình đọc mượt, ghi chú + đánh dấu + đồng bộ Drive đã chạy thật | Một file 190 KB khó sửa; ID thư mục Drive viết cứng trong code; sách đứng riêng lẻ, không có liên kết giữa các sách; đánh dấu xong không có đường nào để **nhớ lâu** (không vào ôn tập) |

Kết luận: giữ dữ liệu và những luồng đã chạy (câu, nhập môn, ghi chú Drive), thay lõi lập lịch, gộp mọi thứ cần nhớ vào **một hàng đợi ôn duy nhất**, và thêm lớp liên kết giữa các sách.

## 2. Nguyên tắc trải nghiệm

1. **Một nút mỗi ngày.** Màn Hôm nay cho biết đúng một việc: "Phiên hôm nay: N thẻ, khoảng M phút". Bấm là học, trộn sẵn mọi ngôn ngữ và thẻ kiến thức.
2. **Ngân sách thời gian, không phải ngân sách thẻ.** Người dùng chọn số phút/ngày (mặc định 20). App tính số thẻ mới cho phép từ tải ôn dự kiến, để tải ôn không phình mãi.
3. **Ngôn ngữ trọng tâm.** Chỉ 1–2 ngôn ngữ "trọng tâm" nhận câu mới; ngôn ngữ còn lại ở chế độ "duy trì" (chỉ ôn). Học 5 ngôn ngữ cùng lúc với cùng tốc độ là cách nhanh nhất để bỏ cuộc.
4. **Hiểu trước, nhớ sau, nói sau cùng.** Mỗi câu có 3 thẻ mở dần: Nhận diện (thấy câu → hiểu nghĩa) → Nghe (chỉ nghe → hiểu) → Nhớ lại (thấy nghĩa Việt → nói/gõ câu). Thẻ sau chỉ mở khi thẻ trước đã vững (độ ổn định ≥ 4 ngày).
5. **Đọc xong phải nhớ được.** Đoạn đánh dấu trong sách có nút "Tạo thẻ ôn"; Claude có thể soạn 5 câu hỏi cho một chương. Các thẻ này vào chung hàng đợi.
6. **Sách nào cũng nối với sách khác.** Mỗi chương hiện "Liên quan" (chương gần nghĩa ở sách khác) và các "khái niệm chung"; bấm khái niệm thấy mọi chương nhắc tới nó.
7. **Không mất dữ liệu.** Lưu tiến độ trên tài khoản claude.ai (đồng bộ mọi thiết bị), có bản sao trên máy; ghi chú và sao lưu ghi lên Google Drive.
8. **Điện thoại trước.** Thanh điều hướng dưới, nút ≥ 44 px, phím tắt trên máy tính (Space lật, 1–4 chấm điểm).

## 3. Kiến trúc

```
index.html            vỏ app, điều hướng
css/app.css
js/core/              hàm thuần, có test Node
  fsrs.js             lập lịch FSRS-5 (thay SM-2)
  queue.js            hàng đợi hằng ngày hợp nhất + ngân sách
  tracker.js          nhật ký, chuỗi ngày (giữ từ LangTrack)
  text.js             tách từ tiếng Việt/Anh, Markdown → khối, văn bản → chương
  graph.js            độ tương đồng chương, khái niệm chung
  merge.js            gộp dữ liệu giữa thiết bị
  basics.js           luyện chữ cái (giữ từ LangTrack)
js/store.js           trạng thái, cache máy, đồng bộ db
js/drive.js           Google Drive qua connector (mcp)
js/ai.js              Claude trong trang (sample)
js/app.js + js/views/ giao diện
data/lang/            5 sách câu + 5 khóa nhập môn (từ LangTrack)
data/library/         sách tri thức + đồ thị (tạo bằng script, KHÔNG đưa lên git)
scripts/              build-library.py, test
tests/
```

### Khả năng trang (capabilities)

| Khả năng | Dùng cho |
|---|---|
| `db` + `user` | Tiến độ ôn, nhật ký, ghi chú, sách tự tạo, cấu hình Drive; lưu ở `data/users/<id>/…` riêng tư |
| `mcp` Google Drive: `search_files`, `read_file_content`, `create_file`, `trash_file` | Chọn thư mục, đọc tài liệu, ghi file ghi chú/sách/sao lưu |
| `sample` | Tạo sách chủ đề, soạn thẻ kiến thức, giải thích liên kết, giải thích ngữ pháp câu, tạo gói câu mới |

### Dữ liệu

- **Thẻ**: `{s: stability, d: difficulty, due, last, reps, lapses, st: 'new'|'learn'|'review'}`, khóa `deckId|itemId|kiểu`.
- **Bộ thẻ**: `lang:<bookId>` cho câu; `kn` cho kiến thức. Mỗi bộ là một tài liệu db; khi gộp giữa thiết bị, thẻ nào có `last` mới hơn thì thắng.
- **Sách tri thức** chuẩn hóa thành "khối" (`h2/h3/p/li/pre/table/quote`) với chữ thuần, vẽ bằng `textContent` — an toàn và cho phép đánh dấu trực tiếp.
- **Đồ thị**: mỗi chương có tối đa 24 thuật ngữ trọng số TF-IDF (từ ghép 2 âm tiết tiếng Việt + từ tiếng Anh). Liên quan = cosine giữa các chương khác sách. Bảng IDF đi kèm để sách mới (Drive, Claude tạo) cũng nối được ngay trên trình duyệt.

### Lập lịch FSRS-5

Dùng 19 tham số mặc định của FSRS-5, độ nhớ mục tiêu mặc định 90%. So với SM-2 của LangTrack: khoảng cách ôn dựa trên mô hình trí nhớ (độ ổn định, độ khó, xác suất nhớ), thẻ quên được hạ có kiểm soát thay vì về 0. Thẻ cũ nhập từ LangTrack được chuyển đổi: `S ≈ interval`, `D` suy từ `ease`.

### Ngân sách hằng ngày

```
phút_ôn_dự_kiến = số_thẻ_đến_hạn × 8 giây
câu_mới_cho_phép = min(trần_mới, (phút_mục_tiêu − phút_ôn) / 25 giây)
```
Câu mới chia cho các ngôn ngữ trọng tâm. Thẻ đến hạn được trộn xen kẽ theo ngôn ngữ để não đổi ngữ cảnh (interleaving), thẻ quên quay lại sau 3–5 thẻ.

## 4. Rủi ro và quyết định đã chốt

- **Nội dung sách tri thức không lên repo công khai** (có dữ liệu gia đình, kinh doanh). Repo chỉ chứa code và script; artifact mới chứa dữ liệu.
- **Không viết ID Drive vào code.** Người dùng chọn thư mục trong app, ID lưu ở db riêng.
- **Trình xem PDF và bài tập tương tác của Tủ sách cũ không chuyển sang.** PolyKnow đọc bản chữ; PDF gốc vẫn mở được trên Drive và trong Tủ sách cũ (giữ nguyên).
- Ngoài claude.ai (không có db/connector), app vẫn chạy với dữ liệu lưu trên máy và báo rõ.
