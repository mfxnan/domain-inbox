@echo off
setlocal enabledelayedexpansion

echo ===================================================
echo   Setup Domain Inbox untuk repostium.web.id (CMD)
echo ===================================================
echo.

cd /d "%~dp0.."

echo [1/5] Memeriksa autentikasi Cloudflare...
call npx.cmd wrangler whoami
if errorlevel 1 (
    echo.
    echo [ERROR] Kamu belum login ke Cloudflare!
    echo Silakan jalankan perintah ini terlebih dahulu:
    echo     npx wrangler login
    echo.
    pause
    exit /b 1
)

echo.
echo [2/5] Membuat D1 Database 'domain-inbox-db'...
echo Menjalankan: npx wrangler d1 create domain-inbox-db
call npx.cmd wrangler d1 create domain-inbox-db
echo.
echo --------------------------------------------------------------------------
echo PENTING:
echo Jika database baru dibuat, salin "database_id" yang muncul di atas,
echo lalu pastikan database_id tersebut sudah terpasang di file: wrangler.jsonc
echo --------------------------------------------------------------------------
echo.

echo [3/5] Menjalankan migrasi database ke remote Cloudflare D1...
call npx.cmd wrangler d1 execute domain-inbox-db --remote --file=./migrations/0001_init.sql
if errorlevel 1 (
    echo.
    echo [WARNING] Gagal menjalankan migrasi remote.
    echo Pastikan database_id di wrangler.jsonc sudah sesuai dengan database D1 kamu.
    pause
    exit /b 1
)

echo.
echo [4/5] Mengatur Secrets (Password Web Inbox)...
echo Masukkan password yang ingin kamu gunakan untuk membuka Web Inbox:
call npx.cmd wrangler secret put INBOX_PASSWORD

echo.
echo Mengatur SESSION_SECRET (kunci enkripsi cookie)...
call npx.cmd wrangler secret put SESSION_SECRET

echo.
echo [5/5] Men-deploy Worker ke Cloudflare...
call npx.cmd wrangler deploy

echo.
echo ===================================================
echo   Deploy Selesai!
echo ===================================================
echo.
pause
