# AI_HANDOFF.md — سند تحویل پروژه «آموزشگاه ریاضی هوشمند»

> **این فایل منبع حقیقت فعلی پروژه است.** هر agent قبل از هر تغییری باید این فایل را از ابتدا تا انتها بخواند. اگر بین حافظه‌ی خودت و این فایل اختلافی بود، **این فایل مرجع است**.
>
> آخرین به‌روزرسانی: راند ۳۹ («AI همه‌جا» — ۱۱ مسیر نو در backend/ai_everywhere.py + ماژول مشترک frontend ai_everywhere.js: بریفینگ خانه، تحلیل آزمون، روایت پیش‌بینی، بازخورد چالش، مربی بازی، توضیح تصویری سؤال، تحلیل اشتباهات پروفایل، چرایی گام اثبات، تحلیل خطای حالت معلم، جمع‌بندی مرور، بینش ادمین — همه با فالبک قطعی فارسی + گیت پایه + ددلاین ۲۵s).

---

## ۰. وضعیت فعلی پروژه به‌یک‌نگاه

| بُعد | وضعیت |
|---|---|
| **repo** | `amirrezakalantariazad2012-lgtm/math-desktop-app` (branch `master`) |
| **راندهای انجام‌شده** | ۳۹ راند (آخرین: راند ۳۸ — Hybrid Smart Solver؛ راند ۳۹ — «AI همه‌جا» ۱۱ مسیر نو) |
| **پایه‌های پوشش‌داده‌شده** | ۷، ۸، ۹ + مسیر سمپاد |
| **Backend** | Flask 3.1 + SQLite + pywebview (دسکتاپ) |
| **Frontend** | Vanilla JS، SPA، RTL فارسی، اعداد فارسی در UI |
| **AI Provider** | RunInfra (`https://api.runinfra.ai/v1`) با مدل `glm-5-3-flash` |
| **حالت اجرا** | `python main.py server` (سرور) یا `python main.py desktop` (دسکتاپ) |
| **بازه‌ی اجرا** | `http://localhost:8000` (صفحه‌ی اصلی `/dashboard`) |
| **Python** | `/home/z/.venv/bin/python3` (همیشه با این مسیر) |
| **راه‌اندازی دیتابیس** | خودکار در اولین اجرا (SQLite)، migrationslazy-add-column |
| **ادمین پیش‌فرض** | از `data/chat_config.json` یا `.env.desktop` خوانده می‌شود (هرگز در کد) |

---

## ۱. معماری فعلی

### ۱.۱ Backend (Python — `backend/`)

| فایل | نقش | خط |
|---|---|---|
| `app.py` | Flask app، تمام routeها، startup، auth | ۲۹۱۷ |
| `database.py` | SQLite/Postgres adapter، schema، migrations | ۹۸۱ |
| `auth_session.py` | session token + HttpOnly cookie، login/logout/register |
| `admin_security.py` | gate ادمین، Fernet vault، audit log |
| `admin_panel.py` | پنل مدیریت (کاربران/چالش/امنیت/AI) |
| `chat_ai.py` | **ارتباط با RunInfra**، `_ai_chat` تابع مرکزی، fallback models |
| `chat_user_context.py` | ساخت system prompt با context کاربر (پروفایل/تاریخچه/weakness) |
| `chat_service.py` / `chat_secure_context.py` / `chat_intents.py` | سرویس چت، امنیت، تشخیص نیت |
| `chat_access.py` / `chat_limits.py` / `chat_limit_credits.py` | gate دسترسی، rate limit، credit |
| `chat_image_gen.py` / `chat_image_limits.py` | ساخت تصویر آموزشی (OpenRouter legacy) |
| `adaptive_planner.py` | برنامه‌ریز تطبیقی هوشمند (AI یا fallback) — راند ۲۸ |
| `adaptive_quiz.py` | آزمون تطبیقی با Elo per topic |
| `learning_path.py` | موتور مسیر یادگیری: XP، level، Elo، mastery، streak، daily |
| `learning_content/__init__.py` | لودر UNITS (handwritten + generated + sampad) |
| `learning_content/grade7.py` `grade8.py` `grade9.py` | یونیت‌های رسمی هر پایه |
| `learning_content/sampad_g7.py` `sampad_g8.py` `sampad_g9.py` | یونیت‌های سمپاد (هرمندی) |
| `learning_content/sampad_g7_book.py` `sampad_g8_book.py` `sampad_g9_book.py` | یونیت‌های فصل‌محور سمپاد (راند ۲۵) |
| `learning_content/textbook/textbook_g*.py` | یونیت‌های فصل‌محور رسمی (۱۳ فایل) |
| `guided_solver.py` | حالت معلم سقراطی (راند ۱۵) — ۱۸ عملیات با strategy/steps/finalQ |
| `error_diagnosis.py` | تشخیص نوع اشتباه و درس جبرانی |
| `topic_teacher.py` | آموزش مبحث (۸۰۰+ خط، شامل teacher_plan) |
| `teacher_plan.py` | پلن خودنویس معلم (۳ پلن) |
| `teacher_suggest.py` | پیشنهاد AI بر اساس ضعف Elo (کش ۱۰دقیقه) |
| `user_questions.py` | بانک سؤال کاربر + delete + count |
| `question_gen.py` | تولید سؤال توسط AI |
| `challenges.py` / `league.py` / `gamification.py` | چالش هفتگی، لیگ ۱۲لایه، XP/Elo |
| `exam_lock.py` | قفل آزمون (online proctor) |
| `health.py` | `/api/health` |
| `ai_secrets.py` | stub — کلید دیگر در کد نیست (راند ۱۱) |
| `ai_settings.py` | ادمین کلید API را از DB می‌خواند/می‌نویسد |
| `config.py` | کانفیگ runtime (database URL، paths) |
| `user_state.py` | load/save user_app_state blob (شامل learning) |

### ۱.۲ Frontend (Vanilla JS — `frontend/`)

| فایل | نقش |
|---|---|
| `index.html` | shell، sidebar، topbar، hud، 所有 page containers |
| `app.js` | router (navigateToPage نه hash)، store، init |
| `auth.js` | login/register/logout/session |
| `learn.js` | مسیر یادگیری، رندر lesson، handle exercise (mcq/tf/input/order/steps) |
| `quiz.js` | آزمون تطبیقی، handle answer، review |
| `smart_solver.js` | حل‌گر هوشمند (chat با AI + نمودار + کارت‌ها) |
| `mathlab.js` / `mathlab_scenes.js` | موتور بوم نقاشی هندسی (canvas) |
| `proofs_lab_g7.js` `g8.js` `g9.js` `sampad.js` / `proofs_enhanced/` | اثبات‌های تعاملی هر پایه |
| `proofs_lab_curated.js` | اثبات‌های کیوریتد ۱۵۰+ |
| `proof_teacher.js` | حالت معلم سقراطی اثبات‌ها |
| `mascot.js` | طوطی (هوشا) — شناور، قابل کشیدن |
| `sound.js` | موتور صوتی WebAudio (ADSR، ۱۸ chip) — راند ۲۸ |
| `games_hub.js` / `game.js` | مرکز بازی + ۱۰ بازی مکانیک‌محور |
| `profile.js` | پروفایل، level، XP، achievements، نمودار ۱۴روزه |
| `admin.js` | پنل ادمین (۵ تب) |
| `chatbot.js` | چت‌بات (sidebar، کامپوزر، attachment) |
| `global_search.js` | جست‌وجوی فازی فارسی (لون‌اشتاین + مرزواژه‌ای) — راند ۲۴ |
| `theme.js` | تم روشن/تیره |
| `md_render.js` | رندر Markdown + KaTeX با محافظت فرمول |
| `leaderboard.js` | جدول لیگ هفتگی |
| `help.js` | راهنما |
| `history.js` | تاریخچه‌ی سؤال‌ها |
| `hud.js` | HUD بالای صفحه (streak، diamond، XP) |
| `fx.js` | جلوه‌ها (کانفتی، انفجار سطح، بارش الماس) |
| `duo-ui.js` | اجزای UI سبک دوانگو |
| `assets/` | CSS، تصاویر، Vazirmatn font، KaTeX |

### ۱.۳ Desktop (pywebview)

| فایل | نقش |
|---|---|
| `desktop/__init__.py` | مانیفست دسکتاپ، sync secret، runtime detect |
| `main.py` | entry — `python main.py [server\|desktop]` |
| `scripts/create_admin.py` | ساخت ادمین از env یا پرامپت امن |
| `scripts/e2e_r*.py` | تست‌های E2E هر راند |
| `tests/` | تست‌های runtime + api + regression |

### ۱.۴ ذخیره‌سازی

- **SQLite**: `data/local.db` (default، auto-created)
- **Postgres**: با `DATABASE_URL` (اختیاری، برای استقرار)
- **State blob**: `user_app_state` (JSON) شامل `learning` (Elo/mastery/streak/XP/progress)
- **Secret files** (هرگز در git): `data/secret.key` (Fernet)، `desktop/.sync_secret.key`، `.env.desktop`، `data/chat_config.json`

---

## ۲. تکنولوژی‌ها

| لایه | تکنولوژی | نسخه |
|---|---|---|
| Python | ۳.۱۰+ | tested on ۳.۱۱ |
| Web Framework | Flask | ۲.۳–۳.x |
| WSGI | Werkzeug | ۳.۰+ |
| CORS | Flask-CORS | ۴.۰+ |
| Auth | PyJWT + werkzeug cookies | ۲.۸+ |
| Crypto | cryptography (Fernet) | ۴۱.۰+ |
| Math | sympy, numpy, scikit-learn, pandas | latest |
| PDF | pymupdf (fitz), pypdf | ۱.۲۴+, ۴.۰+ |
| Image | Pillow | ۱۰.۰+ |
| Desktop | pywebview (EdgeChromium on Windows) | ۴.۲.۱+ |
| HTTP | requests, urllib (stdlib) | latest |
| Frontend | Vanilla JS (no React/Vue) | ES2020 |
| Math render | KaTeX | latest |
| Markdown | marked + DOMPurify | latest |
| Font | Vazirmatn (Persian) | latest |

---

## ۳. مسیرهای فایل مهم

```text
/home/z/my-project/                       # ریشه‌ی محیط اجرا
├── .env                                  # DATABASE_URL (file:sqlite)
├── .git/                                 # git repo (initial commit only)
├── worklog.md                            # worklog مشترک چندعاملی
├── math-desktop-app/                     # ← ریشه‌ی پروژه‌ی واقعی (کلون شده)
│   ├── AI_HANDOFF.md                     # همین فایل
│   ├── CHECKLIST.md                      # چک‌لیست ارتقا (نسخه‌ی ۲.۰)
│   ├── README.md                         # راهنمای اجرا + امنیت
│   ├── main.py                           # entry
│   ├── requirements.txt
│   ├── pyproject.toml
│   ├── backend/                          # ← همه‌ی Python
│   │   ├── app.py
│   │   ├── chat_ai.py                    # ← AI provider
│   │   ├── adaptive_planner.py
│   │   ├── guided_solver.py
│   │   ├── learning_path.py
│   │   ├── learning_content/
│   │   │   ├── __init__.py                # ← loader
│   │   │   ├── grade7.py grade8.py grade9.py
│   │   │   ├── sampad_g7.py sampad_g8.py sampad_g9.py
│   │   │   ├── sampad_g7_book.py sampad_g8_book.py sampad_g9_book.py
│   │   │   ├── textbook/textbook_g*.py    # ۱۳ فایل فصل‌محور
│   │   │   └── generated/g*.json         # يونیت‌های تولید‌شده (topup)
│   │   ├── knowledge_base/                # ← راند ۳۰ (نو)
│   │   │   ├── __init__.py
│   │   │   ├── extract.py                # استخراج ساختار از PDF
│   │   │   ├── graph.py                   # گراف مفهوم + پیش‌نیاز
│   │   │   ├── retriever.py              # Context Retrieval برای AI
│   │   │   └── data/                      # JSON استخراج‌شده
│   │   ├── database.py
│   │   └── ...                           # ۵۰+ ماژول دیگر
│   ├── frontend/                         # ← کلاینت
│   │   ├── index.html                    # shell
│   │   ├── app.js                        # router
│   │   ├── learn.js
│   │   ├── smart_solver.js
│   │   ├── proofs_*.js
│   │   └── assets/
│   ├── desktop/                          # ← pywebview shell
│   ├── data/                             # ← runtime files (gitignored)
│   │   ├── local.db                      # SQLite (auto)
│   │   ├── chat_config.json              # AI key (gitignored)
│   │   └── secret.key                    # Fernet (gitignored)
│   ├── scripts/                          # ← utility scripts
│   └── tests/                            # ← E2E + regression
└── upload/                               # ← ۶ PDF آپلود‌شده
    ├── کتاب ریاضی پایه هفتم.pdf
    ├── کتاب ریاضی پایه هشتم.pdf
    ├── کتاب ریاضی پایه نهم.pdf
    ├── کتاب ریاضی سمپاد پایه هفتم.pdf
    ├── کتاب ریاضی سمپاد پایه هشتم.pdf
    └── کتاب ریاضی سمپاد پایه نهم.pdf
```

