#!/usr/bin/env bash
# deploy_one.sh — استقرار/آپدیت یک‌دستوری «آموزشگاه ریاضی هوشمند» (راند ۴)
# استفاده:  bash deploy_one.sh            (بکاپ + مهاجرت/سید + راه‌اندازی در پس‌زمینه)
#           bash deploy_one.sh --update   (همان بالا؛ برای آپدیت بعد از git pull)
#           bash deploy_one.sh --check    (فقط بررسی پیش‌نیازها)
#           bash deploy_one.sh --version  (نسخهٔ در حال اجرا از /api/version)
#           bash deploy_one.sh --stop     (توقف سرو)
# پیش‌فرض: تک‌سرور با SQLite. برای PostgreSQL در .env.deploy بگذارید:
#   APP_RUNTIME_MODE=server و DATABASE_URL=postgresql://…
# کلید AI فقط GEMINI_API_KEY در .env.deploy است (با آپدیت پاک نمی‌شود).
set -euo pipefail
cd "$(dirname "$0")"

APP_NAME="smart-math"
VENV_DIR="venv"
PORT="${SMARTMATH_PORT:-5000}"
MODE="${1:-run}"

say() { printf '\033[1;34m▸\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

# ── ۱) پیش‌نیازها ─────────────────────────────────────────────
[ -f backend/app.py ] || die "این اسکریپت باید از داخل پوشهٔ پروژه اجرا شود"
PYTHON_BIN="$(command -v python3 || true)"
[ -n "$PYTHON_BIN" ] || die "python3 یافت نشد (apt install python3 python3-venv)"
"$PYTHON_BIN" -c 'import sys; sys.exit(0 if sys.version_info >= (3,10) else 1)' \
  || die "پایتون ≥ 3.10 لازم است"

if [ "$MODE" = "--check" ]; then
  say "پیش‌نیازها OK — پایتون: $("$PYTHON_BIN" -V)"
  [ -f requirements.txt ] && say "requirements.txt: $(wc -l < requirements.txt) خط" || say "requirements.txt نیست (از فهرست پیش‌فرض نصب می‌شود)"
  exit 0
fi
if [ "$MODE" = "--version" ]; then
  curl -sf -m 8 "http://127.0.0.1:$PORT/api/version" || die "سرو روی پورت $PORT پاسخ نمی‌دهد"
  echo
  exit 0
fi

# ── ۲) محیط مجازی + وابستگی‌ها ───────────────────────────────
if [ ! -x "$VENV_DIR/bin/python" ]; then
  say "ساخت venv…"
  "$PYTHON_BIN" -m venv "$VENV_DIR" || { apt-get install -y python3-venv 2>/dev/null || true; "$PYTHON_BIN" -m venv "$VENV_DIR"; }
fi
if [ -f requirements.txt ]; then
  "$VENV_DIR/bin/pip" install -q --disable-pip-version-check -r requirements.txt
else
  # فهرست حداقلی اگر requirements.txt نبود
  "$VENV_DIR/bin/pip" install -q --disable-pip-version-check \
    flask werkzeug sympy requests cryptography gunicorn python-dotenv edge-tts aiohttp
fi

# ── ۳) متغیرهای محیطی (روی سرور واقعی حتماً تغییر دهید) ─────
# اسرار تولیدشده در .env.deploy (0600، gitignore شده) نگه داشته می‌شوند تا
# با هر استقرار عوض نشوند (قبلاً رمز ادمین هر بار ریست می‌شد).
ENV_FILE=".env.deploy"
if [ -f "$ENV_FILE" ]; then set -a; . "./$ENV_FILE"; set +a; fi
_gen_secret() { head -c 32 /dev/urandom | base64 | tr -d '/+='; }
SECRET_KEY="${SECRET_KEY:-$(_gen_secret)}"
JWT_SECRET="${JWT_SECRET:-$(_gen_secret)}"
ADMIN_USERNAME="${ADMIN_USERNAME:-admin}"
if [ -z "${ADMIN_PASSWORD:-}" ]; then
  ADMIN_PASSWORD="$(head -c 18 /dev/urandom | base64 | tr -d '/+=' | head -c 20)"
  say "رمز ادمین تولید شد (فقط همین یک بار نمایش داده می‌شود): $ADMIN_PASSWORD"
fi
export SECRET_KEY JWT_SECRET ADMIN_USERNAME ADMIN_PASSWORD
# بقیهٔ خط‌های .env.deploy (GEMINI_API_KEY، DATABASE_URL، …) حفظ می‌شوند؛
# قبلاً بازنویسی فایل آن‌ها را پاک می‌کرد و AI/دیتابیس بعد از آپدیت می‌پرید.
EXTRA_ENV=""
if [ -f "$ENV_FILE" ]; then
  EXTRA_ENV="$(grep -vE '^(SECRET_KEY|JWT_SECRET|ADMIN_USERNAME|ADMIN_PASSWORD)=' "$ENV_FILE" || true)"
fi
umask 077
{
  printf 'SECRET_KEY=%s\n' "$SECRET_KEY"
  printf 'JWT_SECRET=%s\n' "$JWT_SECRET"
  printf 'ADMIN_USERNAME=%s\n' "$ADMIN_USERNAME"
  printf 'ADMIN_PASSWORD=%s\n' "$ADMIN_PASSWORD"
  [ -n "$EXTRA_ENV" ] && printf '%s\n' "$EXTRA_ENV"
} > "$ENV_FILE"
chmod 600 "$ENV_FILE"
if [ -n "${DATABASE_URL:-}" ] && [ -z "${APP_RUNTIME_MODE:-}" ]; then
  export APP_RUNTIME_MODE=server
fi
export APP_RUNTIME_MODE="${APP_RUNTIME_MODE:-desktop}"
export FLASK_ENV="${FLASK_ENV:-production}"
export LOG_LEVEL="${LOG_LEVEL:-INFO}"
mkdir -p data/uploads data/task_attachments data/task_submissions frontend/assets/icons

# ── ۴) مود/serv ───────────────────────────────────────────────
stop_existing() {
  if [ -f /tmp/smartmath.pid ]; then
    kill "$(cat /tmp/smartmath.pid)" 2>/dev/null || true
    rm -f /tmp/smartmath.pid
    sleep 1
  fi
}
if [ "$MODE" = "--stop" ]; then
  stop_existing
  say "سرو متوقف شد."; exit 0
fi

stop_existing

# بکاپ دیتابیس + مهاجرت/سید قبل از بالا آمدن نسخهٔ تازه (idempotent)
mkdir -p backups
STAMP="$(date +%Y%m%d-%H%M%S)"
if [ -n "${DATABASE_URL:-}" ] && command -v pg_dump >/dev/null 2>&1; then
  pg_dump "$DATABASE_URL" | gzip > "backups/db-$STAMP.sql.gz" && say "بکاپ DB: backups/db-$STAMP.sql.gz"
elif [ -f "${LOCAL_SQLITE_PATH:-desktop/local.db}" ]; then
  cp "${LOCAL_SQLITE_PATH:-desktop/local.db}" "backups/db-$STAMP.sqlite"
  say "بکاپ DB: backups/db-$STAMP.sqlite"
fi
ls -1t backups/db-* 2>/dev/null | tail -n +11 | xargs -r rm -f
git rev-parse HEAD > .deploy-sha 2>/dev/null || true
say "مهاجرت دیتابیس + سید محتوا…"
"$VENV_DIR/bin/python" -m backend.migrations
"$VENV_DIR/bin/python" -c "from backend.seed import seed_questions; print('questions:', seed_questions())"

say "راه‌اندازی روی پورت $PORT…"
if [ -x "$VENV_DIR/bin/gunicorn" ]; then
  nohup "$VENV_DIR/bin/gunicorn" -w 1 --threads 24 --keep-alive 5 \
    --timeout 120 -b "0.0.0.0:$PORT" backend.app:app \
    > /tmp/smartmath.log 2>&1 &
else
  say "هشدار: gunicorn نیست؛ سرور توسعهٔ Flask اجرا می‌شود (برای تولید مناسب نیست)"
  nohup "$VENV_DIR/bin/python" -I -c \
    "import sys; sys.path.insert(0,'.'); import backend.app; backend.app.app.run(host='0.0.0.0', port=$PORT, threaded=True)" \
    > /tmp/smartmath.log 2>&1 &
fi
echo $! > /tmp/smartmath.pid

for i in $(seq 1 30); do
  sleep 2
  if curl -sf "http://127.0.0.1:$PORT/api/ready" 2>/dev/null | grep -q '"ready": *true'; then
    say "سرو آماده است: http://127.0.0.1:$PORT  (PID $(cat /tmp/smartmath.pid))"
    curl -sf "http://127.0.0.1:$PORT/api/version" || true; echo
    say "گزارش: /tmp/smartmath.log — توقف: bash deploy_one.sh --stop"
    exit 0
  fi
done
tail -20 /tmp/smartmath.log || true
die "سرو پس از ۶۰ ثانیه آماده نشد — لاگ بالا"
