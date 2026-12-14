# آموزشگاه ریاضی هوشمند

اپ آموزش ریاضی پایهٔ هفتم تا نهم — Flask + SQLite/PostgreSQL + pywebview (EdgeChromium) + فرانت‌اند RTL فارسی.

## اجرا

```bash
python main.py            # تشخیص خودکار حالت (دسکتاپ یا سرور)
python main.py desktop    # حالت دسکتاپ (سرور محلی + پنجره webview)
python main.py server     # حالت سرور/VPS
```

## ساخت کاربر ادمین (بخش ۴.۳)

ادمین از متغیرهای محیطی خوانده می‌شود — هرگز در کد hardcode نشده است:

```bash
# روش ۱ — از فایل env:
cp .env.example .env.desktop     # مقادیر ADMIN_USERNAME / ADMIN_PASSWORD را تنظیم کنید
python scripts/create_admin.py

# روش ۲ — مستقیم:
ADMIN_USERNAME=admin ADMIN_PASSWORD='رمز-قوی-حداقل-۸-کاراکتر' python scripts/create_admin.py

# روش ۳ — با پرامپت امن (بدون نمایش رمز در تاریخچه ترمینال):
python scripts/create_admin.py
```

فایل `.env.desktop` خارج از مخزن می‌ماند (gitignore شده) و شامل:

| کلید | توضیح |
|------|-------|
| `ADMIN_USERNAME` | نام کاربری ادمین |
| `ADMIN_PASSWORD` | رمز ادمین (حداقل ۸ کاراکتر) |
| `GAPGPT_API_KEY` | کلید سرویس هوش مصنوعی — **بعد از لو رفتن کلید قبلی، حتماً در پنل GapGPT ابطال (Revoke) و کلید تازه صادر کنید** |
| `FLASK_BIND_HOST` | پیش‌فرض `127.0.0.1` — فقط برای استقرار سرور واقعی `0.0.0.0` بگذارید |

## امنیت (خلاصهٔ تغییرات audit)

* رمزها با `pbkdf2:sha256:600000` (werkzeug، salted) ذخیره می‌شوند؛ ردیف‌های قدیمی SHA-256 در اولین ورود موفق خودکار ارتقا می‌یابند (lazy migration).
* احراز هویت API با نشست سمت سرور (توکن `secrets.token_urlsafe` + کوکی HttpOnly/SameSite=Strict) — `user_id` از نشست خوانده می‌شود، نه ورودی کلاینت؛ endpointهای عمومی whitelist صریح دارند.
* رمز عبور خام هرگز در صف همگام‌سازی ذخیره نمی‌شود (رمزنگاری با کلید خارج از دیتابیس: `desktop/.sync_secret.key`).
* سرور دسکتاپ فقط روی `127.0.0.1` گوش می‌دهد؛ مسیر `../` در سرور استاتیک فال‌بک مسدود است.
* قفل ضد brute-force در جدول `login_attempts` (ماندگار بین ری‌استارت‌ها).

## نکتهٔ pip

نصب بسته با pip به‌عنوان روش توزیع اصلی پشتیبانی نمی‌شود؛ اجرای رسمی از checkout مخزن است
(`python main.py`) چون `frontend/` و `data/` به‌صورت runtime-asset از ریشهٔ پروژه خوانده می‌شوند.

---

## 🚀 راند ۳۸ — معماری Hybrid Smart Solver (حل‌گر هوشمند ترکیبی)

### معماری

```
User Question
      ↓
Question Analyzer (solver_analysis) ← نرمال‌سازی + تشخیص پایه/مبحث/نوع/دشواری
      ↓
Grade Gate (grade_policy) ← فقط ۷ / ۸ / ۹ — هیچ فالبک بین‌پایه‌ای
      ↓
Smart Cache (solver_cache) ← کلید شامل پایه؛ سؤال تکراری بدون تماس AI
      ↓ (miss)
AI Solver (hybrid_solver) ← timeout ۲۲ ثانیه، بدون retry، خروجی JSON الزامی
      ↓ Validate (schema + فیلدها + گیت سرفصل پایه + چک عددی متقاطع)
Local Algorithm Engine (local_solvers) ← Arithmetic/Equation/Geometry/Percent/Sequence
      ↓
Local Database (solver_knowledge — g7/g8/g9 per-grade با metadata کامل)
      ↓
Educational Guidance ← همیشه پاسخ آموزشی؛ هرگز خطای فنی به دانش‌آموز
```

**خروجی استاندارد همهٔ موتورها:**
`{grade, topic, questionType, difficulty, answer, steps[], explanation, hints[], commonMistakes[], source, confidence, mode}`
با `mode ∈ ai | local_algorithm | local_database | cache | guidance`

