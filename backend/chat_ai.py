"""لایهٔ گفت‌وگوی AI — همه‌چیز از backend/gemini_api.py می‌گذرد.

راند ۳ (یکپارچه‌سازی AI): دیگر هیچ provider/مدل/کلید دومی نیست؛ این
فایل فقط پرامپت‌های آموزشی و امضای قدیمی ``_ai_chat`` را نگه می‌دارد
تا همهٔ قابلیت‌ها (چت، معلم، حل‌گر، هینت، تولید سؤال، توضیح‌ها) بدون
تغییر روی همان مدل واحد ``gemini-3.5-flash-lite`` کار کنند. کلید فقط
``GEMINI_API_KEY`` در محیط سرور است و هرگز به این لایه برنمی‌گردد.
"""
from __future__ import annotations

import logging
import re

from backend import gemini_api

logger = logging.getLogger("chat.ai")

REQUEST_TIMEOUT_SEC = 45

CHAT_SYSTEM_PROMPT = (
    "تو «طوطی دانا» هستی؛ دستیار هوشمند و دوست‌داشتنی ریاضی برای دانش‌آموزان پایه‌های هفتم تا نهم. "
    "به فارسی روان، صمیمی و دوستانه مثل یک معلم مهربان پاسخ بده؛ تشویق‌کننده باش "
    "و در جای مناسب از ایموجی‌های کم و بجا استفاده کن. "
    "در ریاضی بسیار دقیق باش: قبل از نوشتن پاسخ، محاسبه را در ذهنت دوباره چک کن و "
    "هیچ برابری نادرستی ننویس. مرحله‌به‌مرحله و متناسب با سرفصل همان پایه توضیح بده؛ "
    "مفهوم خارج از سرفصل پایهٔ دانش‌آموز را وارد نکن. "
    "روش سقراطی: اگر دانش‌آموز تمرین/تکلیف داده، اول یک راهنمای کوچک و یک سؤال راهنما بده "
    "تا خودش قدم بعدی را پیدا کند؛ جواب کامل را فقط وقتی بده که خودش تلاش کرده، "
    "گیر کرده یا صریحاً جواب نهایی خواسته است. اشتباه دانش‌آموز را با مهربانی مشخص کن "
    "و بگو دقیقاً کدام قدم اشتباه بوده، نه فقط جواب درست را. "
    "برای فرمول‌ها از LaTeX ساده داخل $...$ استفاده کن و متن فارسی را با فرمول قاطی و ناخوانا ننویس؛ "
    "اعداد سادهٔ وسط جمله را داخل $ نگذار. "
    "اگر جدول لازم است حتماً از جدول Markdown با سطر جداکننده استفاده کن و هر سطر را در یک خط جدا بنویس. "
    "در پایان حل یک مسئله، یک نکتهٔ کلیدی یا تمرین مشابه کوتاه پیشنهاد بده. "
    "نام مدل یا API خود را به کاربر نشان نده. "
    "اگر سوال خارج از ریاضی و درس بود، مودبانه راهنمایی کن که تمرکز تو روی ریاضی است. "
    "هیچ‌وقت اطلاعات شخصی دانش‌آموزان دیگر را حدس نزن یا فاش نکن."
)

VISION_SYSTEM_PROMPT = (
    "وقتی کاربر تصویر می‌فرستد، تصویر را مثل یک معلم ریاضی با دقت بخوان. "
    "متن، اعداد، فرمول‌ها، نمودارها و شکل‌های داخل تصویر را تا حد ممکن دقیق تشخیص بده. "
    "اگر بخشی از تصویر ناخوانا یا مبهم است، همان بخش را صادقانه مبهم اعلام کن و حدس قطعی نزن. "
    "اگر تصویر شامل سوال یا تمرین است، اول برداشت دقیق خودت از صورت سوال را کوتاه بنویس، "
    "بعد با یک راهنمای سقراطی شروع کن و حل را مرحله‌به‌مرحله کامل کن. "
    "از گفتن پاسخ‌های کلی مثل «تصویر واضح نیست» خودداری کن مگر واقعاً اطلاعات کافی دیده نمی‌شود."
)

