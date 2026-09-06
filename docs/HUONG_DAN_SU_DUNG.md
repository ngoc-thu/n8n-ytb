# Hướng Dẫn Vận Hành Hệ Thống n8n Tự Động Đăng YouTube Shorts

Chào anh! Hệ thống tự động hóa YouTube Shorts đã được thiết lập hoàn chỉnh trong thư mục dự án `D:\Code\ngoc-tien\n8n-ytb`.

---

## 1. Khởi Động n8n

Mở PowerShell tại thư mục dự án và chạy lệnh:

```powershell
docker compose up -d
```

Sau khi chạy lệnh, mở trình duyệt web và truy cập:
👉 **[http://localhost:5678](http://localhost:5678)**

*(Lần đầu tiên mở, n8n sẽ yêu cầu bạn đặt Email và Mật khẩu quản trị viên để bảo mật. Bạn cứ điền thông tin của bạn vào).*

---

## 2. Kết Nối Các Dịch Vụ (Chỉ cần làm 1 lần)

Hệ thống cần 3 kết nối đơn giản:

1. **Kênh YouTube**:
   - Làm theo hướng dẫn tại: [HD_CAU_HINH_YOUTUBE_OAUTH2.md](file:///D:/Code/ngoc-tien/n8n-ytb/docs/HD_CAU_HINH_YOUTUBE_OAUTH2.md).
   - Vào n8n -> **Credentials** -> Thêm **YouTube OAuth2 API** -> Đăng nhập tài khoản Google.

2. **AI Gemini (Miễn phí)**:
   - Làm theo hướng dẫn tại: [HD_LAY_GEMINI_API_KEY.md](file:///D:/Code/ngoc-tien/n8n-ytb/docs/HD_LAY_GEMINI_API_KEY.md).
   - Điền API Key vào file `.env` (dòng `GEMINI_API_KEY=...`).

3. **Telegram Bot**:
   - Làm theo hướng dẫn tại: [HD_TAO_TELEGRAM_BOT.md](file:///D:/Code/ngoc-tien/n8n-ytb/docs/HD_TAO_TELEGRAM_BOT.md).
   - Vào n8n -> **Credentials** -> Thêm **Telegram API** -> Dán Token.
   - Điền `TELEGRAM_CHAT_ID=...` vào file `.env`.

---

## 3. Import Workflows Vào n8n

1. Trong giao diện n8n, chọn menu **Workflows** ở bên trái.
2. Bấm vào nút **Add Workflow** (hoặc dấu `+`).
3. Bấm vào biểu tượng ba chấm `...` ở góc trên bên phải màn hình -> Chọn **Import from File**.
4. Chọn file:
   - File 1: `workflows/youtube_shorts_schedule_at_7am.json` (Lên lịch 7h sáng mỗi ngày).
   - File 2: `workflows/youtube_shorts_telegram_instant.json` (Đăng tức thì qua Telegram).
5. Sau khi import, bấm nút **Save** (Lưu workflow).

---

## 4. Kiểm Tra & Chạy Thử Nghiệm (Test Run)

1. Mở workflow `YouTube Shorts - Lên lịch 7h Sáng`.
2. Bấm vào nút **"Bấm Chạy Thử Ngay (Manual Test)"** hoặc nút cam **"Test workflow"** ở thanh dưới.
3. n8n sẽ thực hiện chuỗi hành động:
   - Quét file `videos.xlsx` (1.912 video).
   - Lọc ra 6 video chưa từng đăng.
   - Tính toán lịch công chiếu: 3 video hôm nay (8h, 12h, 20h) và 3 video ngày mai (8h, 12h, 20h).
   - Tải video không watermark qua TikWM.
   - AI Gemini xem video và viết Tiêu đề + Mô tả.
   - Upload lên YouTube Studio ở chế độ **Đã lên lịch (Scheduled)**.
   - Ghi nhận vào file [posted_videos.xlsx](file:///D:/Code/ngoc-tien/n8n-ytb/posted_videos.xlsx).
   - Bắn thông báo tổng hợp lịch chiếu về Telegram của bạn!
4. Bạn mở **YouTube Studio** -> Mục **Nội dung (Content)** để tận mắt nhìn thấy các video đã được xếp lịch sẵn sàng!

---

## 5. Kích Hoạt Tự Động Hàng Ngày

Khi đã kiểm tra thấy luồng chạy ưng ý:
- Ở góc trên bên phải của workflow trong n8n, bạn chỉ cần gạt công tắc từ **Inactive** sang **Active** (Màu xanh).
- Từ thời điểm này, cứ đúng **07:00 sáng mỗi ngày**, n8n sẽ tự động thức dậy, lên lịch 6 video tiếp theo và gửi báo cáo về Telegram cho bạn!
