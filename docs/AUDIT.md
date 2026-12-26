# Tự audit sau từng bước

Mỗi bước chỉ chuyển sang bước sau khi các tiêu chí dưới đây đạt. Ghi cả chỗ chưa đạt và cách đã sửa.

## Bước 1 · Phân tích hai app cũ — ĐẠT

- Đọc toàn bộ mã LangTrack (app.js 1234 dòng, srs.js, tracker.js, basics-core.js) và dữ liệu 5 sách × 1000 câu + 5 khóa nhập môn.
- Đọc Tủ sách Quick Learning: 19 sách JSON theo chương, khai báo capability (db, user, mcp Google Drive với 6 tool), luồng đồng bộ ghi chú lên Drive, đọc tài liệu trực tiếp từ thư mục Drive.
- Không tìm thấy repo GitHub riêng cho hai app (đã xem danh sách repo của tài khoản), nên nguồn là hai artifact.
- Phát hiện dữ liệu nhạy cảm: ID thư mục/file Drive viết cứng, sách có nội dung gia đình và kinh doanh → không đưa lên repo công khai.

## Bước 2 · Thiết kế trải nghiệm và kiến trúc — ĐẠT

Kiểm theo 3 mục tiêu của Leo:

| Mục tiêu | Thiết kế đáp ứng |
|---|---|
| Học, ôn nhiều ngôn ngữ dễ và tối ưu | Một hàng đợi chung, ngân sách phút/ngày, ngôn ngữ trọng tâm/duy trì/tạm dừng, FSRS-5, 3 loại thẻ mở dần (nhận diện → nghe → nói lại) |
| Tạo và liên kết kiến thức từ Tủ sách, tạo thêm sách | Đồ thị TF-IDF giữa các chương, khái niệm chung, "Vì sao liên quan?" do Claude giải thích, trình soạn sách có đề cương sửa được |
| Kết nối Drive để đọc và ghi chú | Chọn thư mục trong app (không viết cứng ID), đọc tài liệu, ghi chú thành Google Doc, sao lưu tiến độ |

Rủi ro đã chốt hướng xử lý: nội dung riêng ngoài repo; không chuyển trình xem PDF và bài tập tương tác (ghi rõ trong DESIGN.md).

## Bước 3 · Lõi học ngôn ngữ — ĐẠT (sau 3 lần sửa)

Kiểm bằng 21 test đơn vị (`npm test`) và kịch bản chạy thử trong jsdom (`tests/smoke/offline.mjs`):

- FSRS: bước học 1 và 10 phút, khoảng cách tăng dần, Khó < Nhớ < Dễ, quên thì vào học lại với độ ổn định thấp hơn, độ khó trong 1..10, R = 90% đúng tại khoảng cách. **Đạt.**
- Hàng đợi: câu mới chỉ từ ngôn ngữ trọng tâm và chia đều; quá tải thì ngừng câu mới và báo; thẻ nghe/nói chỉ mở khi thẻ trước vững; thẻ ôn xen kẽ ngôn ngữ; thẻ quên quay lại sau 3 thẻ. **Đạt.**
- Chạy thử giao diện: Hôm nay → phiên học → chấm 8 thẻ → hoàn tác → ngôn ngữ → chương → nhập môn → luyện chữ → bài học. **Đạt, không lỗi console.**

Lỗi tìm thấy và đã sửa:
1. Nút "Xem câu" của chương không mở được (so sánh id số với chuỗi).
2. Khi người dùng thêm gói câu mới, ngôn ngữ trọng tâm mặc định (Hàn) bị mất vì nó chỉ là "ngầm định". Sửa: lần đầu mở app ghi rõ Hàn là trọng tâm.
3. Nút gửi form dùng `event.submitter`, có trình duyệt không có thuộc tính này. Sửa: lấy nút trực tiếp.

Chưa đạt, ghi lại để biết: nhập tiến độ cũ từ LangTrack cần bản Export của LangTrack; nếu khung artifact chặn tải file thì không lấy được tiến độ cũ (localStorage của app cũ nằm ở nguồn khác, PolyKnow không đọc được).

## Bước 4 · Mạng kiến thức và tạo sách — ĐẠT

- 19 sách, 786 chương; 621 chương (79%) có ít nhất một chương liên quan ở sách khác; 83 mối nối giữa sách; 220 khái niệm chung.
- Tách từ ghép tiếng Việt học từ chính thư viện (vd "dữ liệu", "thủy canh", "điểm nghẽn"), thay cho cặp âm tiết ngẫu nhiên ở bản đầu (bản đầu cho ra "vụ khác", "đọc tài": đã loại).
- Cách tính trên trình duyệt khớp script Python: cosine trung bình 0,99 trên 18 chương mẫu (`tests/smoke/parity.mjs`), nên sách mới từ Drive hay Claude nối được ngay.
- Chạy thử với Claude giả lập: lập đề cương → sửa → viết từng chương (có thể dừng và viết tiếp) → lưu tài khoản → nối vào đồ thị → lưu lên Drive. **Đạt.**
- Thẻ kiến thức từ đoạn đánh dấu và từ "Claude soạn 5 thẻ ôn" vào chung hàng đợi Hôm nay. **Đạt.**

Giới hạn: chất lượng nội dung Claude viết chỉ kiểm được khi chạy thật trong claude.ai; danh sách khái niệm chung vẫn lẫn vài từ chung chung (vd "nâng cấp").

## Bước 5 · Google Drive — ĐẠT (với connector giả lập)

- Tìm thư mục theo tên, quét 2 tầng con, bỏ qua file ghi chú do app tạo, đọc PDF/Google Doc/Word thành chương. **Đạt.**
- Ghi chú + đoạn đánh dấu → Google Doc "Ghi chú · <sách>" đặt cạnh tài liệu gốc (sách Drive) hoặc trong thư mục PolyKnow; bản cũ được chuyển vào thùng rác sau khi bản mới tạo xong. **Đạt.**
- Sao lưu toàn bộ tiến độ thành file JSON trên Drive. **Đạt.**
- Đồng bộ tài khoản: thẻ chia 4 tài liệu mỗi bộ (dưới giới hạn 256 KiB), nhật ký tách theo thiết bị, dữ liệu từ máy khác gộp đúng. **Đạt** (`tests/smoke/capabilities.mjs`).

Giới hạn: hình dạng kết quả của connector Drive lấy theo Tủ sách cũ (đã chạy thật); tạo thư mục PolyKnow lần đầu chưa thử với Drive thật. PDF dài chỉ đọc được khoảng 80 trang đầu qua connector.

## Bước 6 · Đóng gói và đăng app — ĐẠT, có giới hạn

- Artifact mới "PolyKnow" chứa code của repo; dữ liệu câu và sách được **sao chép thẳng trên máy chủ** từ hai artifact LangTrack và Tủ sách (không đi qua tay, không sửa hai app cũ).
- Vì sách ở dạng gốc (HTML theo chương), app chuyển sang khối chữ an toàn bằng DOMParser khi mở chương, và tự dựng mạng kiến thức trong Web Worker ở lần mở đầu (khoảng 1 giây trên máy tính khi chạy thử bằng Node, rồi lưu cache trên máy). Kết quả khớp bản dựng sẵn: cùng 83 mối nối, 82% chương liên quan top 3 trùng (`tests/smoke/buildparity`).
- Chạy lại toàn bộ kịch bản thử trên đúng bố cục của artifact: đạt, không lỗi.
- Chưa xem được giao diện thật trên trình duyệt (trình duyệt của phiên làm việc không mở được claude.ai), nên bố cục trên điện thoại cần Leo xem lần đầu.
