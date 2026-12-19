# Domain Inbox — Serverless Private Email Pipeline (Cloudflare Workers + D1)

Inbox email pribadi untuk domain kamu sendiri, berjalan 100% gratis di **Cloudflare Workers + D1 + Email Routing + Email Sending + Cron Triggers** — tanpa VPS/server.

> **⚠️ Catatan Penting DNS/MX:** Gunakan domain yang **belum dipakai untuk layanan email lain** (mis. Google Workspace / Zoho / Microsoft 365), karena mengaktifkan Cloudflare Email Routing akan mengganti MX record domain tersebut.

---

## Arsitektur Pipeline

```
Email Masuk (*@domainkamu.com)
   │
   ▼
Cloudflare Email Routing (Catch-All -> Worker)
   │
   ▼
Worker email() handler (src/mail.ts)
   ├─ Cek mode: Catch-All vs Allowlist Only (D1)
   ├─ Parse MIME pakai postal-mime
   ├─ Ekstrak kode OTP otomatis (ID & EN)
   ├─ Simpan ke Cloudflare D1 (emails)
   └─ ctx.waitUntil() -> Notifikasi Telegram / Discord / Webhook (HMAC)

Browser / HP / Otomasi REST API
   │
   ▼
Worker fetch() handler (Hono + Strict CSP + Sandboxed HTML iframe)
   ├─ Login password (constant-time) + Cookie HMAC HttpOnly SameSite=Strict
   ├─ Lockout otomatis setelah 5x salah password (tersimpan di D1 per CF-Connecting-IP)
   ├─ Web UI responsif Dark/Light + 1-klik salin OTP + Alias Cepat
   └─ Balas / Tulis email keluar via Cloudflare Email Sending (env.EMAIL.send)

Cloudflare Cron Trigger (0 3 * * * UTC)
   └─ Worker scheduled() -> Hapus otomatis email > 30 hari & data lockout lama
```

---

## Fitur Utama

- **Catch-All atau Allowlist Only**: Terima semua `*@domainkamu.com` atau batasi hanya ke alamat yang terdaftar (ubah langsung dari Web UI).
- **Deteksi OTP 1-Klik**: Otomatis mendeteksi kode OTP (Bahasa Indonesia & Inggris) dan menampilkannya sebagai tombol salin 1-klik di daftar maupun detail email.
- **Tampilan HTML Aman**: Isi HTML email dirender di dalam `<iframe sandbox="" referrerpolicy="no-referrer">` sehingga script/tracking jahat di email tidak bisa menyentuh sesi login.
- **Kirim & Balas Email Keluar**: Terintegrasi dengan **Cloudflare Email Sending** (`send_email` binding) lengkap dengan header `In-Reply-To` & `References`.
- **Notifikasi Real-Time**: Dukungan **Telegram Bot**, **Discord Webhook**, dan **Generic JSON Webhook** (dengan tanda tangan HMAC `X-Inbox-Signature`), plus opsi *hanya notif saat ada OTP*.
- **Auto-Hapus 30 Hari**: Dijalankan harian oleh Cloudflare Cron Trigger (bisa diubah 1–365 hari di pengaturan).
- **Keamanan Login**: Perbandingan rahasia constant-time, cookie `HttpOnly; Secure; SameSite=Strict`, proteksi CSRF, dan **lockout otomatis setelah 5 kali salah password**.
- **REST API Otomasi**: Ambil OTP terbaru atau daftar email dengan header `Authorization: Bearer <API_KEY>`.
- **GitHub Actions CI/CD**: Otomatis typecheck, test, migrasi D1, dan deploy setiap push ke `main`.

---

## Panduan Setup Cepat

### 1. Pengembangan Lokal

```bash
npm install
cp .dev.vars.example .dev.vars
# Edit .dev.vars lalu isi INBOX_PASSWORD & SESSION_SECRET
npm run db:migrate:local
npm run dev
```

Buka `http://127.0.0.1:8787` dan login dengan `INBOX_PASSWORD` dari `.dev.vars`.

### 2. Deploy ke Cloudflare (Otomatis via Script)

**Windows (PowerShell):**
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup-cloudflare.ps1 -Domain "domainkamu.com" -EnableEmailSending
```

**Linux / macOS:**
```bash
chmod +x ./scripts/setup-cloudflare.sh
./scripts/setup-cloudflare.sh domainkamu.com --enable-sending
```

Lalu di **Cloudflare Dashboard → Email → Email Routing → Routing Rules → Catch-all address**, aktifkan dan pilih aksi **Send to a Worker → `domain-inbox`**.

### 3. Aktifkan Notifikasi (Opsional)

```bash
# Telegram
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID

# Discord
npx wrangler secret put DISCORD_WEBHOOK_URL

# Generic Webhook (opsional HMAC)
npx wrangler secret put WEBHOOK_URL
npx wrangler secret put WEBHOOK_SECRET
```

### 4. Aktifkan GitHub Actions Auto-Deploy

Tambahkan dua **Repository Secrets** di GitHub (`Settings → Secrets and variables → Actions`):
1. `CLOUDFLARE_API_TOKEN` (izin: *Workers Scripts: Edit*, *D1: Edit*)
2. `CLOUDFLARE_ACCOUNT_ID`

Workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) akan otomatis menjalankan `wrangler types`, `tsc --noEmit`, `vitest run`, migrasi D1 remote, dan `wrangler deploy` setiap kali push ke branch `main`.

---

## Contoh REST API

Semua endpoint `/api/*` (selain `/api/health` dan `/api/auth/*`) menerima header `Authorization: Bearer <API_KEY>`:

```bash
# Ambil kode OTP terbaru (opsional filter ?recipient=netflix@domainkamu.com)
curl -H "Authorization: Bearer $API_KEY" \
  "https://inbox.domainkamu.com/api/otp/latest?recipient=netflix@domainkamu.com"

# Cari email
curl -H "Authorization: Bearer $API_KEY" \
  "https://inbox.domainkamu.com/api/emails?q=invoice&unread=1"

# Tambah alamat ke allowlist
curl -X POST -H "Authorization: Bearer $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"address":"netflix@domainkamu.com","label":"Streaming"}' \
  "https://inbox.domainkamu.com/api/allowlist"

# Kirim email keluar (Cloudflare Email Sending)
curl -X POST -H "Authorization: Bearer $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"from":"hello@domainkamu.com","to":"tujuan@gmail.com","subject":"Halo","text":"Pesan uji coba"}' \
  "https://inbox.domainkamu.com/api/emails/send"
```

---

## Verifikasi & Testing

```bash
npm run types      # Sinkronisasi tipe binding Cloudflare (worker-configuration.d.ts)
npm run typecheck  # Validasi TypeScript strict
npm test           # Jalankan unit & integration test (Vitest)
```
