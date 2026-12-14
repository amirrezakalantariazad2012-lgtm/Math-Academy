"""راند ۳۸ — بانک دانش محلی (Database Fallback)
=================================================
پاسخ‌های آموزشی ساخت‌یافته با metadata کامل — فالبک دوم بعد از موتور الگوریتمی.

ساختار داده: data/solver_knowledge/g7.json | g8.json | g9.json
هر مدخل (Solution Entry):
  id, grade, topic, subtopic, difficulty, questionType, curriculum, tags[],
  patterns[] (کلیدواژه‌های تشخیص), matchRegex? , answer, explanation,
  steps[], hints[], commonMistakes[], source, version

قانون ضد نشت: loader فقط فایل پایهٔ درخواستی را باز می‌کند — هیچ مسیری برای
خواندن فایل پایهٔ دیگر وجود ندارد و هر درخواستِ پایهٔ نامعتبر رد می‌شود.
"""
from __future__ import annotations

import json
import os
import re
from functools import lru_cache

from backend.grade_policy import CURRICULUM, VALID_GRADES, normalize_grade

_BASE_DIR = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "solver_knowledge"
)

_VERSION = "r38-v1"


def _grade_file(grade: str) -> str:
    g = normalize_grade(grade)
    if g is None:
        # هیچ فالبکی وجود ندارد — پایهٔ نامعتبر یعنی هیچ بانکی وجود ندارد
        raise ValueError("پایهٔ نامعتبر برای بانک دانش")
    return os.path.join(_BASE_DIR, f"g{g}.json")


@lru_cache(maxsize=8)
def _load_grade(grade: str) -> tuple:
    """لود بانک یک پایه — فقط همان پایه. خروجی tuple (immutable) برای lru_cache."""
    g = normalize_grade(grade)
    if g is None:
        return ()
    path = _grade_file(g)
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        entries = data.get("entries") if isinstance(data, dict) else data
        return tuple(entries or [])
    except (OSError, json.JSONDecodeError):
        return ()


def _score_entry(entry: dict, norm_text: str) -> int:
    score = 0
    for pat in entry.get("patterns") or []:
        if pat in norm_text:
            score += 3 + min(len(pat), 12) // 4
    rx = entry.get("matchRegex")
    if rx:
        try:
            if re.search(rx, norm_text):
                score += 6
        except re.error:
            pass
    for tag in entry.get("tags") or []:
        if tag and tag in norm_text:
            score += 1
    return score


def search(grade, norm_text: str, topic: str | None = None,
           question_type: str | None = None) -> dict | None:
    """بهترین مدخل بانک دانش این پایه — هرگز از پایهٔ دیگر استفاده نمی‌کند."""
    g = normalize_grade(grade)
    if g is None or not (norm_text or "").strip():
        return None
    best, best_score = None, 0
    for entry in _load_grade(g):
        # گیت سخت: مدخل با پایهٔ دیگر حتی اگر به هر دلیل در فایل باشد، رد می‌شود
        if normalize_grade(entry.get("grade")) != g:
            continue
        score = _score_entry(entry, norm_text)
        if topic and entry.get("topic") == topic:
            score += 4
        if question_type and entry.get("questionType") == question_type:
            score += 2
        if score > best_score:
            best, best_score = entry, score
    if best is None or best_score < 5:
        return None
    out = dict(best)
    out["curriculum"] = out.get("curriculum") or CURRICULUM.get(g, "")
    out["version"] = out.get("version") or _VERSION
    out["matchScore"] = best_score
    return out


def list_entries(grade) -> list[dict]:
    g = normalize_grade(grade)
    if g is None:
        return []
    return [dict(e) for e in _load_grade(g)]


def stats() -> dict:
    out = {}
    for g in VALID_GRADES:
        out[g] = len(_load_grade(g))
    return out
