function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function renderIndexHtml(appTitle: string, mailDomain: string): string {
  const safeTitle = escapeHtmlAttr(appTitle || "Domain Inbox");
  const safeDomain = escapeHtmlAttr(mailDomain || "example.com");

  return `<!doctype html>
<html lang="id" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle}</title>
  <link rel="stylesheet" href="/assets/app.css" />
</head>
<body data-domain="${safeDomain}" data-title="${safeTitle}">
  <!-- Login View -->
  <main id="loginView" class="login-shell hidden">
    <div class="login-card">
      <div class="login-header">
        <div>
          <span class="badge-pill">*@${safeDomain}</span>
          <h1>${safeTitle}</h1>
          <p class="muted">Inbox email pribadi tanpa server di Cloudflare Workers + D1.</p>
        </div>
        <button id="loginThemeBtn" class="icon-btn" type="button" title="Ganti tema">🌓</button>
      </div>
      <div id="loginAlert" class="alert hidden"></div>
      <form id="loginForm" autocomplete="off">
        <label for="passwordInput">Password Inbox</label>
        <input id="passwordInput" type="password" placeholder="Masukkan password..." required autofocus />
        <button id="loginSubmitBtn" type="submit" class="btn primary full">Masuk ke Inbox</button>
      </form>
      <p class="tiny muted login-foot">Dilindungi lockout otomatis setelah 5 kali percobaan gagal.</p>
    </div>
  </main>

  <!-- Main Inbox View -->
  <div id="appView" class="app-shell hidden">
    <header class="topbar">
      <div class="topbar-left">
        <button id="mobileMenuBtn" class="icon-btn mobile-only" type="button" title="Menu alamat">☰</button>
        <div class="brand">
          <span class="brand-title">${safeTitle}</span>
          <span id="domainBadge" class="badge-pill">*@${safeDomain}</span>
          <span id="modeBadge" class="badge-pill subtle">Catch-All</span>
        </div>
      </div>

      <div class="search-wrap">
        <input id="searchInput" type="search" placeholder="Cari subjek, pengirim, alamat, atau kode OTP..." />
      </div>

      <div class="topbar-actions">
        <button id="composeBtn" class="btn primary" type="button">✉️ Tulis</button>
        <button id="refreshBtn" class="icon-btn" type="button" title="Muat ulang">↻</button>
        <button id="settingsBtn" class="icon-btn" type="button" title="Pengaturan & Allowlist">⚙️</button>
        <button id="themeBtn" class="icon-btn" type="button" title="Mode Terang / Gelap">🌓</button>
        <button id="logoutBtn" class="icon-btn danger-hover" type="button" title="Keluar">⎋</button>
      </div>
    </header>

    <div class="workspace">
      <!-- Sidebar: Filters & Recipient Addresses -->
      <aside id="sidebar" class="sidebar">
        <div class="sidebar-section">
          <div class="section-head">
            <span>Alias Cepat</span>
          </div>
          <div class="alias-box">
            <input id="quickAliasInput" type="text" placeholder="mis: netflix" />
            <button id="genAliasBtn" class="btn secondary small" type="button" title="Acak alamat">🎲</button>
          </div>
          <button id="copyAliasBtn" class="btn primary small full" type="button">Salin Alamat Baru</button>
          <p id="aliasHint" class="tiny muted"></p>
        </div>

        <div class="sidebar-section">
          <div class="section-head"><span>Tampilan</span></div>
          <div class="nav-list" id="filterNav">
            <button class="nav-item active" data-filter="all" type="button"><span>📥 Semua Masuk</span><span id="countAll" class="pill">0</span></button>
            <button class="nav-item" data-filter="unread" type="button"><span>🔵 Belum Dibaca</span><span id="countUnread" class="pill">0</span></button>
            <button class="nav-item" data-filter="otp" type="button"><span>🔑 Ada Kode OTP</span></button>
            <button class="nav-item" data-filter="outbound" type="button"><span>📤 Terkirim</span></button>
          </div>
        </div>

        <div class="sidebar-section grow">
          <div class="section-head">
            <span>Alamat Penerima</span>
            <button id="clearAddrBtn" class="link-btn hidden" type="button">Reset</button>
          </div>
          <div id="addressList" class="nav-list"></div>
        </div>
      </aside>

      <!-- Middle Pane: Email List -->
      <section class="list-pane">
        <div class="list-toolbar">
          <span id="listTitle" class="list-title">Semua Email</span>
          <button id="markAllReadBtn" class="link-btn" type="button">Tandai semua dibaca</button>
        </div>
        <div id="emailList" class="email-list"></div>
        <div id="paginationBar" class="pagination hidden">
          <button id="prevPageBtn" class="btn secondary small" type="button">← Sebelumnya</button>
          <span id="pageInfo" class="tiny muted"></span>
          <button id="nextPageBtn" class="btn secondary small" type="button">Berikutnya →</button>
        </div>
      </section>

      <!-- Right Pane: Reader -->
      <section id="readerPane" class="reader-pane empty">
        <div id="readerEmpty" class="empty-state">
          <div class="empty-icon">📬</div>
          <h2>Pilih email untuk membaca</h2>
          <p class="muted">Kode OTP otomatis terdeteksi dan bisa langsung disalin 1 klik.</p>
        </div>

        <article id="readerContent" class="reader-content hidden">
          <div class="reader-topbar">
            <button id="backToListBtn" class="btn secondary small mobile-only" type="button">← Kembali</button>
            <div class="reader-actions">
              <button id="replyBtn" class="btn primary small" type="button">↩️ Balas</button>
              <button id="toggleReadBtn" class="btn secondary small" type="button">Tandai Belum Dibaca</button>
              <button id="deleteEmailBtn" class="btn danger small" type="button">🗑️ Hapus</button>
            </div>
          </div>

          <h2 id="detailSubject" class="detail-subject"></h2>

          <div id="otpBanner" class="otp-banner hidden">
            <div>
              <span class="otp-label">Kode OTP Terdeteksi</span>
              <strong id="otpCodeText" class="otp-code"></strong>
            </div>
            <button id="copyOtpBtn" class="btn primary small" type="button">📋 Salin OTP</button>
          </div>

          <div class="detail-meta">
            <div><span class="muted">Dari:</span> <strong id="detailFrom"></strong></div>
            <div><span class="muted">Ke:</span> <code id="detailTo"></code></div>
            <div><span class="muted">Waktu:</span> <span id="detailDate"></span></div>
            <div id="detailAttachRow" class="hidden"><span class="muted">Lampiran:</span> <span id="detailAttachments"></span></div>
          </div>

          <div class="view-tabs">
            <button id="tabHtml" class="tab-btn active" type="button">HTML (Aman/Sandboxed)</button>
            <button id="tabText" class="tab-btn" type="button">Teks Polos</button>
          </div>

          <div id="htmlViewerWrap" class="viewer-wrap">
            <iframe id="emailHtmlFrame" sandbox="" referrerpolicy="no-referrer" title="Isi email HTML"></iframe>
          </div>
          <pre id="emailTextView" class="text-viewer hidden"></pre>
        </article>
      </section>
    </div>
  </div>

  <!-- Compose / Reply Modal -->
  <div id="composeModal" class="modal hidden" role="dialog" aria-modal="true">
    <div class="modal-card">
      <div class="modal-head">
        <h3 id="composeTitle">Tulis Email Baru</h3>
        <button id="closeComposeBtn" class="icon-btn" type="button">✕</button>
      </div>
      <form id="composeForm">
        <input id="composeInReplyTo" type="hidden" />
        <label for="composeFrom">Dari (harus @${safeDomain})</label>
        <input id="composeFrom" type="email" placeholder="hello@${safeDomain}" required />

        <label for="composeTo">Kepada</label>
        <input id="composeTo" type="email" placeholder="tujuan@example.com" required />

        <label for="composeSubject">Subjek</label>
        <input id="composeSubject" type="text" placeholder="Subjek email..." required />

        <label for="composeBody">Pesan</label>
        <textarea id="composeBody" rows="7" placeholder="Tulis isi email..." required></textarea>

        <div class="modal-foot">
          <button id="cancelComposeBtn" class="btn secondary" type="button">Batal</button>
          <button id="sendEmailSubmitBtn" class="btn primary" type="submit">Kirim Email</button>
        </div>
      </form>
    </div>
  </div>

  <!-- Settings & Allowlist Modal -->
  <div id="settingsModal" class="modal hidden" role="dialog" aria-modal="true">
    <div class="modal-card wide">
      <div class="modal-head">
        <h3>Pengaturan &amp; Allowlist</h3>
        <button id="closeSettingsBtn" class="icon-btn" type="button">✕</button>
      </div>

      <div class="settings-grid">
        <section class="settings-block">
          <h4>Mode Penerimaan &amp; Retensi</h4>
          <form id="settingsForm">
            <label for="receiveModeSelect">Mode Penerimaan Email</label>
            <select id="receiveModeSelect">
              <option value="catch_all">Catch-All (terima semua *@${safeDomain})</option>
              <option value="allowlist">Allowlist Only (hanya alamat terdaftar)</option>
            </select>

            <label for="retentionDaysInput">Hapus Otomatis Lebih Lama Dari (hari)</label>
            <input id="retentionDaysInput" type="number" min="1" max="365" value="30" />

            <label class="checkbox-row">
              <input id="notifyEnabledInput" type="checkbox" />
              <span>Aktifkan notifikasi (Telegram / Discord / Webhook)</span>
            </label>

            <label class="checkbox-row">
              <input id="notifyOtpOnlyInput" type="checkbox" />
              <span>Hanya kirim notifikasi jika kode OTP terdeteksi</span>
            </label>

            <div id="channelStatus" class="tiny muted channel-status"></div>

            <button class="btn primary small" type="submit">Simpan Pengaturan</button>
          </form>
        </section>

        <section class="settings-block">
          <h4>Daftar Alamat Diizinkan (Allowlist)</h4>
          <p class="tiny muted">Aktif digunakan ketika mode diubah ke <b>Allowlist Only</b>.</p>
          <form id="allowlistForm" class="inline-form">
            <input id="allowAddrInput" type="text" placeholder="netflix atau netflix@${safeDomain}" required />
            <input id="allowLabelInput" type="text" placeholder="Label (opsional)" />
            <button class="btn primary small" type="submit">Tambah</button>
          </form>
          <div id="allowlistItems" class="allowlist-items"></div>
        </section>
      </div>

      <section class="settings-block api-block">
        <h4>REST API Otomasi</h4>
        <p class="tiny muted">Gunakan header <code>Authorization: Bearer &lt;API_KEY&gt;</code> untuk mengambil OTP terbaru atau daftar email:</p>
        <pre class="code-box" id="apiSnippet"></pre>
      </section>
    </div>
  </div>

  <div id="toast" class="toast hidden"></div>
  <script src="/assets/app.js" defer></script>
</body>
</html>`;
}

