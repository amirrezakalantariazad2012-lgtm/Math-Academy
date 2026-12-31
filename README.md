# آموزشگاه ریاضی هوشمند

وب‌اپ فارسی و راست‌چین برای آموزش ریاضی پایه‌های هفتم، هشتم و نهم؛ هم‌تراز با کتاب‌های درسی رسمی و کتاب‌های تکمیلی سمپاد. بک‌اند با Flask نوشته شده و فرانت‌اند HTML/CSS/JavaScript خالص است (بدون مرحلهٔ build). روی سرور از PostgreSQL و در اجرای محلی از SQLite استفاده می‌شود.

رابط کاربری به سبک اپ‌های مسیرمحور (شبیه Duolingo) طراحی شده: دانش‌آموز در مسیر یادگیری جلو می‌رود، آزمون می‌دهد، امتیاز (XP) می‌گیرد و پیشرفتش ثبت می‌شود. صفحه‌ها برای موبایل و لپ‌تاپ هر دو چیده شده‌اند و برنامه manifest و service worker هم دارد (`frontend/assets/manifest.webmanifest` و `frontend/assets/sw.js`).

## امکانات

- **مسیر یادگیری کتاب‌محور** — درس‌ها بر اساس فصل‌های کتاب هر پایه چیده شده‌اند (`backend/learning_path.py`، `backend/textbook_path.py`، محتوای درس در `backend/learning_content/`) و PDF کتاب رسمی و سمپاد هر پایه از داخل برنامه قابل باز کردن است (`data/textbooks/`).
- **آزمون و تمرین** — آزمون با سؤال‌های چندگزینه‌ای و گونه‌های دیگر (درست/غلط، جای‌خالی، عددی، مرتب‌سازی، جورکردنی و شکل هندسی)، تصحیح سمت سرور، راهنمای مرحله‌ای و تحلیل نتیجه (`backend/quiz_engine.py`، `backend/exam_service.py`، بانک سؤال در `data/questionbank/`).
- **اثبات‌های تعاملی** — چالش اثبات گام‌به‌گام؛ دانش‌آموز گام و دلیل درست را انتخاب می‌کند (`backend/proof_engine.py`، داده در `data/solver_knowledge/proofs_g*.json`).
- **معلم هوش مصنوعی** — گفت‌وگو با معلم AI، حل گام‌به‌گام سؤال (متن و عکس)، و راهنمایی سقراطی که جواب را لو نمی‌دهد (`backend/chat_ai.py`، `backend/ai_tutor.py`، `backend/guided_solver.py`). بدون کلید AI هم بخش‌های غیرهوشمند برنامه کار می‌کنند و حل‌گر محلی (`backend/local_solvers/`) برای بخشی از سؤال‌ها پاسخ دارد.
- **بازی‌های آموزشی** — هاب بازی با چند بسته بازی ریاضی (`frontend/assets/js/games_hub.js` و `games_pack*.js`).
- **چالش، لیگ و لیدربورد** — رتبه‌بندی و رقابت بین دانش‌آموزان (`backend/challenges.py`، `backend/league.py`، `backend/gamification.py`).
- **المپیاد** — بخش المپیاد ریاضی با آزمون هفتگی (`backend/olympiad.py`).
- **مرور هوشمند و دفتر اشتباه‌ها** — اشتباه‌های آزمون و درس با تکرار فاصله‌دار (SM-2) سر وقت برمی‌گردند؛ کارت «مرور امروز» در خانه، دفتر اشتباه‌ها با پاسخ و توضیح، و گزارش تسلط هر مبحث (`backend/review_engine.py`، `backend/mastery.py`، `frontend/assets/js/review.js`). نمره‌دهی مرور سمت سرور است و XP سقف روزانه دارد.
- **آزمایشگاه ریاضی تعاملی** — نمودار تابع با تجزیه‌گر امن (بدون eval)، مثلث قابل‌کشیدن با اندازه‌های زنده و دایرهٔ محیطی/محاطی، و دست‌ورزی کسر و محور اعداد؛ لمس‌محور برای گوشی (`frontend/assets/js/mathlab_tools.js`). صفحه‌های کشف اثبات و دانشمندان هم هستند (`mathlab*.js`، `scientists.js`).
- **کاربرگ و آزمون چاپی** — ساخت برگهٔ A4 از بانک سؤال بر اساس پایه و مبحث و سختی، با کلید پاسخ جداگانه (`backend/worksheet.py`، `frontend/assets/js/worksheet.js`).
- **PWA و آفلاین** — نصب روی صفحهٔ اصلی گوشی، کش پوستهٔ برنامه و محتوای عمومی درس‌ها برای اینترنت ضعیف؛ پاسخ‌های خصوصی هرگز کش نمی‌شوند (`frontend/assets/sw.js`).
- **درس‌های کارتی دولینگویی** — هر درس کارت‌های خرد است: قلاب، مفهوم، مثال گام‌به‌گام، تمرین با بازخورد فوری، تلاش دوبارهٔ ملایم بدون سوختن قلب در اشتباه اول، بوم چرک‌نویس لمسی، ادامه از همان‌جا و جشن پایان با XP و دقت.
- **طوطی زنده (صدای روی دستگاه)** — با طوطی حرف بزنید تا بخش‌ها را باز کند، درس/آزمون/مرور را شروع کند، صفحه را بلند بخواند و به سؤال‌ها جواب متنی و صوتی بدهد. تشخیص گفتار TinyASR (بستهٔ فارسی‌ـ‌انگلیسی حدود ۲۹ مگابایت، Apache-2.0) و خواندن Piper فارسی‌ـ‌انگلیسی (حدود ۶۰ مگابایت) در مرورگر خود کاربر اجرا می‌شوند؛ دانلود فقط با انتخاب کاربر و با نمایش پیشرفت، بعد از آن آفلاین، و صوت هرگز به سرور نمی‌رود. فرمان‌های ناوبری بدون کلید AI هم کار می‌کنند. جزئیات در `docs/voice.md`.
- **طراحی حرفه‌ای** — سیستم طراحی یکپارچه (`frontend/assets/css/ds.css`): پس‌زمینهٔ خنثی، سبز طوطی فقط لهجه، تایپوگرافی وزیرمتن، آیکون‌های SVG به‌جای ایموجی در قاب برنامه، حالت تیره و احترام به کاهش حرکت.
- **پنل معلم و پنل مدیریت** — تکالیف معلم، مدیریت کاربران و سؤال‌ها، وضعیت AI و آمار مصرف (`backend/teacher_tasks.py`، `backend/admin_panel.py`).
- **حساب کاربری** — ثبت‌نام و ورود با نشست سمت سرور؛ رمزها هش‌شده ذخیره می‌شوند (`backend/auth_session.py`، `backend/security.py`).

