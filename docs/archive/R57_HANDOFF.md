# HANDOFF — آکادمی ریاضی هوشمند — پس از راند ۵۷ (مستقر و تایید زنده)

تاریخ: ۲۰۲۶-۱۲-۱۳ | وضعیت: راند ۵۷ کامل مستقر و روی سایت زنده تایید شده | کامیت آخر: `af6f179` + فیکس پروکسی AI در همین راند

---

## ۱) پروژه چیست و لینک‌ها

- **نام:** «آکادمی ریاضی هوشمند» — وب‌اپ آموزش ریاضی فارسی (RTL) برای دانش‌آموزان پایهٔ ۷ تا ۹، با دستیار هوش مصنوعی.
- **استک:** Flask 3.1 (پایتون) + vanilla JS (بدون فریمورک فرانت) + PostgreSQL 16 (psycopg2، `ThreadedConnectionPool(maxconn=32)`) + gunicorn 27 + systemd.
- **لینک سایت زنده:** `https://smart-math-academy.tailc6e81e.ts.net` (فقط داخل شبکهٔ tailscale قابل دسترس است)
- **حساب تست:** `stu_r46test` / `R46Test#pass9` (user_id=104)
- **مدل AI پروژه:** glm-5-3-flash روی فراهم‌کنندهٔ RunInfra (زنجیرهٔ فالبک: google_ai_studio → runinfra)

## ۲) نقشهٔ فایل‌ها — اول این‌ها را بدان

| مسیر | نقش |
|---|---|
| `/home/z/my-project/work/proj/` | **کد منبع (منبع حقیقت)** — اینجا ویرایش و کامیت کن، بعد به سرور منتقل کن |
| `/home/z/my-project/AGENTS.md` | **حافظهٔ مشترک ایجنت‌ها** — قبل از هر کاری کامل بخوان، بعد از کار لاگ‌ات را اضافه کن |
| `/home/z/my-project/work/proj/project_state_backup.md` | گزارش روندهای اخیر |
| `/home/z/my-project/scripts/` | اسکریپت‌های کمکی هر راند (`r49_…` تا `r57_…`) — هر اسکریپت جدید همین‌جا |
| `/home/z/my-project/download/` | خروجی‌های نمایشی به کاربر |
| روی سرور: `~/math-desktop-app/` | آینهٔ `work/proj/` (استقرار واقعی همین است) |
| روی سرور: `~/math-desktop-app/.env` | DATABASE_URL و از این راند: **`AI_PROXY_URL=http://127.0.0.1:10808`** |
| روی سرور: `~/math-desktop-app/R57_HANDOFF.md` | همین فایل (نسخهٔ سرور) |

فایل‌های کلیدی کد: `backend/app.py` (~۴۴۰۰ خط، همهٔ روت‌ها)، `backend/chat_ai.py` (زنجیرهٔ فراهم‌کنندهٔ AI + پروکسی)، `backend/stt_service.py` (گفتار به متن)، `backend/exam_service.py`، `backend/ai_memory.py`، `frontend/index.html` (شماره‌های `?v=` اینجا هستند)، `frontend/assets/js/quiz_redesign.js` (الان **v=59**).

## ۳) اتصال به سرور (تونل tailscale) — دستورهای آماده

```bash
# اگر سوکت نبود، دامن را بالا بیاور:
cd /home/z/my-project
nohup work/ts/bin/tailscaled --statedir=work/ts/var \
  --socket=work/ts/ts.sock --tun=userspace-networking > work/ts/tsd2.log 2>&1 &
sleep 8

# PATH و اجرای دستور روی سرور:
export PATH=/home/z/my-project/work/ts/sshroot/usr/bin:/home/z/my-project/work/ts/bin:$PATH
tailscale --socket=/home/z/my-project/work/ts/ts.sock ssh mp@smart-math-academy "echo OK"
# یا اسکریپت آماده:
bash scripts/tssh.sh "uptime" 40
```

نکات سرور: کاربر `mp` — اپ روی **پورت ۱۸۰۵۰** است (۱۸۰۸۰ سرویس دیگری است؛ curl فقط روی 18050) — سرویس systemd: `smart-math.service` — ری‌استارت: `sudo -n systemctl restart smart-math.service` — لاگ: `journalctl -u smart-math.service --since '15 min ago' --no-pager | tail -30`.