---

## ۴. تاریخچه‌ی راندهای قبلی (خلاصه)

| راند | خلاصه |
|---|---|
| ۱-۵ | پایه، auth، learning path ساده، question bank اولیه، ChatGPT API ساده |
| ۶-۱۰ | پنل ادمین، حالت آزمون، proofs ابتدایی، smart solver اولیه، fle milestone |
| ۱۱ | security fix: کلید API از کد خارج شد (OpenRouter) |
| ۱۲-۱۴ | طوطی شناور، حالت آزمون ساختاری، دیباگ proofs، مدل خلوت‌سریع |
| ۱۵ | رفع ایراد داوران: guided solver سقراطی، error diagnosis، انطباق پایه، ۶ کاوشگر هندسی، مسائل دنیای واقعی، بانک v4.0 |
| ۱۶-۱۷ | حالت معلم proofs، مهاجرت به RunInfra/glm-5-3-flash، چت‌بات pro |
| ۱۸ | بازطراحی چت‌بات، حالت معلم برای همه‌ی مباحث حل‌گر، نمایش درسنامه در proofs |
| ۱۹ | رفع رندر کسر KaTeX (سلکتور عمومی دور می‌زد) |
| ۲۰ | proofs کلاسیک به پایه‌ی ۸، پخش خودکار، ثبت تکمیل |
| ۲۱ | پنل ادمین کامل (۵ تب)، Fernet vault، activity_log، پیشنهاد AI معلم، چشم طوطی |
| ۲۲ | مرکز فرماندهی چالش، لیگ ۱۲ لایه، آزمون بی‌فاش، چت‌بات پرمیوم، ۱۰ بازی، داشبورد ادمین |
| ۲۳ | بازسازی بر پایه‌ی بازخورد: پنل ادمین، بازی‌ها از صفر، چت‌بات، پروفایل، آزمون هوشمند |
| ۲۴ | سمپاد سراسری، سوییچ is_sampad، مسیر سمپاد، بانک سؤال سمپاد، proofs سمپاد، سرچ فازی، ۲ بازی نو سمپاد |
| ۲۵ | کتاب‌های واقعی سمپاد، هم‌ترازی درسنامه با فصل کتاب، ۱۵۲ سؤال ارجاع‌دار |
| ۲۶ | حذف طوطی از solver (page-aware CSS) |
| ۲۷ | سمپاد دولینگویی + شاهکار مسیر یادگیری |
| ۲۸ | هوشمند تطبیقی AI + ۱۵۰۰ سؤال هندسه + اثبات‌های ۱۰۰۰ لول + موتور صوتی |
| ۲۹ | حذف کتابخانه‌ی حل گام‌به‌گام از solver (به درخواست کاربر) |
| ۳۰ | Knowledge Base از ۶ PDF + Context Retrieval + prerequisite graph |
| ۳۱ | Smart Solver KB + Hint System 4لایه + Adaptive Engine + VLM KB |
| ۳۲ | Mistake Log دائمی + موتور مرور هوشمند + معلم AI با ۱۲ پرامپت تخصصی |
| ۳۳ | زیباسازی چت‌بات + حذف نام لاتین مدل، ۳ بازی جدید + فیلتر پایه/سمپاد، گارد فارسی AI + معلم در حل‌گر، ۲ کاوشگر جدید اثبات‌ها |
| ۳۴ | چت‌بات → محیط کامل یکپارچه (full-bleed + کنتراست AA)، سوابق پروفایل تم‌آگاه و خوانا، معلم context-aware در همهٔ ابزارهای حل‌گر (داک + /api/tutor/tool)، autoTex (ریاضی متن‌ساده → KaTeX)، کاوشگر تشابه + بازخورد داده‌محور معلم اثبات |
| ۳۵ | کاوشگرهای فعال اول فهرست اثبات‌ها + کارت ویژهٔ فیثاغورس + پنل قهرمان AA + ریشه‌یابی قواعد مردهٔ html[data-theme=light] |
| ۳۶ | تفکیک پایه‌ها (ابزارهای اختصاصی ۷/۹) + تعیین سطح + سیستم جان/بازنویسی تطبیقی + «بازی کن و سریع شو» + کاوشگرهای کشف‌محور (predict) + GeoFigure + اثبات‌های Drag&Drop/دلیل + پنل آزمون بازطراحی‌شده + عملکرد |

---

## ۵. قوانین پروژه

1. **Inspect → Understand → Extend → Test** نه Delete → Rewrite → Hope
2. هیچ فایل فعال را بدون بررسی وابستگی حذف نکن (`grep`+`search` قبل از حذف)
3. رمزها هرگز در کد/فرانت‌اند/گیت/لاگ/اسکرین‌شات نباشند
4. ادمین از env/`data/chat_config.json` خوانده می‌شود (هرگز hardcode)
5. SQLite با env `DATABASE_URL` هنگام اجرای لوکال حذف شود: `env -u DATABASE_URL`
6. همه‌ی مسیرها از `/home/z/my-project/math-desktop-app/` نسبی باشند
7. Python همیشه `/home/z/.venv/bin/python3` (نه pip مستقیم)
8. Frontend فقط با Backend صحبت می‌کند (هرگز مستقیم با AI Provider)
9. اعداد فارسی در UI؛ اعداد لاتین در API/DB مجاز اما UI تبدیل می‌کند
10. هر راند یک فاز متمرکز (طبق رویه‌ی ۱۷-۲۹)
11. هر تغییر باید با E2E تست شود (رجوع به `scripts/e2e_r*.py`)
12. طوطی/هوشا از solver حذف شده (راند ۲۶) — برنگردد مگر درخواست صریح
13. حالت معلم از مسیر یادگیری حذف شده (راند ۲۷) — فقط در solver و proofs
14. کتابخانه‌ی PDF سمپاد حذف شده (راند ۲۷) — بازنویسی محتوای فصل‌محور جایگزین
15. کتابخانه‌ی حل گام‌به‌گام قدیمی حذف شده (راند ۲۹)

---

## ۶. روش اجرا

### ۶.۱ سرور محلی

```bash
cd /home/z/my-project/math-desktop-app
env -u DATABASE_URL /home/z/.venv/bin/python3 main.py server
# URL: http://localhost:8000/dashboard
```

### ۶.۲ دسکتاپ

```bash
cd /home/z/my-project/math-desktop-app
python main.py desktop
```

### ۶.۳ ساخت ادمین

```bash
ADMIN_USERNAME=admin ADMIN_PASSWORD='رمز-قوی' python scripts/create_admin.py
# یا cp .env.example .env.desktop و پر کردن مقادیر
```

### ۶.۴ نصب deps

```bash
/home/z/.venv/bin/python3 -m pip install -q -r requirements.txt
# (pip مستقیم کار نمی‌کند؛ venv专用的 python)
```

### ۶.۵ تست

```bash
# E2E راند N
python scripts/e2e_r<N>.py

# regression
python scripts/e2e_audit_fixes.py
```

---

## ۷. تله‌های شناخته‌شده

1. **`DATABASE_URL` محیطی**: هنگام اجرای SQLite لوکال، متغیر `DATABASE_URL` که در `.env` ریشه‌ی `/home/z/my-project/` هست، باید با `env -u DATABASE_URL` حذف شود. در غیر این صورت برنامه‌ی Postgres فرض می‌کند و شکست می‌خورد.
2. **pip مستقیم**: در venv کار نمی‌کند؛ همیشه `/home/z/.venv/bin/python3 -m pip`.
3. **سلکتور عمومی KaTeX**: در راند ۱۹ رفع شد — هرگز `* { font-family: Vazirmatn }` نزن؛ زیردرخت KaTeX را مستثنی کن.
4. **پرانتز خالی در classList.add**: (راند ۲۰) باعث کرش onCheck می‌شود — همیشه guard بزن.
5. **API Key قدیمی**: کلید قبلی OpenRouter در راند ۱۱ لو رفته و ابطال شد؛ جایگزین RunInfra شد. هرگز به کد برنگردان.
6. **`EMBEDDED_DEFAULT_KEY` در chat_ai.py**: کلید پیش‌فرض RunInfra همراهِ کد هست (به‌عنوان fallback آخر). این کلید public است. اگر ادمین کلید جدید در DB گذاشت، این کلید نادیده گرفته می‌شود. هرگز این کلید را در reply/commit/log چاپ نکن.
7. **`backend/.env.server` یا `.env.desktop`**: اگر نباشند، program با warning ادامه می‌دهد (نه fail).
8. **Long-running AI requests**: timeout ۹۰ ثانیه + ۲ retry — اگر سرور RunInfra دیر پاسخ دهد، کاربر صبر می‌کند. در پرامپت‌های verbose کوتاه بنویس.
9. **Frontend page navigation**: همیشه `navigateToPage(name)` نه `window.location.hash`. hash routing از راند ۲۹ حذف شد.
10. **lesson ids**: قالب دقیق `g<grade>-u<unit>-l<n>` — تابع `iter_all_lessons` به آن وابسته است.
11. **topic ids عددی**: مباحث در DB با id عددی هستند (مثل ۹۱۰ برای ترتیب عمل‌ها در سمپاد گ۷). یونیت‌ها با `topicIds: [910]` لینک می‌شوند.

---

## ۸. امکاناتی که اضافه شده‌اند (کلیدی)

