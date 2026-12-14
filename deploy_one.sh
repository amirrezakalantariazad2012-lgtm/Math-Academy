#!/usr/bin/env bash
# deploy_one.sh — استقرار یک‌دستوری «آموزشگاه ریاضی هوشمند» روی سرور لینوکسی
# استفاده:  bash deploy_one.sh            (راه‌اندازی + سرو در پس‌زمینه)
#           bash deploy_one.sh --check    (فقط بررسی پیش‌نیازها)
#           bash deploy_one.sh --stop     (توقف سرو)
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
export SECRET_KEY="${SECRET_KEY:-$(head -c 32 /dev/urandom | base64 | tr -d '/+=')}"
export JWT_SECRET="${JWT_SECRET:-$(head -c 32 /dev/urandom | base64 | tr -d '/+=')}"
export ADMIN_USERNAME="${ADMIN_USERNAME:-admin}"
export ADMIN_PASSWORD="${ADMIN_PASSWORD:-}"
export FLASK_ENV="${FLASK_ENV:-production}"
export LOG_LEVEL="${LOG_LEVEL:-INFO}"
mkdir -p data/uploads data/task_attachments data/task_submissions frontend/assets/icons

# ── ۴) مود/serv ───────────────────────────────────────────────
if [ "$MODE" = "--stop" ]; then
  pkill -f "backend.app" 2>/dev/null || true
  say "سرو متوقف شد."; exit 0
fi

pkill -f "backend.app" 2>/dev/null || true; sleep 1
say "راه‌اندازی روی پورت $PORT…"
nohup "$VENV_DIR/bin/python" -I -c \
  "import sys; sys.path.insert(0,'.'); import backend.app; backend.app.app.run(host='0.0.0.0', port=$PORT)" \
  > /tmp/smartmath.log 2>&1 &
echo $! > /tmp/smartmath.pid

for i in $(seq 1 30); do
  sleep 2
  if curl -sf "http://127.0.0.1:$PORT/api/ready" >/dev/null 2>&1; then
    say "سرو آماده است: http://127.0.0.1:$PORT  (PID $(cat /tmp/smartmath.pid))"
    say "گزارش: /tmp/smartmath.log — توقف: bash deploy_one.sh --stop"
    exit 0
  fi
done
tail -20 /tmp/smartmath.log || true
die "سرو پس از ۶۰ ثانیه آماده نشد — لاگ بالا"