## ۴) ترتیب استقرار (هر بار همین)

1. ویرایش در `work/proj/` + کامیت لوکال
2. انتقال با cat-pipe: `cat work/proj/backend/app.py | tailscale --socket=... ssh mp@smart-math-academy "cat > ~/math-desktop-app/backend/app.py"`
3. کامپایل‌چک روی سرور: `.venv/bin/python -m py_compile <فایل>`
4. **JS تغییر کرد؟ شمارهٔ `?v=` آن فایل را در `frontend/index.html` ببر بالا و index.html را هم منتقل کن** (وگرنه کش مرورگر JS قدیمی را نشان می‌دهد)
5. ری‌استارت سرویس + تایید زنده: curl لاگین JSON با `"success":true` روی 18050، لاگ بدون traceback
6. تست UI زنده: `agent-browser --session s<n> open https://smart-math-academy.tailc6e81e.ts.net/` (به SPA تا ~۱۰ ثانیه فرصت لود بده)

## ۵) وضعیت فعلی (راند ۵۷ — همه مستقر و تایید زنده)

هشت مورد بازخورد ظاهری، همه تایید زنده شده‌اند:
1. **طوطی زنده** داخل پنل طوطی دانا (دکمهٔ 👁️ + نوار «صفحه را می‌بیند» + میکروفون) — FAB جدا حذف شد
2. برچسب پایهٔ طلایی بولد روی خانه (w=900)
3. مسیر یادگیری: رندر فوری با کش + اسکلت، ۱۲ واحد در ~۳ ثانیه
4. **گفتار به متن سمت سرور:** `POST /api/ai/stt` (`backend/stt_service.py`) با فالبک مرورگر
5. دیالوگ‌های سفارشی (`app_notify.js`) جای alert/confirm
6. ورود به صفحهٔ آزمون → تب «تنظیمات آزمون» باز
7. **شکل خودکار سؤال‌ها** (`figure_auto.js`): ~۳۴٪ بانک (۳۳۶/۹۸۴)؛ در تست زنده ۳ از ۱۲ سؤال شکل گرفتند
8. **اسکرول روی کارت سؤال** (فیکس حین تایید زنده، v=59): هدفِ `scrollToExam` کارت سؤال است نه کل پنل؛ شاخهٔ window برای سؤالِ «زیرِ دید»؛ پرش پالت/قبلی/بعدی فوری — تایید در دسکتاپ و موبایل ۴۱۲ (کارت در ۱۴px بالای دید)

لاگ سرور: صفر traceback، صفر pool، سرویس active.

## ۶) مهم‌ترین مسئلهٔ باز: قطعی AI و زیرساخت آمادهٔ پروکسی

**علت قطعی (کامل تشخیص داده شد):**
- IP مستقیم سرور (`86.57.49.202` — ایران) از سوی **هم googleapis.com و هم api.runinfra.ai بلاکِ لبه** است (۴۰۳ HTML).
- کلید گوگل (google_ai_studio) **معتبر است** — از خروجی هلند خطای «User location is not supported **without a billing account**» می‌گیرد: کلید رایگان از اروپا مجاز نیست؛ برای مدل‌های ۴ سری «429 quota» می‌آید.
- کلید runinfra (در DB پنل مدیر) **نامعتبر است (401)** — از راند ۵۸ کنار گذاشته شد؛ پروژه گوگل‌تنهاست.

**کارهای انجام‌شده در این راند (زیرساخت کامل شد):**
- روی سرور xray reality client با inbound **mixed روی پورت 10808** در حال اجراست؛ `AI_PROXY_URL=http://127.0.0.1:10808` در `.env` ست شد.
- قانون پروکسی در `chat_ai.py` و `stt_service.py` به **api.runinfra.ai هم سرایت می‌کند** (قبلاً فقط googleapis).
- `_exc_detail` بدنهٔ خطای آرایه‌ای گوگل (`[{error}]`) را درست می‌خواند؛ خطای location باعث فالبک می‌شود نه شکست کل زنجیره.
- نتیجهٔ تست: درخواست‌ها حالا به هر دو سرویس می‌رسند؛ فقط کلید معتبر کم است.