- مسیر یادگیری دولینگویی (راند ۲۷)
- آموزش کتاب‌های درسی فصل‌محور (راند ۲۵)
- مسیر سمپاد با گیت ۳لایه (راند ۲۴/۲۷)
- بانک سؤال + ۱۵۰۰ سؤال هندسه (راند ۲۸)
- سؤال‌های هندسه ۲۱/۲۲/۲۳ (متمم/مکمل/فیثاغورس/تشابه/تالس/حجم)
- حل‌گر هوشمند با حالت معلم سقراطی (راند ۱۵)
- حالت معلم در اثبات‌ها (راند ۱۶/۱۸)
- اثبات‌های تعاملی ۱۰۰۰ لول (راند ۲۸) — شامل proofs_lab_*.js و proofs_enhanced/
- MathLab (canvas هندسی)
- معلم AI با پیشنهاد شخصی‌سازی‌شده (راند ۲۱)
- adaptive_planner هوشمند (راند ۲۸) — AI تعداد و سهمیه تصمیم می‌گیرد
- Elo per topic + skillMastery + error_diagnosis
- پروفایل دانش‌آموز: سطح، XP، استریک، ۱۸ دستاورد، نمودار XP ۱۴روزه (راند ۲۳)
- لیگ ۱۲لایه هفتگی (راند ۲۲)
- چالش روزانه/هفتگی
- ۱۰+ بازی مکانیک‌محور (راند ۲۲-۲۴)
- چت‌بات پرمیوم با avatar، file upload، درگ‌انددراپ، poll ۲ثانیه (راند ۲۳)
- طوطی/هوشا (شناور، قابل کشیدن، حذف از solver در راند ۲۶)
- موتور صوتی ۱۸ چیپ (راند ۲۸)
- پنل ادمین ۵ تبه با Fernet vault + audit + activity log (راند ۲۱)
- پیشنهادهای AI teacher (راند ۲۱)
- گیت دسترسی سمپاد (۴لایه سرور) (راند ۲۴)
- سرچ فازی فارسی (لون‌اشتاین + مرزواژه‌ای) (راند ۲۴)
- سیستم تست E2E per-round (scripts/e2e_r*.py)
- بازطراحی UI ultra.css + Aurora gradients + glassmorphism (راند ۲۳)
- ساخت ادمین با رمز pbkdf2 ۶۰۰k rounds + lazy migration SHA-256

---

## ۹. امکاناتی که عمداً حذف شده‌اند (برنگردان مگر درخواست صریح)

- ❌ کتابخانه‌ی PDF سمپاد (راند ۲۷ — محتوای فصل‌محور جایگزین)
- ❌ بخش جزوات (قدیمی)
- ❌ کتابخانه‌ی حل گام‌به‌گام قدیمی (راند ۲۹ — solver_lab.js حذف شد)
- ❌ حالت معلم داخل مسیر یادگیری (راند ۲۷ — فقط در solver و proofs ماند)
- ❌ طوطی از solver (راند ۲۶ — با قانون CSS page-aware)

---

## ۱۰. محدودیت‌های مهم

- زبان UI فقط فارسی + RTL. اعداد فارسی در UI نمایش داده می‌شوند (تبدیل لاتین↔فارسی در فرانت).
- محتوای رسمی هر پایه فقط مختص همان پایه (هرگز cross-grade) — `lesson.id = g<grade>-...`.
- محتوای سمپاد فقط برای `users.is_sampad = 1` نمایش داده می‌شود (gate ۴لایه سرور).
- AI همیشه با RunInfra — تغییر provider فقط با دلیل فنی.
- `EMBEDDED_DEFAULT_KEY` public است؛ ادمین باید کلید اختصاصی در DB بگذارد.
- اگر `data/chat_config.json` نباشد، برنامه از `EMBEDDED_DEFAULT_KEY` استفاده می‌کند.
- Frontend فقط با Backend. هیچ fetch به `api.runinfra.ai` از فرانت نباید بزند.
- حجم PDF کتاب‌های سمپاد بزرگ (~۵MB) — هرگز در repo قرار نده (gitignored).
- sympy برای validation ریاضی هست ولی برای کاربرDIR عملی استفاده نمی‌شود (performance).

---

## ۱۱. روش commit/push

```bash
cd /home/z/my-project/math-desktop-app
# بررسی
git status
git diff --cached | rg -i "github_pat|AAHN|secret\.key|token=" && echo "LEAK!" || echo "clean"
# commit
git add -A
git -c user.name="AI Agent R30" -c user.email="ai@local" commit -m "🧠 راند ۳۰: ... (E2E .../...)"
# push (PAT داخل remote URL هست؛ نیازی به auth اضافی نیست)
git push origin master
```

---

## ۱۲. Worklog

- فایل مشترک چندعاملی: `/home/z/my-project/worklog.md`
- هر agent قبل از شروع باید `tail -60 /home/z/my-project/worklog.md` بزند.
- بعد از کار، بخش جدید با جداکننده‌ی `---` اضافه می‌کند (append-only).

---

## ۱۳. وضعیت AI

| بُعد | وضعیت |
|---|---|
| Provider | RunInfra (`https://api.runinfra.ai/v1`) |
| Model | `glm-5-3-flash` (GLM 5.3 Flash) |
| Fallback models | `deepseek-v4-flash`, `nemotron-3-5-lightning-30b` (فقط وقتی اصلی not-found/paused) |
| Timeout | ۹۰s، ۲ retry |
| Max tokens | ۴۰۹۶ |
| Temperature | ۰.۴ |
| Reasoning effort | `low` (پیش‌فرض — سرعت بالا) |
| API Key | ادمین در DB > env (`AI_API_KEY`/`RUNINFRA_API_KEY`) > `EMBEDDED_DEFAULT_KEY` |
| Endpoints | `/api/chat/send`, `/api/teacher/plan`, `/api/adaptive/plan`, `/api/smart-solver/...` |
| Prompt اصلی | `CHAT_SYSTEM_PROMPT` در `backend/chat_ai.py` |
| Context builder | `backend/chat_user_context.py:build_chat_system_prompt` |
| Probing | حذف شده (راند ۱۷) — RunInfra always-on فرض می‌شود |
| Image gen | OpenRouter legacy (gemini-image) — اگر نباشد شکست می‌خورد بدون شکستن چت |

---

## ۱۴. وضعیت مسیر یادگیری

- ساختار: `UNITS → lessons → exercises`
- تمرین‌ها: `mcq`, `tf`, `input`, `order`, `steps` (سقراطی)
- State: `user_app_state.learning = {topicMastery, skillMastery, progress, gems, streak, ...}`
- Elo: per-topic (default ۱۱۵۰، min ۷۵۰، max ۱۶۵۰)
- XP: cumulative، سطح ۱-۱۳+ با عنوان فارسی
- Streak: روزانه، با freezes
- DailyGoal: ۳۰ XP/day default
- Score predictor: `score_predictor.py:extract_app_features` برای prompt AI

---

## ۱۵. وضعیت سمپاد

- Gate: `users.is_sampad = 1` (ادمین از پنل تنظیم می‌کند)
- مسیر: ۹ یونیت سمپاد (هر پایه ۳) + ۱۸ یونیت فصل‌محور book (هر پایه ۶)
- بانک سؤال: مباحث ۹۰۱-۹۱۶ + ۹۲۰-۹۲۵ + ۹۳۰-۹۳۵ (مجموعاً ~۲۶۰ سؤال)
- Proofs: ۱۵ اثبات تعاملی 🏅 با داشبورد اختصاصی + gate
- Games: ۲ بازی انحصاری سمپاد (۲۰۴۸ ادغام، کن‌کن) + ۵ ژنراتور سؤال سمپاد
- Solver: ۳ مبحث با پرامپت اختصاصی
- Teacher: ۳ پلن خودنویس + جلسه‌ی سقراطی از درس‌ها
- پنل ادمین: تب جدا برای سوییچ is_sampad

---

## ۱۶. وضعیت حل‌گر

- موتور اصلی: `backend/guided_solver.py` (۷۸۶ خط)
- ۱۸ عملیات سقراطی: strategyQ → steps[] → finalQ → answer
- اعداد واقعی از ورودی دانش‌آموز (نه مثال ثابت)
- AI fallback: اگر الگوریتم داخلی جواب نداشت، `chat_ai.py` با `SOLVER_FALLBACK_PROMPT`
- راند ۲۹: کتابخانه‌ی solver_lab (چیپ‌های آیکون‌دار ۵۰ سناریو) حذف شد
- Frontend: `frontend/smart_solver.js` + chat با AI + نمودار
- طوطی: در صفحه‌ی solver حذف شده (راند ۲۶، page-aware CSS)

---

## ۱۷. وضعیت اثبات‌ها

- ۱۵۰+ اثبات تعاملی در `frontend/proofs_lab_*.js`
- ۱۵ اثبات سمپاد در `frontend/proofs_lab_sampad.js`
- ۱۷۰ اثبات کیوریتد در `frontend/proofs_lab_curated.js` (۱۴٬۳۱۲ چک صحت)
- موتور: canvas، normalizer کسر، قاب گرادیان، گلوی arrow/mark
- حالت معلم: `frontend/proof_teacher.js` — پیش‌بینی ایده → کشف گام‌به‌گام → جمع‌بندی
- API: `/api/proofs/*`، تکمیل با ⭐ + ۸XP و نشان ✓

---

## ۱۸. وضعیت بانک سؤال

| منبع | تعداد | توضیح |
|---|---|---|
| مباحث پایه‌ای (هندسه) | ~۱۵۰۰ | راند ۲۸ — ۲۱/۲۲/۲۳ × ۵۰۰ |
| مباحث سمپاد (۹۰۱-۹۱۶) | ~۱۵۲ | راند ۲۵ — ارجاع به فصل کتاب |
| مباحث رسمی | ~۲۶۰ | راند ۲۵ — ۲۸ مبحث، ۸ سؤال/مبحث |
| کل تخمینی | ~۲۰۰۰+ | در DB با metadata کامل |
| Generator | AI | `backend/question_gen.py` با ولیدیشن |
| Types | MCQ, Numeric, Short, Fill, T/F, Error Detection, Ordering, Multi-Step, Descriptive, Combined, Challenge |
| Difficulty | Easy, Medium, Hard, Combined, Challenge, Sampad |

---

## ۱۹. راند ۳۰ — Knowledge Base از PDF

### هدف
ساخت یک Knowledge Base ساختاریافته از ۶ PDF (۳ رسمی + ۳ سمپاد برای پایه‌های ۷/۸/۹) که:
- ساختار: `Grade → Chapter → Topic → Subtopic → Concept → Skill → Prerequisite → Reference`
- توسط AI Tutor برای Context Retrieval استفاده می‌شود (به‌جای ارسال کل PDF به API)
- با موتور adaptive_planner و guided_solver یکپارچه می‌شود

### فایل‌های جدید
- `backend/knowledge_base/__init__.py` — package entry
- `backend/knowledge_base/extract.py` — استخراج با pymupdf
- `backend/knowledge_base/graph.py` — گراف مفهوم + prereq
- `backend/knowledge_base/retriever.py` — Context Retrieval برای AI
- `backend/knowledge_base/data/*.json` — JSON استخراج‌شده
- `scripts/build_knowledge_base.py` — یکبار اجرا، استخراج را cache می‌کند
- API: `/api/kb/lookup`, `/api/kb/concept/<id>`, `/api/kb/graph/<grade>`

### یکپارچه‌سازی
- `chat_user_context.build_chat_system_prompt` → اضافه‌کردن relevant knowledge از KB
- `adaptive_planner` → استفاده از prereq graph برای تشخیص ضعف پیش‌نیاز
- `guided_solver` → استفاده از concept lookup برای توضیح بهتر

### محدودیت این راند
- AI در استخراج اولیه استفاده نمی‌شود (صرفا pymupdf text extraction + heuristics)
- استخراج با AI (VLM) برای راند بعدی
- هیچ فایل فعلی overwrite نمی‌شود

---

## ۱۹.ب. راند ۳۱ — Smart Solver KB + Hint System + Adaptive Engine + VLM KB

> چهار فاز این راند به‌صورت کامل اجرا شد: ۱۲، ۱۷، ۱۰-۱۳، ۲-۳ VLM.

