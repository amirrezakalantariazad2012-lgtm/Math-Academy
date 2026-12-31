# Server Deployment & Auto-Sync Config

This directory contains sanitized templates for the live server (no secrets, tokens, or `.env` values).
Full Persian guide: [`docs/fa/DEPLOY.md`](../docs/fa/DEPLOY.md).

- `update.sh` — **Manual one-command update**: DB backup → `git pull --ff-only` → deps (only if `requirements.txt` changed) → migrations + content seed → `systemctl restart` → waits for `/api/ready` and prints `/api/version`. Idempotent; `--check` only shows the running version, `--no-pull` for rsync-delivered code.
- `sync_math_academy.sh` — Pulls `main` from `amirrezakalantariazad2012-lgtm/Math-Academy` every 5 minutes via cron. Round 4: rsync now uses `--delete` (files removed in git disappear on the server; `.env`, `data/secret.key`, `*.db`, uploads, backups and textbook PDFs are excluded and therefore preserved), backs up PostgreSQL first, reinstalls dependencies if `requirements.txt` changed, runs migrations + seed, restarts `smart-math.service`, and only records the deployed SHA **after** `/api/ready` is healthy — a failed update is retried on the next cron run instead of being marked done. Writes `.deploy-sha` so `/api/version` reports the exact commit.
- `auto-update-xray.timer` — Runs `auto-update-xray.service` every **5 minutes** to keep the Telegram/GitHub VLESS Reality proxy (`127.0.0.1:10808`) updated and healthy.
- `smart-math.service` — Systemd unit running Gunicorn on `127.0.0.1:18050` behind Tailscale Serve (with valid Let's Encrypt TLS certificate). Sets `APP_RUNTIME_MODE=server` explicitly and `FAIL_ON_DB_FAILURE=1`.

Verify any deploy with one command:

```bash
curl -s http://127.0.0.1:18050/api/version
# version / git_sha / schema_version_applied / content_version_applied / questions_count
```

## Backup Repository
- Private backup repo: `Mohammadparsasharififard/math-desktop-app`
- Live sync repo: `amirrezakalantariazad2012-lgtm/Math-Academy`