### فایل‌های نو

| فایل | نقش |
|------|-----|
| `backend/grade_policy.py` | منبع واحد حقیقت پایه‌ها (۷/۸/۹) — گیت ابزارها + TOPIC_GRADES + curriculum |
| `backend/solver_analysis.py` | تحلیل‌گر سؤال: نرمال‌سازی + تشخیص پایه/مبحث/نوع/دشواری |
| `backend/solver_knowledge.py` | بانک دانش محلی per-grade با metadata کامل (steps/hints/commonMistakes) |
| `data/solver_knowledge/g7|g8|g9.json` | محتوای آموزشی ۳۳ مدخل سرفصل‌محور |
| `data/solver_knowledge/proofs_g7|g8|g9.json` | اثبات‌های تعاملی ۹ قاعده با گام/دلیل/انحرافی |
| `backend/local_solvers/` | موتور الگوریتمی: BaseSolver + ۶ موتور + Grade7/8/9Solver (فقط پیکربندی) |
| `backend/solver_cache.py` | کش هوشمند Grade-Aware (حافظه LRU + جدول DB با ایندکس یکتا) |
| `backend/hybrid_solver.py` | ارکستراتور Hybrid: cache → AI(validate) → local → knowledge → guidance |
| `backend/proof_engine.py` | موتور اثبات تعاملی: انتخاب گام + hint غلط + دلیل درست + اثبات کامل |
| `backend/solver_routes.py` | `/api/solver/solve|status|proofs/<g>|proof/start|proof/step` |
| `backend/question_kinds_seed.py` | بانک سؤال چندنوعی per-grade با learningObjective |
| `frontend/assets/js/question_renderers.js` | رندرر سؤال: MCQ/TF/FillBlank/Numeric/Ordering/Matching/Geometry |
| `frontend/assets/js/proofs_challenge.js` | چالش اثبات تعاملی UI + فالبک آفلاین تعبیه‌شده |
| `frontend/assets/css/hybrid_solver.css` | استایل پنل هوشمند + رندررها + چالش اثبات (دو تم) |

### تفکیک پایه‌ها (ضد نشت)

- پایه فقط از **دیتابیس** خوانده می‌شود (کاربر واردشده)؛ پایهٔ نامعتبر → رد صریح، **نه فالبک به پایهٔ دیگر**
- کلید کش = `sha256(grade + topic + متن نرمال)` + ستون `grade` در جدول + دفاع دوم هنگام خواندن
- بانک دانش و اثبات‌ها فقط از فایل پایهٔ خودش لود می‌شوند؛ مدخل با پایهٔ ناهمسان حتی داخل فایل هم رد می‌شود
- Grade Solver هر پایه فقط CAPABILITIES سرفصل خودش را دارد
- اعتبارسنج AI پاسخ حاوی محتوای خارج از سرفصل پایه را رد می‌کند (مثلاً «دلتا» برای هفتم)

### Offline-First

- درخواست AI بدون شبکه/پیکربندی → skip فوری؛ backoff ۶۰ ثانیه‌ای بعد از هر شکست شبکه
- timeout کلاینت با AbortController (۱۵–۲۸ ثانیه) — UI هرگز گیر نمی‌کند
- کش کلاینت (localStorage، ۷ روز) + کش سرور (۳۰ روز) — سؤال تکراری آفلاین هم جواب می‌گیرد
- چالش اثبات با دادهٔ تعبیه‌شدهٔ آفلاین کار می‌کند

### آزمون چندنوعی

- سؤال‌های درست/غلط، عددی، جای‌خالی، مرتب‌سازی، جورکردنی با `kind` + `learning_objective`
- تا ۲ سؤال چندنوعی در هر آزمون تضمین می‌شود (مشابه تضمین شکل‌های r36)
- تصحیح سمت سرور (`/api/quiz/kind-answer`) — جواب درست هرگز به کلاینت لو نمی‌رود (قانون بی‌فاش حفظ شد)

### تست

```bash
scripts/run_r38.sh              # ۶۸ چک E2E پذیرش (۱۸ سناریو)
scripts/test_r38_ai_mock.py     # ۱۰ چک مسیر AI-first (mock معتبر/نامعتبر/نشت پایه/شبکه)
NODE_PATH=<global_modules> node scripts/e2e_r38_browser.js   # ۱۱ چک مرورگری + کنسول
```

---

## ✨ راند ۳۹ — «AI همه‌جا»: هوش مصنوعی در تک‌تک بخش‌های برنامه

### فلسفه