### فاز ۱۲ — Smart Solver با KB Context
- `backend/solver_kb_context.py` (۲۶۰ خط) — نگاشت ۵۰+ action به فصل‌های KB
- `find_relevant_chapter`: تطبیق action با KB و پیدا کردن فصل مرتبط
- `build_solver_kb_block`: block فارسی «دانش مرتبط» برای پرامپت solver AI
- `build_solver_kb_meta`: metadata کوتاه برای guided plan
- یکپارچه با `solver_ai.try_solver_ai_fallback` (user_id پاس داده می‌شود)
- یکپارچه با `math_api.compute` (response.kb + plan.kb)
- رفع باگ `parse_float`/`normalize_digits`: int/float هم قبول می‌کنند

### فاز ۱۷ — Hint System 4لایه
- `backend/hint_engine.py` (۳۴۰ خط) — Hint System 4لایه + Solution
- Hint 1 (tiny_nudge): بدون AI، template-based
- Hint 2 (direction): بدون AI، template-based
- Hint 3 (main_idea): از KB context، بدون AI
- Hint 4 (next_step): با AI یا generic template
- Hint 5 (solution): با AI + KB context
- Templates برای mcq/input/tf/order/steps/descriptive
- API: `/api/hint/levels` (public), `/api/hint/get` (session), `/api/hint/next` (session)

### فاز ۱۰-۱۳ — Adaptive Engine با KB Prerequisite Graph
- `backend/adaptive_engine.py` (۲۹۰ خط) — موتور تطبیقی
- `compute_weak_prereqs`: فصل‌های ضعیف + پیش‌نیازهای ضعیف
- `suggest_remedial_path`: مسیر جبرانی ۶ قدمی (review→example→easy→medium→mastery→return)
- `suggest_next_topic`: فصل بعدی پیشنهادی (remedial یا weakest)
- `suggest_review`: فصل‌های نیازمند مرور (۱۴ روز)
- `suggest_difficulty_adjustment`: افزایش/کاهش difficulty بر اساس Elo+accuracy
- آستانه‌ها: weak_accuracy < 0.5، weak_elo < 1000، new_topic < 3 attempts
- API: `/api/adaptive/weak-prereqs`, `/remedial-path`, `/next-topic`, `/review`, `/difficulty`, `/overview`

### فاز ۲-۳ VLM — استخراج از PDF سمپاد با VLM
- `scripts/extract_sampad_with_vlm.py` (۳۳۰ خط) — استخراج با VLM
- VLM: `glm-5v-turbo` از طریق `z-ai vision` CLI
- استراتژی فقط-صفحات-فقیر: فقط صفحاتی که pymupdf نتونسته است extract کنه
- استخراج: g7 (10 pages), g8 (8 pages), g9 (8 pages) — 26 صفحه
- merge VLM به KB JSON: `g*_sampad_vlm.json` (raw) + `g*_sampad.json` (vlm_text)
- KB retriever حالا vlm_text را در صورت garbled بودن raw_text ترجیح می‌دهد
- `_has_garbled_font`: تشخیص فونت ناقص (presentation forms عربی/فارسی)

### تست‌ها
- `scripts/e2e_r31.py` — ۴۳ تست E2E (همه پاس)
- regression `e2e_r28.py` — ۱۵/۱۵ پاس
- regression `e2e_r30.py` — ۳۰/۳۰ پاس
- مجموع: ۸۸ تست موفق
- security scan: هیچ credential در پاسخ‌ها نیست

---

## ۱۹.پ. راند ۳۲ — Mistake Log + Review Engine + AI Tutor

> سه ستون این راند: لاگ دائمی اشتباهات (فاز ۹ مکمل)، جلسه‌ی مرور هوشمند واقعی (فاز ۱۵)، و معماری پرامپت تخصصی معلم AI (فاز ۱۱ / بخش ۲۳).

### ۱) Mistake Log — `backend/mistake_log.py` (نو)
- تا این راند اشتباهات فقط «گذرا» diagnose می‌شدند (آخرین گزارش در `learning.lastErrorReport`) و گم می‌شدند
- حالا `learning.mistakeLog` (سقف ۲۰۰ ورودی، بدون تغییر schema دیتابیس) هر اشتباه per-question را نگه می‌دارد:
  `id` (هش پایدار متن سؤال)، `lessonId`، `exIndex`، `topicId`، `question`، `chosen`، `correct`، `mis`، `wrongCount`، `reviewCount`، `nextReviewAt`
- تکرار فاصله‌دار (spaced repetition): مرور اول همان‌روز در دسترس؛ بعد از هر مرور موفق ۱/۳/۷/۱۴ روز فاصله؛ بعد از ۲ مرور موفق → حل‌شده (`nextReviewAt=None`)
- مرور ناموفق → فوری در دسترس برای تلاش مجدد
- توابع: `record_mistakes` / `due_mistakes` / `resolve_review(_by_id)` / `recent_mistakes` / `mistake_stats`
- ثبت از سه نقطه: `/api/learn/complete` (source=lesson)، `/api/quiz/submit-results` (source=quiz)، `/api/textbook/complete` (source=textbook)

### ۲) Review Engine — `backend/review_engine.py` (نو)
- `build_review_plan(uid)`: نقشه‌ی مرور = اشتباهات سررسید + مهارت‌های ضعیف (skillMastery < 0.6) + مباحث کهنه (۱۴+ روز)
- پروفایل قدرتمندی (weak/medium/strong) → اندازه‌ی جلسه (۱۲/۱۰/۸ سؤال) و ترکیب سختی؛ دانش‌آموز ضعیف کارت درسنامه هم می‌گیرد
- `start_review_session(uid)`: سؤال اشتباه از همان تمرین اصلی (lessonId+exIndex؛ فالبک بانک سؤال همان مبحث)، سؤال مهارت ضعیف از درس، سؤال کهنه از بانک؛ هر سؤال `_reviewWhy` + `_reviewReason` + `_mistakeId` دارد
- `complete_review_session(uid, results)`: رفع اشتباه (با id)، Elo per topic، skillMastery، XP سمت سرور، `learning.reviewLog` (۲۰ جلسه‌ی آخر)
- API: `GET /api/review/plan`، `POST /api/review/start`، `POST /api/review/complete` (نشست لازم)
- نکته‌ی فنی: کلیدهای skillMastery درس‌های کتاب درسی با پیشوند `tb:` هستند — `_lesson_by_skill_key` آن را هندل می‌کند

### ۳) AI Tutor — `backend/ai_tutor.py` + `backend/tutor_routes.py` (نو)
- `TUTOR_PROMPTS`: ۱۲ پرامپت تخصصی نقش‌محور: teach / explain / example / question / hint / error_analysis / solve / proof / review / adaptive / remediation / advanced
- `build_tutor_context(uid, lesson_id)`: Minimum Relevant Context = پروفایل (پایه/سطح سمپاد/نام) + درس فعلی + نظریه + اهداف + مهارت‌های قوی/ضعیف + **اشتباهات اخیر از mistakeLog** + دانش مرتبط KB (retriever، بودجه ~۱۰۰۰ کاراکتر) — کل PDF هرگز ارسال نمی‌شود
- `tutor_example`: خروجی JSON با ولیدیشن ساختاری (سؤال + ≥۲ گام + جواب)، یک تلاش اصلاحی، فالبک مثال خود کتاب
- API (نشست لازم): `POST /api/tutor/{teach|explain|example|mistake|advanced|remediation|next-step}`
- زیرساخت AI بدون تغییر: همان `chat_ai._ai_chat` (RunInfra / glm-5-3-flash)

### ۴) یکپارچگی فرانت‌اند — `learn.js` + `duo.css`
- دکمه‌ی «🔁 مرور هوشمند» در هدر صفحه‌ی یادگیری + شمارنده‌ی زنده‌ی آیتم‌های مرور (`refreshReviewBadge`)
- پخش‌کننده‌ی مرور: kind='review' بدون قلب، برچسب «مرور هوشمند» + برچسب دلیل مرور روی هر سؤال، صفحه‌ی پایان با آمار «اشتباه رفع‌شده»
- نوار معلم AI در پخش‌کننده‌ی درس‌ها (مسیر + کتاب درسی): «از اول درسم بده» / «مثال جدید بساز» / «عمیق‌ترش کن»
- دکمه‌ی «🤔 چرا اشتباه کردم؟» بعد از هر پاسخ غلط → تحلیل شخصی خطا با معلم AI

### ۵) رفع باگ راند ۳۱ (در همین راند)
- `topicMastery` مقدار `lastAt` (ISO از `utcnow`) ذخیره می‌کند اما `adaptive_engine.suggest_review` مقدار `last_seen` (epoch) می‌خواند → هیچ‌وقت چیزی پیدا نمی‌کرد
- هر دو موتور (adaptive + review) حالا `lastAt` ISO را timezone-safe می‌خوانند؛ تاریخ نامعتبر = کهنه فرض نمی‌شود

### تست‌های راند ۳۲
- `scripts/e2e_r32.py` — ۵۵ تست API (همه پاس)
- `scripts/e2e_r32_ui.py` — ۱۱ تست مرورگر Playwright + صفر خطای کنسول + اسکرین‌شات `scripts/shots_r32/`
- regression: `e2e_r31.py` ۴۳/۴۳، `e2e_r28.py` ۱۵/۱۵
- `e2e_audit_fixes.py`: ۲۷/۲۸ — یک خطای قبلی (materials/list حذف‌شده‌ی عمدی راندهای قبل) مربوط به این راند نیست

---

## ۱۹.ت. راند ۳۳ — چت‌بات زیبا + بازی‌های پایه‌محور + معلم AI همه‌جا + اثبات‌های تعاملی‌تر

> چهار درخواست مستقیم کاربر: پنل چت‌بات زشت؛ بازی‌ها خفن‌تر + لیست بر اساس پایه/سمپاد؛ پیشنهادهای معلم انگلیسی می‌شود + معلم در حل‌گر؛ اثبات‌ها تعاملی‌تر.

### ۱) چت‌بات — بازطراحی
- **قانونی که رعایت شد**: نام مدل/API هرگز دیده نشود — `GLM 5.3 Flash` از چت‌بات، طوطی و حل‌گر حذف شد؛ برچسب فارسی «🤖 معلم هوشمند ریاضی» نشست
- `frontend/assets/css/chat_beauty.css` (نو): پالت بنفش–فیروزه‌ای، حباب‌های گرادیانی + انیمیشن ورود + درخشش حباب کاربر، آواتارهای گرادیانی، نشانگر تایپ نئونی، کامپوزر شیشه‌ای با glow فوکوس، هیروی خوش‌آمد با مدار چرخان نمادها، تم تیره/روشن
- پیشنهادهای خوش‌آمد **پایه‌محور** (۷/۸/۹ هرکدام پیشنهادهای متناسب) + کارت‌های شبکه‌ای گرادیانی

### ۲) بازی‌ها — پایه‌محور + خفن
- هر ۱۲ بازی متادیتای `grades` گرفت؛ لیست پیش‌فرض «مخصوص پایهٔ من» + چیپ «همه»، سمپادها بخش جداگانه می‌بینند
- مأموریت روزانه (۳ بازی → پاداش XP، localStorage) + «پیشنهاد امروز» (منتخب روزانهٔ پایدار) + رکورد روی کارت‌ها
- **۳ بازی جدید** در `games_pack4.js`: 🏰 دژ ریاضی (Tower Defense روی canvas)، 🏃 ماراتن ریاضی (دونده سه‌خطی با دروازه‌های جواب)، 👨‍🍳 آشپزخانهٔ کسرها (بشقاب‌های پیتزای SVG کسری)