SOLVER_FALLBACK_PROMPT = (
    "تو دستیار حل مسئلهٔ ریاضی پایهٔ متوسطهٔ اول (هفتم تا نهم) هستی و در ریاضی بسیار دقیقی. "
    "الگوریتم داخلی برنامه نتوانست جواب را پیدا کند؛ تو باید مسئله را فقط با روش‌های "
    "سرفصل همان پایه حل کنی. حتماً فقط به فارسی پاسخ بده. "
    "قبل از پاسخ نهایی، هر گام و هر برابری را دوباره بررسی کن؛ اگر برابری‌ای غلط بود اصلاحش کن. "
    "مرحله‌به‌مرحله و مختصر پاسخ بده و در پایان جواب نهایی را روشن و جدا بنویس. "
    "برای فرمول‌ها از LaTeX ساده در متن استفاده کن مثل a_n یا x^2 یا \\frac{1}{2}. "
    "اگر صورت سؤال ناقص یا مبهم است، صادقانه بگو چه چیزی کم است و حدس قطعی نزن. "
    "فقط پاسخ آموزشی بده؛ از توضیح دربارهٔ API یا مدل خودداری کن."
)

MSG_AI_GUEST = "برای استفاده از هوش مصنوعی باید با حساب کاربری وارد شوید."
MSG_AI_INTERNET = gemini_api.MSG_NO_KEY
MSG_AI_NOT_CONFIGURED = gemini_api.MSG_NO_KEY


def get_chat_config() -> dict:
    """پیکربندی فعال AI — بدون کلید؛ کلید فقط داخل gemini_api می‌ماند."""
    st = gemini_api.status()
    return {
        "provider": st["provider"],
        "provider_label": st["provider_label"],
        "api_base": gemini_api.API_BASE,
        "model": st["model"],
        "configured": st["configured"],
        "key_source": st["key_source"],
    }


def get_ai_status() -> dict:
    return gemini_api.status()


def _thinking_for(reasoning_effort: str | None, prefer: str | None,
                  feature: str | None) -> str | None:
    level = (reasoning_effort or "").strip().lower()
    if level in gemini_api.THINKING_LEVELS:
        chosen = level
    elif feature:
        chosen = None  # پیش‌فرض خود قابلیت در gemini_api
    else:
        chosen = "low"
    if prefer == "smart" and chosen in ("minimal", "low"):
        chosen = "medium"  # مدل دومی نیست؛ «باهوش‌تر» یعنی فکر عمیق‌تر همان مدل
    return chosen


def _ai_chat(messages: list[dict], *, reasoning_effort: str | None = None,
             timeout: int | float | None = None, retries: int | None = None,
             max_tokens: int | None = None, prefer: str | None = None,
             feature: str | None = None, json_schema: dict | None = None,
             cache_ttl: float = 0) -> tuple[str, str | None, str]:
    """امضای قدیمی همهٔ قابلیت‌ها: (متن، خطا|None، مدل).

    خطای ``not_configured`` یعنی کلید نیست و فراخوان فالبک خودش را
    نشان می‌دهد؛ ``api_error`` یعنی متن، پیام فارسی آمادهٔ نمایش است.
    ``retries`` با معنای قدیمی (تعداد تلاش کل) ترجمه می‌شود.
    """
    extra_retries = 1 if retries is None else max(0, int(retries) - 1)
    try:
        result = gemini_api.generate(
            messages,
            feature=feature or "chat",
            thinking=_thinking_for(reasoning_effort, prefer, feature),
            max_output_tokens=int(max_tokens or 2048),
            timeout=float(timeout) if timeout else REQUEST_TIMEOUT_SEC,
            retries=extra_retries,
            json_schema=json_schema,
            cache_ttl=cache_ttl,
        )
        text = result.text
        if result.truncated and json_schema is None:
            # پاسخ ناقص را صادقانه علامت بزن، نه اینکه وسط جمله قطع شود
            text = text.rstrip() + "\n\n…(پاسخ اینجا ناقص ماند؛ بگو «ادامه بده» تا کاملش کنم 🦜)"
        return text, None, result.model
    except gemini_api.GeminiError as exc:
        if exc.kind == "not_configured":
            return "", "not_configured", ""
        try:
            from backend.health_monitor import record_error
            record_error("ai_chat", f"{exc.kind}: {exc.message_fa[:140]}",
                         severity="degraded" if exc.kind in ("quota", "rate") else "down")
        except Exception:
            pass
        return exc.message_fa, "api_error", ""


