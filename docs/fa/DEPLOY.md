# راهنمای استقرار و آپدیت سرور — آموزشگاه ریاضی هوشمند

راند ۴. این سند جواب سؤال «چرا روی سرور آپدیت اعمال نمی‌شد؟» و روش درست
آپدیت از این به بعد است.

## اول: اثبات اینکه چه نسخه‌ای در حال اجراست

```bash
curl -s http://127.0.0.1:18050/api/version
```

خروجی مهمش این‌هاست:

| فیلد | معنی |
|---|---|
| `version` | نسخهٔ برنامه (مثلاً `4.0.0`) |
| `git_sha` | کامیت دقیقِ در حال اجرا |
| `schema_version_applied` | نسخهٔ اسکیمای اعمال‌شده روی دیتابیس |
| `content_version_applied` | نسخهٔ محتوای سیدشده در دیتابیس |
| `questions_count` | تعداد سؤال‌های داخل دیتابیس |
| `asset_version` | هش فایل‌های فرانت (کش‌باستینگ) |
| `ready` | استارت‌آپ (مهاجرت+سید) تمام شده؟ |

اگر `git_sha` با آخرین کامیت گیت‌هاب یکی نیست، کد تازه به سرور نرسیده.
اگر یکی هست ولی `content_version_applied` قدیمی است، سید اجرا نشده
(لاگ سرویس را ببینید). سلامت کلی: `curl -s http://127.0.0.1:18050/api/health`

## چرا قبلاً سینک نمی‌شد؟ (علت‌ها و رفعشان)

1. **مهر سید فایل روی دیسک بود** (`data/.questions_json.sha256`): فایل
   همراه کد جابه‌جا می‌شد، پس سرور «هش تازه» می‌دید ولی دیتابیس سؤال
   قدیمی داشت و سید رد می‌شد. ← حالا مهر هش **داخل خود دیتابیس**
   (`app_settings`) است.
2. **سید با `DELETE` بود**: هر سید همهٔ سؤال‌ها را پاک و از نو می‌ساخت
   (idها عوض می‌شدند و ارجاع پیشرفت/آزمون می‌شکست). ← حالا **upsert**
   با کلید طبیعی (مبحث+متن): سؤال تازه اضافه، موجود با همان id به‌روز،
   حذف‌شده بازنشسته (`quality=0`) می‌شود. کاربر/XP/پیشرفت دست نمی‌خورد.
3. **اسکیما نسخه نداشت**: معلوم نبود دیتابیس روی کدام نسخه است. ← جدول
   `schema_migrations` + مهاجرت‌های افزودنی idempotent هنگام استارت‌آپ
   (`backend/migrations.py`)، برای SQLite و PostgreSQL.
4. **کش مرورگر/Service Worker**: HTML و اسِت قدیمی می‌ماند. ← HTML همیشه
   `no-cache`، URL اسِت‌ها `?v=<هش محتوا>`، و `sw.js` با همان هش مهر و
   `no-store` سرو می‌شود؛ تغییر هر فایل فرانت یعنی SW تازه، پاک‌شدن
   کش‌های قدیمی و توست «نسخهٔ جدید آماده است». هارد-رفرش لازم نیست.
5. **اسکریپت سینک**: rsync بدون `--delete` بود (فایل حذف‌شده در گیت روی
   سرور می‌ماند) و SHA قبل از ری‌استارت موفق ثبت می‌شد (آپدیت شکست‌خورده
   «انجام‌شده» حساب می‌شد). ← هر دو رفع شد؛ SHA فقط بعد از سالم‌شدن
   `/api/ready` ثبت می‌شود و شکست یعنی تلاش دوباره در اجرای بعدی cron.
6. **`DATABASE_URL` هاردکد در docker-compose** روی `.env` سایه
   می‌انداخت (احتمال اتصال به دیتابیس اشتباه). ← حذف شد؛ اسرار فقط از
   `.env`. **رمز قدیمیِ داخل گیت را حتماً بچرخانید (rotate)** — یک دستور:
   `python3 deploy/rotate_db_password.py` (رمز قوی تازه می‌سازد، رمز کاربر
   دیتابیس و `.env` را با هم عوض می‌کند، سرویس را ری‌استارت و بررسی
   می‌کند و در صورت شکست برمی‌گرداند؛ رمز تازه چاپ نمی‌شود).
