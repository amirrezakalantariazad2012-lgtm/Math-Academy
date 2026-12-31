# Server Deployment & Auto-Sync Config

This directory contains sanitized templates for the live server (no secrets, tokens, or `.env` values):

- `sync_math_academy.sh` — Pulls `main` from `amirrezakalantariazad2012-lgtm/Math-Academy` every 5 minutes via cron, safely preserves `.env`, `data/secret.key`, `*.db`, `uploads/`, and textbook PDFs, reinstalls dependencies if `requirements.txt` changes, restarts `smart-math.service`, and checks `/api/ready`.
- `auto-update-xray.timer` — Runs `auto-update-xray.service` every **5 minutes** to keep the Telegram/GitHub VLESS Reality proxy (`127.0.0.1:10808`) updated and healthy.
- `smart-math.service` — Systemd unit running Gunicorn on `127.0.0.1:18050` behind Tailscale Serve (with valid Let's Encrypt TLS certificate).

## Backup Repository
- Private backup repo: `Mohammadparsasharififard/math-desktop-app`
- Live sync repo: `amirrezakalantariazad2012-lgtm/Math-Academy`
