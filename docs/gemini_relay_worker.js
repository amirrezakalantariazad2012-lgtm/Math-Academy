/**
 * رلهٔ Google AI Studio — Cloudflare Worker (راند ۶۰)
 * =====================================================
 * چرا: IP سرور ایران (و IP خروجی xray فعلی) توسط generativelanguage.googleapis.com
 * بلاک است (403 HTML فایروالی / «User location is not supported»). این Worker
 * روی شبکهٔ Cloudflare (IP تمیز، منطقهٔ پشتیبانی‌شده) اجرا می‌شود و درخواست‌ها را
 * عیناً به گوگل بازمی‌تاباند. کلیدها دست‌نخورده از سرور به گوگل می‌روند.
 *
 * نصب (۵ دقیقه، رایگان — بدون نیاز به کارت بانکی):
 *   1) به https://dash.cloudflare.com وارد شوید (اکانت رایگان کافی است).
 *   2) از منوی چپ: «Compute (Workers)» → «Create application» → «Create Worker».
 *   3) نام دلخواه بگذارید (مثلاً gemini-relay) → «Deploy» → «Edit code».
 *   4) همهٔ این فایل را در ادیتور جای‌گذاری کنید → «Deploy».
 *   5) آدرس Worker را کپی کنید (مثل https://gemini-relay.YOUR-NAME.workers.dev).
 *   6) روی سرور در فایل .env این خط را اضافه/از-کامنت-درآورید:
 *        GEMINI_API_BASE=https://gemini-relay.YOUR-NAME.workers.dev
 *   7) ری‌استارت: sudo systemctl restart smart-math.service
 *   8) تست: در پنل ادمین ← هوش مصنوعی، کلیدها را با «افزودن کلید» دوباره
 *      اعتبارسنجی کنید — این بار باید ✅ بدهد.
 *
 * نکتهٔ امنیتی: یک SECRET دلخواه در خط پایین بگذارید تا غریبه‌ها نتوانند از
 * Worker شما به‌عنوان پروکسی باز استفاده کنند؛ همان مقدار را در .env سرور
 * با نام GEMINI_RELAY_SECRET کنار GEMINI_API_BASE بگذارید.
 */

const UPSTREAM = "https://generativelanguage.googleapis.com";
// بین دو علامت " یک رمز دلخواه بگذارید؛ اگر خالی بمانند رله بدون رمز است (توصیه نمی‌شود).
const SECRET = "";

export default {
  async fetch(request) {
    const url = new URL(request.url);

    // health-check ساده برای مانیتورینگ
    if (url.pathname === "/health") {
      return new Response("relay ok", { status: 200 });
    }

    if (SECRET && request.headers.get("X-Relay-Secret") !== SECRET) {
      return new Response(JSON.stringify({ error: "unauthorized relay" }), {
        status: 401,
        headers: { "content-type": "application/json" },
      });
    }

    // بازتاب عیناً به گوگل — مسیر، متد، هدرها و بدنه دست‌نخورده
    const upstream = new URL(UPSTREAM + url.pathname + url.search);
    const resp = await fetch(upstream, {
      method: request.method,
      headers: request.headers,
      body: ["GET", "HEAD"].includes(request.method) ? undefined : request.body,
    });

    const headers = new Headers(resp.headers);
    headers.set("Access-Control-Allow-Origin", "*");
    return new Response(resp.body, { status: resp.status, headers });
  },
};
