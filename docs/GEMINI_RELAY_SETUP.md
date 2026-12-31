# راه‌اندازی رلهٔ Gemini (Cloudflare Worker) — راند ۵

## چرا لازم است؟

IP بعضی سرورها توسط `generativelanguage.googleapis.com` بلاک است (خطای 403 منطقه‌ای / «User location is not supported»). کلید شما سالم است؛ مشکل فقط مسیر شبکه است. این رله روی شبکهٔ Cloudflare اجرا می‌شود و درخواست‌های سرور برنامه را به گوگل می‌رساند. رایگان است و کارت بانکی نمی‌خواهد.

رله فقط وقتی فعال است که روی سرور `GEMINI_API_BASE` ست باشد؛ بدون آن برنامه مثل قبل مستقیم به گوگل وصل می‌شود (یا با `HTTPS_PROXY`). چت، طوطی، حل‌گر، STT و ساخت تصویر چت همه از همین مسیر می‌گذرند، چون همه از یک دروازه (`backend/gemini_api.py`) رد می‌شوند.

## قدم ۱: ساخت رمز مشترک

یک رمز تصادفی قوی بسازید (مثلاً روی سرور یا کامپیوتر خودتان):

```bash
openssl rand -hex 32
```

این مقدار را نگه دارید؛ در دو جا لازم است: سکرت Worker و `.env` سرور. هرگز آن را در کد، گیت یا چت نگذارید.

## قدم ۲: ساخت Worker در Cloudflare

1. به [dash.cloudflare.com](https://dash.cloudflare.com) بروید و وارد شوید (اکانت رایگان کافی است).
2. از منوی چپ: **Workers & Pages** ← **Create** ← **Create Worker**.
3. یک نام بگذارید (مثلاً `gemini-relay`) ← **Deploy**.
4. روی **Edit code** بزنید، محتوای پیش‌فرض را پاک کنید و کل فایل [`docs/gemini_relay_worker.js`](gemini_relay_worker.js) همین پروژه را جای‌گذاری کنید ← **Deploy**.
5. آدرس Worker را بردارید؛ چیزی شبیه `https://gemini-relay.YOUR-NAME.workers.dev`.

## قدم ۳: گذاشتن رمز در Worker (سکرت، نه داخل کد)

1. در صفحهٔ همان Worker: **Settings** ← **Variables and Secrets** ← **Add**.
2. نوع را **Secret** انتخاب کنید، نام را دقیقاً `RELAY_SECRET` بگذارید و مقدارش را همان رمز قدم ۱ قرار دهید ← **Deploy** (یا Save).
3. تا وقتی این سکرت ست نشده باشد رله عمداً بسته است و خطای `relay not configured` می‌دهد؛ این یعنی پروکسی باز ندارید.

## قدم ۴: تنظیم سرور برنامه

در فایل `.env` سرور (کنار بقیهٔ تنظیمات؛ `GEMINI_API_KEY` همان قبلی می‌ماند):

```dotenv
GEMINI_API_KEY=<کلید Google AI Studio شما>
GEMINI_API_BASE=https://gemini-relay.YOUR-NAME.workers.dev
GEMINI_RELAY_SECRET=<همان رمز قدم ۱>
```

- `GEMINI_API_BASE` را بدون مسیر اضافه بنویسید (بدون `/v1beta` هم قبول است، ولی ریشه ساده‌تر است) و حتماً `https` باشد.
- بعد سرویس را ری‌استارت کنید؛ مثلاً:

```bash
sudo systemctl restart smart-math.service
```

(نام سرویس را با استقرار خودتان تطبیق دهید.)

## قدم ۵: تست

سلامت رله (بدون رمز):

```bash
curl -i https://gemini-relay.YOUR-NAME.workers.dev/health
# خروجی مورد انتظار: relay ok
```

تست واقعی مسیر (رمزها را فقط در ترمینال خودتان بگذارید، نه در اسکریپت/گیت):

```bash
curl -i -X POST \
  "https://gemini-relay.YOUR-NAME.workers.dev/v1beta/models/gemini-3.5-flash-lite:generateContent" \
  -H "Content-Type: application/json" \
  -H "X-Relay-Secret: <رمز قدم ۱>" \
  -H "x-goog-api-key: <کلید Gemini>" \
  -d '{"contents":[{"role":"user","parts":[{"text":"سلام"}]}]}'
```

پاسخ 200 با متن مدل یعنی رله درست کار می‌کند. بعد در خود برنامه یک پیام چت بفرستید.

تست منفی (باید 401 بدهد): همان دستور بدون هدر `X-Relay-Secret`.

## امنیت رله چه‌طور است؟

- بدون رمز درست هیچ درخواستی عبور نمی‌کند (مقایسهٔ رمز زمان‌ثابت است) و اگر سکرت Worker ست نباشد رله کاملاً بسته است.
- فقط `POST` روی مسیرهای `generateContent` / `streamGenerateContent` / `countTokens` مدل‌های Gemini مجاز است؛ مقصد همیشه `generativelanguage.googleapis.com` ثابت است، پس پروکسی باز یا SSRF نیست.
- هدر رمز رله و کوکی‌ها به گوگل فرستاده نمی‌شوند؛ فقط `x-goog-api-key` خود سرور عبور می‌کند. CORS هم ندارد، چون فقط سرور برنامه صدایش می‌زند.
- رمز رله و کلید Gemini در لاگ‌های برنامه نوشته نمی‌شوند.
- برای چرخاندن رمز: مقدار جدید را هم در سکرت Worker و هم در `.env` سرور عوض و هر دو را ری‌استارت/دیپلوی کنید.

## عیب‌یابی

| نشانه | معنی | راه‌حل |
| --- | --- | --- |
| `relay not configured` (500) | سکرت `RELAY_SECRET` در Worker ست نشده | قدم ۳ را انجام دهید |
| `unauthorized relay` (401) | رمز Worker و `GEMINI_RELAY_SECRET` سرور یکی نیستند، یا هدر نمی‌رسد | هر دو را دقیقاً یکسان کنید و سرویس را ری‌استارت کنید |
| `/health` جواب نمی‌دهد | Worker دیپلوی نشده یا آدرس غلط است | آدرس `*.workers.dev` را از داشبورد دوباره بردارید |
| پاسخ گوگل 401/403 کلید | خود `GEMINI_API_KEY` نامعتبر/بدون دسترسی است | از [aistudio.google.com/apikey](https://aistudio.google.com/apikey) کلید را بررسی کنید |
| در برنامه هنوز مستقیم وصل می‌شود | `GEMINI_API_BASE` خوانده نشده (غلط املایی/نبود ری‌استارت/http به‌جای https) | `.env` و ری‌استارت را چک کنید؛ آدرس نامعتبر عمداً نادیده گرفته و مستقیم وصل می‌شود |