## پیش‌نیازها

- Python نسخهٔ 3.10 یا بالاتر
- برای حالت سرور: PostgreSQL
- برای قابلیت‌های هوش مصنوعی (اختیاری): فقط یک کلید Google Gemini در متغیر محیطی `GEMINI_API_KEY` (مدل ثابت `gemini-3.5-flash-lite`، دروازهٔ واحد `backend/gemini_api.py`)

## نصب

```bash
git clone https://github.com/amirrezakalantariazad2012-lgtm/Math-Academy.git
cd Math-Academy
python3 -m venv .venv
source .venv/bin/activate        # در ویندوز: .venv\Scripts\activate
pip install -r requirements.txt
```

نصب با pip به‌عنوان بسته (`pip install .`) روش اصلی توزیع نیست؛ برنامه باید از داخل همین پوشه اجرا شود، چون `frontend/` و `data/` را با مسیر نسبی از ریشهٔ پروژه می‌خواند.

## اجرا

### اجرای محلی (SQLite، بدون PostgreSQL)

برای امتحان کردن برنامه روی کامپیوتر خودتان:

```bash
APP_RUNTIME_MODE=desktop python3 -m backend.app
```

بعد در مرورگر `http://127.0.0.1:5000` را باز کنید. در این حالت دیتابیس SQLite به‌صورت خودکار ساخته می‌شود (پیش‌فرض: `desktop/local.db`؛ با `LOCAL_SQLITE_PATH` قابل تغییر است) و سؤال‌ها در اولین اجرا seed می‌شوند، پس بالا آمدن کامل ممکن است کمی طول بکشد. وضعیت آماده‌بودن را می‌توانید از `http://127.0.0.1:5000/api/ready` ببینید.

> نکته: دستور `python3 main.py desktop` در `main.py` تعریف شده و قرار است پنجرهٔ دسکتاپ (pywebview) باز کند، اما پوشهٔ `desktop/` در این مخزن نیست و این حالت فعلاً اجرا نمی‌شود. تا وقتی آن پوشه برگردد، برای اجرای محلی از دستور بالا استفاده کنید.

