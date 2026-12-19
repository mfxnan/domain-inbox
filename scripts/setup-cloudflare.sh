#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: ./scripts/setup-cloudflare.sh <domain.com> [--enable-sending]"
  exit 1
fi

DOMAIN="$1"
ENABLE_SENDING="${2:-}"
WORKER_NAME="domain-inbox"
DB_NAME="domain-inbox-db"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "=== 1. Check Wrangler Auth ==="
npx wrangler whoami || npx wrangler login

echo "=== 2. Create D1 Database ($DB_NAME) ==="
D1_OUT="$(npx wrangler d1 create "$DB_NAME" 2>&1 || true)"
echo "$D1_OUT"

DB_ID="$(echo "$D1_OUT" | grep -Eo '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' | head -n 1 || true)"
if [[ -n "$DB_ID" ]]; then
  echo "Updating wrangler.jsonc with database_id=$DB_ID and MAIL_DOMAIN=$DOMAIN"
  node -e '
    const fs = require("fs");
    let raw = fs.readFileSync("wrangler.jsonc", "utf8");
    raw = raw.replace(/"database_id":\s*"[^"]+"/, `"database_id": "${process.argv[1]}"`);
    raw = raw.replace(/"MAIL_DOMAIN":\s*"[^"]+"/, `"MAIL_DOMAIN": "${process.argv[2]}"`);
    fs.writeFileSync("wrangler.jsonc", raw, "utf8");
  ' "$DB_ID" "$DOMAIN"
fi

echo "=== 3. Apply Remote D1 Migrations ==="
npx wrangler d1 migrations apply "$DB_NAME" --remote

echo "=== 4. Configure Secrets ==="
echo "Enter INBOX_PASSWORD:"
npx wrangler secret put INBOX_PASSWORD

SESSION_SECRET="$(node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))')"
API_KEY="di_$(node -e 'console.log(require("crypto").randomBytes(24).toString("hex"))')"

printf "%s" "$SESSION_SECRET" | npx wrangler secret put SESSION_SECRET
printf "%s" "$API_KEY" | npx wrangler secret put API_KEY
echo "SAVE THIS API_KEY (shown once): $API_KEY"

echo "=== 5. Deploy Worker ==="
npx wrangler deploy

echo "=== 6. Enable Email Routing ==="
npx wrangler email routing enable "$DOMAIN"
echo "Set Catch-All in Cloudflare Dashboard -> Email -> Email Routing -> Routing Rules -> Send to Worker ($WORKER_NAME)."

if [[ "$ENABLE_SENDING" == "--enable-sending" ]]; then
  echo "=== 7. Enable Email Sending ==="
  npx wrangler email sending enable "$DOMAIN"
  npx wrangler email sending dns get "$DOMAIN"
fi

echo "Done!"
