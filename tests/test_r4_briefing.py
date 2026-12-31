# -*- coding: utf-8 -*-
"""راند ۴ — بریفینگ روزانهٔ AI + فرمت طوطی (Gemini همیشه ماک است)."""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from backend import ai_everywhere as aie
from backend import gemini_api
from backend.parrot import (
    ask_parrot, format_reply_markdown, is_text_wall, speakable_text,
    structured_to_markdown,
)

REPO = Path(__file__).resolve().parent.parent

CTX = {
    "name": "علی رضایی", "grade": "9",
    "xp": 1250, "streak": 6, "daily_xp": 20, "daily_goal": 50,
    "mistakes_total": 14, "mistakes_resolved": 9, "due_reviews": 4,
    "recent_mistakes": [{"topic": "مجموعه‌ها", "question": "n(A)", "count": 3}],
    "weak": [{"title": "مجموعه‌ها", "mastery": 42, "attempts": 12}],
    "strong": [{"title": "توان و جذر", "mastery": 88, "attempts": 20}],
    "plan": {"quests": [{"title": "یک درس را کامل کن", "progress": 0,
                         "target": 1, "done": False}],
             "pending_tasks": ["تمرین فصل ۱"], "due_reviews": 4,
             "xp_left_to_goal": 30},
    "pending_tasks": 2,
}
CTX["allowed_numbers"] = aie._allowed_numbers(CTX)

AI_OK = {
    "greeting": "سلام علی! زنجیرهٔ ۶ روزه‌ات عالیه 🌟",
    "focus": "مجموعه‌ها",
    "why": "تسلطت در مجموعه‌ها ۴۲٪ است و ۴ مرور سررسید داری",
    "micro_goal": "امروز ۳۰ XP دیگر بگیر تا هدفت کامل شود",
    "tip": "برای n(A) اول عضوها را یکی‌یکی بشمار",
    "encouragement": "در توان و جذر با ۸۸٪ تسلط قوی هستی؛ همان دقت را اینجا بیاور",
    "actions": [
        {"kind": "review", "label": "مرور ۴ اشتباه سررسید", "reason": "قبل از فراموشی"},
        {"kind": "learn", "label": "تمرین مجموعه‌ها", "reason": "ضعیف‌ترین مبحثت"},
        {"kind": "evil_page", "label": "هک", "reason": "—"},
    ],
}


@pytest.fixture(autouse=True)
def _clear_cache():
    aie._BRIEFING_CACHE.clear()
    yield
    aie._BRIEFING_CACHE.clear()


def _mock_gemini(monkeypatch, payloads, configured=True):
    calls = {"n": 0, "prompts": []}

    def fake_generate_json(messages, schema=None, **kwargs):
        calls["n"] += 1
        calls["prompts"].append(messages[-1]["content"])
        item = payloads[min(calls["n"] - 1, len(payloads) - 1)]
        if isinstance(item, Exception):
            raise item
        return json.loads(json.dumps(item, ensure_ascii=False))

    monkeypatch.setattr(gemini_api, "is_configured", lambda: configured)
    monkeypatch.setattr(gemini_api, "generate_json", fake_generate_json)
    return calls


# ── بریفینگ: تولید AI شخصی‌سازی‌شده ──

def test_briefing_ai_personalized_and_actions_whitelisted(monkeypatch):
    calls = _mock_gemini(monkeypatch, [AI_OK])
    brief, reason = aie._generate_briefing_ai(CTX, uid=1)
    assert reason == "" and brief["focus"] == "مجموعه‌ها"
    assert brief["encouragement"]
    # دقیقاً ۳ اقدام؛ kind ساختگی حذف و از پیش‌فرض واقعی پر شد
    assert len(brief["actions"]) == 3
    assert [a["kind"] for a in brief["actions"]][:2] == ["review", "learn"]
    assert all(a["page"] in {"review", "learn", "quiz", "myplanner",
                              "mathlab", "game", "challenges"}
               for a in brief["actions"])
    # پرامپت غنی و زمینی: عدد/مبحث واقعی داخلش هست
    prompt = calls["prompts"][0]
    for needle in ("علی رضایی", "مجموعه‌ها", "توان و جذر", "کوئست", "تسک"):
        assert needle in prompt