### اجرای سرور (PostgreSQL)

```bash
cp .env.example .env.server
# .env.server را ویرایش کنید: DATABASE_URL، SECRET_KEY، JWT_SECRET و ADMIN_PASSWORD را حتماً مقدار واقعی بدهید
python3 main.py server
```

این دستور سرور توسعهٔ Flask را روی `0.0.0.0:8000` بالا می‌آورد (با `HOST`/`FLASK_HOST` و `PORT`/`FLASK_PORT` قابل تغییر است). برای استقرار واقعی به‌جای آن از Gunicorn استفاده کنید:

```bash
gunicorn -w 1 --threads 24 -b 127.0.0.1:8000 --timeout 120 backend.app:app
```

و آن را پشت یک reverse proxy (مثل nginx یا Caddy) با HTTPS قرار دهید. نمونهٔ آمادهٔ systemd در `deploy/smart-math.service` هست (مسیرها و پورت آن مخصوص سرور فعلی پروژه‌اند؛ برای سرور خودتان تنظیمشان کنید).

`python3 main.py` بدون آرگومان هم هست و حالت را خودکار تشخیص می‌دهد (از روی `APP_RUNTIME_MODE`، فایل‌های `.env.server`/`.env.desktop` و نشانه‌های محیط)، اما برای اینکه معلوم باشد برنامه دقیقاً در چه حالتی بالا می‌آید، بهتر است حالت را صریح بنویسید.

### کاربر مدیر (ادمین)

هیچ رمز پیش‌فرضی وجود ندارد. اگر `ADMIN_PASSWORD` را در محیط (یا فایل env) با یک رمز قوی (دست‌کم ۸ کاراکتر) تنظیم کنید، کاربر مدیر با نام `ADMIN_USERNAME` (پیش‌فرض: `admin`) هنگام بالا آمدن برنامه ساخته یا به‌روز می‌شود. اگر این متغیر تنظیم نشده یا ضعیف باشد، کاربر مدیری ساخته نمی‌شود.

## متغیرهای محیطی

نمونهٔ کامل در `.env.example` است. در حالت سرور فایل `.env.server` و در حالت دسکتاپ/محلی فایل `.env.desktop` خوانده می‌شود؛ در استقرار با systemd یا Docker هم می‌توانید متغیرها را از `.env` بدهید (همان‌طور که `deploy/smart-math.service` و `docker-compose.smartmath.yml` می‌کنند). هیچ‌کدام از این فایل‌ها نباید commit شوند.

| متغیر | کاربرد |
|---|---|
| `DATABASE_URL` | اتصال PostgreSQL در حالت سرور (الزامی): `postgresql://user:password@host:port/database`. در حالت محلی/دسکتاپ نباید تنظیم شود. |
| `SECRET_KEY` | کلید امضای Flask؛ در حالت سرور الزامی و باید تصادفی و قوی باشد. |
| `JWT_SECRET` | کلید امضای توکن‌ها؛ در حالت سرور الزامی و باید تصادفی و قوی باشد. |
| `ADMIN_USERNAME` | نام کاربری مدیر (پیش‌فرض: `admin`). |
| `ADMIN_PASSWORD` | رمز مدیر؛ بدون آن کاربر مدیر ساخته نمی‌شود. رمز قوی انتخاب کنید. |
| `APP_RUNTIME_MODE` | حالت اجرا: `server` یا `desktop`. |
| `HOST` / `FLASK_HOST` | آدرسی که سرور روی آن گوش می‌دهد (پیش‌فرض حالت سرور: `0.0.0.0`). |
| `PORT` / `FLASK_PORT` | پورت سرور (پیش‌فرض `main.py server`: ‏8000؛ اجرای مستقیم `backend.app`: ‏5000). |
| `FLASK_ENV` | محیط Flask (پیش‌فرض: `production`). |
| `LOCAL_SQLITE_PATH` | مسیر فایل SQLite در اجرای محلی. |
| `API_SERVER_URL` | آدرس سرور مرکزی برای همگام‌سازی کلاینت دسکتاپ (اختیاری). |
| `GEMINI_API_KEY` | تنها کلید AI برنامه (اختیاری؛ بدون آن برنامه کامل کار می‌کند و فقط پاسخ‌های AI غیرفعال‌اند). مدل ثابت `gemini-3.5-flash-lite` است و همهٔ AI از `backend/gemini_api.py` می‌گذرد. |
| `GEMINI_MAX_RPM` / `GEMINI_MAX_RPD` | سقف اختیاری درخواست AI در دقیقه/روز (پیش‌فرض ۶۰ و ۵۰۰۰). |
| `HTTPS_PROXY` | پروکسی استاندارد، فقط اگر سرور به googleapis دسترسی مستقیم ندارد. |
| `FAIL_ON_DB_FAILURE` | اگر `true` باشد و دیتابیس در شروع در دسترس نباشد، فرایند سرور متوقف می‌شود. |
| `LOG_LEVEL` | سطح گزارش‌گیری (پیش‌فرض: `INFO`). |

