"""Detect image-generation intents in chat."""
from __future__ import annotations

import re

IMAGE_OFFER_MARKER = "[[IMAGE_OFFER]]"
PROOF_MARKER_RE = re.compile(r"\[\[PROOF:([a-zA-Z]+)\]\]")

VALID_PROOF_IDS = frozenset({
    "pythagorean", "algebra", "vectors", "circle", "geometry",
    "parallel", "polygonAngles", "sieve",
})

PROOF_CATALOG = {
    "pythagorean": "رابطه فیثاغورس — اثبات انیمیشنی",
    "algebra": "اثبات‌های جبری — معادله و اتحاد",
    "vectors": "بردار و مختصات — جمع هندسی",
    "circle": "زاویه مرکزی و محاطی در دایره",
    "geometry": "هم‌نهشتی و تشابه مثلث‌ها",
    "parallel": "توازی و تعامد — خطوط موازی و قاطع",
    "polygonAngles": "زاویه داخلی و خارجی چندضلعی",
    "sieve": "غربال اراتستن — اعداد اول",
}

YES_WORDS = frozenset({
    "بله", "آره", "اره", "آری", "بلی", "yes", "y", "ok", "okay", "اوکی",
    "بساز", "بکش", "بکشش", "حتما", "حتماً", "باشه", "باش",
})

# Image "nouns" (a picture/figure/diagram) and image "actions" (draw/make/show).
_IMG_NOUN = (
    r"(?:عکس|تصویر|شکل|نمودار|گراف|دیاگرام|طرح|رسم|"
    r"picture|image|diagram|graph|plot|figure|sketch)"
)
_IMG_ACTION = (
    r"(?:بکش|بکشش|بکشید|بساز|بسازش|بسازید|درست\s*کن|درستش\s*کن|"
    r"رسم\s*کن|کشیدن|نشون\s*بده|نشان\s*بده|"
    r"draw|make|create|generate|sketch)"
)

IMAGE_REQUEST_RE = re.compile(
    # image noun near an action (either order), or explicit strong phrases.
    rf"{_IMG_NOUN}[\s\S]{{0,20}}{_IMG_ACTION}"
    rf"|{_IMG_ACTION}[\s\S]{{0,20}}{_IMG_NOUN}"
    # strong drawing verbs that on their own almost always mean "draw it".
    r"|بکش|بکشش|بکشید|رسم\s*کن|نقاشی\s*کن"
    r"|برام\s*بکش|برات\s*بساز"
    r"|میخوام\s*عکس|می‌خوام\s*عکس|draw\b|sketch\b",
    re.IGNORECASE,
)

VISUAL_TOPIC_RE = re.compile(
    r"(مثلث|مربع|دایره|متوازی|لوزی|هندس|نمودار|محور|مختصات|"
    r"گراف|شکل|زاوی|خط|مساحت|محیط|حجم|مکعب|استوان|مثلث|"
    r"geometry|graph|triangle|circle|coordinate|axis|plot)",
    re.IGNORECASE,
)

# Keyword → proof module. Used to auto-attach the "view animated proof" button
# even when the AI text model forgets to emit the [[PROOF:...]] marker.
_PROOF_KEYWORD_RES: list[tuple[str, re.Pattern]] = [
    ("pythagorean", re.compile(r"فیثاغورس|فیثاغورث|وتر|مثلث\s*قائم|pythagor", re.I)),
    ("algebra", re.compile(r"اتحاد|معادل|چندجمله|تجزیه|جبری|جبر|identity|equation", re.I)),
    ("vectors", re.compile(r"بردار|مختصات|vector|coordinate", re.I)),
    ("circle", re.compile(r"دایره|زاویه\s*مرکزی|زاویه\s*محاطی|کمان|شعاع|circle|arc", re.I)),
    ("geometry", re.compile(r"هم[\s‌]?نهشت|تشابه|هم[\s‌]?نهشتی|قضیه\s*هندس|congru|similar", re.I)),
    ("parallel", re.compile(r"موازی|قاطع|متبادل|متناظر|تعامد|عمود|parallel|perpendicular", re.I)),
    ("polygonAngles", re.compile(r"چندضلعی|چند\s*ضلعی|زاویه\s*داخلی|زاویه\s*خارجی|polygon", re.I)),
    ("sieve", re.compile(r"عدد\s*اول|اعداد\s*اول|غربال|اراتستن|prime|sieve", re.I)),
]


def detect_proof_topics(*texts: str, limit: int = 2) -> list[str]:
    """Detect which animated-proof modules relate to the given text(s)."""
    joined = " ".join(t for t in texts if t)
    if not joined.strip():
        return []
    found: list[str] = []
    for pid, pat in _PROOF_KEYWORD_RES:
        if pat.search(joined) and pid not in found:
            found.append(pid)
        if len(found) >= limit:
            break
    return found


def normalize_reply(text: str) -> str:
    cleaned, _ = strip_proof_markers(text or "")
    return cleaned.replace(IMAGE_OFFER_MARKER, "").strip()


def strip_proof_markers(text: str) -> tuple[str, list[str]]:
    proof_ids: list[str] = []

    def _repl(match: re.Match) -> str:
        pid = (match.group(1) or "").strip()
        key = pid[0].lower() + pid[1:] if pid else ""
        if pid in VALID_PROOF_IDS:
            proof_ids.append(pid)
        elif key in VALID_PROOF_IDS:
            proof_ids.append(key)
        return ""

    cleaned = PROOF_MARKER_RE.sub(_repl, text or "")
    return cleaned.strip(), proof_ids


def strip_image_marker(text: str) -> tuple[str, bool]:
    raw = text or ""
    offered = IMAGE_OFFER_MARKER in raw
    cleaned = normalize_reply(raw)
    return cleaned, offered


def is_affirmative(text: str) -> bool:
    norm = (text or "").strip().lower()
    norm = norm.replace("؟", "").replace("?", "").strip()
    if norm in YES_WORDS:
        return True
    for w in YES_WORDS:
        if norm.startswith(w + " ") or norm == w:
            return True
    return False


def is_confusion_message(text: str) -> bool:
    """Student is confused — should get re-explanation, not image generation."""
    return bool(re.search(
        r"نفهمیدم|متوجه\s*نشدم|گیجم|سردرگم|واضح\s*تر|دوباره\s*بگو|"
        r"نمیفهمم|نمی‌فهمم|قاطی\s*شدم|سخت\s*بود|پیچیده\s*بود",
        text or "",
        re.IGNORECASE,
    ))


def wants_image_generation(text: str) -> bool:
    if is_confusion_message(text):
        return False
    return bool(IMAGE_REQUEST_RE.search(text or ""))


def is_visual_topic(text: str) -> bool:
    return bool(VISUAL_TOPIC_RE.search(text or ""))