7. **`deploy_one.sh`** با بازنویسی `.env.deploy` کلیدهایی مثل
   `GEMINI_API_KEY` را پاک می‌کرد. ← حالا خط‌های دستی حفظ می‌شوند.

## آپدیت دستی (یک دستور)

روی سرور، داخل پوشهٔ برنامه:

```bash
bash deploy/update.sh
```

ترتیب کارش: بکاپ دیتابیس در `backups/` ← `git pull --ff-only` ← نصب
وابستگی فقط اگر `requirements.txt` عوض شده ← مهاجرت + سید ← ری‌استارت
`smart-math.service` ← صبر تا `/api/ready` و چاپ `/api/version`.
اجرای دوباره‌اش بی‌خطر است (idempotent).

- فقط دیدن نسخه: `bash deploy/update.sh --check`
- کد با rsync آمده و گیت نیست: `bash deploy/update.sh --no-pull`
- تنظیم‌ها با متغیر محیطی: `APP_DIR`، `SERVICE` (خالی = بدون systemd)،
  `HEALTH_URL` (پیش‌فرض `http://127.0.0.1:18050`)، `BACKUP_DIR`، `BRANCH`.

## آپدیت خودکار (cron سرور فعلی)

`deploy/sync_math_academy.sh` هر ۵ دقیقه از گیت‌هاب می‌کشد: بکاپ DB ←
rsync با `--delete` (با حفظ `.env`، دیتابیس، آپلودها، بکاپ‌ها و PDF
کتاب‌ها) ← وابستگی در صورت تغییر ← مهاجرت/سید ← ری‌استارت ← ثبت SHA فقط
بعد از سلامت. لاگ: `~/math_sync.log` و در پایان هر آپدیت موفق، خروجی
`/api/version` هم در لاگ می‌آید.

## نصب تازه روی سرور جدید

```bash
git clone https://github.com/amirrezakalantariazad2012-lgtm/Math-Academy.git
cd Math-Academy
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
cp .env.example .env   # مقادیر واقعی را بگذارید (بخش بعدی)
# یونیت systemd نمونه: deploy/smart-math.service (مسیر/کاربر/پورت را تنظیم کنید)
sudo cp deploy/smart-math.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now smart-math.service
curl -s http://127.0.0.1:18050/api/version
```

مهاجرت و سید هنگام اولین استارت‌آپ خودکار اجرا می‌شوند؛ دستور جداگانه
لازم نیست. برای اجرای دستی‌شان:

```bash
.venv/bin/python -m backend.migrations
.venv/bin/python -c "from backend.seed import seed_questions; print(seed_questions())"
```

راه سریع تک‌سرور بدون systemd/PostgreSQL (SQLite):

```bash
bash deploy_one.sh --check
bash deploy_one.sh            # پورت ۵۰۰۰؛ SMARTMATH_PORT قابل تغییر
bash deploy_one.sh --version
bash deploy_one.sh --stop
```

## متغیرهای محیطی (.env)

فقط همین‌ها لازم‌اند؛ هیچ کلید AI دیگری وجود ندارد:

```ini
APP_RUNTIME_MODE=server
DATABASE_URL=postgresql://USER:PASSWORD@127.0.0.1:5432/DBNAME
SECRET_KEY=<تصادفی و قوی>
JWT_SECRET=<تصادفی و قوی>
ADMIN_USERNAME=admin
ADMIN_PASSWORD=<قوی؛ بدون آن کاربر ادمین ساخته نمی‌شود>
GEMINI_API_KEY=<تنها کلید AI؛ بدون آن برنامه کامل کار می‌کند و AI پیام «فعال نشده» می‌دهد>
FAIL_ON_DB_FAILURE=1
# فقط اگر سرور به googleapis دسترسی مستقیم ندارد:
# HTTPS_PROXY=http://127.0.0.1:10808
```