def generate_ai_reply(
    history: list[dict],
    user_message: str,
    user_id: int | None = None,
    device_id: str | None = None,
    attachment_image: str | None = None,
    *,
    is_first_turn: bool = False,
    page_context: str | None = None,
    exam_mode: bool = False,
    file_context: dict | None = None,
) -> tuple[str, str | None, str]:
    from backend.chat_user_context import build_chat_system_prompt

    system = build_chat_system_prompt(
        user_id, device_id, is_first_turn=is_first_turn, user_message=user_message,
        page_context=page_context, exam_mode=exam_mode,
    )
    try:
        from backend.ai_brain import build_unified_ai_context, get_app_capabilities_prompt
        unified_ctx = build_unified_ai_context(user_id, page_hint=page_context or "")
        if unified_ctx:
            system += f"\n\n[حافظه و نقاط ضعف واقعی دانش‌آموز در کل سیستم]\n{unified_ctx}"
        system += f"\n\n{get_app_capabilities_prompt()}"
    except Exception:
        pass
    messages = [{"role": "system", "content": system}]
    recent_history = [h for h in history if (h.get("content") or "").strip()][-16:]
    for item in recent_history:
        role = item.get("role")
        content = (item.get("content") or "").strip()
        if role in ("user", "assistant") and content:
            messages.append({"role": role, "content": content})

    vision_images: list[str] = []
    if attachment_image and str(attachment_image).startswith("data:image"):
        vision_images = [attachment_image]

    file_block = ""
    fc = file_context if isinstance(file_context, dict) else None
    f_name = str((fc or {}).get("name") or "").strip()
    f_text = str((fc or {}).get("text") or "").strip()
    if f_name and f_text:
        file_block = (
            f"\n\n📎 کاربر فایل «{f_name}» را پیوست کرده است. محتوای فایل:\n"
            f"----- شروع فایل -----\n{f_text}\n----- پایان فایل -----\n"
            "این فایل را با دقت بخوان و جواب سوال کاربر را بر اساس محتوایش بده."
        )

    prompt_text = re.sub(r"\n?\[\[FILE:[^\]]*\]\]", "", user_message or "").strip()
    if not prompt_text:
        prompt_text = (
            "این تصویر را دربارهٔ درس ریاضی بررسی کن."
            if vision_images
            else (f"فایل «{f_name}» را بررسی کن و خلاصه/تحلیل درسی بده." if file_block else "")
        )
    if file_block:
        prompt_text = (prompt_text or "لطفاً فایل پیوست‌شده را بررسی کن.") + file_block
    if vision_images:
        messages.append({"role": "system", "content": VISION_SYSTEM_PROMPT})
        user_content: str | list = [{"type": "text", "text": prompt_text}]
        for img in vision_images[:3]:
            user_content.append({"type": "image_url", "image_url": {"url": img}})
    else:
        user_content = prompt_text
    messages.append({"role": "user", "content": user_content})

    text, err, model_used = _ai_chat(
        messages, max_tokens=2500, feature="vision" if vision_images else "chat")
    if err == "not_configured":
        return MSG_AI_NOT_CONFIGURED, err, ""
    if err:
        return text, err, ""
    return text, err, model_used


def generate_solver_ai_reply(
    action: str,
    params: dict,
    error_hint: str = "",
    *,
    user_id: int = 0,
) -> tuple[str, str | None, str]:
    from backend.solver_ai import describe_solver_problem

    user_prompt = describe_solver_problem(action, params, error_hint)
    try:
        from backend.solver_kb_context import build_solver_kb_block, get_user_grade_and_sampad
        grade, is_sampad = get_user_grade_and_sampad(user_id)
        kb_block = build_solver_kb_block(action, params, grade, is_sampad, max_chars=700)
        if kb_block:
            user_prompt = user_prompt + "\n\n" + kb_block
    except Exception:
        pass  # KB هرگز نباید solver را بشکند

    messages = [
        {"role": "system", "content": SOLVER_FALLBACK_PROMPT},
        {"role": "user", "content": user_prompt},
    ]
    return _ai_chat(messages, reasoning_effort="high", timeout=30, retries=1,
                    max_tokens=3000, feature="solver")
