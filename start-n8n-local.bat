@echo off
chcp 65001 >nul
echo ========================================================
echo   KHỞI ĐỘNG N8N TRỰC TIẾP QUA NODE.JS (KHÔNG CẦN DOCKER)
echo ========================================================
echo.
set GENERIC_TIMEZONE=Asia/Ho_Chi_Minh
set TZ=Asia/Ho_Chi_Minh
set N8N_DEFAULT_BINARY_DATA_MODE=filesystem
set N8N_PAYLOAD_SIZE_MAX=256
set NODE_FUNCTION_ALLOW_BUILTIN=*
set NODE_FUNCTION_ALLOW_EXTERNAL=*

echo Đang khởi động n8n...
timeout /t 2 /nobreak >nul
start http://localhost:5678
npx n8n
pause
