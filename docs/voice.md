# طوطی زنده — صدای روی دستگاه (راند ۳، استریم B)

با طوطی حرف بزن؛ بخش‌های برنامه را باز می‌کند، درس/آزمون/مرور را شروع می‌کند،
صفحه را بلند می‌خواند و به سؤال‌ها با متن و صدا جواب می‌دهد.
**صدای میکروفون هرگز از دستگاه کاربر بیرون نمی‌رود** — نه به سرور آموزشگاه، نه جای دیگر.
تنها چیزی که ممکن است به سرور برود متن سؤال است، آن هم فقط وقتی فرمان محلی نبود.

## فایل‌ها

| فایل | نقش |
|---|---|
| `frontend/assets/js/voice/config.js` | نشانی‌ها، چک‌سام‌ها، فهرست سفید ناوبری/شروع |
| `frontend/assets/js/voice/intents.js` | فهم فرمان فارسی/انگلیسی آفلاین (بدون DOM، تست‌پذیر در Node) |
| `frontend/assets/js/voice/cache.js` | دانلود با پیشرفت فارسی + SHA-256 + Cache Storage |
| `frontend/assets/js/voice/tinyasr.js` | موتور TinyASR در Worker + میکروفون ۱۶kHz + جایگزین Web Speech |
| `frontend/assets/js/voice/tts.js` | Piper محلی (espeak-ng ← ORT-web) + جایگزین speechSynthesis |
| `frontend/assets/js/voice/parrot.js` | رابط طوطی زنده، حلقهٔ گفت‌وگو، اجرای امن فرمان‌ها |
| `frontend/assets/css/voice.css` | استایل پنل (راست‌چین، موبایل‌اول، تم تیره، reduced-motion) |
| `tests/test_r3_voice.py` | تست قرارداد ایستا + نیت‌های محلی در Node |

اتصال به برنامه فقط با یک هوک کوچک در `frontend/index.html` است (لینک CSS + شش اسکریپت `defer`).
ناوبری از `window.navigateToPage(page)` موجود استفاده می‌کند؛ شروع آزمون/مرور/درس با کلیک روی
دکمه‌های موجود همان بخش (`#smart-quiz-start`، `#duo-next-lesson` و…) انجام می‌شود.
رویداد `parrot:action` روی `document` برای هر فرمان اجراشده پخش می‌شود و API عمومی
`window.ParrotLive = {open, close, ask, speak, navigate, startThing, state}` است.

## شنیدن: TinyASR روی دستگاه