def test_briefing_fabricated_numbers_rejected_then_retry(monkeypatch):
    bad = dict(AI_OK, why="تسلطت ۹۹٪ است و ۵۰۰ XP داری")  # عدد ساختگی
    calls = _mock_gemini(monkeypatch, [bad, AI_OK])
    brief, reason = aie._generate_briefing_ai(CTX, uid=1)
    assert brief and reason == "" and calls["n"] == 2
    assert "رد شد" in calls["prompts"][1]


def test_briefing_fabricated_twice_falls_back_labeled(monkeypatch):
    bad = dict(AI_OK, greeting="سلام علی! ۷۷۷ امتیاز داری")
    _mock_gemini(monkeypatch, [bad, bad])
    brief, reason = aie._generate_briefing_ai(CTX, uid=1)
    assert brief is None and reason == "ai_unavailable"
    fb = aie._briefing_fallback(CTX, reason)
    assert fb["fallback_label"] and "داخلی" in fb["fallback_label"]
    assert len(fb["actions"]) == 3 and fb["actions"][0]["kind"] == "review"
    # فالبک هم عدد ساختگی ندارد
    assert not aie.fabricated_numbers(
        {k: fb[k] for k in ("greeting", "focus", "why", "micro_goal", "tip",
                            "encouragement")}, CTX["allowed_numbers"])


def test_briefing_no_key_and_network_fallback_reasons(monkeypatch):
    _mock_gemini(monkeypatch, [AI_OK], configured=False)
    assert aie._generate_briefing_ai(CTX, uid=1) == (None, "no_key")
    fb = aie._briefing_fallback(CTX, "no_key")
    assert "فعال نشده" in fb["fallback_label"]

    _mock_gemini(monkeypatch, [gemini_api.GeminiError("network", "قطع")])
    assert aie._generate_briefing_ai(CTX, uid=1) == (None, "ai_unavailable")


def test_numbers_grounding_fa_digits():
    assert aie.numbers_in("تسلط ۴۲٪ و 6 روز و ۱۲٫۵") == [42.0, 6.0, 12.5]
    assert aie.fabricated_numbers({"a": "۴۲٪"}, {42}) == []
    assert aie.fabricated_numbers({"a": "۴۳٪"}, {42}) == [43.0]


# ── بریفینگ: کش روزانه + پیشرفت بزرگ (از راه endpoint) ──

def _briefing_client(monkeypatch, create_user_client, payloads, ctx=None):
    calls = _mock_gemini(monkeypatch, payloads)
    base = {k: v for k, v in CTX.items() if k != "allowed_numbers"}
    state = {"ctx": ctx or json.loads(json.dumps(base, ensure_ascii=False))}
    state["ctx"]["allowed_numbers"] = aie._allowed_numbers(state["ctx"])
    monkeypatch.setattr(aie, "_briefing_context", lambda uid: state["ctx"])
    client, _user = create_user_client(grade="9")
    return client, calls, state


def test_briefing_endpoint_ai_cached_per_day(monkeypatch, create_user_client):
    client, calls, _state = _briefing_client(monkeypatch, create_user_client, [AI_OK])
    r1 = client.get("/api/ai/briefing").get_json()
    r2 = client.get("/api/ai/briefing").get_json()
    assert r1["success"] and r1["mode"] == "ai"
    assert r1["briefing"]["actions"] and r1["briefing"]["stats"]["weakTopic"] == "مجموعه‌ها"
    assert r1["briefing"]["stats"]["strongTopic"] == "توان و جذر"
    assert calls["n"] == 1 and r2 == r1  # کش روزانه: تماس دوم به AI نمی‌رود
    r3 = client.get("/api/ai/briefing?refresh=1").get_json()
    assert r3["mode"] == "ai" and calls["n"] == 2  # رفرش دستی مجاز است


def test_briefing_regenerates_on_major_progress(monkeypatch, create_user_client):
    client, calls, state = _briefing_client(monkeypatch, create_user_client, [AI_OK])
    client.get("/api/ai/briefing")
    assert calls["n"] == 1
    state["ctx"] = dict(state["ctx"], xp=CTX["xp"] + 5)  # پیشرفت کوچک: کش می‌ماند
    client.get("/api/ai/briefing")
    assert calls["n"] == 1
    state["ctx"] = dict(state["ctx"], xp=CTX["xp"] + 80, due_reviews=0)  # جهش بزرگ
    client.get("/api/ai/briefing")
    assert calls["n"] == 2