تا راند ۳۸، حل‌گر و چت و آزمونِ هوشمند AI عمیق داشتند؛ اما خانه، پیش‌بینی، چالش، بازی‌ها،
پروفایل، سؤال‌های من، راهنما، دانشمندان و پنل ادمین سرد بودند. این راند هر صفحه را به یک
قابلیت هوشمندِ واقعی وصل می‌کند — با همان قراردادهای پروژه: زیرساخت واحد RunInfra،
خروجی JSON ساخت‌یافته + گارد زبان فارسی، **فالبک قطعی فارسی از دادهٔ واقعی همان کاربر**
(هیچ‌وقت خطای فنی یا صفحهٔ خالی)، گیت پایهٔ ۷/۸/۹ بدون فالبک بین‌پایه‌ای، و ددلاین ۲۵ ثانیه‌ای
سرور + ۳۵ ثانیه‌ای کلاینت (AbortController) تا UI هرگز گیر نکند.

### قابلیت‌ها به تفکیک صفحه

| صفحه | قابلیت هوشمند نو | مسیر |
|------|------------------|------|
| **خانه** | «بریفینگ امروزِ مربی هوشمند» — تمرکز/هدف کوچک/نکته بر اساس اشتباهات، تسلط و زنجیرهٔ خود کاربر (کش ۱۰ دقیقه + کلید روز تهران) | `GET /api/ai/briefing` |
| **آزمون** | ۱) «تحلیل هوشمند نتیجهٔ آزمون» در صفحهٔ نتیجه ۲) دکمهٔ «راهنمای هوشمند AI» با نردبان Hint ۴→۵ (قدم بعدی/حل کامل — قانون بی‌فاش حفظ می‌شود) | `POST /api/ai/exam-report` + `/api/hint/get` |
| **پیش‌بینی** | «روایت هوشمند گزارش» — عددها یعنی چه، اگر ادامه بدهی چه می‌شود، اولین قدم | `POST /api/ai/prediction-note` |
| **چالش‌ها** | «بازخورد هوشمند» برای پاسخ رد‌شده/در انتظار — بدون لو دادن جواب | `POST /api/ai/challenge-feedback` |
| **بازی‌ها** | «مربی بازی» — روایت شخصی‌سازی‌شدهٔ پیشنهاد بازی ضعف‌محور | `POST /api/ai/game-coach` |
| **سؤال‌های من** | «حل گام‌به‌گام سؤال تو» — تحلیل تصویری سؤال (vision) با توضیح چرایی گزینهٔ درست | `POST /api/ai/check-answer` |
| **پروفایل** | «تحلیل هوشمند اشتباه‌ها» — الگوی خطاها + توصیه‌های اقدام‌پذیر | `GET /api/ai/mistake-summary` |
| **اثبات‌ها** | «چرا این گام؟» — شهود + مثال عددی کوچک برای هر گام چالش اثبات (گیت پایه صریح) | `POST /api/ai/proof-step` |
| **حل‌گر** | «چرا اشتباه شدم؟» در حالت معلم — تشخیص سوءبرداشت + سؤال راهنما (بدون لو دادن جواب) | `POST /api/ai/guided-check` |
| **مسیر یادگیری** | ۱) نوار «پیشنهاد اختصاصی معلم AI» (صفحهٔ learn به `/api/teacher/suggest` وصل شد) ۲) «جمع‌بندی هوشمند مرور» بعد از جلسهٔ مرور | `/api/teacher/suggest` + `POST /api/ai/review-note` |
| **راهنما** | کارت «از معلم هوشمند بپرس» — پرش به چت با سؤال آماده | کلاینت‌محور |
| **دانشمندان** | «از معلم هوشمند بپرس» داخل بیوگرافی هر دانشمند با سؤال پیش‌پرشده | کلاینت‌محور |
| **پنل ادمین** | «بینش هوشمند پلتفرم» — آمار مصرف (کاربران/گفتگو/پیام/تصاویر/کش حل‌گر) + روایت مدیریتی AI | `GET /api/admin/ai-insights` |

### فایل‌های نو

| فایل | نقش |
|------|-----|
| `backend/ai_everywhere.py` | Blueprint یازده مسیر AI — JSON protocol + persian_guard + فالبک قطعی + گیت پایه + کش |
| `frontend/assets/js/ai_everywhere.js` | ماژول مشترک `AIEverywhere` — AbortController، رندر Markdown/KaTeX، کارت استاندارد دو-تم |
| `frontend/assets/css/ai_everywhere.css` | خانوادهٔ `.aie-*` هم‌خانوادهٔ duo-tutor (indigo/violet) + reduced-motion + موبایل |
| `scripts/e2e_r39_ai_everywhere.py` | ۳۴ چک E2E زندهٔ همهٔ مسیرها (mode whitelist، گیت پایه، ۴۰۱ مهمان، ادمین، رگرسیون حل‌گر) |
| `scripts/test_r39_ai_mock.py` | ۳۳ چک واحد با mock AI (معتبر/نامعتبر/شبکه قطع/not_configured) |
| `scripts/e2e_r39_browser.js` | ۸ چک مرورگری (بریفینگ خانه، نوار معلم learn، کارت راهنما، کنسول تمیز) |
| `scripts/run_r39.sh` | اجرای یک‌مرحله‌ای: بالا آوردن سرور + E2E |