برای ساخت کلیدهای تصادفی می‌توانید از این دستور استفاده کنید:

```bash
python3 -c "import secrets; print(secrets.token_urlsafe(48))"
```

## هوش مصنوعی (یک مدل، یک کلید)

همهٔ قابلیت‌های AI — طوطی دانا (`POST /api/parrot/ask` با اکشن‌های ناوبری whitelist)، چت، معلم سقراطی، حل‌گر، هینت، تولید سؤال و تبدیل گفتار به متن — فقط از `backend/gemini_api.py` و فقط با مدل `gemini-3.5-flash-lite` کار می‌کنند. (نام فایل با آندرلاین است، چون نام خط‌تیره‌دار در پایتون import نمی‌شود.) تنها تنظیم لازم `GEMINI_API_KEY` در محیط سرور است؛ بدون آن برنامه کامل کار می‌کند و AI پیام فارسی «فعال نشده» می‌دهد. ساخت تصویر و TTS ابری وجود ندارد: خواندن صوتی با صدای مرورگر است و درخواست تصویر به توضیح متنی تبدیل می‌شود.

## امنیت

- `ADMIN_PASSWORD`، `SECRET_KEY` و `JWT_SECRET` را حتماً با مقدارهای قوی و یکتا تنظیم کنید؛ برنامه رمز پیش‌فرض ندارد و نباید هم داشته باشد.
- فایل‌های `.env`، `.env.server` و `.env.desktop` و کلیدهای داخل `data/` (مثل `data/secret.key` و `data/ai_keys.key`) هرگز نباید commit یا منتشر شوند؛ در `.gitignore` پوشش داده شده‌اند. اگر کلیدی جایی لو رفت، همان‌جا باطلش کنید و کلید تازه بسازید.
- کلید AI فقط `GEMINI_API_KEY` در محیط سرور است؛ نه داخل کد، نه دیتابیس، نه پنل مدیریت.
- در استقرار واقعی، برنامه را پشت HTTPS بگذارید و پورت Gunicorn را مستقیم به اینترنت باز نکنید.

## ساختار پروژه

```
Math-Academy/
├── main.py                  # نقطهٔ ورود: server / desktop / wsgi
├── requirements.txt         # وابستگی‌های پایتون
├── backend/                 # بک‌اند Flask
│   ├── app.py               # اپ اصلی و مسیرهای API
│   ├── config.py            # خواندن env و تنظیمات
│   ├── database.py          # لایهٔ دیتابیس (PostgreSQL / SQLite)
│   ├── learning_content/    # محتوای درس‌ها به تفکیک پایه و فصل
│   ├── knowledge_base/      # پایگاه دانش کتاب‌ها برای معلم AI
│   └── ...                  # آزمون، اثبات، بازی، چت AI، پنل‌ها و ...
├── frontend/                # رابط کاربری RTL فارسی (HTML/CSS/JS)
│   ├── index.html           # صفحهٔ اصلی اپ
│   ├── login.html / register.html
│   └── assets/              # css، js، فونت‌ها، آیکون‌ها و vendor (KaTeX و ...)
├── data/
│   ├── textbooks/           # PDF کتاب رسمی و سمپاد هر سه پایه
│   ├── questionbank/        # بانک سؤال (JSON)
│   └── solver_knowledge/    # دانش حل‌گر و اثبات‌ها به تفکیک پایه
├── deploy/                  # نمونهٔ systemd و اسکریپت همگام‌سازی سرور
├── docs/                    # voice.md، qa-r3.md، اسناد فارسی (fa/)، آرشیو (archive/)
├── ARCHITECTURE.md          # نقشهٔ معماری و اصول پروژه
├── tests/                   # تست‌های pytest
├── Dockerfile.smartmath     # ایمیج Docker
└── docker-compose.smartmath.yml
```

