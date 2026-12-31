# راهنمای انتقال به سرور (deploy)
**آموزشگاه ریاضی هوشمند — راند ۴۵ (2026-12-10)**

## ۱) پیش‌نیاز سرور
- لینوکس (اوبونتو ۲۰/۲۲/۲۴ یا مشابه)، ≥ ۱ گیگ رم، ≥ ۲ گیگ دیسک
- `python3 (≥3.10)`، `python3-venv`، `curl`
- دسترسی sudo فقط برای نصب بسته‌ها؛ خود سرو با کاربر عادی اجرا می‌شود

## ۲) انتقال کد
از پوشهٔ کد محلی (`work/proj/`) هر روشی که در دسترس است:
```bash
# با rsync (رایج‌ترین):
rsync -av --exclude venv --exclude 'desktop/*.db' --exclude 'data/*.db' \
      --exclude '__pycache__' --exclude '.env*' \
      ./proj/ user@SERVER:/opt/smart-math/
# یا git: روی سرور همان ریپو را checkout کنید؛ یا بستهٔ tar را باز کنید
```
پشتیبان‌های DB (backup_local_r45.db و data/*.db) را با خود نبرید —
بانک روی سرور از صفر seed می‌شود (۱۲٬۹۸۶ سؤال).

## ۳) استقرار یک‌دستوری
```bash
cd /opt/smart-math
bash deploy_one.sh --check     # بررسی پیش‌نیازها
sudo env ADMIN_PASSWORD='رمز-قوی-اینجا' bash deploy_one.sh
```
اسکریپت: venv می‌سازد، وابستگی‌ها را نصب می‌کند، SECRET_KEY تصادفی می‌گیرد،
سرو را روی پورت ۵۰۰۰ بالا می‌آورد و تا ۶۰ ثانیه `/api/ready` را چک می‌کند.
- توقف: `bash deploy_one.sh --stop`
- لاگ: `/tmp/smartmath.log`
- پورت دلخواه: `SMARTMATH_PORT=8000 bash deploy_one.sh`

## ۴) بعد از استقرار (الزامی)
1. اولین ورود ادمین با `ADMIN_USERNAME/ADMIN_PASSWORD` — **رمز را همان‌جا عوض کنید**.
2. پنل ادمین ← کارت تنظیمات AI: کلید OpenRouter (یا Gemini) را وارد کنید —
   کلیدها با Fernet رمزنگاری شده و با ماسک نمایش داده می‌شوند.
3. پنل ادمین ← کارت المپیاد: کلید روشن/خاموش و مدیریت هفته‌ها.
4. اگر دامنه/HTTPS دارید، سرو را پشت nginx/caddy بگذارید:
   ```
   location / { proxy_pass http://127.0.0.1:5000; proxy_set_header Host $host; }
   ```
   (sw.js از خود Flask سرو می‌شود و هدر Service-Worker-Allowed دارد — نیازی به کپی دستی نیست)

## ۵) در صورت مشکل
- لاگ: `tail -50 /tmp/smartmath.log`
- سلامت: `curl http://127.0.0.1:5000/api/ready` باید `ready:true` بدهد
- seed اجباری: `rm -f data/.questions_json.sha256` سپس ری‌استارت
- بازگردانی پشتیبان: فایل `data/backup_*.db` را جای `desktop/local.db` بگذارید
