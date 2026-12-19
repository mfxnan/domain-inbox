<#
.SYNOPSIS
  Setup & deploy pipeline Domain Inbox ke Cloudflare (D1 + Secrets + Email Routing + Email Sending + Worker).
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\setup-cloudflare.ps1 -Domain "domainkamu.com"
#>
param(
    [Parameter(Mandatory = $true)]
    [string]$Domain,

    [string]$WorkerName = "domain-inbox",
    [string]$DbName = "domain-inbox-db",
    [switch]$EnableEmailSending,
    [switch]$SkipDeploy
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

Write-Host "=== 1. Cek login Cloudflare (Wrangler) ===" -ForegroundColor Cyan
npx.cmd wrangler whoami
if ($LASTEXITCODE -ne 0) {
    Write-Host "Belum login. Membuka browser login Cloudflare..." -ForegroundColor Yellow
    npx.cmd wrangler login
}

Write-Host "`n=== 2. Buat / cek database D1 ($DbName) ===" -ForegroundColor Cyan
$d1Out = npx.cmd wrangler d1 create $DbName 2>&1 | Out-String
Write-Host $d1Out
if ($d1Out -match '"database_id":\s*"([0-9a-f-]{36})"') {
    $dbId = $Matches[1]
    Write-Host "Ditemukan D1 database_id: $dbId — memperbarui wrangler.jsonc..." -ForegroundColor Green
    $cfgPath = Join-Path $Root "wrangler.jsonc"
    $raw = Get-Content $cfgPath -Raw
    $raw = $raw -replace '"database_id":\s*"[^"]+"', "`"database_id`": `"$dbId`""
    $raw = $raw -replace '"MAIL_DOMAIN":\s*"[^"]+"', "`"MAIL_DOMAIN`": `"$Domain`""
    $raw = $raw -replace '"name":\s*"[^"]+"', "`"name`": `"$WorkerName`""
    Set-Content -Path $cfgPath -Value $raw -Encoding UTF8
} else {
    Write-Host "Pastikan database_id dan MAIL_DOMAIN di wrangler.jsonc sudah sesuai." -ForegroundColor Yellow
}

Write-Host "`n=== 3. Terapkan migrasi D1 (remote) ===" -ForegroundColor Cyan
npx.cmd wrangler d1 migrations apply $DbName --remote

Write-Host "`n=== 4. Set Secrets produksi ===" -ForegroundColor Cyan
Write-Host "Masukkan INBOX_PASSWORD (password login Web UI):" -ForegroundColor Yellow
npx.cmd wrangler secret put INBOX_PASSWORD

$sessionSecret = -join ((1..32) | ForEach-Object { "{0:x2}" -f (Get-Random -Maximum 256) })
$apiKey = "di_" + (-join ((1..24) | ForEach-Object { "{0:x2}" -f (Get-Random -Maximum 256) }))

Write-Host "Menyetel SESSION_SECRET acak secara otomatis..." -ForegroundColor Green
$sessionSecret | npx.cmd wrangler secret put SESSION_SECRET

Write-Host "Menyetel API_KEY acak secara otomatis..." -ForegroundColor Green
$apiKey | npx.cmd wrangler secret put API_KEY
Write-Host "SIMPAN API_KEY INI (hanya ditampilkan sekali): $apiKey" -ForegroundColor Magenta

if (-not $SkipDeploy) {
    Write-Host "`n=== 5. Deploy Worker ===" -ForegroundColor Cyan
    npx.cmd wrangler deploy
}

Write-Host "`n=== 6. Aktifkan Email Routing (Catch-All -> Worker) ===" -ForegroundColor Cyan
Write-Host "PERHATIAN: Mengaktifkan Email Routing akan mengubah MX record domain $Domain!" -ForegroundColor Yellow
npx.cmd wrangler email routing enable $Domain

Write-Host "Arahkan Catch-All rule di Cloudflare Dashboard -> Email -> Email Routing -> Routing Rules -> Catch-all -> Send to Worker ($WorkerName)." -ForegroundColor Green

if ($EnableEmailSending) {
    Write-Host "`n=== 7. Aktifkan Cloudflare Email Sending (SPF & DKIM otomatis) ===" -ForegroundColor Cyan
    npx.cmd wrangler email sending enable $Domain
    npx.cmd wrangler email sending dns get $Domain
}

Write-Host "`n=== Selesai! ===" -ForegroundColor Green
Write-Host "Opsional — set notifikasi Telegram/Discord/Webhook dengan:"
Write-Host "  npx wrangler secret put TELEGRAM_BOT_TOKEN"
Write-Host "  npx wrangler secret put TELEGRAM_CHAT_ID"
Write-Host "  npx wrangler secret put DISCORD_WEBHOOK_URL"
Write-Host "  npx wrangler secret put WEBHOOK_URL"