export const APP_CSS = `
:root {
  --bg: #0b101b;
  --surface: #121928;
  --surface-2: #192235;
  --border: #26324a;
  --text: #e6edf7;
  --muted: #8ea0bc;
  --primary: #3b82f6;
  --primary-hover: #2563eb;
  --otp-bg: rgba(16, 185, 129, 0.14);
  --otp-border: rgba(16, 185, 129, 0.45);
  --otp-text: #34d399;
  --danger: #ef4444;
  --shadow: 0 14px 36px rgba(0, 0, 0, 0.35);
}

[data-theme="light"] {
  --bg: #f4f6fb;
  --surface: #ffffff;
  --surface-2: #eef2f9;
  --border: #d8e0ee;
  --text: #0f172a;
  --muted: #64748b;
  --primary: #2563eb;
  --primary-hover: #1d4ed8;
  --otp-bg: rgba(16, 185, 129, 0.12);
  --otp-border: rgba(16, 185, 129, 0.4);
  --otp-text: #047857;
  --danger: #dc2626;
  --shadow: 0 12px 28px rgba(15, 23, 42, 0.1);
}

* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; background: var(--bg); color: var(--text); font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
.hidden { display: none !important; }
.muted { color: var(--muted); }
.tiny { font-size: 0.78rem; }
code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 0.85em; }

/* Buttons & Inputs */
input, textarea, select {
  width: 100%;
  background: var(--bg);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 9px;
  padding: 9px 11px;
  font-size: 0.92rem;
  font-family: inherit;
}
input:focus, textarea:focus, select:focus { outline: 2px solid var(--primary); border-color: var(--primary); }
label { display: block; font-size: 0.82rem; font-weight: 600; margin: 10px 0 5px; color: var(--muted); }

.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  border: 1px solid transparent; border-radius: 9px; padding: 9px 14px;
  font-weight: 600; font-size: 0.88rem; cursor: pointer; transition: 0.15s ease;
}
.btn.small { padding: 6px 10px; font-size: 0.8rem; }
.btn.full { width: 100%; }
.btn.primary { background: var(--primary); color: #fff; }
.btn.primary:hover { background: var(--primary-hover); }
.btn.secondary { background: var(--surface-2); color: var(--text); border-color: var(--border); }
.btn.secondary:hover { filter: brightness(1.08); }
.btn.danger { background: rgba(239, 68, 68, 0.14); color: var(--danger); border-color: rgba(239, 68, 68, 0.35); }
.btn.danger:hover { background: var(--danger); color: #fff; }
.btn:disabled { opacity: 0.55; cursor: not-allowed; }

.icon-btn {
  background: var(--surface-2); color: var(--text); border: 1px solid var(--border);
  border-radius: 9px; width: 36px; height: 36px; cursor: pointer; font-size: 1rem;
  display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;
}
.icon-btn:hover { border-color: var(--primary); }
.icon-btn.danger-hover:hover { border-color: var(--danger); color: var(--danger); }
.link-btn { background: none; border: none; color: var(--primary); cursor: pointer; font-size: 0.8rem; font-weight: 600; padding: 0; }
.link-btn:hover { text-decoration: underline; }

.badge-pill {
  display: inline-flex; align-items: center; padding: 3px 9px; border-radius: 999px;
  font-size: 0.74rem; font-weight: 600; background: rgba(59, 130, 246, 0.15); color: var(--primary);
}
.badge-pill.subtle { background: var(--surface-2); color: var(--muted); border: 1px solid var(--border); }

/* Login */
.login-shell { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 20px; }
.login-card {
  width: 100%; max-width: 420px; background: var(--surface); border: 1px solid var(--border);
  border-radius: 16px; padding: 26px; box-shadow: var(--shadow);
}
.login-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 14px; }
.login-header h1 { margin: 8px 0 4px; font-size: 1.4rem; }
.login-header p { margin: 0; font-size: 0.88rem; }
#loginForm .btn { margin-top: 14px; }
.login-foot { text-align: center; margin: 14px 0 0; }
.alert {
  background: rgba(239, 68, 68, 0.14); border: 1px solid rgba(239, 68, 68, 0.45);
  color: var(--danger); border-radius: 10px; padding: 10px 12px; font-size: 0.86rem; margin-bottom: 12px;
}

/* App Shell */
.app-shell { display: flex; flex-direction: column; height: 100vh; height: 100dvh; overflow: hidden; }
.topbar {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 10px 14px; background: var(--surface); border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}
.topbar-left, .brand, .topbar-actions { display: flex; align-items: center; gap: 8px; }
.brand-title { font-weight: 700; font-size: 1rem; white-space: nowrap; }
.search-wrap { flex: 1; max-width: 460px; min-width: 0; }

.workspace { display: grid; grid-template-columns: 245px 360px 1fr; flex: 1; min-height: 0; }

/* Sidebar */
.sidebar {
  background: var(--surface); border-right: 1px solid var(--border);
  display: flex; flex-direction: column; padding: 12px; gap: 16px; overflow-y: auto;
}
.sidebar-section.grow { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.section-head {
  display: flex; justify-content: space-between; align-items: center;
  font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted);
  font-weight: 700; margin-bottom: 8px;
}
.alias-box { display: flex; gap: 6px; margin-bottom: 6px; }
#aliasHint { margin: 6px 0 0; word-break: break-all; }

.nav-list { display: flex; flex-direction: column; gap: 4px; overflow-y: auto; }
.nav-item {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%;
  background: transparent; border: 1px solid transparent; border-radius: 9px;
  padding: 8px 10px; color: var(--text); font-size: 0.85rem; cursor: pointer; text-align: left;
}
.nav-item span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nav-item:hover { background: var(--surface-2); }
.nav-item.active { background: rgba(59, 130, 246, 0.14); border-color: rgba(59, 130, 246, 0.35); color: var(--primary); font-weight: 600; }
.pill {
  background: var(--surface-2); color: var(--muted); border-radius: 999px;
  padding: 1px 7px; font-size: 0.72rem; font-weight: 700; flex-shrink: 0;
}

/* Email List */
.list-pane { display: flex; flex-direction: column; border-right: 1px solid var(--border); min-height: 0; background: var(--bg); }
.list-toolbar {
  display: flex; align-items: center; justify-content: space-between;
  padding: 10px 14px; border-bottom: 1px solid var(--border); background: var(--surface);
}
.list-title { font-size: 0.88rem; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.email-list { flex: 1; overflow-y: auto; padding: 8px; display: flex; flex-direction: column; gap: 6px; }
.email-card {
  background: var(--surface); border: 1px solid var(--border); border-radius: 12px;
  padding: 11px 12px; cursor: pointer; transition: 0.12s ease;
}
.email-card:hover { border-color: var(--primary); }
.email-card.selected { border-color: var(--primary); background: rgba(59, 130, 246, 0.08); }
.email-card.unread { border-left: 3px solid var(--primary); }
.email-row-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 4px; }
.email-sender { font-size: 0.86rem; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.email-time { font-size: 0.74rem; color: var(--muted); white-space: nowrap; }
.email-subject { font-size: 0.9rem; font-weight: 600; margin-bottom: 4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.email-snippet { font-size: 0.8rem; color: var(--muted); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.email-tags { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-top: 8px; flex-wrap: wrap; }
.addr-chip { font-size: 0.72rem; color: var(--muted); background: var(--surface-2); padding: 2px 7px; border-radius: 6px; max-width: 190px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.otp-chip {
  background: var(--otp-bg); border: 1px solid var(--otp-border); color: var(--otp-text);
  font-family: ui-monospace, Consolas, monospace; font-weight: 700; font-size: 0.78rem;
  padding: 3px 8px; border-radius: 7px; cursor: pointer;
}
.otp-chip:hover { filter: brightness(1.15); }
.pagination { display: flex; align-items: center; justify-content: space-between; padding: 8px 12px; border-top: 1px solid var(--border); background: var(--surface); }

/* Reader */
.reader-pane { display: flex; flex-direction: column; min-height: 0; background: var(--surface); overflow: hidden; }
.empty-state { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 32px; }
.empty-icon { font-size: 2.6rem; margin-bottom: 10px; }
.reader-content { display: flex; flex-direction: column; height: 100%; padding: 16px 20px; overflow-y: auto; }
.reader-topbar { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 12px; flex-wrap: wrap; }
.reader-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.detail-subject { margin: 0 0 12px; font-size: 1.25rem; line-height: 1.35; }
.otp-banner {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  background: var(--otp-bg); border: 1px solid var(--otp-border); border-radius: 12px;
  padding: 12px 14px; margin-bottom: 14px;
}
.otp-label { display: block; font-size: 0.74rem; color: var(--otp-text); font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; }
.otp-code { font-family: ui-monospace, Consolas, monospace; font-size: 1.45rem; letter-spacing: 0.14em; color: var(--otp-text); }
.detail-meta {
  background: var(--bg); border: 1px solid var(--border); border-radius: 10px;
  padding: 10px 12px; font-size: 0.84rem; display: flex; flex-direction: column; gap: 4px; margin-bottom: 12px;
}
.view-tabs { display: flex; gap: 6px; margin-bottom: 10px; }
.tab-btn {
  background: var(--surface-2); color: var(--muted); border: 1px solid var(--border);
  border-radius: 8px; padding: 6px 11px; font-size: 0.8rem; font-weight: 600; cursor: pointer;
}
.tab-btn.active { background: var(--primary); color: #fff; border-color: var(--primary); }
.viewer-wrap { flex: 1; min-height: 320px; border: 1px solid var(--border); border-radius: 10px; overflow: hidden; background: #fff; }
#emailHtmlFrame { width: 100%; height: 100%; min-height: 360px; border: 0; display: block; }
.text-viewer {
  flex: 1; min-height: 280px; margin: 0; padding: 14px; border-radius: 10px;
  background: var(--bg); border: 1px solid var(--border); white-space: pre-wrap; word-break: break-word;
  font-family: ui-monospace, Consolas, monospace; font-size: 0.86rem; line-height: 1.5; overflow: auto;
}

/* Modals */
.modal {
  position: fixed; inset: 0; background: rgba(0, 0, 0, 0.62); display: flex;
  align-items: center; justify-content: center; padding: 16px; z-index: 50;
}
.modal-card {
  width: 100%; max-width: 540px; max-height: 90vh; overflow-y: auto;
  background: var(--surface); border: 1px solid var(--border); border-radius: 16px;
  padding: 20px; box-shadow: var(--shadow);
}
.modal-card.wide { max-width: 780px; }
.modal-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
.modal-head h3 { margin: 0; }
.modal-foot { display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px; }

.settings-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
.settings-block { background: var(--bg); border: 1px solid var(--border); border-radius: 12px; padding: 14px; }
.settings-block h4 { margin: 0 0 8px; font-size: 0.95rem; }
.api-block { margin-top: 14px; }
.checkbox-row { display: flex; align-items: center; gap: 8px; cursor: pointer; font-weight: 500; color: var(--text); margin: 10px 0; }
.checkbox-row input { width: auto; }
.channel-status { margin: 8px 0 12px; }
.inline-form { display: flex; gap: 6px; margin-bottom: 10px; }
.allowlist-items { display: flex; flex-direction: column; gap: 6px; max-height: 220px; overflow-y: auto; }
.allow-row {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 7px 9px; font-size: 0.82rem;
}
.code-box {
  background: var(--surface); border: 1px solid var(--border); border-radius: 8px;
  padding: 10px; font-size: 0.78rem; overflow-x: auto; margin: 6px 0 0;
}

/* Toast */
.toast {
  position: fixed; bottom: 20px; right: 20px; background: var(--text); color: var(--bg);
  padding: 10px 15px; border-radius: 10px; font-size: 0.86rem; font-weight: 600;
  box-shadow: var(--shadow); z-index: 80;
}

.mobile-only { display: none; }

@media (max-width: 960px) {
  .mobile-only { display: inline-flex; }
  #domainBadge, #modeBadge { display: none; }
  .topbar { flex-wrap: wrap; gap: 8px; padding: 8px 10px; }
  .topbar-left { flex: 1; min-width: 0; }
  .brand-title { overflow: hidden; text-overflow: ellipsis; }
  .topbar-actions { gap: 6px; }
  .search-wrap { order: 3; flex: 1 1 100%; max-width: none; }
  #composeBtn { padding: 8px 12px; }
  .workspace { grid-template-columns: 1fr; position: relative; }
  .sidebar {
    position: absolute; top: 0; left: 0; bottom: 0; width: min(290px, 85vw); z-index: 30;
    transform: translateX(-105%); transition: transform 0.2s ease; box-shadow: var(--shadow);
  }
  .sidebar.open { transform: translateX(0); }
  .reader-pane {
    position: absolute; inset: 0; z-index: 25;
    transform: translateX(100%); transition: transform 0.2s ease;
  }
  .reader-pane.mobile-open { transform: translateX(0); }
  .reader-content { padding: 12px; }
  .reader-topbar { position: sticky; top: 0; background: var(--surface); padding-bottom: 8px; z-index: 2; }
  .detail-subject { font-size: 1.1rem; }
  .otp-banner { flex-wrap: wrap; }
  .list-pane { border-right: 0; }
  .email-list { padding: 8px 8px calc(12px + env(safe-area-inset-bottom)); }
  .email-card { padding: 12px; }
  .addr-chip { max-width: 55vw; }
  .modal { align-items: flex-end; padding: 0; }
  .modal-card, .modal-card.wide {
    max-width: none; max-height: 92dvh; border-radius: 18px 18px 0 0;
    padding: 16px 16px calc(16px + env(safe-area-inset-bottom));
  }
  .modal-foot .btn { flex: 1; }
  .inline-form { flex-wrap: wrap; }
  .settings-grid { grid-template-columns: 1fr; }
  .toast { left: 12px; right: 12px; bottom: calc(16px + env(safe-area-inset-bottom)); text-align: center; }
  input, textarea, select { font-size: 16px; }
}
`;

