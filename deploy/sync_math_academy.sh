#!/usr/bin/env bash
set -euo pipefail

REPO_URL="${MATH_ACADEMY_REPO_URL:-https://github.com/amirrezakalantariazad2012-lgtm/Math-Academy.git}"
BRANCH="${MATH_ACADEMY_BRANCH:-main}"
MIRROR="/home/mp/.math-academy-mirror"
APP_DIR="/home/mp/math-desktop-app"
STATE_FILE="/home/mp/.math-academy-last-sha"
LOG_FILE="/home/mp/math_sync.log"
LOCK_FILE="/home/mp/.math-academy-sync.lock"
VENV_PIP="$APP_DIR/.venv/bin/pip"

exec 9>"$LOCK_FILE"
flock -n 9 || exit 0

ts() { date '+%Y-%m-%d %H:%M:%S'; }

if [ ! -d "$MIRROR/.git" ]; then
    echo "[$(ts)] Initializing mirror from $REPO_URL" >> "$LOG_FILE"
    git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$MIRROR" >> "$LOG_FILE" 2>&1
    git -C "$MIRROR" rev-parse HEAD > "$STATE_FILE"
    echo "[$(ts)] Mirror initialized at $(cat "$STATE_FILE")" >> "$LOG_FILE"
    exit 0
fi

git -C "$MIRROR" fetch --depth 1 origin "$BRANCH" >> "$LOG_FILE" 2>&1
REMOTE_SHA="$(git -C "$MIRROR" rev-parse FETCH_HEAD)"
LOCAL_SHA="$(cat "$STATE_FILE" 2>/dev/null || echo '')"

if [ "$REMOTE_SHA" = "$LOCAL_SHA" ]; then
    exit 0
fi

echo "[$(ts)] New commit detected: ${LOCAL_SHA:0:10} -> ${REMOTE_SHA:0:10}" >> "$LOG_FILE"
CHANGED_FILES="$(git -C "$MIRROR" diff --name-only "$LOCAL_SHA" "$REMOTE_SHA" 2>/dev/null || echo 'all')"
git -C "$MIRROR" reset --hard "$REMOTE_SHA" >> "$LOG_FILE" 2>&1

rsync -a --checksum \
    --exclude='.git/' \
    --exclude='.env' \
    --exclude='.env.*' \
    --exclude='.venv/' \
    --exclude='__pycache__/' \
    --exclude='.pytest_cache/' \
    --exclude='uploads/' \
    --exclude='logs/' \
    --exclude='backups/' \
    --exclude='*.db' \
    --exclude='*.sqlite*' \
    --exclude='*.pyc' \
    --exclude='*.log' \
    --exclude='*.bak*' \
    --exclude='data/secret.key' \
    --exclude='data/.app_instance.lock' \
    --exclude='data/.questions_json.sha256' \
    --exclude='data/textbooks/*.pdf' \
    "$MIRROR/" "$APP_DIR/" >> "$LOG_FILE" 2>&1

# If requirements.txt changed, rebuild Python dependencies cleanly
if echo "$CHANGED_FILES" | grep -qx 'requirements.txt' && [ -x "$VENV_PIP" ]; then
    echo "[$(ts)] requirements.txt changed -> installing dependencies" >> "$LOG_FILE"
    "$VENV_PIP" install -r "$APP_DIR/requirements.txt" >> "$LOG_FILE" 2>&1 || echo "[$(ts)] WARN: pip install failed" >> "$LOG_FILE"
fi

echo "$REMOTE_SHA" > "$STATE_FILE"
echo "[$(ts)] Synced ${REMOTE_SHA:0:10} to $APP_DIR" >> "$LOG_FILE"

# Restart service and verify health
if sudo -n systemctl restart smart-math.service >> "$LOG_FILE" 2>&1; then
    sleep 3
    CODE="$(curl -s -o /dev/null -w '%{http_code}' -m 8 http://127.0.0.1:18050/api/ready || echo '000')"
    echo "[$(ts)] Service restarted; /api/ready -> HTTP $CODE" >> "$LOG_FILE"
else
    echo "[$(ts)] ERROR: failed to restart smart-math.service" >> "$LOG_FILE"
fi