def test_briefing_endpoint_fallback_labeled_without_key(monkeypatch, create_user_client):
    client, calls, _s = _briefing_client(monkeypatch, create_user_client, [AI_OK])
    monkeypatch.setattr(gemini_api, "is_configured", lambda: False)
    r = client.get("/api/ai/briefing").get_json()
    assert r["mode"] == "local"
    assert r["briefing"]["fallback_reason"] == "no_key"
    assert "داخلی" in r["briefing"]["fallback_label"]
    assert len(r["briefing"]["actions"]) == 3
    assert calls["n"] == 0


# ── طوطی: فرمت و ضد-دیوار ──

WALL = "\n".join([
    "زنجیرهٔ دلیل‌ها ۵ کارگاه نهم ۶ داستان استدلال ۷",
    "زنجیرهٔ دلیل‌ها ۸ کارگاه نهم ۹ داستان استدلال ۱۰",
    "زنجیرهٔ دلیل‌ها ۱۱ کارگاه نهم ۱۲ فضای نمونه و",
    "شمارش احتمال پیشامدهای وابسته مفهوم مجموعه",
    "مجموعه‌های برابر و نمایش مجموعه‌ها اجتماع،",
    "اشتراک و تفاضل مجموعه‌ها مجموعه‌ها و احتمال",
    "درستنامهٔ مجموعه یعنی چه؟ درستنامهٔ نام‌گذاری و",
    "نمایش درستنامهٔ مجموعهٔ تهی درستنامه",
    "تعداد اعضا: قرارداد n(A) درستنامهٔ مجموعه‌ها در بازار",
    "و کلاس درستنامهٔ آزمون عضویت: دو سؤال طلایی مثال",
    "حل‌شدهٔ مثال ۱ مثال حل‌شدهٔ مثال ۲ ※※ آزمون",
    "فصل: مجموعه‌ها ۸۰ سؤال عددهای حقیقی",
])


def test_wall_detected_and_structured():
    assert is_text_wall(WALL)
    out = format_reply_markdown(WALL, title="مجموعه‌ها")
    assert out.startswith("## 🦜 مجموعه‌ها")
    assert "**نکته‌های کلیدی:**" in out and "**قدم بعدی:**" in out
    assert out.count("\n- ") <= 5
    assert "کارگاه نهم ۹" not in out  # فهرست خام برنگشته


def test_math_solution_not_mangled():
    sol = ("**حل:**\n\n- $x^2-5x+6=0$\n- $(x-2)(x-3)=0$\n\n"
           "پس $x=2$ یا $x=3$ است و هر دو در معادله صدق می‌کنند.")
    assert not is_text_wall(sol)
    assert format_reply_markdown(sol) == sol


def test_long_paragraph_split_and_enumeration_listed():
    long_para = " ".join(["این یک جملهٔ آموزشی کامل است و مفهوم را روشن می‌کند."] * 14)
    out = format_reply_markdown(long_para)
    assert "\n\n" in out and all(len(b) <= 360 for b in out.split("\n\n"))
    enum = format_reply_markdown("قدم‌ها: ۱) صورت را بخوان ۲) داده‌ها را جدا کن ۳) حل کن")
    assert "\n۲)" in enum and "\n۳)" in enum


def test_structured_to_markdown_and_speakable():
    md = structured_to_markdown({
        "title": "مجموعه‌ها", "intro": "مجموعه یعنی دسته‌ای مشخص از اشیا.",
        "key_points": ["عضویت با ∈ نشان داده می‌شود", "n(A) تعداد اعضاست"],
        "example": "اگر $A=\\{1,2\\}$ آنگاه $n(A)=2$",
    })
    assert md.startswith("## 🦜 مجموعه‌ها")
    assert "- عضویت" in md and "**مثال:**" in md and "$n(A)=2$" in md
    spoken = speakable_text(md)
    assert "##" not in spoken and "**" not in spoken and "$" not in spoken