نکته‌ها:

- `APP_RUNTIME_MODE=server` را صریح بگذارید؛ بدون آن برنامه ممکن است
  SQLite محلی بگیرد و دیتابیس اصلی سینک نشود.
- `.env` هرگز commit نشود و در rsync سینک هم دست نمی‌خورد.
- در حالت `deploy_one.sh` همین‌ها در `.env.deploy` هستند (پیش‌فرضش
  SQLite است؛ برای PostgreSQL دو خط `APP_RUNTIME_MODE=server` و
  `DATABASE_URL=…` را به آن اضافه کنید).

## Docker

```bash
cp .env.example .env   # مقادیر واقعی
GIT_SHA=$(git rev-parse HEAD) docker compose -f docker-compose.smartmath.yml up -d --build
curl -s http://127.0.0.1:8000/api/version
```

- اسرار فقط از `.env` می‌آیند؛ داخل compose هیچ رمزی نیست.
- مهاجرت/سید هنگام استارت‌آپ کانتینر اجرا می‌شود؛ healthcheck فقط وقتی
  سالم است که `ready:true` باشد.
- روی کل `data/` والیوم نگذارید: بانک سؤال آنجاست و والیوم محتوای قدیمی
  را قفل می‌کند. فقط پوشه‌های آپلود والیوم دارند (در compose هست).
- آپدیت داکر: `git pull` بعد همان دستور `up -d --build`؛ قبلش از
  دیتابیس بکاپ بگیرید (بخش بعدی).

## بکاپ و بازگردانی

بکاپ خودکار قبل از هر آپدیت در `backups/` گرفته می‌شود و ۱۰ تای آخر
می‌ماند. بکاپ دستی:

```bash
# PostgreSQL
pg_dump "$DATABASE_URL" | gzip > backups/db-manual.sql.gz
# SQLite (حالت deploy_one)
cp desktop/local.db backups/db-manual.sqlite
```

بازگردانی (اول سرویس را متوقف کنید):

```bash
sudo systemctl stop smart-math.service
gunzip -c backups/db-YYYYMMDD-HHMMSS.sql.gz | psql "$DATABASE_URL"
sudo systemctl start smart-math.service
curl -s http://127.0.0.1:18050/api/version
```

برای SQLite فایل بکاپ را جای `desktop/local.db` بگذارید (و فایل‌های
`-wal`/`-shm` قدیمی را پاک کنید)، بعد سرو را بالا بیاورید. مهاجرت‌ها
افزودنی‌اند، پس برگشت کد به نسخهٔ قبلی معمولاً بدون برگشت دیتابیس هم
کار می‌کند؛ بازگردانی بکاپ برای وقتی است که داده خراب شده باشد.

## عیب‌یابی «آپدیت اعمال نشد»

1. `curl -s http://127.0.0.1:18050/api/version` — `git_sha` تازه است؟
   - نه: سینک نرسیده. `tail -50 ~/math_sync.log` و اجرای دستی
     `bash deploy/sync_math_academy.sh` یا `bash deploy/update.sh`.
   - بله ولی محتوا قدیمی است: `content_version_applied` و
     `questions_count` را ببینید؛ لاگ سرویس
     (`journalctl -u smart-math -n 100`) باید خط‌های
     `migrations done` و `seed: upsert done` را داشته باشد. سید دستی:
     `.venv/bin/python -c "from backend.seed import seed_questions; print(seed_questions(force=True))"`
2. سرو بالا نمی‌آید: `journalctl -u smart-math -n 100`؛
   `curl -s http://127.0.0.1:18050/api/health` (خطای دیتابیس/استارت‌آپ
   یعنی 503). وصل‌بودن PostgreSQL و درستی `DATABASE_URL` در `.env`.
3. کاربر هنوز نسخهٔ قدیمی می‌بیند: نباید لازم باشد، ولی یک بار صفحه را
   ببندید و باز کنید؛ توست «نسخهٔ جدید» هم حداکثر ظرف ۵ دقیقه یا با
   برگشت به تب ظاهر می‌شود. نسخهٔ فوتر صفحه باید با `version` یکی باشد.
