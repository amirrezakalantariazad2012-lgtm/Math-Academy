# ✅ CHECKLIST راند ۴۰ — Master Working Checklist (Senior Full-Stack + AI + UX + Edu Architect)

> منبع: درخواست کاربر (۱۳ محور). این چک‌لیست، نقشهٔ کار و پذیرش من است.
> وضعیت نهایی: همهٔ موارد پیاده‌سازی + تست واقعی شدند.
> **نتایج تست: r40 E2E = 54/54 · r38 = 68/68 · r39 = 34/34 · r37 = 29/29 · مرورگر = 13/13 (مجموع ۱۹۸ PASS)**

## 0️⃣ بررسی مخزن و معماری (قبل از هر تغییر)
- [x] توکن جدید GitHub اعتبارسنجی شد (user: amirrezakalantariazad2012-lgtm)
- [x] مخزن `math-desktop-app` شناخته شد؛ کلون محلی در HEAD `9a6f440` (راند ۳۹) = origin/master
- [x] معماری: Flask + SQLite/PG + vanilla JS (بدون فریمورک) + KaTeX + WebAudio
- [x] DB Schema: users / user_app_state(state_json, version) / questions(figure) / solver_cache / auth_sessions
- [x] APIها: ~۹۶ روت؛ مسیرهای learn/textbook/solver/tutor/kb/ai/* شناسایی شد
- [x] AI Integration: RunInfra glm-5-3-flash + fallback؛ hybrid_solver با اعتبارسنجی
- [x] State Management: userAppState سراسری + patchUserState + PUT full-state هر ۴۰۰ms
- [x] نقاط Grade: users.grade (منبع حقیقت) + learning.grade در blob + گیت‌های grade_policy
- [x] Learning Path Trace: learning_path.get_path_with_progress (زنجیرهٔ ترتیبی + آزمون واحد ۷۰٪)
- [x] Geometry/Proof Lab بررسی شد (GeoFigure r37 فقط click-pick؛ لاب‌ها پارامتری)

## 1️⃣ SMART TOOL — «ماشین حساب هوشمند مطالب»
- [x] تغییر نام در: index.html:53، app.js:536/681/686، smart_solver.js:370/418/424، help.js، global_search.js، chat_user_context.py، teacher_suggest.py، profile.js، history.js، activity.js، mascot.js، login.html
- [x] حفظ «آموزشگاه ریاضی هوشمند» (نام اپ — نباید عوض شود)
- [x] سلسله‌مراتب Grade → Subject(ریاضی) → Chapter → Topic → Subtopic → Tool در پنل ابزار (بخش‌بندی فصلی از /api/content/map)
- [x] هیچ ابزار خارج از پایه نمایش داده نشود (فیکس grades کارت‌های powers/algebra/vectors/pyth + گیت سرور triangle_type/comb/perm/power_expr)
- [x] قابلیت ناموجود در پایه → مخفی (نه جایگزینی با محتوای پایهٔ دیگر)
- [x] AI قبل از پاسخ، Grade + Topic را در Context دارد (فیکس KB-بلاک مردهٔ hybrid_solver)

## 2️⃣ تحلیل کتاب‌ها + شناسهٔ پایدار
- [x] فایل‌های آپلودی PDF/MD در /upload خالی بودند → گزارش به کاربر؛ مبنای کار: KB استخراج‌شدهٔ موجود (۶ کتاب × ۵۳ فصل: g7/g8/g9 × official/sampad + chapter_manifest)
- [x] ماژول content_map.py: Grade/Subject/Chapter/Lesson/Topic/Concept/Example/Exercise/Formula/Definition/Prerequisite + شناسهٔ پایدار `grade{g}.math.ch{n}.{slug}` (مثل grade8.math.algebra.linear_equation)
- [x] انتقال محتوا به پایهٔ دیگر ممنوع (فیلتر سخت grade در retriever/kb_context)

## 3️⃣ هندسهٔ تعاملی در آزمون‌ها ⭐ (بسیار مهم)
- [x] GeoFigure.renderInteractive: کشیدن نقاط (Pointer Events، موبایل+دسکتاپ)
- [x] Measures زنده: زاویه/طول/مساحت/مجموع زوایا روی شکل
- [x] Constraints: onCircle / onLine / fixedDist / snapGrid
- [x] شکل با کد تولید می‌شود (SVG داده‌محور — نه تصویر تزئینی)
- [x] For each question: Figure/Given/Constraints/Interactive Elements/Target/Allowed Actions/Expected Reasoning در payload
- [x] گونهٔ سؤال جدید `geo_interactive` + رندرر + تصحیح سرورمحور (kind-answer با تلورانس)
- [x] سؤال‌های seed برای هر سه پایه (۷/۸/۹) در بانک آزمون

## 4️⃣ LIVE PROOF LAB — کشف‌محور
- [x] جریان ۷ مرحله‌ای: Observe → Manipulate → **Hypothesize (پرسش «چه چیزی ثابت می‌ماند؟»)** → Test → Discover → Explain → Prove
- [x] جواب کامل تا زمان نیاز نمایش داده نمی‌شود (فقط بعد از فرضیه/هینت‌ها)
- [x] Hint مرحله‌ای: Hint1 → Hint2 → Hint3 → Explanation
- [x] moreHints مربوط به proof_challenge مصرف شود (تا حالا دور ریخته می‌شد)
- [x] hints در data/solver_knowledge/proofs_g{7,8,9}.json تکمیل شد
- [x] برای هر سه پایه (۷/۸/۹) — سطح‌بندی متناسب

## 5️⃣ LEARNING PATH — Audit و Unlock
- [x] 🩸 ریشه‌یابی: PUT full-state (کورکورانه) پیشرفتِ سرور را پاک می‌کند → فیکس: protect_learning در save + mirror در کلاینت
- [x] Stateهای واضح: LOCKED / AVAILABLE / IN_PROGRESS / COMPLETED (stateCode + سازگاری با state قبلی)
- [x] per-Node: prerequisite / completionCondition / scoreRequirement / attemptState / unlockCondition / nextNodeId
- [x] فیکس over-unlock: درسِ اول یونیتِ قفل، دیگر کلیک‌پذیر نیست
- [x] آستانهٔ ۷۰٪ آزمون واحد در UI اعلام می‌شود + unlockedNextUnitId در پاسخ
- [x] حذف localStorage.user_id شبح‌وار (learn.js:21)
- [x] Race/Cache/Sync: skip-PUT-if-unchanged + dedupe loadPath

## 6️⃣ تغییر پایه — همگام‌سازی کل اپ
- [x] Backend ذخیره (موجود: users.grade + blob merge) — تأیید شد
- [x] رویداد `grade:changed` + رجیستری __gradeResetHooks (user_session.js)
- [x] Reset کامل حافظه‌های ماژولی: learn.js (pathData/bookData/sampadData/currentGrade/expand‌ها)، profile statsCache، solver، mathlab
- [x] Invalidate داده‌های وابسته + refresh منطقی (force render) — بدون رفرش سخت
- [x] جلوگیری از کش قدیمی: cache:no-store در refresh + حذف blob قدیمی progress از مسیر رندر (پیشرفت per-grade id-based است)
- [x] تست: 7→8→9→7 همهٔ بخش‌ها آپدیت شوند

## 7️⃣ PERFORMANCE
- [x] گلوگاه واقعی ۱: PUT وضعیت سراسری در هر Navigation → skip اگر unchanged
- [x] گلوگاه واقعی ۲: تاریخچهٔ چت بی‌نهایت → پنجرهٔ ۱۶ پیام
- [x] گلوگاه واقعی ۳: max_tokens=8192 ثابت همه‌جا → بودجه‌بندی per-surface
- [x] درخواست تکراری loadPath → in-flight dedupe
- [x] patchUserState در navigate وقتی صفحه تغییری نکرده → skip
- [x] بدون بهینه‌سازی بی‌دلیل / بدون Hardcode پایه

## 8️⃣ SOUND EFFECTS
- [x] یکپارچه‌سازی ۳ موتور → SoundFX مرجع واحد (duo-ui toggle + games_hub delegate)
- [x] محدودکنندهٔ Polyphony (≤۶ صدا همزمان) — ضد اسپم
- [x] تایمبر نرم‌تر/پرمیوم‌تر (گین پایین‌تر + فیلتر)
- [x] Eventها: success/correct/wrong/levelup/unlock/achievement/button + coin/streak
- [x] Volume + Mute Preferences (اسلایدر در تنظیمات پروفایل + persist sfx_volume/sfx_muted)

## 9️⃣ AI TOKEN OPTIMIZATION
- [x] بودجهٔ per-surface: chat 2500 / solver 3000 / ai_everywhere 1200 / hints 700-900 / teacher 1500 / suggest 900
- [x] Promptهای Modular + Context Filtering (KB فقط topic مرتبط، نه متن کل فصل گارشده)
- [x] Caching: hint5/exam-teacher کش per (grade,question-hash) — سؤال تکراری دوباره پول نمی‌سوزاند
- [x] Model/effort routing: solver-fallback high→medium، حذف double-bill گارد فارسی
- [x] حذف KB-call مردهٔ hybrid_solver + پاس دادن topic واقعی
- [x] سؤال ساده = Context کوچک؛ سؤال درسی = KB همان مبحث

## 🔟 AI RESPONSE QUALITY
- [x] پایپ‌لاین: Intent→Grade→Subject→Topic→Context→Generate→Validate→Respond (hybrid_solver بسط)
- [x] خارج از محدودهٔ پایه → محتوای پایهٔ دیگر وارد پاسخ نمی‌شود (guard واژگانی موجود + فیلتر KB سخت)
- [x] Context ناکافی → پاسخ ساختگی نه (guidance فالبک)
- [x] default-grade '8' در ai_tutor حذف — پایهٔ نامعتبر = پاسخ گیت‌شده
- [x] متن گارشدهٔ کتاب official → اولویت VLM (پاک‌سازی Context)

## 1️⃣1️⃣ TESTING (واقعی، نه فقط «انجام شد»)
- [x] GRADE SWITCH: 7→8، 8→9، 9→7 — همهٔ پنل‌ها
- [x] SMART TOOL: سؤال پایه ۷ / ۸ / ۹ / خارج از محدوده — بدون Context Mixing
- [x] LEARNING PATH: Complete → Unlock → Refresh → Reopen → State
- [x] GEOMETRY: Open → Manipulate → Submit → Verify
- [x] PROOF LAB: Manipulate → Observe → Hypothesis → Hint → Explanation
- [x] PERFORMANCE: باز/بستن صفحات، Requestهای تکراری، Render اضافی
- [x] AI: سؤال ساده/متوسط/پیچیده/خارج از محدوده + Token Usage (mock)
- [x] رگرسیون: r38 (68) + r39 (34) + smoke

## 1️⃣2️⃣ ENGINEERING RULES
- [x] هیچ قابلیتی بدون بررسی وابستگی حذف نشد
- [x] تغییرات معماری اول dependency-map بعد کد
- [x] هیچ Hardcode حالت خاص — سیستم عمومی

## 1️⃣3️⃣ تحویل
- [x] گزارش فنی (مشکلات/Root Cause/تغییرات/فایل‌ها/DB/API/AI/Performance/تست‌ها/نتایج/باقی‌مانده)
- [x] Commit + Push به master با توکن جدید + تأیید روی GitHub API
