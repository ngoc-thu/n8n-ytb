# Hướng Dẫn Cấu Hình Google Cloud OAuth2 Để Đăng Video Lên YouTube

Để n8n có thể tự động tải video lên kênh YouTube của bạn, bạn cần cấp quyền cho n8n qua **Google Cloud Console**. Quá trình này chỉ cần làm **1 lần duy nhất**.

---

## Bước 1: Tạo Project trên Google Cloud
1. Truy cập [Google Cloud Console](https://console.cloud.google.com/).
2. Đăng nhập bằng tài khoản Google **quản lý kênh YouTube** của bạn.
3. Bấm vào ô chọn dự án ở góc trên bên trái -> Chọn **New Project** (Dự án mới).
4. Đặt tên: `n8n-youtube-shorts` -> Bấm **Create**.

---

## Bước 2: Bật YouTube Data API v3
1. Ở thanh tìm kiếm trên cùng của Google Cloud Console, gõ tìm: `YouTube Data API v3`.
2. Bấm vào kết quả **YouTube Data API v3** -> Bấm nút xanh **Enable** (Bật).

---

## Bước 3: Cấu hình Màn hình chấp thuận OAuth (OAuth consent screen)
1. Ở menu bên trái, chọn **APIs & Services** -> **OAuth consent screen** (Màn hình chấp thuận OAuth).
2. Chọn loại User Type: **External** -> Bấm **Create**.
3. Điền các thông tin cơ bản:
   - **App name**: `n8n Auto Shorts`
   - **User support email**: Chọn email của bạn
   - **Developer contact information**: Điền email của bạn
   - Bấm **Save and Continue**.
4. Bước **Scopes**: Bấm **Add or Remove Scopes** -> Tìm và tích chọn:
   - `.../auth/youtube.upload` (Manage your YouTube videos)
   - `.../auth/youtube` (Manage your YouTube account)
   - Bấm **Update** -> Bấm **Save and Continue**.
5. Bước **Test users (Người dùng thử nghiệm)** *(RẤT QUAN TRỌNG)*:
   - Bấm **+ Add Users**.
   - Nhập chính địa chỉ email Google mà bạn dùng để đăng video lên YouTube.
   - Bấm **Add** -> Bấm **Save and Continue**.
6. Bấm **Back to Dashboard**.

---

## Bước 4: Tạo Client ID và Client Secret
1. Ở menu bên trái, chọn **Credentials** (Thông tin xác thực).
2. Bấm **+ Create Credentials** (ở trên đầu) -> Chọn **OAuth client ID**.
3. Chọn Application type: **Web application**.
4. Đặt tên: `n8n Web Client`.
5. Tại mục **Authorized redirect URIs** (URI chuyển hướng được phép), bấm **+ Add URI** và nhập cả 2 đường dẫn (để hỗ trợ cả port 5678 và 5680):
   ```text
   http://localhost:5678/rest/oauth2-credential/callback
   http://localhost:5680/rest/oauth2-credential/callback
   ```
6. Bấm **Create**.
7. Một cửa sổ hiện ra chứa:
   - **Client ID** (dạng `xxxx...apps.googleusercontent.com`)
   - **Client Secret** (dạng `GOCSPX-xxxx...`)
   *(Hãy sao chép 2 giá trị này lại để dùng ở Bước 5).*

---

## Bước 4.1: Chuyển Sang Production (RẤT QUAN TRỌNG ĐỂ TOKEN KHÔNG BỊ HẾT HẠN SAU 7 NGÀY)
> [!WARNING]
> Mặc định Google Cloud để ứng dụng ở chế độ **Testing**. Trong chế độ này, **Refresh Token sẽ tự động hết hạn và bị thu hồi sau đúng 7 ngày**, khiến n8n báo lỗi `The credential "YouTube account" needs to be reconnected`.
> Để token có hiệu lực **vĩnh viễn**:
> 1. Vào lại mục **OAuth consent screen**.
> 2. Tại mục **Publishing status**, bấm nút **PUBLISH APP** -> Bấm **Confirm**.
> 3. Trạng thái chuyển thành **In production**. Khi này token của bạn sẽ không bao giờ bị hết hạn sau 7 ngày nữa (không cần nộp hồ sơ kiểm duyệt Google Verification nếu chỉ dùng cho kênh của mình).

---

## Bước 5: Kết Nối Vào n8n
1. Mở n8n tại trình duyệt: `http://localhost:5678`.
2. Vào menu **Credentials** (biểu tượng chìa khóa ở góc trái) -> Bấm **Add credential**.
3. Tìm kiếm: **YouTube OAuth2 API**.
4. Điền:
   - **Client ID**: Dán Client ID ở Bước 4 vào.
   - **Client Secret**: Dán Client Secret ở Bước 4 vào.
5. Bấm nút **Sign in with Google** (hoặc Connect My Account).
6. Đăng nhập tài khoản Google của bạn -> Nếu hiện cảnh báo "Google hasn’t verified this app", bấm **Advanced** (Nâng cao) -> Chọn **Go to n8n Auto Shorts (unsafe)** -> Bấm **Continue / Cho phép**.
7. Khi thấy hiện thông báo kết nối thành công màu xanh, bấm **Save**.
8. Xong! n8n đã sẵn sàng đăng video lên kênh YouTube của bạn!