def test_parrot_lesson_summary_structured_with_chips(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    captured = {}

    def fake_generate_json(messages, schema=None, **kwargs):
        captured["system"] = messages[0]["content"]
        return {
            "reply": "خلاصه‌اش این است:",
            "title": "مجموعه‌ها",
            "key_points": ["مجموعه دسته‌ای مشخص از اشیاست", "n(A) تعداد اعضاست"],
            "example": "اگر $A=\\{2,4\\}$ آنگاه $n(A)=2$",
            "next_steps": ["از این درس یک سوال بده"],
            "action_type": "answer", "target": "",
        }

    monkeypatch.setattr(gemini_api, "generate_json", fake_generate_json)
    out = ask_parrot("این درس رو خلاصه کن",
                     {"grade": "9", "section": "learn", "lesson": "مجموعه‌ها",
                      "lesson_text": WALL})
    assert out["source"] == "ai"
    assert out["reply"].startswith("## 🦜 مجموعه‌ها")
    assert "**نکته‌های کلیدی:**" in out["reply"] and "**مثال:**" in out["reply"]
    assert out["structured"]["key_points"]
    assert "از این درس یک سوال بده" in out["chips"] and len(out["chips"]) == 4
    assert "هرگز عین متن" in captured["system"]  # دستور ضد کپی فهرست خام
    assert WALL[:40] in captured["system"]      # متن درس برای خلاصه‌سازی رفت


def test_parrot_wall_reply_from_model_is_restructured(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    monkeypatch.setattr(gemini_api, "generate_json",
                        lambda messages, schema=None, **kw: {
                            "reply": WALL, "action_type": "answer", "target": ""})
    out = ask_parrot("این درس رو خلاصه کن", {"grade": "9", "section": "learn",
                                             "lesson": "مجموعه‌ها"})
    assert "**نکته‌های کلیدی:**" in out["reply"]
    assert out["reply"].count("کارگاه") == 0


def test_parrot_command_and_offline_have_chips(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    cmd = ask_parrot("برو به آزمون", {"grade": "8", "section": "home"})
    assert cmd["action"]["type"] == "start_quiz" and cmd["chips"]
    off = ask_parrot("این درس رو خلاصه کن", {"grade": "9", "section": "learn"})
    assert off["source"] == "offline"
    assert "این درس رو خلاصه کن" in off["chips"]


# ── parrot_format.js (node) ──

@pytest.mark.skipif(not shutil.which("node"), reason="node نیست")
def test_parrot_format_js_rendering():
    script = r"""
global.window = global;
global.document = { getElementById: () => ({}), createElement: () => ({}),
                    head: { appendChild: () => {} } };
require(process.argv[1]);
const PF = global.ParrotFormat;
const wall = Array.from({length: 10}, (_, i) => `کارگاه نهم ${i} داستان استدلال مجموعه‌ها`).join('\n');
const out = {
  wall: PF.isWall(wall),
  wallHtml: PF.render(wall, {title: 'مجموعه‌ها'}),
  md: PF.render('## تیتر\n\n- نکته **مهم**\n- دوم'),
  card: PF.renderStructured({title: 'مجموعه‌ها', intro: 'دسته‌ای مشخص',
    key_points: ['n(A) تعداد اعضاست'], example: '$n(A)=2$'}),
  chips: PF.chipsHtml(['این درس رو خلاصه کن', '<script>x</script>']),
  actions: PF.briefingActionsHtml([{page: 'review', icon: '🔁',
    label: 'مرور اشتباه‌ها', reason: 'سررسید داری'}]),
};
console.log(JSON.stringify(out));
"""
    js = REPO / "frontend/assets/js/parrot_format.js"
    proc = subprocess.run(["node", "-e", script, str(js)],
                          capture_output=True, text=True, timeout=30)
    assert proc.returncode == 0, proc.stderr
    out = json.loads(proc.stdout)
    assert out["wall"] is True
    assert "نکته‌های کلیدی" in out["wallHtml"] and "pf-md" in out["wallHtml"]
    assert "<h3>" in out["md"] and "<b>مهم</b>" in out["md"] and "<li>" in out["md"]
    assert "pf-card" in out["card"] and "مثال" in out["card"]
    assert "data-pf-chip" in out["chips"] and "<script>" not in out["chips"]
    assert 'data-aie-go="review"' in out["actions"]


def test_ai_surfaces_route_through_gemini_only():
    """ممیزی: هیچ provider/کلید دومی در بک‌اند نیست؛ URL مدل فقط در gemini_api."""
    backend = REPO / "backend"
    for path in backend.glob("*.py"):
        text = path.read_text(encoding="utf-8")
        for banned in ("OPENAI", "ANTHROPIC", "api.openai", "GOOGLE_API_KEY"):
            assert banned not in text, f"{path.name}: {banned}"
        if path.name != "gemini_api.py":
            assert "generativelanguage.googleapis.com/v1" not in text, path.name
    assert gemini_api.MODEL == "gemini-3.5-flash-lite"
