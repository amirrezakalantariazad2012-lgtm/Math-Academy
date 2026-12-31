#!/usr/bin/env bash
# update.sh — آپدیت یک‌دستوری «آموزشگاه ریاضی هوشمند» روی سرور (راند ۴)
#
#   bash deploy/update.sh            # بکاپ DB ← git pull ← وابستگی ← مهاجرت/سید ← ری‌استارت ← بررسی نسخه
#   bash deploy/update.sh --check    # فقط نمایش نسخهٔ فعلی سرور و دیتابیس
#   bash deploy/update.sh --no-pull  # بدون git pull (کد با rsync آمده)
#
# تنظیم با متغیر محیطی: APP_DIR, SERVICE (پیش‌فرض smart-math.service؛
# خالی یعنی بدون systemd), HEALTH_URL (پیش‌فرض http://127.0.0.1:18050)،
# BACKUP_DIR (پیش‌فرض $APP_DIR/backups)، BRANCH (پیش‌فرض main).
# اسکریپت idempotent است: اجرای دوباره‌اش بی‌خطر است و دادهٔ کاربر را
# هرگز پاک نمی‌کند (مهاجرت افزودنی + سید upsert داخل خود برنامه‌اند).
set -euo pipefail

APP_DIR="${APP_DIR:-$(cd "$(dirname "$0")/.." && pwd)}"
SERVICE="${SERVICE-smart-math.service}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:18050}"
BACKUP_DIR="${BACKUP_DIR:-$APP_DIR/backups}"
BRANCH="${BRANCH:-main}"
MODE="${1:-update}"
cd "$APP_DIR"

