# 🎬 n8n YouTube Shorts Automation

Hệ thống tự động hóa tải video TikTok (không watermark), sử dụng AI Gemini để sinh tiêu đề & mô tả, lên lịch đăng YouTube Shorts tự động hàng ngày và gửi thông báo qua Telegram.

---

## 📌 Tính năng chính

- **Lên lịch tự động 7h sáng mỗi ngày**: Quét danh sách video từ file ideos.xlsx, chọn lọc video chưa đăng và lên lịch phát (8h, 12h, 20h) cho hôm nay và ngày mai.
- **Tải video chất lượng cao**: Tự động tải video TikTok không dính watermark (qua API TikWM).
- **AI sinh nội dung (Gemini)**: Tự động phân tích video/tiêu đề gốc để viết lại Title, Description và Hashtags hấp dẫn cho YouTube Shorts.
- **Upload & Schedule lên YouTube**: Tự động upload video lên YouTube Studio ở trạng thái đã lên lịch.
- **Ghi nhật ký phát**: Ghi nhận các video đã đăng vào file posted_videos.xlsx để không bao giờ bị trùng lặp.
- **Báo cáo Telegram**: Gửi thông báo chi tiết danh sách video đã lên lịch về Telegram Bot.
- **Chế độ đăng tức thì**: Kích hoạt đăng ngay lập tức qua webhook hoặc lệnh Telegram.

---

## 📂 Cấu trúc thư mục

`
n8n-ytb/
├── .env.example          # Mẫu file cấu hình môi trường & API keys
├── docker-compose.yml    # File cấu hình chạy n8n bằng Docker
├── start-n8n.bat         # Script khởi chạy n8n qua Docker Desktop (Windows)
├── start-n8n-local.bat   # Script khởi chạy n8n trực tiếp qua Node.js (Windows)
├── docs/                 # Tài liệu hướng dẫn chi tiết
│   ├── HUONG_DAN_SU_DUNG.md
│   ├── HD_CAU_HINH_YOUTUBE_OAUTH2.md
│   ├── HD_LAY_GEMINI_API_KEY.md
│   └── HD_TAO_TELEGRAM_BOT.md
├── scripts/              # Các script hỗ trợ đọc/ghi dữ liệu XLSX
│   ├── schedule_helper.js
│   └── init_posted_file.js
└── workflows/            # File workflow mẫu n8n để import
    ├── youtube_shorts_schedule_at_7am.json
    └── youtube_shorts_telegram_instant.json
`

---

## 🚀 Hướng dẫn cài đặt & Khởi chạy

### 1. Cấu hình file .env
Sao chép file .env.example thành .env và điền các thông tin API:
`ash
cp .env.example .env
`
Điền các giá trị:
- GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET: Xem hướng dẫn trong docs/HD_CAU_HINH_YOUTUBE_OAUTH2.md
- GEMINI_API_KEY: Xem hướng dẫn trong docs/HD_LAY_GEMINI_API_KEY.md
- TELEGRAM_BOT_TOKEN & TELEGRAM_CHAT_ID: Xem hướng dẫn trong docs/HD_TAO_TELEGRAM_BOT.md

### 2. Khởi động n8n
- **Cách 1 (Docker - Khuyên dùng)**: Chạy file start-n8n.bat hoặc lệnh:
  `ash
  docker compose up -d
  `
- **Cách 2 (Node.js)**: Chạy file start-n8n-local.bat.

Giao diện n8n sẽ mở tại: [http://localhost:5678](http://localhost:5678).

### 3. Import Workflow
Vào n8n -> **Workflows** -> **Import from File** -> Chọn các file trong thư mục workflows/. Chi tiết xem tại docs/HUONG_DAN_SU_DUNG.md.

---

## 📄 License
MIT
