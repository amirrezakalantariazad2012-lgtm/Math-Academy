#!/usr/bin/env bash
# sync_math_academy.sh — سینک خودکار سرور با GitHub (cron، هر ۵ دقیقه)
#
# راند ۴ — رفع علت‌های «آپدیت روی سرور اعمال نمی‌شد»:
#  ۱) rsync حالا --delete دارد: فایلی که در GitHub حذف شده روی سرور هم
#     حذف می‌شود (قبلاً ماژول‌های قدیمی می‌ماندند). فایل‌های محافظت‌شده
#     (.env، دیتابیس، آپلودها، بکاپ‌ها، PDF کتاب‌ها) exclude هستند و
#     rsync فایل excludeشده را حذف نمی‌کند.
#  ۲) SHA فقط بعد از ری‌استارت موفق + /api/ready سالم ثبت می‌شود؛ اگر
#     هر مرحله شکست بخورد، اجرای بعدی cron دوباره تلاش می‌کند (قبلاً
#     SHA زود ثبت می‌شد و آپدیتِ شکست‌خورده برای همیشه «انجام‌شده» بود).
#  ۳) قبل از آپدیت از دیتابیس بکاپ گرفته می‌شود و مهاجرت/سید (افزودنی و
#     upsert، بدون پاک‌کردن دادهٔ کاربر) قبل از ری‌استارت اجرا می‌شود.
#  ۴) .deploy-sha در پوشهٔ برنامه نوشته می‌شود تا /api/version دقیقاً
#     بگوید چه کامتی در حال اجراست.
set -euo pipefail

REPO_URL="${MATH_ACADEMY_REPO_URL:-https://github.com/amirrezakalantariazad2012-lgtm/Math-Academy.git}"
BRANCH="${MATH_ACADEMY_BRANCH:-main}"
MIRROR="${MATH_ACADEMY_MIRROR:-/home/mp/.math-academy-mirror}"
APP_DIR="${MATH_ACADEMY_APP_DIR:-/home/mp/math-desktop-app}"
STATE_FILE="${MATH_ACADEMY_STATE_FILE:-/home/mp/.math-academy-last-sha}"
LOG_FILE="${MATH_ACADEMY_LOG_FILE:-/home/mp/math_sync.log}"
LOCK_FILE="${MATH_ACADEMY_LOCK_FILE:-/home/mp/.math-academy-sync.lock}"
SERVICE="${MATH_ACADEMY_SERVICE:-smart-math.service}"
HEALTH_URL="${MATH_ACADEMY_HEALTH_URL:-http://127.0.0.1:18050}"
BACKUP_DIR="${MATH_ACADEMY_BACKUP_DIR:-$APP_DIR/backups}"
VENV_PY="$APP_DIR/.venv/bin/python"
VENV_PIP="$APP_DIR/.venv/bin/pip"

exec 9>"$LOCK_FILE"
flock -n 9 || exit 0

ts() { date '+%Y-%m-%d %H:%M:%S'; }
log() { echo "[$(ts)] $*" >> "$LOG_FILE"; }

if [ ! -d "$MIRROR/.git" ]; then
    log "Initializing mirror from $REPO_URL"
    git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$MIRROR" >> "$LOG_FILE" 2>&1
    # برخلاف نسخهٔ قدیمی، همین اجرا هم سینک می‌کند (نه فقط کلون).
fi

git -C "$MIRROR" fetch --depth 1 origin "$BRANCH" >> "$LOG_FILE" 2>&1
REMOTE_SHA="$(git -C "$MIRROR" rev-parse FETCH_HEAD)"
LOCAL_SHA="$(cat "$STATE_FILE" 2>/dev/null || echo '')"

if [ "$REMOTE_SHA" = "$LOCAL_SHA" ] && [ -f "$APP_DIR/.deploy-sha" ]; then
    exit 0
fi

log "New commit detected: ${LOCAL_SHA:0:10} -> ${REMOTE_SHA:0:10}"
CHANGED_FILES="$(git -C "$MIRROR" diff --name-only "$LOCAL_SHA" "$REMOTE_SHA" 2>/dev/null || echo 'all')"
git -C "$MIRROR" reset --hard "$REMOTE_SHA" >> "$LOG_FILE" 2>&1