PDFهای کتاب درسی در `data/textbooks/` برای هر پایه دو نسخه دارند: `math_g7_official.pdf` (کتاب رسمی) و `math_g7_sampad.pdf` (تکمیلی سمپاد) و به همین ترتیب برای پایه‌های هشتم و نهم. این فایل‌ها حجمشان زیاد است و برنامه آن‌ها را مستقیم از همین مسیر سرو می‌کند؛ اگر مخزن را بدون آن‌ها کپی کنید، بخش کتاب درسی کار نمی‌کند.

## استقرار و آپدیت روی سرور

راهنمای کامل فارسی: [`docs/fa/DEPLOY.md`](docs/fa/DEPLOY.md). خلاصه:

```bash
# آپدیت یک‌دستوری روی سرور (بکاپ DB ← git pull ← مهاجرت/سید ← ری‌استارت ← اثبات نسخه)
bash deploy/update.sh
curl -s http://127.0.0.1:18050/api/version   # نسخه/کامیت/اسکیما/محتوای در حال اجرا
```

آپدیت خودکار است و دادهٔ کاربر را پاک نمی‌کند: هنگام استارت‌آپ، مهاجرت‌های نسخه‌دار اسکیما (`backend/migrations.py`، جدول `schema_migrations`) و سید upsert بانک سؤال (`backend/seed.py`، مهر هش داخل خود دیتابیس) اجرا می‌شوند؛ سؤال تازه اضافه، سؤال موجود با همان id به‌روز و سؤال حذف‌شده بازنشسته (`quality=0`) می‌شود. فرانت هم با هش محتوای فایل‌ها کش‌باست می‌شود (`?v=<asset_version>` + Service Worker مهرشده)، پس کاربر بدون هارد-رفرش نسخهٔ تازه و توست «نسخهٔ جدید آماده است» را می‌بیند.

## استقرار با Docker

```bash
cp .env.example .env
# مقادیر واقعی را در .env بگذارید (DATABASE_URL و اسرار فقط از .env می‌آیند)
GIT_SHA=$(git rev-parse HEAD) docker compose -f docker-compose.smartmath.yml up -d --build
```

ایمیج (`Dockerfile.smartmath`) بر پایهٔ `python:3.12-slim` است و برنامه را با Gunicorn روی پورت 8000 اجرا می‌کند؛ مهاجرت/سید هنگام استارت‌آپ خود برنامه انجام می‌شود. توجه کنید فایل compose فعلی برای سرور خود پروژه تنظیم شده: از `network_mode: host` استفاده می‌کند تا به PostgreSQL محلی همان سرور وصل شود. برای سرور دیگری باید شبکه و پورت را با محیط خودتان هماهنگ کنید. روی کل `data/` والیوم نگذارید (بانک سؤال آنجاست و قفل می‌شود)؛ فقط پوشه‌های آپلود والیوم دارند.

اسکریپت `deploy_one.sh` هم برای بالا آوردن سریع روی یک سرور لینوکسی هست (`bash deploy_one.sh --check` بررسی پیش‌نیازها، `bash deploy_one.sh` اجرا/آپدیت با بکاپ و مهاجرت، `bash deploy_one.sh --version` نسخهٔ در حال اجرا، `bash deploy_one.sh --stop` توقف؛ پورت پیش‌فرض 5000 و با `SMARTMATH_PORT` قابل تغییر؛ پیش‌فرض SQLite تک‌سرور است و با `APP_RUNTIME_MODE=server` + `DATABASE_URL` در `.env.deploy` به PostgreSQL وصل می‌شود).

## تست‌ها

```bash
python3 -m pytest tests/
```

تست‌ها با دیتابیس موقت جدا اجرا می‌شوند و به دیتابیس واقعی دست نمی‌زنند (نگاه کنید به `tests/conftest.py`).

## مجوز

در این مخزن فایل مجوزی (LICENSE) وجود ندارد؛ پس استفاده و بازنشر کد تابع اجازهٔ صاحب پروژه است.

---

## English summary

**Smart Math Academy** (آموزشگاه ریاضی هوشمند) is a Persian, right-to-left web app for teaching math to grades 7–9, aligned with the official Iranian textbooks and the Sampad supplementary books. The backend is Flask (PostgreSQL on a server, SQLite for local runs); the frontend is plain HTML/CSS/JavaScript with no build step, designed mobile-first in a Duolingo-like, path-based style.

