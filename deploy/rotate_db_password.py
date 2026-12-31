#!/usr/bin/env python3
"""چرخش رمز PostgreSQL سرور در یک دستور — بدون چاپ هیچ رمزی.

    python3 deploy/rotate_db_password.py            # چرخش واقعی + ری‌استارت + بررسی
    python3 deploy/rotate_db_password.py --dry-run  # فقط بررسی آمادگی، بدون تغییر

چه می‌کند: رمز قوی تازه می‌سازد، با اتصال فعلی (DATABASE_URL در .env)
رمز کاربر دیتابیس را عوض می‌کند، .env را اتمیک به‌روز می‌کند
(پشتیبان .env.bak-rotate با دسترسی 600)، سرویس را ری‌استارت و
/api/ready را بررسی می‌کند. اگر بررسی شکست بخورد، رمز و .env را
به حالت قبل برمی‌گرداند. رمز تازه هرگز چاپ یا لاگ نمی‌شود؛ فقط
داخل .env روی همان سرور می‌ماند.
"""
import os
import re
import secrets
import shutil
import subprocess
import sys
import time
import urllib.parse
import urllib.request

APP_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENV_PATH = os.path.join(APP_DIR, ".env")
SERVICE = os.environ.get("SERVICE", "smart-math.service")
HEALTH_URL = os.environ.get("HEALTH_URL", "http://127.0.0.1:18050")


def die(msg):
    print(f"✗ {msg}", file=sys.stderr)
    sys.exit(1)


def read_env(path):
    values = {}
    if os.path.exists(path):
        with open(path, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    key, _, val = line.partition("=")
                    values[key.strip()] = val.strip().strip("'\"")
    return values


def write_env_url(new_url):
    with open(ENV_PATH, encoding="utf-8") as fh:
        text = fh.read()
    if re.search(r"(?m)^DATABASE_URL=.*$", text):
        text = re.sub(r"(?m)^DATABASE_URL=.*$",
                      "DATABASE_URL=" + new_url, text, count=1)
    else:
        text = text.rstrip("\n") + "\nDATABASE_URL=" + new_url + "\n"
    tmp = ENV_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        fh.write(text)
    os.chmod(tmp, 0o600)
    os.replace(tmp, ENV_PATH)


def set_password(url, user, password):
    import psycopg2
    from psycopg2 import sql
    conn = psycopg2.connect(url, connect_timeout=10)
    conn.autocommit = True
    try:
        with conn.cursor() as cur:
            cur.execute(sql.SQL("ALTER USER {} WITH PASSWORD %s").format(
                sql.Identifier(user)), (password,))
    finally:
        conn.close()


def restart_and_check():
    if SERVICE:
        for cmd in (["sudo", "-n", "systemctl", "restart", SERVICE],
                    ["systemctl", "restart", SERVICE]):
            if subprocess.run(cmd, capture_output=True).returncode == 0:
                break
        else:
            return False
    for _ in range(30):
        try:
            with urllib.request.urlopen(HEALTH_URL + "/api/ready",
                                        timeout=5) as resp:
                if b'"ready": true' in resp.read() or resp.status == 200:
                    return True
        except Exception:
            pass
        time.sleep(2)
    return False


def main():
    dry = "--dry-run" in sys.argv
    env = read_env(ENV_PATH)
    url = env.get("DATABASE_URL") or os.environ.get("DATABASE_URL", "")
    if not url.startswith(("postgres://", "postgresql://")):
        die("DATABASE_URL پستگرسی در .env نیست؛ چرخش لازم نیست/ممکن نیست.")
    parts = urllib.parse.urlsplit(url)
    user = urllib.parse.unquote(parts.username or "")
    old_pw = urllib.parse.unquote(parts.password or "")
    if not user:
        die("نام کاربر دیتابیس در DATABASE_URL نیست.")
    try:
        import psycopg2  # noqa: F401
    except ImportError:
        die("psycopg2 نصب نیست؛ اول bash deploy/update.sh را بزنید.")
    # اتصال فعلی باید کار کند، وگرنه دست نمی‌زنیم
    try:
        import psycopg2
        psycopg2.connect(url, connect_timeout=10).close()
    except Exception as exc:
        die(f"اتصال فعلی به دیتابیس برقرار نشد ({type(exc).__name__})؛ "
            "هیچ تغییری داده نشد.")
    print(f"▸ اتصال فعلی سالم است (کاربر: {user})")
    if dry:
        print("▸ dry-run: همه‌چیز آماده است؛ بدون --dry-run چرخش انجام می‌شود.")
        return

    new_pw = secrets.token_urlsafe(32)
    netloc = f"{urllib.parse.quote(user, safe='')}:{urllib.parse.quote(new_pw, safe='')}@{parts.hostname}"
    if parts.port:
        netloc += f":{parts.port}"
    new_url = urllib.parse.urlunsplit(
        (parts.scheme, netloc, parts.path, parts.query, ""))

    shutil.copy2(ENV_PATH, ENV_PATH + ".bak-rotate")
    os.chmod(ENV_PATH + ".bak-rotate", 0o600)
    set_password(url, user, new_pw)
    write_env_url(new_url)
    print("▸ رمز دیتابیس عوض و .env به‌روز شد؛ ری‌استارت و بررسی…")
    if restart_and_check():
        print("✔ چرخش تمام شد؛ سرو با رمز تازه آماده است. "
              "رمز قدیمی دیگر کار نمی‌کند.")
        return
    print("✗ سرو آماده نشد؛ برگرداندن رمز و .env به حالت قبل…",
          file=sys.stderr)
    try:
        set_password(new_url, user, old_pw)
        shutil.copy2(ENV_PATH + ".bak-rotate", ENV_PATH)
        restart_and_check()
    except Exception:
        die("برگرداندن هم شکست خورد؛ پشتیبان در .env.bak-rotate است.")
    die("چرخش برگردانده شد؛ لاگ سرویس را بررسی کنید "
        f"(journalctl -u {SERVICE} -n 50).")


if __name__ == "__main__":
    main()