4. درس/اثبات تازه نیامده: محتوای درس و اثبات فایل کد است
   (`backend/learning_content`، `data/solver_knowledge`) و با سینک کد
   می‌آید؛ `content_fingerprint` در `/api/version` عوض‌شدنش را نشان
   می‌دهد. اگر عوض نشده، کد تازه نرسیده (مورد ۱).
5. سؤال تازه نیامده ولی کد رسیده: سید را دستی با `force=True` اجرا کنید
   (مورد ۱) و `questions_count` را قبل/بعد مقایسه کنید.

## برای توسعه‌دهنده: نسخه‌بندی محتوا و اسکیما

- تغییر بانک سؤال/درس/اثبات: `CONTENT_VERSION` در `backend/version.py`
  را بالا ببرید (هش فایل‌های بانک هم خودکار سید را فعال می‌کند، ولی مهر
  نسخه برای اثبات آپدیت لازم است) و `APP_VERSION` را با هر راند.
- تغییر اسکیما: فقط مهاجرت افزودنی تازه در `backend/migrations.py`
  (تابع + ردیف در `MIGRATIONS`) و بالا بردن `SCHEMA_VERSION`. هرگز
  مهاجرت منتشرشده را ویرایش نکنید و DROP نزنید.
- تست مسیر آپگرید: `python3 -m pytest tests/test_r4_deploy.py`
  (دیتابیس قدیمی + دادهٔ کاربر ← آپگرید ← حفظ داده + محتوای تازه +
  idempotent بودن).

## ریپوی خصوصی (Private) و Deploy Key سرور

اگر ریپو را در GitHub خصوصی (Private) کنید، سرور دیگر با آدرس HTTPS
عمومی نمی‌تواند `git pull` بزند. راه درست و امن، **Deploy Key فقط‌خواندنی**
است؛ سرور فقط می‌خواند و هیچ دسترسی نوشتنی به ریپو ندارد:

۱. روی سرور، داخل پوشهٔ برنامه، کلید بسازید (بدون رمز عبور):

```bash
ssh-keygen -t ed25519 -f ~/.ssh/math_academy_deploy -N "" -C "math-academy-server"
cat ~/.ssh/math_academy_deploy.pub
```

۲. خروجی دستور دوم (کلید عمومی، یک خط با `ssh-ed25519`) را کپی کنید.
در GitHub بروید به ریپو ← **Settings ← Deploy keys ← Add deploy key**،
یک عنوان بدهید (مثلاً `server`)، کلید را بچسبانید و تیک
**Allow write access را نزنید** (فقط‌خواندنی بماند).

۳. به SSH بگویید برای GitHub از همین کلید استفاده کند:

```bash
cat >> ~/.ssh/config <<'CFG'
Host github.com
  IdentityFile ~/.ssh/math_academy_deploy
  IdentitiesOnly yes
CFG
chmod 600 ~/.ssh/config ~/.ssh/math_academy_deploy
```

۴. آدرس ریموت را SSH کنید و تست بگیرید:

```bash
git remote set-url origin git@github.com:amirrezakalantariazad2012-lgtm/Math-Academy.git
ssh -T git@github.com        # باید پیام خوش‌آمد GitHub بیاید
git pull                     # باید بدون رمز کار کند
bash deploy/update.sh        # آپدیت یک‌دستوری مثل قبل کار می‌کند
```

`deploy/update.sh` فقط `git fetch`/`git merge --ff-only` می‌زند و با
ریموت SSH هم بدون هیچ تغییری کار می‌کند. نکته: خصوصی‌کردن ریپو روی
دسترسی Muse (توکن PAT خودش) اثری ندارد و پوش‌های بعدی مثل قبل انجام
می‌شوند؛ Deploy Key فقط برای خواندن سرور است و اگر سرور عوض شد، همان
کلید را از Settings ← Deploy keys حذف کنید.