- موتور: [dkaraush/tinyasr](https://github.com/dkaraush/tinyasr) — کتابخانهٔ Rust تلگرام،
  کامپایل‌شده به WebAssembly (SIMD128 / Relaxed SIMD). دمو رسمی:
  <https://dkaraush.github.io/tinyasr/web/>
- **مجوز (راستی‌آزمایی‌شده ۲۰۲۶-۱۲-۳۱): Apache-2.0** — فایل `LICENSE` مخزن (کمیّت
  `c2e03f2`، ۲۰۲۶-۱۲-۲۹) و کارت مدل Hugging Face هر دو Apache-2.0 هستند؛ پروژه ۲۰۲۶-۱۲-۲۹
  از GPL-3.0 به Apache-2.0 منتقل شد. (کریت crates.io نسخهٔ 0.1.0 هنوز GPL اعلام می‌کند؛ ما از آن استفاده نمی‌کنیم.)
- بستهٔ زبان: `en-fa` رسمی از
  [TelegramMessenger/TinyASR](https://huggingface.co/TelegramMessenger/TinyASR)
  (`models/en-fa.tzf.gz`، **۳۰٬۱۱۱٬۶۳۱ بایت** فشرده، SHA-256
  `026ec5da…e36411`) + `silero_vad.onnx.gz` (**۱٬۹۳۶٬۸۶۱ بایت**، SHA-256 `4f4fd094…fbc13`).
  بستهٔ تک‌زبانهٔ `fa` بزرگ‌تر است (۳۵٬۸۱۵٬۶۹۰ بایت) و انگلیسی ندارد؛ برای همین `en-fa` انتخاب شد.
  دقت اعلامی بالادستی برای فارسی: WER حدود ۵٫۵ روی FLEURS.
- موتور WASM (۸۸۱٬۲۰۱ بایت relaxed / ۸۸۵٬۹۷۷ بایت معمولی) فعلاً هنگام نیاز از GitHub Pages
  رسمی پروژه گرفته و روی دستگاه کش می‌شود (`Access-Control-Allow-Origin: *` دارد؛ HF هم
  Origin را بازتاب می‌دهد، پس دانلود بین‌دامنه‌ای در مرورگر کار می‌کند). هیچ باینری‌ای در
  مخزن ما کپی نشده است. اگر روزی خواستیم خودمیزبان شویم، مجوز Apache-2.0 اجازه می‌دهد
  همین چهار فایل `web/tinyasr*.wasm` + فایل LICENSE را زیر `frontend/assets/js/voice/vendor/`
  بگذاریم و فقط نشانی‌ها در `config.js` عوض شوند.
- اجرا تک‌نخی است. حالت چندنخی بالادستی به `crossOriginIsolated` نیاز دارد؛ اگر سرور
  هدرهای `Cross-Origin-Opener-Policy: same-origin` و
  `Cross-Origin-Embedder-Policy: require-corp` بدهد، می‌شود `tinyasr-mt*.wasm` را هم اضافه کرد
  (و ORT هم خودکار چندنخی می‌شود). بدون آن هم روی گوشی‌های معمولی بلادرنگ است.
- API استفاده‌شده (از روی دموی رسمی): `tinyasr_alloc/dealloc`،
  `tinyasr_load(model, vad, err)`، `tinyasr_session_new(models, "fa"|"en", tinyasr_clock(), beam=1, 0, err)`،
  `tinyasr_session_push(session, float32_16k_mono, n)` → رویدادهای JSON
  (`partial {open, tail}` و `commit {words:[{text, join}]}`؛ VAD و پایان نوبت داخل کتابخانه)،
  `tinyasr_session_finish/free`. صدا با AudioWorklet به ۱۶ کیلوهرتز مونو نمونه‌برداری مجدد می‌شود.
  پایان نوبت کاربر: ۱٫۶ ثانیه سکوت بعد از آخرین متن قطعی.
- جایگزین شفاف: Web Speech API مرورگر با برچسب «ممکن است آنلاین باشد» — فقط با انتخاب کاربر
  در تنظیمات پنل، یا وقتی مرورگر WASM ندارد.

## حرف‌زدن: Piper فارسی+انگلیسی روی دستگاه

- مدل: `fa_IR-reza_ibrahim-medium` از
  [rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices)
  (**۶۳٬۲۲۱٬۹۸۴ بایت**، SHA-256 `2651a4fa…51ec`، ۲۲۰۵۰ هرتز، یک گویندهٔ آموزش‌دیده روی
  فارسی و انگلیسی). دیتاست‌ها CC0 هستند (کارت مدل mah92/Reza-And-Ibrahim-FA_EN-Piper-TTS-Model
  هم `cc0-1.0` اعلام می‌کند). گزینه‌های بررسی‌شدهٔ دیگر: `alifthi/persian-TTS`
  (۷۵٫۷ مگابایت، فقط فارسی، CC-BY-4.0) و `fa_IR-amir/ganji/gyro` (فقط فارسی) — مدل دوزبانه برنده شد.
- زنجیره: متن ← espeak-ng WASM (`espeak-ng@1.0.2` از jsDelivr، واج‌نگاری با صدای `fa` یا
  `en-us` بر اساس خط متن؛ نشان‌های `(en)/(fa)` حذف می‌شوند) ← نگاشت واج به شناسه با
  `phoneme_id_map` و `vowel_clusters` خود مدل (قالب Piper: BOS + واج/PAD + EOS) ←
  `onnxruntime-web@1.20.1` (WASM) ← پخش. جمله‌ها تکه‌تکه ساخته و پخش می‌شوند تا جواب بلند زود شروع شود.
  توجه مجوزی: espeak-ng GPL-3.0 است و هنگام نیاز از CDN بارگذاری می‌شود (در مخزن کپی نشده)؛
  onnxruntime-web MIT است.
- **تست واقعی سنتز (Node + همان زنجیره، ۲۰۲۶-۱۲-۳۱):**
  - فارسی «سلام! امروز می‌خواهیم جمع و تفریق عددهای صحیح را یاد بگیریم.» → واج‌نگاری درست
    (`salˈɑm emrˈuz mixˈɑhim dʒˈamʔ…`)، ۶٫۶۲ ثانیه صدا، peak ‏۰٫۸۱، RMS ‏۰٫۱۱۹
  - انگلیسی “Hello! Today we will learn…” → ۴٫۰۴ ثانیه، peak ‏۰٫۸۷، RMS ‏۰٫۰۷۵
  - آمیخته «جواب معادله‌ی x به علاوه‌ی سه مساوی هفت است.» → ۴٫۴۷ ثانیه، RMS ‏۰٫۱۳۱
  - ساخت session حدود ۱۱ ثانیه و RTF حدود ۱٫۲ تا ۱٫۷ روی این VM اشتراکی تک‌نخی اندازه‌گیری شد؛
    روی گوشی/دسکتاپ واقعی با SIMD سریع‌تر است، ولی مدل ۶۳ مگابایتی ذاتاً سنگین است — برای همین
    دانلودش اختیاری و جداست و تا قبل از آن صدای مرورگر استفاده می‌شود.
- جایگزین شفاف: `speechSynthesis` مرورگر (ترجیحاً صدای فارسی اگر باشد) با برچسب روشن در پنل.
  هیچ دانلود خودکاری انجام نمی‌شود؛ هر دو مدل فقط با زدن دکمهٔ دانلود/میکروفون و دیدن حجم گرفته می‌شوند
  و از تنظیمات پنل قابل حذف‌اند.

حجم دانلود یک‌باره روی دستگاه کاربر: شنیدن ≈ ۳۳ مگابایت، صدای محلی ≈ ۶۳ مگابایت مدل
(+ حدود ۳۰ مگابایت موتورهای CDN که کش HTTP مرورگر نگه می‌دارد).

## قرارداد بک‌اند (استریم AI)

فرمان‌های محلی (ناوبری/شروع/خواندن/حساب ساده/سلام/راهنما) بدون شبکه اجرا می‌شوند.
بقیهٔ متن‌ها این‌طور می‌روند:

```http
POST /api/parrot/ask
Content-Type: application/json

{"text": "چرا منفی در منفی می‌شه مثبت؟",
 "context": {"page": "learn", "grade": "8", "lang": "fa",
             "history": [{"role": "user", "text": "…"}, {"role": "parrot", "text": "…"}]}}
```

```json
{"reply": "چون…", "action": {"type": "navigate", "target": "lab"}}
```

- `action.type`: یکی از `navigate` | `start` | `read_aloud` | `none` (یا حذف شود).
- `action.target` برای navigate فقط از فهرست سفید: `home learn quiz review lab games proofs
  solver chatbot profile challenges tasks planner prediction olympiad scientists help about`
  و برای start فقط `quiz review lesson`. هر مقدار دیگری سمت کلاینت نادیده گرفته می‌شود
  (پنل مدیر/معلم با صدا باز نمی‌شود).
- `reply` متن سادهٔ فارسی/انگلیسی باشد (مارک‌داون و نشانه‌های ریاضی سمت کلاینت برای خواندن تمیز می‌شوند).
- مهلت کلاینت ۳۰ ثانیه است؛ خطا/نبود endpoint یعنی پیام آفلاین فارسی و ادامهٔ فرمان‌های محلی.

## اگر سرور CSP سخت‌گیرانه دارد

باید این‌ها مجاز باشند: `connect-src https://huggingface.co https://*.hf.co
https://dkaraush.github.io https://cdn.jsdelivr.net`،
`script-src https://cdn.jsdelivr.net` (ایمپورت پویای ORT/espeak)،
`worker-src blob:` و `wasm-unsafe-eval` برای کامپایل WASM.

## محدودیت‌های صادقانه

- اجرای زندهٔ TinyASR در این محیط تست نشد (موتور و مدل از منبع رسمی هنگام استفاده روی
  دستگاه کاربر دانلود می‌شوند)؛ مسیر کد دقیقاً API دموی رسمی است و تست‌های ایستا آن را قفل می‌کنند،
  ولی اولین اجرای واقعی روی گوشی باید دستی بررسی شود (به‌خصوص Safari قدیمی بدون
  `DecompressionStream` که آن‌جا جایگزین مرورگر پیشنهاد می‌شود).
- کیفیت صدای Piper «طبیعیِ عصبی» است ولی به پای صداهای ابری نمی‌رسد و ساخت هر جمله روی
  گوشی ضعیف ممکن است چند ثانیه طول بکشد؛ وضعیت «دارم صدایم را آماده می‌کنم» نشان داده می‌شود.
- در حالت زنده، هنگام حرف‌زدن طوطی میکروفون بسته است (جلوگیری از شنیدن صدای خودش)؛
  قطع‌کردن وسط حرف با دکمهٔ «توقف» یا گفتن «ساکت» در نوبت بعدی ممکن است.
