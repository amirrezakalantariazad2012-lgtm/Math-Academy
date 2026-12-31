/**
 * رلهٔ Gemini — Cloudflare Worker (راند ۵؛ بازنویسی امن نسخهٔ راند ۶۰)
 * =====================================================================
 * چرا: IP بعضی سرورها توسط generativelanguage.googleapis.com بلاک است
 * (403 منطقه‌ای). این Worker روی شبکهٔ Cloudflare اجرا می‌شود و فقط
 * درخواست‌های مجاز سرور برنامه را به گوگل می‌رساند.
 *
 * امنیت (نسبت به نسخهٔ قدیمی):
 *  - رمز مشترک فقط از متغیر محیطی/سکرت Worker با نام RELAY_SECRET
 *    خوانده می‌شود؛ داخل کد نیست و اگر ست نشده باشد رله «بسته» است
 *    (fail-closed)، نه پروکسی باز.
 *  - مقایسهٔ رمز زمان‌ثابت است (هش SHA-256 هر دو طرف + XOR).
 *  - فقط POST روی مسیرهای generateContent / streamGenerateContent /
 *    countTokens مدل‌های Gemini مجاز است؛ هر مسیر/متد دیگری ۴۰۴/۴۰۵.
 *  - مقصد همیشه ثابت است (generativelanguage.googleapis.com)؛ هیچ
 *    پارامتری نمی‌تواند مقصد را عوض کند (نه open proxy، نه SSRF).
 *  - هدر X-Relay-Secret و کوکی/ Authorization به گوگل فرستاده نمی‌شوند؛
 *    فقط Content-Type و x-goog-api-key (کلید خود سرور) عبور می‌کنند.
 *  - CORS ندارد: این رله فقط سرور-به-سرور است، مرورگر نباید صدایش بزند.
 *  - هیچ رمزی لاگ نمی‌شود.
 *
 * نصب: docs/GEMINI_RELAY_SETUP.md
 */

const UPSTREAM = "https://generativelanguage.googleapis.com";
const ALLOWED_PATH =
  /^\/v1beta\/models\/[a-z0-9][a-z0-9.\-]*:(generateContent|streamGenerateContent|countTokens)$/;
const MAX_BODY_BYTES = 25 * 1024 * 1024; // صدا/تصویر inline هم جا شود

function jsonError(status, message) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

async function sha256(text) {
  return new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
  );
}

// مقایسهٔ زمان‌ثابت: طول ورودی هم از روی زمان لو نمی‌رود چون هر دو هش‌اند.
async function secretMatches(given, expected) {
  const [a, b] = await Promise.all([sha256(given || ""), sha256(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // سلامت‌سنجی بدون رمز و بدون هیچ اطلاعات حساسی
    if (url.pathname === "/health") {
      if (request.method !== "GET") return jsonError(405, "method not allowed");
      return new Response("relay ok", {
        status: 200,
        headers: { "content-type": "text/plain", "cache-control": "no-store" },
      });
    }

    const secret = (env && env.RELAY_SECRET) || "";
    if (!secret) return jsonError(500, "relay not configured");
    if (!(await secretMatches(request.headers.get("X-Relay-Secret"), secret))) {
      return jsonError(401, "unauthorized relay");
    }

    if (request.method !== "POST") return jsonError(405, "method not allowed");
    if (!ALLOWED_PATH.test(url.pathname)) return jsonError(404, "not found");
    // تنها کوئری مجاز alt=sse برای استریم است؛ ?key= و بقیه رد می‌شوند
    for (const [name, value] of url.searchParams) {
      if (!(name === "alt" && value === "sse")) return jsonError(400, "bad query");
    }

    const apiKey = request.headers.get("x-goog-api-key") || "";
    if (!apiKey) return jsonError(401, "missing api key");
    const length = Number(request.headers.get("content-length") || 0);
    if (length > MAX_BODY_BYTES) return jsonError(413, "body too large");

    const headers = new Headers();
    headers.set("content-type", request.headers.get("content-type") || "application/json");
    headers.set("x-goog-api-key", apiKey);
    const accept = request.headers.get("accept");
    if (accept) headers.set("accept", accept);

    let resp;
    try {
      resp = await fetch(UPSTREAM + url.pathname + url.search, {
        method: "POST",
        headers,
        body: request.body,
        redirect: "manual",
      });
    } catch {
      return jsonError(502, "upstream unreachable");
    }

    const outHeaders = new Headers();
    const contentType = resp.headers.get("content-type");
    if (contentType) outHeaders.set("content-type", contentType);
    outHeaders.set("cache-control", "no-store");
    return new Response(resp.body, { status: resp.status, headers: outHeaders });
  },
};