### ۳) معلم AI — گارد فارسی + نوار در حل‌گر
- **`backend/persian_guard.py` (نو)** — سه لایه: الزام «فقط فارسی» به همه‌ی پرامپت‌های معلم، تشخیص انگلیسی/فینگلیش، نجات پاسخ از نشت زنجیره‌ی فکر (`extract_final_persian_answer`)
- **ریشه‌ی نشت reasoning**: `max_tokens=۴۰۹۶` صرف زنجیره‌ی فکر می‌شد و content خالی می‌ماند → chat_ai از فیلد reasoning خام استفاده می‌کرد → **۸۱۹۲** شد
- `_run_role` (ai_tutor): پاکسازی + ری‌تری هوشمند؛ خروجی هرگز انگلیسی/فینگلیش به UI نمی‌رسد (خطای فارسی می‌دهد)
- **`POST /api/tutor/solver`** (نو) + نوار معلم در پنل حالت معلم حل‌گر: teach / example (ولیدیشن q+≥۲گام+جواب) / advanced — کانتکست: پروفایل + عملکرد + اشتباهات + KB مبحث
- hint_engine و teacher_plan و teacher_suggest هم گارد گرفتند

### ۴) اثبات‌ها — ۲ کاوشگر جدید
- **exp-pythagoras (پایه ۸/۹)**: پای‌ها را بکش؛ سه مربع گرادیانی با شبکه‌ی واحد و مساحت زنده روی اضلاع؛ a²+b²=c² زنده؛ دکمه‌ی برابری
- **exp-thales (پایه ۹)**: C را روی نیم‌دایره بگردان؛ زاویهٔ C همیشه ۹۰° با نشان قائمه و زاویه‌های زنده؛ کارت «نکته‌ی طلایی» اثباتی
- ارتقای بصری همه‌ی کاوشگرها (حاشیه‌ی گرادیانی متحرک، هاله‌ی نئونی بوم، چیپ‌های انیمیت)

### تست‌های راند ۳۳
- `scripts/e2e_r33.py` — ۳۹/۳۹ PASS
- `scripts/e2e_r33_ui.py` — ۱۵/۱۵ PASS + صفر خطای کنسول + اسکرین‌شات `scripts/shots_r33/`
- regression: r32 ۵۵/۵۵، r31 ۴۳/۴۳، r28 ۱۵/۱۵
- security scan git تمیز (الگوی تست پوی)

---


## ۱۹.ث. راند ۳۴ — محیط یکپارچهٔ چت + سوابق خوانا + معلم context-aware ابزارها + رندر ریاضی

> چهار محور از بازخورد بصری کاربر (توضیح اسکرین‌شات‌ها + بخش‌های ۱۵–۱۹):
> چت‌بات نباید مودال/پنجرهٔ جدا باشد؛ سوابق پروفایل ناخوانا بود؛ معلم در
> حل‌گر فقط طوطی گوشه بود؛ ریاضی متن‌ساده (a/b، x²) KaTeX نمی‌شد.

### ۱) چت‌بات → محیط کامل یکپارچه
- **هندسهٔ full-bleed**: با `body[data-active-page="game"]` — `.app` قفل ۱۰۰vh،
  `.main` بدون padding و flex، `#page-header` مخفی، `#game-section` flex:1
  ⇒ چت لبه‌به‌لبهٔ ناحیهٔ محتوا؛ نوار بالای اپ می‌ماند (لنگر «داخل اپ»)
- `.chat-layout` دیگر کارت نیست: `border-radius/border/box-shadow: 0/none !important`،
  پس‌زمینهٔ transparent — شفق اپ از زیر می‌تابد
- **هدر یکپارچهٔ `chat-env-head`**: آواتار گرادیانی + «معلم هوشمند ریاضی» +
  **عنوان گفتگوی زنده** (`#chat-env-conv-title` — با open/rename/delete به‌روز می‌شود) +
  چیپ وضعیت + **چیپ اعتبار جمع‌وجور** (اجزای داخلیِ کارت بزرگ قبلی مخفی) +
  دکمه‌های شیشه‌ای فقط-آیکون (☰ و ⛶)
- `frontend/assets/css/chat_env.css` (نو، بعد از chat_beauty لود می‌شود):
  زبان طراحی = توکن‌های خود اپ (glass/ink/aurora)؛ سایدبار = ریل شیشه‌ای؛
  تم روشن با رنگ‌های توپُر AA (متن ثانویه #2b3252 — آلفای قبلی ۳٫۴ می‌شد)
- کنتراست AA سنجیده و تست‌شده: روشن ۵٫۴–۱۶ و تیره ۵٫۴–۱۰ (e2e_r34_ui)

### ۲) سوابق پروفایل — خوانایی
- ریشهٔ ناخوانایی: `history.css` رنگ‌های روشن هاردکد داشت (#f8fafc و …) که در
  پنلِ پروفایلِ سفیدِ تم روشن نامرئا می‌شد
- **بازنویسی کامل history.css با توکن‌های `--hst-*`** (تیره پیش‌فرض + override روشن) —
  همهٔ اجزا تم‌آگاه: کارت آمار، چیپ نوع رنگی، جدول نمرات، نمودار
- **نمودار پیشرفت تم‌آگاه**: `chartPalette()` + بازکشیدن روی رویداد themechange
- **استیت خالی حرفه‌ای**: آیکون + عنوان + توضیح + ۳ CTA (مسیر یادگیری/آزمون/بازی) —
  کلیک = بستن مودال (`window.closeProfileModal` نو) + navigateToPage
- ریسپانسیو ۴۳۰px بدون سرریز — تست‌شده

### ۳) معلم context-aware در همهٔ ابزارهای حل‌گر
- **`POST /api/tutor/tool`** (نو): {topic_title, tool_action, question, inputs?,
  result_text?} → `ai_tutor.tutor_tool` — کانتکست = پروفایل + عملکرد + اشتباهات +
  KB مبحث + **ابزار/ورودی/خروجی همان لحظه**؛ پاسخ فارسی (گارد ر۳۳) با $...$ و
  سؤال فعال پایانی؛ الزام «مثال از همین اعداد»
- **داک `sv-ask` در smart_solver.js**: بعد از «هر» محاسبه (و حتی بعد از خطا) زیر
  همان نتیجه سوار می‌شود — چیپ‌های سؤالِ همان ابزار (نقشهٔ TOOL_TEACHER_QUESTIONS
  برای ۲۵+ عملیات + چیپ‌های مرحله‌ای عمومی: چه‌کاری می‌کند؟/تفسیر نتیجه/اگر ورودی
  عوض شود) + پرسش آزاد؛ پاسخ با MDRender + KaTeX رندر می‌شود
- استایل `sv-ask` در duo.css — گرم و صمیمی (آواتار گرادیانی، چیپ‌های بنفش)

### ۴) رندر ریاضی — autoTex (بخش ۱۶ قانون کاربر)
- **`MDRender.autoTex`** (نو در md_render.js): قبل از مارک‌داون، توکن‌های
  «ریاضی متن‌ساده» را به $...$ تبدیل می‌کند: a/b → \frac{a}{b}، x² → x^{2}،
  √16 → \sqrt{16}، a₁ → a_{1}، ≤≥≠→±×÷ → دستورها، \frac خامِ بی‌دلیمیتورِ AI
- محافظ‌ها: کد/لینک/URL untouched؛ تاریخ (دو اسلش) untouched؛ توکن با حروف فارسی
  هرگز؛ ارقام فارسی فقط داخل توکن تبدیل می‌شوند؛ متن فارسی = فونت Vazirmatn دست‌نخورده
- STIX Two Math فقط فالبکِ داخل زیردرخت .katex (mathfrac.css) — هرگز روی فارسی
- ۲۰ تست منطقی nod (scripts/test_autotex.js) + چک‌های مرورگر در e2e_r34_ui

### ۵) اثبات‌ها — کاوشگر تشابه + بازخورد داده‌محور
- **کاوشگر `exp-similar` (پایهٔ ۹)** در mathlab_explore.js: مثلث ABC + مثلث
  متشابه ADE با DE ∥ BC؛ D روی AB کشیده می‌شود (مثلث کوچک کوچک/بزرگ می‌شود) —
  چیپ‌های زندهٔ AD/AB = AE/AC = DE/BC (همیشه برابر) + ∠B=∠D
- **بازخورد داده‌محور معلم اثبات** (proof_teacher.js): گزینهٔ غلط گام → پیام
  پیشرونده (۱: اشاره به سؤال خودِ گام، ۲: راهنمای stp.h، ۳: ابتدای گام درست)؛
  راهبرد/جمع‌بندی غلط → نمایش متنِ گزینهٔ درست + چرایی

### تست‌های راند ۳۴
- `scripts/e2e_r34.py` — ۱۸/۱۸ PASS (API: ولیدیشن /api/tutor/tool + پاسخ فارسیِ
  با کانتکست + رگرسیون ابزارها + امنیت)
- `scripts/e2e_r34_ui.py` — ۲۹/۲۹ PASS + صفر خطای کنسول (چت full-bleed + کنتراست
  AA هر دو تم چت و سوابق + CTA استیت خالی + ریسپانسیو + داک معلم + autoTex +
  کاوشگر تشابه + بازخورد معلم اثبات)
- regression: r33 ۳۹/۳۹، r32 ۵۵/۵۵، r28 ۱۵/۱۵ — مجموع راند: ۱۵۷ تست موفق

---

## ۱۹.ج. راند ۳۵ — کاوشگرهای فعال در صدر فهرست اثبات‌ها + بخش تعاملی فیثاغورس

> درخواست صریح کاربر (با اسکرین‌شات از گروه کاوشگرها در انتهای فهرست):
> «این کاوشگری‌ها رو بیار اول لیست در بخش اثبات‌ها تا بیشتر به چشم بیاد و
> بهشون بخش تعاملی فیثاغورسم بزار» — یعنی: ۱) کاوشگرها اول فهرست،
> ۲) کاوشگری فعال فیثاغورس (pythLab، تنها ابزار با نشان «تعاملی») داخل همان گروه.

### ۱) ترتیب نوین داشبورد اثبات‌ها (proofs_enhanced.js)
- ترتیب قبلی: infoBar → AI → پیشرفت → 🧰 کلاسیک‌ها → 📗 فصل‌ها → 🏅 سمپاد → 🖐️ کاوشگرها (انتها)
- ترتیب جدید: infoBar → AI → پیشرفت → **🖐️ کاوشگرهای فعال (پنل قهرمان)** → 🧰 → 📗 → 🏅
- `makeGroup(title, variant, sub)` حالا variant («hero») و زیرعنوان می‌گیرد
- شمارش گروه کاوشگرها: پایهٔ ۸ = ۶ (با فیثاغورس) | ۷ = ۳ | ۹ = ۵ — همیشه اول فهرست

### ۲) کارت ویژهٔ فیثاغورس (pythLab) — صدر گروه کاوشگرها
- کارت `proof-card--pythfeat` با نشان طلایی «تعاملی» + گرادیان گرم + درخشش آیکون؛
  کلیک → همان openTopic('pythLab') قدیمی (گیت پایه/سمپاد + لاگ فعالیت دست‌نخورده)
- از گروه کلاسیک حذف شد (۹→۸) تا کارت تکراری نباشد؛ اما در آرایهٔ topics ماند تا
  ورودی‌های نقشهٔ درس (app.js) و چت‌بات و openProofModule کار کنند
- قفل پایه: فقط پایهٔ ۸ (grades خود ماژول) — در ۷/۹ کارت نیست (تست‌شده)

### ۳) ریشه‌یابی کنتراست — دو باگ تاریخی کشف و رفع
- **باگ ۱ (مرگ‌بار)**: theme.js در تم روشن «data-theme را حذف می‌کند» ⇒ همهٔ قواعد
  `html[data-theme="light"]` در readability.css (از جمله زمینهٔ روشن + مرکب تیرهٔ
  کارت‌های اثبات) هرگز اعمال نمی‌شدند ⇒ متن سفید روی شیشهٔ روشن (واقعی ~۳:۱).
  الگوی درست این اپ: قانون پیش‌فرض = روشن، override فقط با `html[data-theme="dark"]`