export const APP_JS = `
(() => {
  const domain = document.body.dataset.domain || "example.com";
  const state = {
    filter: "all",
    recipient: "",
    q: "",
    offset: 0,
    limit: 30,
    total: 0,
    emails: [],
    selectedId: null,
    selectedEmail: null,
    settings: null,
    channels: null,
    allowlist: [],
    addresses: [],
  };

  const $ = (id) => document.getElementById(id);

  // Theme
  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("domain_inbox_theme", theme);
  }
  applyTheme(localStorage.getItem("domain_inbox_theme") || "dark");
  function toggleTheme() {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    applyTheme(next);
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 2600);
  }

  async function api(path, options = {}) {
    const headers = Object.assign(
      { "X-Requested-With": "DomainInbox" },
      options.body ? { "Content-Type": "application/json" } : {},
      options.headers || {}
    );
    const resp = await fetch(path, Object.assign({}, options, { headers, credentials: "same-origin" }));
    const data = await resp.json().catch(() => ({}));
    if (resp.status === 401 && !path.startsWith("/api/auth/")) {
      showLogin();
      throw new Error("Sesi berakhir, silakan login ulang.");
    }
    if (!resp.ok) {
      const err = new Error(data.error || "Permintaan gagal (" + resp.status + ")");
      err.status = resp.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  function formatTime(ms) {
    const d = new Date(ms);
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    return sameDay
      ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      : d.toLocaleDateString([], { day: "2-digit", month: "short" }) + " " + d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  async function copyText(text, label = "Disalin") {
    try {
      await navigator.clipboard.writeText(text);
      showToast(label + ": " + text);
    } catch {
      showToast("Gagal menyalin otomatis: " + text);
    }
  }

  function showLogin() {
    $("appView").classList.add("hidden");
    $("loginView").classList.remove("hidden");
    $("passwordInput").value = "";
    $("passwordInput").focus();
  }

  function showApp() {
    $("loginView").classList.add("hidden");
    $("appView").classList.remove("hidden");
  }

  function renderAddresses() {
    const box = $("addressList");
    box.textContent = "";
    if (!state.addresses.length) {
      const p = document.createElement("p");
      p.className = "tiny muted";
      p.textContent = "Belum ada email masuk.";
      box.appendChild(p);
      return;
    }
    let totalUnread = 0;
    let totalAll = 0;
    for (const row of state.addresses) {
      totalUnread += row.unread || 0;
      totalAll += row.total || 0;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "nav-item" + (state.recipient === row.recipient ? " active" : "");
      const label = document.createElement("span");
      label.textContent = row.recipient;
      const pill = document.createElement("span");
      pill.className = "pill";
      pill.textContent = row.unread > 0 ? row.unread + "/" + row.total : String(row.total);
      btn.append(label, pill);
      btn.addEventListener("click", () => {
        state.recipient = state.recipient === row.recipient ? "" : row.recipient;
        state.offset = 0;
        $("sidebar").classList.remove("open");
        loadEmails();
      });
      box.appendChild(btn);
    }
    $("countAll").textContent = String(totalAll);
    $("countUnread").textContent = String(totalUnread);
    $("clearAddrBtn").classList.toggle("hidden", !state.recipient);
  }

  function renderEmailList() {
    const box = $("emailList");
    box.textContent = "";

    const titleMap = {
      all: "Semua Email Masuk",
      unread: "Belum Dibaca",
      otp: "Email Berisi OTP",
      outbound: "Email Terkirim",
    };
    $("listTitle").textContent = state.recipient
      ? state.recipient
      : (titleMap[state.filter] || "Inbox") + " (" + state.total + ")";

    if (!state.emails.length) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      const p = document.createElement("p");
      p.className = "muted";
      p.textContent = "Tidak ada email ditemukan.";
      empty.appendChild(p);
      box.appendChild(empty);
    } else {
      for (const item of state.emails) {
        const card = document.createElement("div");
        card.className =
          "email-card" +
          (!item.is_read && item.direction === "inbound" ? " unread" : "") +
          (state.selectedId === item.id ? " selected" : "");

        const top = document.createElement("div");
        top.className = "email-row-top";
        const sender = document.createElement("span");
        sender.className = "email-sender";
        sender.textContent = item.direction === "outbound"
          ? "Ke: " + item.recipient
          : (item.sender_name || item.sender);
        const ts = document.createElement("span");
        ts.className = "email-time";
        ts.textContent = formatTime(item.created_at);
        top.append(sender, ts);

        const subj = document.createElement("div");
        subj.className = "email-subject";
        subj.textContent = item.subject || "(No Subject)";

        const snip = document.createElement("div");
        snip.className = "email-snippet";
        snip.textContent = item.snippet || "(tanpa teks)";

        const tags = document.createElement("div");
        tags.className = "email-tags";
        const addr = document.createElement("span");
        addr.className = "addr-chip";
        addr.textContent = item.direction === "outbound" ? "Dari: " + item.sender : item.recipient;
        tags.appendChild(addr);

        if (item.otp_code) {
          const otpBtn = document.createElement("button");
          otpBtn.type = "button";
          otpBtn.className = "otp-chip";
          otpBtn.textContent = "🔑 " + item.otp_code;
          otpBtn.title = "Klik untuk salin kode OTP";
          otpBtn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            copyText(item.otp_code, "OTP disalin");
          });
          tags.appendChild(otpBtn);
        }

        card.append(top, subj, snip, tags);
        card.addEventListener("click", () => openEmail(item.id));
        box.appendChild(card);
      }
    }

    const hasPages = state.total > state.limit;
    $("paginationBar").classList.toggle("hidden", !hasPages);
    if (hasPages) {
      const page = Math.floor(state.offset / state.limit) + 1;
      const pages = Math.ceil(state.total / state.limit);
      $("pageInfo").textContent = "Halaman " + page + " / " + pages;
      $("prevPageBtn").disabled = state.offset <= 0;
      $("nextPageBtn").disabled = state.offset + state.limit >= state.total;
    }
  }

  function renderEmailDetail(email) {
    state.selectedEmail = email;
    $("readerPane").classList.remove("empty");
    $("readerPane").classList.add("mobile-open");
    $("readerEmpty").classList.add("hidden");
    $("readerContent").classList.remove("hidden");

    $("detailSubject").textContent = email.subject || "(No Subject)";
    $("detailFrom").textContent = email.sender_name ? email.sender_name + " <" + email.sender + ">" : email.sender;
    $("detailTo").textContent = email.recipient;
    $("detailDate").textContent = new Date(email.created_at).toLocaleString();
    $("toggleReadBtn").textContent = email.is_read ? "Tandai Belum Dibaca" : "Tandai Dibaca";

    if (email.otp_code) {
      $("otpBanner").classList.remove("hidden");
      $("otpCodeText").textContent = email.otp_code;
    } else {
      $("otpBanner").classList.add("hidden");
    }

    const attachments = email.attachments || [];
    if (attachments.length > 0) {
      $("detailAttachRow").classList.remove("hidden");
      $("detailAttachments").textContent = attachments.map((a) => a.filename + " (" + Math.ceil((a.size || 0) / 1024) + " KB)").join(", ");
    } else {
      $("detailAttachRow").classList.add("hidden");
    }

    const hasHtml = Boolean(email.html_body && email.html_body.trim());
    $("emailTextView").textContent = email.text_body || "(Tidak ada versi teks polos)";
    $("emailHtmlFrame").srcdoc = hasHtml
      ? email.html_body
      : "<pre style='font-family:system-ui,sans-serif;white-space:pre-wrap;padding:12px'>" +
        (email.text_body || "").replace(/&/g, "&amp;").replace(/</g, "&lt;") +
        "</pre>";

    setReaderTab(hasHtml ? "html" : "text");
  }

  function setReaderTab(mode) {
    const isHtml = mode === "html";
    $("tabHtml").classList.toggle("active", isHtml);
    $("tabText").classList.toggle("active", !isHtml);
    $("htmlViewerWrap").classList.toggle("hidden", !isHtml);
    $("emailTextView").classList.toggle("hidden", isHtml);
  }

  async function loadEmails() {
    const params = new URLSearchParams();
    params.set("limit", String(state.limit));
    params.set("offset", String(state.offset));
    if (state.q) params.set("q", state.q);
    if (state.recipient) params.set("recipient", state.recipient);
    if (state.filter === "unread") params.set("unread", "1");
    if (state.filter === "otp") params.set("otp", "1");
    if (state.filter === "outbound") params.set("direction", "outbound");
    else params.set("direction", "inbound");

    const [listData, addrData] = await Promise.all([
      api("/api/emails?" + params.toString()),
      api("/api/addresses"),
    ]);
    state.emails = listData.items || [];
    state.total = listData.total || 0;
    state.addresses = addrData.addresses || [];
    renderAddresses();
    renderEmailList();
  }

  async function openEmail(id) {
    state.selectedId = id;
    renderEmailList();
    const data = await api("/api/emails/" + encodeURIComponent(id));
    renderEmailDetail(data.email);
    if (!data.email.is_read && data.email.direction === "inbound") {
      await api("/api/emails/" + encodeURIComponent(id) + "/read", {
        method: "PATCH",
        body: JSON.stringify({ is_read: true }),
      });
      data.email.is_read = true;
      $("toggleReadBtn").textContent = "Tandai Belum Dibaca";
      loadEmails();
    }
  }

  async function loadSettings() {
    const data = await api("/api/settings");
    state.settings = data.settings;
    state.channels = data.channels;
    state.allowlist = data.allowlist || [];

    $("modeBadge").textContent = state.settings.receive_mode === "allowlist" ? "Allowlist Only" : "Catch-All";
    $("receiveModeSelect").value = state.settings.receive_mode;
    $("retentionDaysInput").value = String(state.settings.retention_days);
    $("notifyEnabledInput").checked = Boolean(state.settings.notify_enabled);
    $("notifyOtpOnlyInput").checked = Boolean(state.settings.notify_otp_only);

    const ch = state.channels || {};
    $("channelStatus").textContent =
      "Channel aktif: Telegram (" + (ch.telegram ? "ON" : "OFF") +
      ") · Discord (" + (ch.discord ? "ON" : "OFF") +
      ") · Webhook (" + (ch.webhook ? "ON" : "OFF") +
      ") · Email Sending (" + (ch.email_sending ? "ON" : "OFF") + ")";

    const origin = window.location.origin;
    $("apiSnippet").textContent =
      "# Ambil OTP terbaru\\n" +
      'curl -H "Authorization: Bearer YOUR_API_KEY" "' + origin + '/api/otp/latest"\\n\\n' +
      "# Filter email berdasarkan alamat\\n" +
      'curl -H "Authorization: Bearer YOUR_API_KEY" "' + origin + '/api/emails?recipient=netflix@' + domain + '"';

    renderAllowlist();
  }

  function renderAllowlist() {
    const box = $("allowlistItems");
    box.textContent = "";
    if (!state.allowlist.length) {
      const p = document.createElement("p");
      p.className = "tiny muted";
      p.textContent = "Belum ada alamat terdaftar di allowlist.";
      box.appendChild(p);
      return;
    }
    for (const item of state.allowlist) {
      const row = document.createElement("div");
      row.className = "allow-row";
      const left = document.createElement("div");
      const addr = document.createElement("strong");
      addr.textContent = item.address;
      left.appendChild(addr);
      if (item.label) {
        const lbl = document.createElement("span");
        lbl.className = "tiny muted";
        lbl.textContent = " · " + item.label;
        left.appendChild(lbl);
      }
      const del = document.createElement("button");
      del.type = "button";
      del.className = "btn danger small";
      del.textContent = "Hapus";
      del.addEventListener("click", async () => {
        await api("/api/allowlist/" + encodeURIComponent(item.address), { method: "DELETE" });
        showToast("Alamat dihapus dari allowlist");
        await loadSettings();
      });
      row.append(left, del);
      box.appendChild(row);
    }
  }

  function generateRandomAlias() {
    const bytes = new Uint8Array(4);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    return "alias-" + hex;
  }

  // Event bindings
  $("themeBtn").addEventListener("click", toggleTheme);
  $("loginThemeBtn").addEventListener("click", toggleTheme);
  $("mobileMenuBtn").addEventListener("click", () => $("sidebar").classList.toggle("open"));
  $("backToListBtn").addEventListener("click", () => $("readerPane").classList.remove("mobile-open"));

  $("loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const alertEl = $("loginAlert");
    alertEl.classList.add("hidden");
    $("loginSubmitBtn").disabled = true;
    try {
      await api("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ password: $("passwordInput").value }),
      });
      showApp();
      await Promise.all([loadSettings(), loadEmails()]);
    } catch (err) {
      alertEl.textContent = err.message;
      alertEl.classList.remove("hidden");
    } finally {
      $("loginSubmitBtn").disabled = false;
    }
  });

  $("logoutBtn").addEventListener("click", async () => {
    try { await api("/api/auth/logout", { method: "POST" }); } catch {}
    showLogin();
  });

  $("refreshBtn").addEventListener("click", async () => {
    await loadEmails();
    showToast("Inbox diperbarui");
  });

  let searchTimer = null;
  $("searchInput").addEventListener("input", (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.q = e.target.value.trim();
      state.offset = 0;
      loadEmails();
    }, 260);
  });

  $("filterNav").addEventListener("click", (e) => {
    const btn = e.target.closest(".nav-item");
    if (!btn) return;
    for (const b of $("filterNav").querySelectorAll(".nav-item")) b.classList.remove("active");
    btn.classList.add("active");
    state.filter = btn.dataset.filter || "all";
    state.offset = 0;
    $("sidebar").classList.remove("open");
    loadEmails();
  });

  $("clearAddrBtn").addEventListener("click", () => {
    state.recipient = "";
    state.offset = 0;
    loadEmails();
  });

  $("prevPageBtn").addEventListener("click", () => {
    state.offset = Math.max(0, state.offset - state.limit);
    loadEmails();
  });
  $("nextPageBtn").addEventListener("click", () => {
    state.offset += state.limit;
    loadEmails();
  });

  $("markAllReadBtn").addEventListener("click", async () => {
    await api("/api/emails/mark-all-read", {
      method: "POST",
      body: JSON.stringify({ recipient: state.recipient || undefined }),
    });
    showToast("Semua email ditandai dibaca");
    await loadEmails();
  });

  $("genAliasBtn").addEventListener("click", () => {
    $("quickAliasInput").value = generateRandomAlias();
    $("aliasHint").textContent = $("quickAliasInput").value + "@" + domain;
  });

  $("quickAliasInput").addEventListener("input", () => {
    const v = $("quickAliasInput").value.trim().toLowerCase().replace(/[^a-z0-9._+-]/g, "");
    $("aliasHint").textContent = v ? v + "@" + domain : "";
  });

  $("copyAliasBtn").addEventListener("click", async () => {
    let raw = $("quickAliasInput").value.trim().toLowerCase().replace(/[^a-z0-9._+-]/g, "");
    if (!raw) {
      raw = generateRandomAlias();
      $("quickAliasInput").value = raw;
    }
    const full = raw.includes("@") ? raw : raw + "@" + domain;
    $("aliasHint").textContent = full;
    if (state.settings && state.settings.receive_mode === "allowlist") {
      try {
        await api("/api/allowlist", {
          method: "POST",
          body: JSON.stringify({ address: full, label: "Quick Alias" }),
        });
        await loadSettings();
      } catch {}
    }
    await copyText(full, "Alamat siap pakai");
  });

  $("copyOtpBtn").addEventListener("click", () => {
    if (state.selectedEmail?.otp_code) {
      copyText(state.selectedEmail.otp_code, "OTP disalin");
    }
  });

  $("tabHtml").addEventListener("click", () => setReaderTab("html"));
  $("tabText").addEventListener("click", () => setReaderTab("text"));

  $("toggleReadBtn").addEventListener("click", async () => {
    if (!state.selectedEmail) return;
    const nextRead = !state.selectedEmail.is_read;
    await api("/api/emails/" + encodeURIComponent(state.selectedEmail.id) + "/read", {
      method: "PATCH",
      body: JSON.stringify({ is_read: nextRead }),
    });
    state.selectedEmail.is_read = nextRead;
    $("toggleReadBtn").textContent = nextRead ? "Tandai Belum Dibaca" : "Tandai Dibaca";
    await loadEmails();
  });

  $("deleteEmailBtn").addEventListener("click", async () => {
    if (!state.selectedEmail) return;
    await api("/api/emails/" + encodeURIComponent(state.selectedEmail.id), { method: "DELETE" });
    state.selectedId = null;
    state.selectedEmail = null;
    $("readerContent").classList.add("hidden");
    $("readerEmpty").classList.remove("hidden");
    $("readerPane").classList.remove("mobile-open");
    showToast("Email dihapus");
    await loadEmails();
  });

  // Compose & Reply
  function openCompose(opts = {}) {
    $("composeTitle").textContent = opts.reply ? "Balas Email" : "Tulis Email Baru";
    $("composeFrom").value = opts.from || "hello@" + domain;
    $("composeTo").value = opts.to || "";
    $("composeSubject").value = opts.subject || "";
    $("composeBody").value = "";
    $("composeInReplyTo").value = opts.inReplyTo || "";
    $("composeModal").classList.remove("hidden");
  }
  $("composeBtn").addEventListener("click", () => openCompose());
  $("replyBtn").addEventListener("click", () => {
    if (!state.selectedEmail) return;
    const e = state.selectedEmail;
    const subj = e.subject.toLowerCase().startsWith("re:") ? e.subject : "Re: " + e.subject;
    openCompose({
      reply: true,
      from: e.direction === "inbound" ? e.recipient : e.sender,
      to: e.direction === "inbound" ? e.sender : e.recipient,
      subject: subj,
      inReplyTo: e.message_id || "",
    });
  });
  $("closeComposeBtn").addEventListener("click", () => $("composeModal").classList.add("hidden"));
  $("cancelComposeBtn").addEventListener("click", () => $("composeModal").classList.add("hidden"));

  $("composeForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("sendEmailSubmitBtn").disabled = true;
    try {
      await api("/api/emails/send", {
        method: "POST",
        body: JSON.stringify({
          from: $("composeFrom").value.trim(),
          to: $("composeTo").value.trim(),
          subject: $("composeSubject").value.trim(),
          text: $("composeBody").value,
          in_reply_to: $("composeInReplyTo").value || undefined,
        }),
      });
      $("composeModal").classList.add("hidden");
      showToast("Email berhasil dikirim!");
      await loadEmails();
    } catch (err) {
      showToast(err.message);
    } finally {
      $("sendEmailSubmitBtn").disabled = false;
    }
  });

  // Settings modal
  $("settingsBtn").addEventListener("click", async () => {
    await loadSettings();
    $("settingsModal").classList.remove("hidden");
  });
  $("closeSettingsBtn").addEventListener("click", () => $("settingsModal").classList.add("hidden"));

  $("settingsForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api("/api/settings", {
        method: "PUT",
        body: JSON.stringify({
          receive_mode: $("receiveModeSelect").value,
          retention_days: Number($("retentionDaysInput").value) || 30,
          notify_enabled: $("notifyEnabledInput").checked,
          notify_otp_only: $("notifyOtpOnlyInput").checked,
        }),
      });
      showToast("Pengaturan disimpan");
      await loadSettings();
    } catch (err) {
      showToast(err.message);
    }
  });

  $("allowlistForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api("/api/allowlist", {
        method: "POST",
        body: JSON.stringify({
          address: $("allowAddrInput").value.trim(),
          label: $("allowLabelInput").value.trim(),
        }),
      });
      $("allowAddrInput").value = "";
      $("allowLabelInput").value = "";
      showToast("Alamat ditambahkan ke allowlist");
      await loadSettings();
    } catch (err) {
      showToast(err.message);
    }
  });

  // Bootstrap session check
  (async () => {
    try {
      const me = await api("/api/auth/me");
      if (me.authenticated) {
        showApp();
        await Promise.all([loadSettings(), loadEmails()]);
      } else {
        showLogin();
      }
    } catch {
      showLogin();
    }
  })();
})();
`;