### تغییرات `_ai_chat` (سازگار با عقب)

`backend/chat_ai.py::_ai_chat` حالا `timeout` و `retries` اختیاری می‌پذیرد (پیش‌فرض همان ۹۰s/۲).
مسیرهای «AI همه‌جا» با ددلاین ۲۵ ثانیه صدا می‌زنند تا کارت‌های محیطی حتی وقتی مدل اصلی
موقتاً pause است، در کمتر از نیم دقیقه با فالبک قطعی جواب بدهند.

### تست

```bash
scripts/run_r39.sh                                  # E2E زندهٔ ۳۴ چک
python3 scripts/test_r39_ai_mock.py                 # ۳۳ چک واحد mock (بدون کلید واقعی)
NODE_PATH=<global_modules> node scripts/e2e_r39_browser.js   # ۸ چک مرورگری + کنسول
python3 scripts/test_r38_ai_mock.py                 # رگرسیون r38: ۱۰/۱۰
python3 scripts/e2e_r38_hybrid.py                   # رگرسیون r38: ۶۸/۶۸
NODE_PATH=<global_modules> node scripts/e2e_r38_browser.js   # رگرسیون UI r38: ۱۱/۱۱
```

---

## 🚀 راند ۴۰ — «ماشین حساب هوشمند مطالب» + هندسهٔ تعاملی + آزمایشگاه کشف (r40)

### خلاصه
۱۳ محور درخواست کاربر: تغییر نام و سلسله‌مراتب محتوایی، هندسهٔ تعاملی واقعی در آزمون،
Proof Lab کشف‌محور، ریشه‌یابی باگ Unlock مسیر یادگیری، همگام‌سازی تغییر پایه،
Performance، سیستم صوتی یکپارچه، بهینه‌سازی توکن AI و کیفیت پاسخ.

### نکات کلیدی
| موضوع | توضیح |
|---|---|
| باگ اصلی Unlock | PUT کاملِ کلاینت blob پیشرفت سرور را پاک می‌کرد → `save_full_state_protected` + mirror کلاینت |
| نام‌گذاری | «حل سؤال هوشمند» → «ماشین حساب هوشمند مطالب» (نام اپ دست‌نخورده) |
| نقشهٔ محتوایی | `backend/content_map.py` + `GET /api/solver/content-map` با شناسهٔ پایدار `grade8.math.ch3.algebra` |
| هندسهٔ تعاملی | `GeoFigure.renderInteractive` — درگ با Pointer Events، constraints (onCircle/onLine/fixedDist/bounds/snapGrid)، اندازه‌گیری زنده؛ گونهٔ سؤال `geo_interactive` با تصحیح سرورمحور + تلورانس |
| آزمایشگاه کشف | فرضیه (با حداقل ۲ دستکاری 🧰) → آزمایش → کشف → راهنمای ۳پله‌ای → توضیح → اثبات |
| تغییر پایه | رویداد `grade:changed` + `__gradeResetHooks` — همهٔ حافظه‌های ماژولی بازنشانی می‌شوند |
| Performance | delta-PUT وضعیت (۲۴–۲۱۱ بایت به‌جای blob کامل) + skip-unchanged + پنجرهٔ تاریخچهٔ چت ۱۶ پیام + dedupe |
| صدا | سه موتور → SoundFX مرجع واحد؛ محدودکنندهٔ ۶ صدا؛ چیپ achievement؛ ولوم در پروفایل |
| توکن AI | بودجهٔ per-surface (چت ۲۵۰۰/حل‌گر ۳۰۰۰/کارت ۱۲۰۰/هینت ۷۰۰–۹۰۰) + کش `ai_cache` (هینت ۵ + معلم آزمون) |
| گیت‌های نو | quadratic/poly_factor(۸،۹)، comb/perm(۹)، gcd/lcm(۷،۸)، power(۷ به بعد)… — طبق سرفصل کتاب |

### تست
| تست | تعداد |
|---|---|
| `scripts/e2e_r40.py` (۱۱ گروه سناریو) | ۵۴/۵۴ |
| `scripts/e2e_r40_browser.js` (مرورگر واقعی — درگ/کشف/صدا/کنسول) | ۱۳/۱۳ |
| رگرسیون r38 / r39 / r37 | ۶۸/۶۸ · ۳۴/۳۴ · ۲۹/۲۹ |