**تسک بعدی (نیاز به صاحب پروژه — فقط یکی از دو راه):** از راند ۵۸ پروژه گوگل‌تنهاست (کلید runinfra کنار گذاشته شد؛ کلید گوگل معتبر است و مشکل، billing/مسیر است):
- **راه ۱ — billing:** در aistudio.google.com → Settings → Billing یک کارت وصل کنید؛ با همین پروکسی هلند همان لحظه همه‌چیز کار می‌کند.
- **راه ۲ — رلهٔ رایگان Cloudflare Worker (بدون کارت):** فایل `gemini_relay_worker.js` را در یک Worker رایگان دیپلوی کنید و آدرسش را در `.env` به‌صورت `GEMINI_API_BASE=https://…workers.dev` بگذارید (کد از راند ۵۸ این دستیور را می‌فهمد).
- راهنمای گام‌به‌گام هر دو راه: `download/GOOGLE_AI_SETUP.md`
- تشخیص قطعی نهایی: خطا «location not supported **without a billing account**» (کلید رایگان از اروپا) و برای مدل‌های ۴ سری «429 quota» — مشکل کلید نیست.

**وضعیت زنجیرهٔ مدل (راند ۵۹، خودکار):** چت = `gemini-3.5-flash-lite` → 3.8-flash (سریع)؛ حل‌گر = `gemini-3.8-flash` (باهوش، فیلد `smart_model`) → 3.5-flash-lite؛ هر شکست خودکار به مدل بعدی می‌رود. مدل فعال DB روی 3.5-flash-lite ست شد. **خانوادهٔ 2.5 در تست زنده 404 «no longer available to new users» می‌دهد** — گوگل خودش 3.5-flash-lite/3.8-flash را جایگزین معرفی کرد. تست پس از فعال‌سازی:
```bash
cd ~/math-desktop-app && .venv/bin/python -c "from backend.chat_ai import _ai_chat; print(_ai_chat([{'role':'user','content':'سلام'}], max_tokens=50, timeout=35))"
```

## ۷) قواعد حیاتی (این‌ها را دوباره کشف نکن)

1. **نشتی pool:** هر `get_db()` باید در `finally` بسته شود — وگرنه «connection pool exhausted» کل سایت را فلج می‌کند.
2. **JS بدون bump `?v=` در index.html بی‌اثر است** (کش مرورگر).
3. **پیلود `/api/quiz/exam/abandon` باید `exam_id` بدهد** نه `user_id` (۴۰۴ «آزمون یافت نشد» = پیلود غلط).
4. هر مسیر «شروع بدون پایان» (آزمون/بازی) باید مسیر abandon داشته باشد (آزمون زومبی → قفل دائمی AI کاربر). auto-exit با رفرش صفحه کار می‌کند (تایید زنده).
5. متن سؤال در بانک در فیلد **`matn`** است (نه فقط `text`).
6. `local.db` sqlite روی سرور خالی است — هر خواندن مستقیم باید fallback به Postgres داشته باشد.
7. فراهم‌کنندهٔ فعال فعلی در پنل: `google_ai_studio`؛ زنجیرهٔ فالبک به runinfra با کلید DB.
8. سندباکس هر پیام ری‌است می‌شود — فایل‌ها در `/home/z/my-project/` می‌مانند، پروسه‌های پس‌زمینه (tailscaled) می‌افتند.

## ۸) تسک‌های پیشنهادی بعدی (به ترتیب ارزش)

1. **کلید runinfra معتبر → تست زندهٔ AI و STT با صدای واقعی** (زیرساخت آماده است؛ بخش ۶)
2. شکل اختصاصی برای سؤال‌های بی‌شکل: فیلد `figure` در بانک (~۶۶٪ سؤال‌ها شکل خودکار نمی‌گیرند)
3. تصمیم باز امنیتی: ستون `users.password_enc` نسخهٔ بازکردنی رمز را نگه می‌دارد (پنل مدیر) — منتظر تصمیم صاحب محصول
4. متن برخی سؤال‌های بانک فاصلهٔ عدد را چسبانده («عدد۳۵») — پاکسازی دادهٔ بانک

---

*این فایل را ایجنت راند ۵۷ (ZCode/GLM) در ۲۰۲۶-۱۲-۱۳ نوشته؛ مرجع کامل‌تر قواعد: `AGENTS.md` در ریشهٔ ریپو (بخش‌های ۱ تا ۹). بعد از پایان کار، ردیف لاگ خودت را به جدول لاگ ایجنت‌ها در همان فایل اضافه کن.*