- **باگ ۲**: readability.css بدون قید تم برای همهٔ نشان‌ها «آبی + سفید !important»
  تحمیل می‌کرد ⇒ نشان‌های «زنده/تعاملی» هرگز رنگ خودشان را نمی‌گرفتند
- راه‌حل: پنل قهرمان زمینهٔ ثابت می‌دهد — روشن `rgba(var(--w), .88)` / تیره
  `rgba(15, 23, 42, .82)` + متن کارت‌های داخل پنل با `--ink/--ink-soft` (تم‌آگاه) +
  استاپ‌های حاشیهٔ کارت ویژه نیمه‌کدر (<‎.85) تا کنتراست واقعی=اندازه‌گیری‌شده +
  شکست قاعدهٔ نشان‌ها با اختصاص سه‌کلاسه و !important
- کنتراست AA سنجیده‌شده: روشن ۸.۹–۱۶.۴ | تیره ۱۰.۲–۱۷.۳ (هر ۶ نقطهٔ کلیدی)

### تست‌های راند ۳۵
- `scripts/e2e_r35_ui.py` — ۲۸/۲۸ PASS + صفر خطای کنسول (ترتیب گروه‌ها و کارت‌ها +
  بدون تکرار pythLab + کلیک ماژول فیثاغورس و کاوشگر + بازگشت + AA هر دو تم +
  هر سه پایه با تغییر grade از همان نشست + ریسپانسیو ۴۳۰px) + اسکرین‌شات‌های shots_r35
- regression: r34_ui ۲۹/۲۹ (یک سلکتور چک «حالت معلم» برای ترتیب نوین به‌روز شد)،
  r34 API ۱۸/۱۸، r33 ۳۹/۳۹، r32 ۵۵/۵۵، r28 ۱۵/۱۵ — مجموع ۱۸۶ تست
- بازبینی بصری با مدل بینایی: گروه قهرمان واضحاً اولین نقطهٔ توجه در هر دو تم

## ۱۹.ح. راند ۳۶ — یادگیری تعاملی عمیق + تفکیک پایه‌ها + تطبیقی + بازی‌ها + آزمون

> درخواست کاربر: ارتقای عمیق کیفیت آموزشی (نه فقط UI): تعامل کشف‌محور، تفکیک کامل
> محتوای پایه‌ها، تعیین سطح واقعی، سیستم جان + بازنویسی هوشمند مرحله، «بازی کن و
> سریع شو»، رندر هندسهٔ دقیق، اثبات‌های تعاملی عمیق، بازطراحی پنل آزمون، عملکرد —
> بدون حذف هیچ feature.

### ۱) تفکیک پایه‌ها — ابزارهای اختصاصی ۷ و ۹
- پایهٔ ۷: `integers` (اعداد صحیح گام‌به‌گام با قانون علامت‌ها) + `proportion` (تناسب با ضربدرعرضی) + `perimeter-area` (۷ شکل)
- پایهٔ ۹: `similarity` (تشابه ×۲) + `linear-func` (تابع خطی) + `sys-linear` (سیستم با حذف) + زوایای مثلث (در ماژول مثلث)
- آمار → پایهٔ ۹ فعال؛ دنباله‌ها → ۷ و ۹؛ آمار/دنباله مطابق یونیت‌های خودِ پایه
- موتور: ۸ تابع نو در `math_engine.py` (گام‌به‌گام فارسی) + dispatch در `math_api.py`
- معلم: ۶ ماژول نو در `topic_teacher.py` (SOLVER_MODULES با plan کامل) + TEACHER_WIRE + TOOL_TEACHER_QUESTIONS
- گیت: `topicsForGrade` (کارت‌ها) + `availableInGrade` (مباحث معلم) + 403 سرور — هر سه تست‌شده

### ۲) تعیین سطح (Placement) — `backend/placement.py` (نو)
- ساخت آزمون از تمرین‌های خودِ پایه (۱ ساده + ۱ متوسط/سخت از هر یونیت، ~۱۶ سؤال)
- تحلیل: دقت وزنی سختی + زمان پاسخ + ترکیب خطا (مفهومی/روندی/بی‌دقتی از mis+زمان) + prereqGaps + راهنما
- خروجی: سطح ۱-۵ + قوی/ضعیف/متوسط + پیشنهاد شروع (اولین یونیت ضعیف) + advice فارسی
- API: `GET /api/learn/placement`، `POST .../start`، `.../submit`، `.../override` (کاربر شروع را عوض می‌کند)
- UI: کارت CTA/سطح در مسیر + پخش‌کنندهٔ kind='placement' (زمان هر سؤال ثبت می‌شود) + گزارش کامل با انتخابگر شروع

### ۳) سیستم جان + بازنویسی تطبیقی — `backend/adaptive_lesson.py` (نو)
- جان صفر ⇒ توقف واقعی: `failAttemptAndShow` (نه ادامه) + صفحهٔ شکست r36-fail
- `POST /api/learn/attempt/failed`: mistakeLog + Elo جزئی (k=8) + `learning.failedAttempts`
- `POST /api/learn/lesson/adaptive`: بازنویسی مرحله — تمرین از بانک همان مبحث (≠ غلط‌شده‌های قبلی) + بلوک «تمرکز ویژهٔ تو» + سختی تنظیم‌شده؛ ذخیره در `learning.adaptiveLessons`
- `/api/learn/complete` با نسخهٔ تطبیقی: غنی‌سازی از تمرین‌های همان نسخه + `adaptiveCleared` پس از موفقیت

### ۴) بازی‌ها — «بازی کن و سریع شو»
- نام همه‌جا عوض شد (سایدبار/عنوان/هیرو/کامنت‌ها) + کپی به‌روز (۱۵ بازی، چارچوب سرعت/رقابت)
- پیشنهاد ضعف‌محور: `/api/review/plan` → lessonId→یونیت→مهارت (کلیدواژه) → SKILL_GAMES → کارت «🎯 تمرین ضعف» در هاب
- لود تنبل: ۴ بستهٔ بازی از index.html حذف؛ `lazyLoadPacks()` هنگام باز شدن هاب تزریق می‌کند

### ۵) تعامل کشف‌محور (کشف کن، نه تماشا کن)
- `runPredictStage` در mathlab_explore.js: حدس بزن (گزینه‌ها) → بازخورد + چرایی → «آزمایشش کن» → بوم
- ۵ کاوشگر پایهٔ ۹ + فیثاغورس(۸/۹) سؤال پیش‌بینی مفهومی گرفتند (از جمله «شعاع دوبرابر → حجم چند برابر؟»)
- ۲ کاوشگر نو پایهٔ ۹: `exp-function` (درگ P روی خط + اسلایدر m/b + مثلث شیب Δx/Δy) + `exp-solid` (استوانه با مبنای مقایسه)
- نکتهٔ رگرسیون: تست‌های r34/r35 برای رد شدن از مرحلهٔ حدس به‌روز شدند

### ۶) رندر هندسه — GeoFigure (نو) + سؤال‌های شکل‌دار
- `frontend/assets/js/geometry_render.js`: SVG data-driven — polygon/segment/ray/line/point/angle/right/circle/arc/text + برچسب RTL-safe + حالت pick (کلیک روی شکل = گزینه) + validate (برای خروجی AI)
- ستون `figure` در questions (lazy migration) + انتقال در generate/smart/payload
- `scripts/seed_geo_figures_r36.py`: ۲۱ سؤال نو (۷×پایه؛ ۹ تا تعاملی pick) — idempotent
- اولویت شکل‌دارها: هر آزمون مبحث تا ۲ سؤال شکل‌دار تضمینی می‌گیرد (شکل‌های pick اولویت)

### ۷) اثبات‌های تعاملی عمیق — `proofs_interact.js` (نو)
- «چیدمان مراحل»: Drag&Drop با Pointer Events (RTL-safe/لمسی) روی هر اثبات ≥۳ گام + بازخورد ✓/✖ هر جا
- «دلیل هر گام»: چرا این گام؟ → دادهٔ مسئله/تعریف و مفهوم/قاعده و قضیه/نتیجهٔ گام قبل — برای ۵ اثبات (WHY)
- قلاب در `mathlab.js` mount (زیر پخش‌کننده)

### ۸) پنل آزمون بازطراحی‌شده
- HUD زنده (app.js + quiz.js + exam.css): شمارهٔ سؤال + پاسخ‌داده + نشان‌شده + نوار پیشرفت + تایمر هشداردار؛ نوار قدیمی مخفی
- پالت سؤال: پرش + وضعیت (بی‌پاسخ/پاسخ‌داده/⚑نشان‌شده/فعلی) + راهنما
- نشان‌گذاری ⚑ برای مرور؛ جایگاه شکل (quiz-geo-box) بالای گزینه‌ها
- معلم AI در آزمون: `POST /api/tutor/exam` (ai_tutor.tutor_exam) — مفهوم بدون فاش‌کردن جواب (تست قطعی) + دکمه در پنل

### ۹) عملکرد
- لود تنبل بسته‌های بازی (۴ فایل) — شروع اپ سبک‌تر
- کش LRU autoTex (۶۰۰) در md_render.js
- بدون حذف هیچ feature/محتوا

### تست‌های راند ۳۶
- `scripts/e2e_r36.py` — ۷۱/۷۱ PASS (تعیین سطح ×۳ پایه + جان/بازنویسی + ۸ ابزار نو + گیت پایه + شکل‌ها + معلم آزمون)
- `scripts/e2e_r36_ui.py` — ۴۸/۴۸ PASS + صفر خطای کنسول + AA + ۴۳۰px + بازبینی بصری ۹ اسکرین‌شات (هر ۹ پاس)
- رگرسیون: r35 ۲۸/۲۸ (به‌روز: ۷ کاوشگر نهم + مرحلهٔ حدس) + r34 UI ۲۹/۲۹ (به‌روز: مرحلهٔ حدس) + r34 API ۱۸/۱۸ + r33 ۳۹/۳۹ (فلکی اولیه) + r32 ۵۵/۵۵ + r28 ۱۵/۱۵ — مجموع راند: ۳۰۳ تست

### قوانین/دستورالعمل‌های نو راند ۳۶
1. تعیین سطح سؤال‌ها فقط از یونیت‌های خودِ پایه می‌آید (تفکیک)
2. معلم آزمون هرگز جواب را فاش نمی‌کند (آزمون بی‌فاش)
3. جان صفر = توقف؛ ادامه ممنون — مسیر درست: بازنویسی تطبیقی
4. سؤال هندسی نو → ترجیحاً figure JSON (GeoFigure.validate) به‌جای PNG
5. کاوشگر نو پایهٔ ۹ → سؤال predict بده (الگوی کشف الزامی)

## ۱۹.ط. راند ۳۷ — تفکیک عمیق‌تر + تعیین سطح اثرگذار + بازنویسی خودکار + هندسهٔ تضمینی

> درخواست تکراری کاربر روی همان محورهای راند ۳۶ (کیفیت آموزشی عمیق‌تر، نه UI):
> ابزار اختصاصی ۷/۹، تعیین سطحی که واقعاً مسیر را باز کند، جان صفر = بیرون + بازنویسی
> خودکار ضعف‌محور، کاوشگر واقعاً اندازه‌گیر (نه نمایشی)، شکل هندسی تضمینی در آزمون.