say() { printf '\033[1;34m▸\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

[ -f backend/app.py ] || die "APP_DIR اشتباه است: $APP_DIR"
PY=""
for cand in .venv/bin/python venv/bin/python; do
  [ -x "$cand" ] && PY="$cand" && break
done
[ -n "$PY" ] || PY="$(command -v python3 || true)"
[ -n "$PY" ] || die "python3 یافت نشد"

# متغیرهای محیطی سرور (.env) — بدون چاپ هیچ مقداری
if [ -f .env ]; then set -a; . ./.env; set +a; fi
if [ -n "${DATABASE_URL:-}" ] && [ -z "${APP_RUNTIME_MODE:-}" ]; then
  export APP_RUNTIME_MODE=server
fi

show_version() {
  say "نسخهٔ در حال اجرا ($HEALTH_URL/api/version):"
  curl -sf -m 8 "$HEALTH_URL/api/version" || echo "  (سرو پاسخ نمی‌دهد)"
  echo
}

if [ "$MODE" = "--check" ]; then
  show_version
  say "SHA کد روی دیسک: $(cat .deploy-sha 2>/dev/null || git rev-parse HEAD 2>/dev/null || echo unknown)"
  exit 0
fi

# قفل: دو آپدیت هم‌زمان نه
exec 9>"/tmp/smart-math-update.lock"
flock -n 9 || die "یک آپدیت دیگر در حال اجراست"

OLD_SHA="$(cat .deploy-sha 2>/dev/null || git rev-parse HEAD 2>/dev/null || echo unknown)"
say "شروع آپدیت — SHA فعلی: ${OLD_SHA:0:10}"

# ── ۱) بکاپ دیتابیس قبل از هر تغییری ──────────────────────────
mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
if [ -n "${DATABASE_URL:-}" ]; then
  if command -v pg_dump >/dev/null 2>&1; then
    say "بکاپ PostgreSQL…"
    pg_dump "$DATABASE_URL" | gzip > "$BACKUP_DIR/db-$STAMP.sql.gz" \
      || die "pg_dump شکست خورد؛ آپدیت متوقف شد (دیتابیس دست‌نخورده است)"
  else
    say "هشدار: pg_dump نیست؛ بدون بکاپ ادامه می‌دهیم (apt install postgresql-client)"
  fi
else
  SQLITE_FILE="${LOCAL_SQLITE_PATH:-desktop/local.db}"
  if [ -f "$SQLITE_FILE" ]; then
    say "بکاپ SQLite ($SQLITE_FILE)…"
    cp "$SQLITE_FILE" "$BACKUP_DIR/db-$STAMP.sqlite"
  fi
fi
# فقط ۱۰ بکاپ آخر بماند
ls -1t "$BACKUP_DIR"/db-* 2>/dev/null | tail -n +11 | xargs -r rm -f

# ── ۲) گرفتن کد تازه ──────────────────────────────────────────
if [ "$MODE" != "--no-pull" ] && [ -d .git ]; then
  say "git pull ($BRANCH)…"
  git fetch origin "$BRANCH"
  # فقط fast-forward؛ تغییر محلی روی سرور نباید بی‌صدا له شود
  git merge --ff-only "origin/$BRANCH" \
    || die "fast-forward ممکن نیست؛ روی سرور تغییر محلی هست. اول آن را بررسی کنید (git status)"
elif [ "$MODE" != "--no-pull" ]; then
  say "پوشهٔ .git نیست؛ فرض بر این است که کد با rsync آمده (--no-pull)"
fi
NEW_SHA="$(git rev-parse HEAD 2>/dev/null || echo "$OLD_SHA")"
printf '%s\n' "$NEW_SHA" > .deploy-sha
export APP_GIT_SHA="$NEW_SHA"
say "SHA تازه: ${NEW_SHA:0:10}"

# ── ۳) وابستگی‌ها (فقط اگر requirements عوض شده یا venv نیست) ──
REQ_HASH_FILE=".requirements.sha256"
REQ_HASH="$(sha256sum requirements.txt | awk '{print $1}')"
if [ ! -x ".venv/bin/python" ] && [ ! -x "venv/bin/python" ]; then
  say "ساخت venv…"
  python3 -m venv .venv
  PY=".venv/bin/python"
fi
if [ "$(cat "$REQ_HASH_FILE" 2>/dev/null || true)" != "$REQ_HASH" ]; then
  say "نصب وابستگی‌ها…"
  "$PY" -m pip install -q --disable-pip-version-check -r requirements.txt \
    || die "pip install شکست خورد؛ سرو قدیمی هنوز در حال اجراست"
  printf '%s\n' "$REQ_HASH" > "$REQ_HASH_FILE"
fi

# ── ۴) مهاجرت اسکیما + سید محتوا (افزودنی/upsert، قبل از ری‌استارت) ──
say "مهاجرت دیتابیس + سید محتوا…"
"$PY" -m backend.migrations || die "مهاجرت شکست خورد؛ از بکاپ $BACKUP_DIR می‌شود برگشت"
"$PY" -c "from backend.seed import seed_questions, seed_status; print('questions:', seed_questions()); print(seed_status())" \
  || die "سید شکست خورد؛ از بکاپ $BACKUP_DIR می‌شود برگشت"

# ── ۵) ری‌استارت سرویس ────────────────────────────────────────
if [ -n "$SERVICE" ]; then
  say "ری‌استارت $SERVICE…"
  if ! sudo -n systemctl restart "$SERVICE" 2>/dev/null; then
    systemctl restart "$SERVICE" || die "ری‌استارت $SERVICE ممکن نشد (sudo لازم است؟)"
  fi
else
  say "SERVICE خالی است؛ ری‌استارت دستی با خودتان (مثلاً bash deploy_one.sh)"
fi

# ── ۶) اثبات آپدیت: آماده + نسخه ──────────────────────────────
say "منتظر آماده‌شدن سرو…"
for _ in $(seq 1 30); do
  if curl -sf -m 5 "$HEALTH_URL/api/ready" 2>/dev/null | grep -q '"ready": *true'; then
    say "سرو آماده است ✔"
    show_version
    say "آپدیت تمام شد: ${OLD_SHA:0:10} ← ${NEW_SHA:0:10} (بکاپ: $BACKUP_DIR)"
    exit 0
  fi
  sleep 2
done
die "سرو پس از ۶۰ ثانیه آماده نشد؛ لاگ: journalctl -u ${SERVICE:-smart-math} -n 50 — بکاپ در $BACKUP_DIR هست"