# ── بکاپ دیتابیس قبل از تغییر ─────────────────────────────────
mkdir -p "$BACKUP_DIR"
if [ -f "$APP_DIR/.env" ]; then
    # فقط DATABASE_URL را می‌خوانیم؛ مقدارش هرگز چاپ/لاگ نمی‌شود.
    DATABASE_URL="$(grep -E '^DATABASE_URL=' "$APP_DIR/.env" | tail -1 | cut -d= -f2- || true)"
    if [ -n "${DATABASE_URL:-}" ] && command -v pg_dump >/dev/null 2>&1; then
        STAMP="$(date +%Y%m%d-%H%M%S)"
        if pg_dump "$DATABASE_URL" 2>>"$LOG_FILE" | gzip > "$BACKUP_DIR/db-$STAMP.sql.gz"; then
            log "DB backup: $BACKUP_DIR/db-$STAMP.sql.gz"
            ls -1t "$BACKUP_DIR"/db-* 2>/dev/null | tail -n +11 | xargs -r rm -f
        else
            log "ERROR: pg_dump failed; aborting update (nothing changed)"
            exit 1
        fi
    fi
fi

# ── سینک کد (با حذف فایل‌های حذف‌شده در گیت) ──────────────────
rsync -a --checksum --delete \
    --exclude='.git/' \
    --exclude='.env' \
    --exclude='.env.*' \
    --exclude='.venv/' \
    --exclude='venv/' \
    --exclude='__pycache__/' \
    --exclude='.pytest_cache/' \
    --exclude='uploads/' \
    --exclude='data/uploads/' \
    --exclude='data/task_attachments/' \
    --exclude='data/task_submissions/' \
    --exclude='logs/' \
    --exclude='backups/' \
    --exclude='*.db' \
    --exclude='*.db-*' \
    --exclude='*.sqlite*' \
    --exclude='*.pyc' \
    --exclude='*.log' \
    --exclude='*.bak*' \
    --exclude='data/secret.key' \
    --exclude='data/.app_instance.lock' \
    --exclude='data/textbooks/*.pdf' \
    --exclude='.deploy-sha' \
    --exclude='.requirements.sha256' \
    "$MIRROR/" "$APP_DIR/" >> "$LOG_FILE" 2>&1
printf '%s\n' "$REMOTE_SHA" > "$APP_DIR/.deploy-sha"
log "Synced ${REMOTE_SHA:0:10} to $APP_DIR"

# ── وابستگی‌ها ────────────────────────────────────────────────
if { [ "$CHANGED_FILES" = "all" ] || echo "$CHANGED_FILES" | grep -qx 'requirements.txt'; } \
   && [ -x "$VENV_PIP" ]; then
    log "requirements.txt changed -> installing dependencies"
    if ! "$VENV_PIP" install -r "$APP_DIR/requirements.txt" >> "$LOG_FILE" 2>&1; then
        log "ERROR: pip install failed; NOT marking $REMOTE_SHA as deployed (will retry)"
        exit 1
    fi
fi

# ── مهاجرت + سید قبل از ری‌استارت (افزودنی/upsert) ────────────
if [ -x "$VENV_PY" ]; then
    log "Running migrations + content seed"
    if ! (cd "$APP_DIR" && set -a && [ -f .env ] && . ./.env; set +a; \
          export APP_RUNTIME_MODE="${APP_RUNTIME_MODE:-server}"; \
          "$VENV_PY" -m backend.migrations && \
          "$VENV_PY" -c "from backend.seed import seed_questions; print('questions:', seed_questions())") \
          >> "$LOG_FILE" 2>&1; then
        log "ERROR: migration/seed failed; NOT restarting, NOT marking deployed (will retry). Backup in $BACKUP_DIR"
        exit 1
    fi
fi

# ── ری‌استارت + اثبات سلامت؛ فقط آن‌وقت SHA ثبت می‌شود ────────
if sudo -n systemctl restart "$SERVICE" >> "$LOG_FILE" 2>&1; then
    for _ in $(seq 1 30); do
        if curl -sf -m 5 "$HEALTH_URL/api/ready" 2>/dev/null | grep -q '"ready": *true'; then
            echo "$REMOTE_SHA" > "$STATE_FILE"
            VERSION_JSON="$(curl -sf -m 5 "$HEALTH_URL/api/version" 2>/dev/null || echo '{}')"
            log "Service restarted and ready; deployed ${REMOTE_SHA:0:10}; /api/version: $VERSION_JSON"
            exit 0
        fi
        sleep 2
    done
    log "ERROR: service restarted but /api/ready not ready in 60s; NOT marking deployed (will retry)"
    exit 1
else
    log "ERROR: failed to restart $SERVICE; NOT marking deployed (will retry)"
    exit 1
fi