### ۱) حل‌گر — ۷ ابزار نو پایه‌محور + گیت سرورمحور
- پایهٔ ۷: `order_of_ops` (ترتیب عملیات) + `integer_analysis` (تحلیل عدد صحیح) + `coordinate_point` (تقارن)
- پایهٔ ۹: `congruence_triangles` (هم‌نهشتی/استدلال) + `identities` (اتحادها) + `rational_simplify` (گویا) + `line_slope_equation` (شیب/موازی/عمود)
- موتور: توابع نو در `smart_math_dashboard/math_engine.py` + dispatch در `backend/math_api.py` + رندرر/کارت/TEACHER_WIRE/چیپ‌های معلم در `frontend/assets/js/smart_solver.js` + ۷ پلن معلم نو در `backend/topic_teacher.py`
- **گیت سرورمحور** (`_GRADE_EXCLUSIVE_ACTIONS`/`_GRADE_SHARED_ACTIONS` در math_api.py): ابزار اختصاصی هر پایه فقط برای همان پایه (403 + gradeBlocked)؛ ادمین آزاد؛ بدون user_id (مهمان) بدون گیت
- ترمیم ناهماهنگی‌ها: `sequences` بک‌اند → ["7","9"]، `statistics` بک‌اند → ["7","8","9"] (هم‌تراز UI)

### ۲) تعیین سطح اثرگذار (نه تزئینی)
- `get_path_with_progress` نقطهٔ `recommendedStartUnit` را می‌خواند: یونیت‌های قبل «پرش» (placedOut) و یونیت شروع باز + برجسته (`duo-unit--start` + «🎯 نقطهٔ شروع تو» در learn.css) و اول باز می‌شود
- باگ `pl.get("done")` رفع شد (report کلید done نداشت و شروع هیچ‌وقت اعمال نمی‌شد)
- `placement/start` پایه را از `_resolve_textbook_grade` می‌گیرد (نه body کلاینت)

### ۳) بازنویسی خودکار پس از جان صفر
- فرانت: `showFailedScreen` بعد از ۱.۴ ثانیه خودش `openAdaptiveLesson` را صدا می‌زند (بیرون + سرو نسخهٔ بازنویسی‌شده)؛ دکمهٔ دستی هم هست
- بک‌اند: `build_adaptive_lesson` علاوه بر mis از Elo (`topicMastery`) و `skillMastery` برای سختی هدف استفاده می‌کند + diagnosis شامل elo/mastery
- گیت پایه روی `/api/learn/lesson/adaptive` (مثل attempt/failed)

### ۴) کاوشگرهای واقعاً اندازه‌گیر
- `buildInscribed`: زاویهٔ محاطی از ضرب داخلی مختصات واقعی اندازه گرفته می‌شود (نه cent/2)؛ نسبت زنده + حالت «به‌هم‌ریخت» وقتی B به کمان کوچک می‌رود (کشف مرز قضیه)
- `buildCongruence`: چرخش (اسلایدر) + جابه‌جایی (درگ) مثلث دوم؛ زاویه‌های هر دو از مختصات اندازه‌گیری و اختلاف نمایش داده می‌شود (قفل شکل با عدد، نه ادعا)
- `buildSolid`: درگ مستقیم شعاع/ارتفاع + همگام‌سازی اسلایدر + چیپ «چرا؟» با r² زنده

### ۵) هندسهٔ تضمینی آزمون + GeoFigure قوی‌تر
- **رفع باگ اولویت شکل**: pop دوم شکلِ اضافه‌شده را بیرون می‌انداخت → فقط ۱ شکل غیر-pick می‌ماند؛ حالا حذف «بی‌شکل» قبل از extend و هر آزمون ۲ شکل تضمینی با pick
- رفع باگ محتوایی: سؤال وتر پایهٔ ۸ جواب غلط (الف/AB) داشت → ب + قطعهٔ BC با id + pick درست؛ هم در seed هم در DB زنده
- ۴ سؤال نو پایهٔ ۹ (شیب روی شبکه، موازی/عمود، کمان با برچسب، استوانه) + seed خودکار در `startup.py` (idempotent)
- GeoFigure: `grid`/`axes`، برچسب کمان، برچسب ۹۰°، برچسب قطر، `renderCached` (memoize ≤۱۲۰)؛ مرور نتایج + مرور تک‌سؤال شکل را نشان می‌دهند
- `quiz.js` TOPIC_GRADES هم‌تراز بک‌اند شد (۶/۱۲/۱۹ اصلاح + ۲۱/۲۲/۲۳ اضافه)
- exam.css: کارت سؤال برجسته + انیمیشن ورود، HUD شیشه‌ای با sheen، پالت سه‌بعدی، geo-fig گرادیانی

### تست‌های راند ۳۷
- `scripts/e2e_r37.py` — ۲۹/۲۹ PASS (ابزارهای نو + گیت + تعیین سطح/اورراید + بازنویسی + شکل تضمینی هر ۳ پایه + معلم)
- رگرسیون: r36 API ۷۱/۷۱، r34 API ۱۸/۱۸، r32 API ۵۵/۵۵، audit ۲۷/۲۸ (همان خطای شناخته‌شدهٔ materials)
- `node --check` هر ۵ فایل JS تغییریافته

### قوانین نو راند ۳۷
1. ابزار اختصاصی نو → هم‌زمان در هر ۴ لایه: engine + dispatch + گیت (math_api) + کارت/رندرر/UI (smart_solver) + پلن معلم (topic_teacher)
2. هر recommend/override تعیین سطح باید در `curriculum` اثر قابل‌مشاهده داشته باشد (isStart)
3. سؤال هندسی نو → حتماً figure معتبر + pick با id موجود در elements
4. کاوشگر: هیچ عدد نمایشی هاردکد نشود — همه از مختصات اندازه گرفته شود

## ۲۰. قانون صداقت

هر ادعای تکمیل باید با تست واقعی پشتیبانی شود:
- `[x]` فقط وقتی تست شده
- `[~]` In Progress
- `[!]` Needs Review
- هرگز برای زیبایی گزارش `[x]` نزن

---

## ۲۱. اطلاعات تماس و credentialها

- **GitHub PAT**: در remote URL ذخیره شده (`git remote -v` رد می‌زند) — هرگز در فایل/لاگ چاپ نشود
- **Telegram bot token**: در env/environment ذخیره شده (نه در کد/گیت) — هرگز در reply/commit/log چاپ نشود
- **Telegram chat IDs**: دو گیرنده‌ی مجاز — اطلاع‌رسانی پایان راند

هرگز این credentialها را در فایل‌های گیت، فرانت‌اند، لاگ، یا پاسخ به کاربر چاپ نکن.
نمونه‌ی اسکن امنیتی قبل از commit:
```bash
git diff --cached | rg -i "github_pat|telegram.*token|secret\.key|rp_h5raa|AAHN|8993205138" && echo "LEAK!" || echo "clean"
```

---

## 🆕 راند ۳۹ — «AI همه‌جا» (خلاصهٔ تحویل)

**بک‌اند:** `backend/ai_everywhere.py` (Blueprint: `ai_everywhere_bp`، ثبت‌شده در `app.py`).
مسیرها: `GET /api/ai/briefing`، `POST /api/ai/exam-report|prediction-note|challenge-feedback|game-coach|check-answer|proof-step|guided-check|review-note`، `GET /api/ai/mistake-summary`، `GET /api/admin/ai-insights`.
قرارداد مشترک: `_need_uid` (۴۰۱ فارسی) → `_ai_text/_ai_json` (ددلاین ۲۵s، retries=1، persian_guard، تلاش دوم، فالبک قطعی از `_briefing_fallback/_exam_fallback/_pred_fallback/_mistake_fallback/_game_fallback/_guided_fallback/_review_fallback/_ch_fallback`) → خروجی `{success, mode: ai|local, ...}`. گیت پایه با `grade_policy.normalize_grade` — رد صریح ۴۰۰. کش بریفینگ/خلاصه با کلید (uid, تاریخ تهران).

**تغییر `chat_ai._ai_chat`:** پارامترهای اختیاری `timeout` / `retries` (پیش‌فرض‌های قبلی دست‌نخورده) — سازگار با عقب؛ همهٔ تست‌های راندهای قبلی پاس.

**فرانت:** `frontend/assets/js/ai_everywhere.js` (`window.AIEverywhere`) + `frontend/assets/css/ai_everywhere.css` + ثبت در `index.html`.
اتصال‌ها: `app.js` (بریفینگ خانه + اولین بارگذاری)، `learn.js` (نوار TeacherAI 'learn' + جمع‌بندی مرور در showComplete)، `quiz.js` (تحلیل نتیجه + دکمهٔ AI hint نردبان ۴→۵ به `/api/hint/get`)، `prediction.js`، `leaderboard.js` (بازخورد چالش با delegation)، `games_hub.js` (مربی بازی)، `proofs_challenge.js` (چرا این گام؟)، `smart_solver.js` (tBindOpts aiCtx — تحلیل خطای گام در هر دو playGuidedPlan)، `my_questions.js` (توضیح تصویری vision)، `profile.js` (کارت تحلیل اشتباهات)، `help.js`/`scientists.js` (پل به چت با سؤال آماده)، `admin.js` (بینش ادمین).

**تست:** `scripts/test_r39_ai_mock.py` (۳۳)، `scripts/e2e_r39_ai_everywhere.py` (۳۴)، `scripts/e2e_r39_browser.js` (۸)، `scripts/run_r39.sh`. رگرسیون r38 کامل سبز (۶۸+۱۰+۱۱).

**نکتهٔ عملیاتی:** مدل‌های اصلی RunInfra ممکن است موقتاً pause باشند (۵۰۳) — زنجیرهٔ فالبک اضطراری جواب می‌دهد؛ کارت‌های راند ۳۹ با ددلاین ۲۵s در بدترین حالت فالبک محلی را در <۳۰s نشان می‌دهند.

---

## راند ۴۰ (خلاصه برای دست‌گیرندهٔ بعدی)

- **ریشهٔ باگ «مرحلهٔ بعدی Unlock نمی‌شود»**: کلاینت هنگام هر Navigation یک PUT کامل از
  `userAppState` می‌فرستاد و پیشرفتِ سمت سرور (نوشته‌شده توسط اندپوینت‌های تکمیل) پاک می‌شد.
  راه‌حل دوطرفه: `backend/user_state.py::save_full_state_protected` (کلیدهای server-owned:
  progress/placement/failedAttempts/adaptiveLessons/topicMastery/skillMastery + grade؛ برتری با سرور)
  + mirror کردن `progressEntry` پاسخ تکمیل در blob کلاینت (`learn.js::celebrate`).
- **قرارداد PUT حالا دلتا هم می‌پذیرد**: کلاینت فقط پچ‌های تغییرکرده را می‌فرستد
  (`user_session.js::_pendingPatches`)؛ سرور با `save_full_state_protected` ادغام می‌کند.
  اگر یک‌جا blob کامل لازم شد، همین تابع امن است.
- **گونهٔ سؤال نو `geo_interactive`**: figure JSON شامل `points/elements/interactive/tolerance/given/target/allowedActions/expectedReasoning`؛
  رندر با `GeoFigure.renderInteractive`؛ تصحیح با `/api/quiz/kind-answer` (تلورانس از figure).
  عناصر می‌توانند به‌جای مختصات، «نام نقطه» باشند (A/B/…).
- **نقشهٔ محتوایی**: `GET /api/solver/content-map?grade=` → سلسله‌مراتب با شناسهٔ پایدار
  `grade{g}.math.ch{n}.{slug}` — مبنای Context دقیق AI و UI فصل‌محور ماشین حساب.
- **صدا**: فقط `SoundFX` مرجع است؛ `duo-ui` و `games_hub` به آن delegate می‌کنند؛
  سوییچ سایدبار + کارت تنظیمات پروفایل هر دو همان مرجع را تغییر می‌دهند (رویداد `sfx:pref`).
