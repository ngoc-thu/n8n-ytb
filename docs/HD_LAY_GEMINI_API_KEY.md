# Hướng Dẫn Lấy Gemini API Key Miễn Phí (Google AI Studio)

Google cấp quyền sử dụng mô hình **Gemini 1.5 Flash** hoàn toàn miễn phí với tốc độ phân tích video siêu nhanh.

---

## 3 Bước Lấy API Key Trong 30 Giây:

1. Truy cập [Google AI Studio](https://aistudio.google.com/).
2. Đăng nhập bằng tài khoản Google bất kỳ của bạn.
3. Bấm vào nút xanh **Get API key** (ở góc trên bên trái hoặc thanh menu).
4. Bấm **Create API key** -> Chọn một dự án Google Cloud có sẵn hoặc bấm **Create API key in new project**.
5. Sao chép chuỗi mã API Key (bắt đầu bằng `AIzaSy...`).

---

## Cách Nhập API Key Vào Dự Án:

Có 2 cách rất đơn giản:

### Cách 1: Điền vào file `.env` (Khuyến nghị)
Mở file `.env` trong thư mục `D:\Code\ngoc-tien\n8n-ytb\.env` và thêm dòng:
```env
GEMINI_API_KEY=AIzaSyxxxxxxxxxxxxxxxxx
```
Sau đó khởi động lại container n8n là hệ thống tự nhận.

### Cách 2: Điền trực tiếp trong n8n Workflow
Trong workflow trên n8n, bấm đúp vào node **Gemini AI**, ở mục Query Parameters `key`, thay chữ `THAY_GEMINI_KEY_O_DAY` bằng chuỗi API key của bạn và bấm Save.