Features include a textbook-aligned learning path with in-app textbook PDFs, quizzes with server-side grading, interactive step-by-step proofs, an AI parrot tutor/chat (optional, single Gemini model via `GEMINI_API_KEY`), educational games, challenges/leagues/leaderboards, an olympiad section, and teacher/admin panels. There are no default credentials: the admin user is only created when a strong `ADMIN_PASSWORD` is set in the environment, and secrets must never be committed.

Quick start (local, SQLite):

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
APP_RUNTIME_MODE=desktop python3 -m backend.app   # http://127.0.0.1:5000
```

Server mode uses PostgreSQL: copy `.env.example` to `.env.server`, fill in `DATABASE_URL`, `SECRET_KEY`, `JWT_SECRET` and `ADMIN_PASSWORD`, then run `python3 main.py server` (or Gunicorn: `gunicorn -w 1 --threads 24 -b 127.0.0.1:8000 backend.app:app`). A Dockerfile (`Dockerfile.smartmath`) and compose file are included. Note: `python3 main.py desktop` is defined in `main.py` but the `desktop/` package is not in this repository, so that mode does not currently run. No LICENSE file is present in the repo.

## راند ۵ (نسخهٔ ۵٫۰٫۰)

- **اثبات‌ها**: هر ۵۲ اثبات در گوشی و دسکتاپ، هر دو تم، هر سه حالت (یادگیری/چالش/آزمونک) مثل کاربر واقعی تست و شکل‌های ناسازگار با متن و خلأهای منطقی اصلاح شدند.
- **فونت و تم**: فونت‌های حرفه‌ای گوگل به‌صورت خودمیزبان و ساب‌ست‌شده (بدون لینک زنده به گوگل) با نقش جدا برای هر بخش — تیتر نمایشی Lalezar، تیتر بخش Noto Kufi Arabic، متن وزیرمتن، خواندن درس Noto Naskh Arabic، چت Noto Sans Arabic، مدیریت IBM Plex Sans Arabic، اعداد Rubik. نگاشت کامل در `docs/fonts.md`. تم تیره نزدیک‌به‌مشکی با کارت‌های ظریف و CTA قرصی سفید؛ هم‌پوشانی «سلام مهمان» و کارت پروفایل سایدبار رفع شد.
- **موبایل و همهٔ بخش‌ها**: اسکرین‌شات و کلیک‌تست همهٔ صفحه‌ها در ۳۶۰/۳۹۰/۱۲۸۰ و هر دو تم؛ هدف لمس ≥۴۴px، بدون اسکرول افقی و خطای کنسول.
- **هوش مصنوعی**: رفع گارد sympy معادله‌ها، خطاهای فارسی و دکمهٔ تلاش دوباره، طوطی بدون کلید فرمان‌های قطعی را اجرا می‌کند، تایم‌اوت/429/JSON خراب با UX فارسی و تست mock.
- **رلهٔ Gemini و ساخت تصویر چت**: ورکر کلادفلر امن (`docs/gemini_relay_worker.js`، راهنما `docs/GEMINI_RELAY_SETUP.md`) با `GEMINI_API_BASE` + `GEMINI_RELAY_SECRET` برای وقتی IP سرور از گوگل 403 می‌گیرد؛ ساخت شکل در چت با `gemini-2.5-flash-image`، سقف ۵ تصویر در روز برای هر دستگاه (روز تهران)، ذخیرهٔ آفلاین تا ۸MB.
- **امنیت چندلایه**: رفع IDOR چت با device_id، CSRF، سقف brute-force حساب/IP، ضد جعل X-Forwarded-For، سیاست رمز حداقل ۸ + رد رمزهای رایج، CSP و هدرهای امنیتی، سقف بدنه، محدودیت حدس کد کلاس، لاگ ممیزی و کف نسخهٔ وابستگی‌ها — هر لایه با تست (`tests/test_r5_security.py`).
- **پنل ادمین/معلم/یادگیری**: داشبورد KPI و نمودار، بانک سؤال سالم، خروجی CSV، ویرایش کلاس/تکلیف و گزارش دانش‌آموز با درس‌های ضعیف، تاریخ شمسی، گره‌های قفل توضیح‌دار و بنر درس نیمه‌کاره.
- آپدیت سرور مثل قبل: `bash deploy/update.sh` و بررسی `curl -s http://127.0.0.1:18050/api/version` (باید `5.0.0` باشد). ریپوی خصوصی و Deploy Key در `docs/fa/DEPLOY.md`.
