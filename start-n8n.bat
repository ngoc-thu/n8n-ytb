@echo off
chcp 65001 >nul
echo ========================================================
echo   KHỞI ĐỘNG HỆ THỐNG N8N TỰ ĐỘNG ĐĂNG YOUTUBE SHORTS
echo ========================================================
echo.

echo [1/3] Đang kiểm tra Docker...
docker info >nul 2>&1
if %errorlevel% neq 0 (
    echo Docker Desktop chưa khởi động hoàn tất!
    echo Đang mở Docker Desktop, vui lòng đợi trong giây lát...
    start "" "C:\Program Files\Docker\Docker\Docker Desktop.exe"
    timeout /t 15 /nobreak >nul
)

echo [2/3] Đang khởi chạy container n8n...
docker compose up -d

echo.
echo [3/3] Đang mở giao diện n8n tại: http://localhost:5678 ...
timeout /t 3 /nobreak >nul
start http://localhost:5678

echo.
echo ========================================================
echo   HỆ THỐNG ĐÃ SẴN SÀNG!
echo   Xem hướng dẫn chi tiết tại: docs/HUONG_DAN_SU_DUNG.md
echo ========================================================
pause