- **تغییر پایه**: بعد از PUT پروفایل، `grade:changed` dispatch می‌شود؛ ماژول‌ها با
  `window.onGradeChanged(fn)` یا لیسنر رویداد خودشان را بازنشانی می‌کنند (`window.__learnReset`).
- **کش AI**: `backend/ai_cache.py` — کلید (kind, grade, hash متن) با TTL ۶ ساعت؛
  فعلاً برای hint-5 و tutor_exam. برای سطوح جدید فقط key/get/put.

---

## راند ۴۲ (ریشه‌یابی «مسیر یادگیری کار نمی‌کند» — تعمیر داده‌محور، بدون هاردکد)

- **علامت گزارشی کاربر**: بخش مسیر یادگیری کار نمی‌کند. تست‌های r40 (unlock زنجیره‌ای) سبز بودند؛
  پس علت در مسیر «دادهٔ واقعی کاربر» بود نه جریان کاربر تازه.
- **ریشهٔ واقعی (بازتولید و تأیید با Traceback)**: stateهای قدیمی/خراب که entryهای
  `learning.progress` به‌جای dict، مقدار بولی/رشته/لیست دارند:
  - `learning_path._lesson_state` → `AttributeError: 'bool' object has no attribute 'get'`
  - `learning_path.get_path_with_progress` (unit test entry) → همان AttributeError
  - `user_state._deep_merge` → `ValueError: dictionary update sequence element ...`
  نتیجه: **GET /api/learn/curriculum برای همیشه ۵۰۰** — مسیر هرگز رندر نمی‌شود.
- **راه‌حل (۴ لایه، همهٔ عمومی):**
  1. `user_state.sanitize_learning_state` (نو) — تعمیر شکل: progress entries → dict
     (بولی True → {completed:true}، رشتهٔ "done" → completed)، quests.progress عددی،
     masteryها/اسکالرها امن. بدون هیچ شناسهٔ هاردکد.
  2. لحظهٔ **خواندن**: `get_user_state` + `gamification._load_state` +
     `learning_path._normalize_learning` همه sanitize می‌کنند → state خرابِ موجود در DB هم
     با اولین درخواست تعمیر می‌شود.
  3. لحظهٔ **نوشتن**: `save_user_state` / `save_full_state_protected` قبل از ذخیره sanitize
     می‌کنند → دیگر blob خراب ذخیره نمی‌شود.
  4. گاردهای دفاعی: `_pentry` در learning_path (خواندن امن entry) در
     `_lesson_state`/`complete_lesson`/`complete_unit_test`/`get_path_with_progress`
     + گارد `isinstance` در `score_predictor`.
- **تست نو**: `scripts/lp_legacy.py` — ۷ سناریوی دادهٔ قدیمی/خراب (بولی/رشته/لیست/learning
  خراب/پایهٔ نامعتبر + آنلاک زنجیره‌ای روی کاربر تازه) = ۱۱/۱۱ PASS.
- **رگرسیون کامل پس از رفع**: r37=29/29، r38=68/68، r39=34/34، r40=54/54، r41=58/58 —
  مرورگر واقعی (playwright): بازشدن پلیر و تکمیل درس در هر سه پایه (۷/۸/۹) + حل واقعی
  تمرین «مرتب‌سازی» پایهٔ ۸ → COMPLETE. مجموع این راند: ۲۵۴ PASS.

---

## راند ۴۳ (ممیزی کامل علمی/منطقی — خلاصه برای دست‌گیرندهٔ بعدی)

**روش:** ۴ ممیزی موازی (موتور حل‌گر، محتوا، منطق بک‌اند، منطق فرانت) + بازتولید لایو روی سرور واقعی؛ سپس رفع سیستمیک (نه هاردکد). اسکریپت‌های ممیزی در /home/z/my-project/scripts (خارج از repo).

### علمی — موتور حل‌گر (backend/local_solvers/engines.py + solver_analysis.py)
- منفی یگانی در safe_eval_expr با نشانگر u-/u+ (تقدم ۳): قبلاً `5*-2→-2`، `2^-3→-2`، `10--3→7`، `8/-2→خطا` — همگی درست شدند
- fa_num: نماد علمی (1e+10) حذف — اعشار معمولی با حذف صفرهای اضافه
- _expand_side بازنویسی با پارس‌گر بازگشتی: پرانتز `3(x-2)=5x+1`، ضریب مرکب `2*3x=6x`، تقسیم `x/2`، علامت تکراری
- GeometryEngine بازنویسی: مساحت/محیط مثلث قائم‌الزاویه دیگر جواب وتر نمی‌دهد؛ وتر از متن استخراج می‌شود؛ مثلث ناممکن رد می‌شود
- PercentEngine: درصد معکوس «۸۰ از ۲۰۰ چند درصد؟»؛ نرمال‌سازی «٫»/«٬»/«−» و الگوی «%» → «۲۵% از ۸۰» و «۱٫۵ درصد از ۲۰۰» درست
- EquationEngine گیت ضدنشت: درجهٔ دوم فقط با topic=equation_quadratic (پایهٔ ۷ هرگز Δ نمی‌بیند — دفاع عمقی در موتور + تشخیص ساختاری x^2 در analyzer)
- detect_topic: معادله بدون «=» حذف (ضد دزدی «ضلع مجهول» هندسی)؛ «2x+3=11» لخت هم شناسایی؛ «قط»→«قطاع» (رفع تصادم با «فقط»)؛ «قائم» تنها
- hybrid_solver: پیام «اتصال AI برقرار نشد» فقط وقتی AI واقعاً تلاش کرده

### منطقی — بک‌اند (app.py / user_state.py / learning_path.py / gamification.py / offline_sync.py)
- **IDOR flush بسته شد**: user_id آیتم‌های /api/offline/flush به نشست اجباری چسبید (قبلاً بازنویسی state هر کاربر ممکن بود)
- **XP**: سقف ۶۰ + ledger ضدتکرار xpEventIds در state (activity_id) — ۱۰۰٬۰۰۰ XP دیگر نمی‌شود
- **بریک پایدار راند ۴۲ رفع شد**: sanitize_state_blob — learning غیر-dict «در جای خود» تعمیر می‌شود (قبلاً خروجی {} دور ریخته می‌شد و state/curriculum برای همیشه ۵۰۰)
- sanitize کامل‌تر: entryهای progress (completed/stars/attempts/accuracy)، gems «12.5»→12 (نه 0)، topicMastery عددی→{"elo":v}، رشته‌های «no/false/غلط»→False
- **server-owned واقعی شد**: PATCH/PUT با _server_authoritative_value — کلیدهای فقط-کلاینت حذف (جعل progress/گروه COMPLETED بسته)؛ update_user_profile protect=False
- **قرارداد ۴۰۰**: _json_body/_safe_int + HTTPException از errorhandler عبور می‌کند — بدنهٔ خراب/نوع غلط دیگر ۵۰۰ نیست
- **گیت زنجیرهٔ سرور**: complete_lesson/complete_unit_test پیش‌نیاز را چک می‌کنند (skip-ahead → 400 locked)؛ تکرار/مرور آزاد؛ پرش تعیین سطح محترم
- **رد تکمیل بی‌پاسخ درست** (accuracy 0 → 400 no_correct)
- **گیت پایهٔ آزمون واحد**: GET/complete یونیت g8 برای کاربر ۷ → ۴۰۳ (قبلاً ۲۰۰)
- **نشت ناشناس بسته شد**: curriculum/sampad بدون نشست → نمای مهمان/۴۰۱ (قبلاً ?user_id= پیشرفت هر کسی را می‌داد)
- **قفل RMW per-user** (RLock) دور load→mutate→save مسیرهای تکمیل — ضد lost-update هم‌زمانی
- **تایم‌زون تهران** برای streak/daily/quests (قبلاً UTC — چرخش ۰۳:۳۰)؛ **فریز استریک واقعاً مصرف می‌شود** (قبلاً فقط ۲۰۰ جواهر می‌خورد)
- offline_sync: mode=delta مثل patch ادغام می‌شود (قبلاً REPLACE کل state = بازگشت باگ راند ۴۰ از مسیر آفلاین)

### منطقی — فرانت (learn.js / quiz.js / question_renderers.js / user_session.js)
- **ordering**: متن خام (data-raw) ارسال می‌شود — قبلاً textContent بعد از KaTeX هیچ‌وقت با correct برابر نمی‌شد (پاسخ درستِ غلط!)
- **معادل‌سازی عددی پاسخ**: «۴٫۵»=«4.5»، «0.50»=«0.5»، «۴/۵»=«۰٫۸»، «−۳»=«-3» (learn + quiz)
- **TF**: «غلط»/«0»/«false» دیگر Boolean() وارونه نمی‌شود؛ **MCQ**: حرف/اندیس/متن چندلایه («بله» دیگر گزینهٔ «ب» نمی‌شود)
- **مسابقهٔ تایمر آزمون**: examFinished/resultsShown + clearTimeout — تایمر صفر + ثبت دستی دیگر XP/تحلیل دوبله نمی‌کند
- **closePlayer**: تایمرهای معلق لغو (playerTimer) — درسِ بعدی دیگر سؤال نمی‌پراند؛ celebrate/failAttempt با snapshot پلیر (TypeError هنگام بستن حین درخواست)
- **ضد race تغییر پایه**: loadPath/loadBook با نسل درخواست (reqGrade)؛ setGradeBadge پایهٔ قدیمی را پس‌نمی‌نویسد
- **نشتی‌ها**: keydown مودال آزمون تک‌نسخه؛ قفل AI با pagehide آزاد؛ پچ‌های ناموفق PUT به صف برمی‌گردند؛ صف مهمان خالی می‌شود؛ flush قبل از refreshCurrentUserFromServer
- matching: آیتم مصرف‌شدهٔ ستون دوم disable + بازکردن جفت با کلیک دوباره؛ getUnansweredCount هم‌راستا با examIsAnswered
- faErr: خطاهای خام («Failed to fetch») به پیام فارسی دوستانه

### محتوا
- data/questionbank/extra_sampad.json: #90101 کلید غلط «ب»→«الف» (۶۴)؛ #91008 «یک جفت»→«دو جفت پرانتز» (کلید ج=۱۸)
- **۱۱۸۴ escape تک‌بک‌اسلش LaTeX** در ۱۰ فایل textbook دوبل شد (\times→TAB، \frac→FF، \vec→VT، \alpha/\beta… که بی‌صدا محتوا را خراب می‌کردند) + صفر SyntaxWarning
- g9.json: √۵≈۲٫۲۴ (قبلاً ۲٫۲۳ — برش)؛ grade7.py: «قدرنسبت»→«قدر تفاضل» (۱۸ مورد)

### تست
- **اسکریپت نو**: scripts/e2e_r43.py (۴۵) + scripts/browser_r43.py (۵ — مرورگر واقعی: پاسخ به تمرین واقعی + کنسول تمیز) + بازسازی **scripts/lp_legacy.py مفقودِ راند ۴۲** (۴۴)
- نتیجه: r37=29، r38=68، r39=34، r40=54 (فیکس تست: curriculum با jar)، r41=58، r43=45، lp_legacy=44، solver-verify=54، browser=5 → **مجموع ۳۹۱ PASS**
- نکتهٔ e2e_r38: mode=cache برای سؤال تکراری محلی مجاز شمرده شد (کش grade-aware نتیجهٔ همان موتور محلی است)

### محتوای باز برای تصمیم کاربر (این راند دست نخورد)
- یونیت‌های g7-u14 «جذر» و g8 «تشابه» خارج از سرفصل رسمی‌اند (رندهای قبل عمداً ساخته‌اند) — جابه‌جایی/حذف نیازمند تصمیم
- سوگیری گزینهٔ «الف» در questionbankهای قدیمی — نیازمند دوباره‌چینی گزینه‌ها
