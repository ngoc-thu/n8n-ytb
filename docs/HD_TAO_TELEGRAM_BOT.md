# Hướng Dẫn Tạo Bot Telegram & Lấy Chat ID

Telegram Bot giúp bạn nhận thông báo tự động mỗi sáng lúc 7h về danh sách 6 video đã lên lịch và cho phép bạn gửi link TikTok hoặc video để đăng ngay lên Shorts.

---

## Phần 1: Tạo Bot Mới & Lấy Bot Token (Làm trong 1 phút)

1. Mở ứng dụng Telegram trên điện thoại hoặc máy tính.
2. Tìm kiếm người dùng: `@BotFather` (có dấu tích xanh chính chủ).
3. Bấm **Start** (hoặc gửi lệnh `/start`).
4. Gửi lệnh:
   ```text
   /newbot
   ```
5. Nhập tên hiển thị cho bot của bạn (ví dụ: `Auto Shorts Notifier`).
6. Nhập username cho bot (phải kết thúc bằng chữ `bot`, ví dụ: `my_auto_shorts_bot`).
7. BotFather sẽ gửi lại một tin nhắn chúc mừng kèm theo **HTTP API Token** (dạng: `7123456789:AAHxxxxxx...`).
   👉 **Hãy sao chép chuỗi Token này.**

---

## Phần 2: Lấy Chat ID Của Bạn

Để bot biết gửi thông báo cho ai và chỉ nhận lệnh từ bạn:
1. Trên Telegram, tìm kiếm bot: `@userinfobot`.
2. Bấm **Start**.
3. Bot sẽ phản hồi thông tin cá nhân của bạn, trong đó có trường:
   ```text
   Id: 123456789
   ```
   👉 Dãy số này chính là **Chat ID** của bạn.

---

## Phần 3: Kích Hoạt Bot
1. Tìm kiếm username của bot bạn vừa tạo ở Phần 1 (ví dụ `@my_auto_shorts_bot`).
2. Bấm **Start** để mở cuộc trò chuyện với bot. *(Lưu ý: Bắt buộc phải bấm Start thì bot mới có quyền gửi tin nhắn cho bạn).*

---

## Phần 4: Kết Nối Vào n8n

### 1. Điền Chat ID vào file `.env`:
Mở file `D:\Code\ngoc-tien\n8n-ytb\.env` và thêm:
```env
TELEGRAM_CHAT_ID=123456789
```

### 2. Thêm Credential trên giao diện n8n:
1. Mở n8n tại `http://localhost:5678`.
2. Vào **Credentials** -> Bấm **Add credential**.
3. Chọn: **Telegram API**.
4. Dán **Bot Token** bạn lấy từ `@BotFather` vào ô **Access Token**.
5. Bấm **Save**.
