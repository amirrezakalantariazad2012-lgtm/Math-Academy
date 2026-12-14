# -*- coding: utf-8 -*-
"""Context Retrieval برای AI Tutor — راند ۳۰.

به‌جای ارسال کل PDF به AI، این ماژول فقط دانش مرتبط با
(grade, kind, chapter_num, topic) را انتخاب می‌کند.

خروجی برای آشنایی با AI: dict با:
- chapter: {num, title, pages}
- concepts: list[str] از manifest
- prereq_chain: list[int] (شماره‌ی فصل‌های پیش‌نیاز)
- raw_text: str (متن مرتبط با فصل/موضوع)
- keywords: list[str] (واژگان کلیدی استخراج‌شده از متن)

اگر topic یا query داده شود، sub-paragraph‌های حاوی واژه را اولویت می‌دهد.
"""
from __future__ import annotations

import logging
import re
from collections import Counter

from backend.knowledge_base.chapter_manifest import all_chapters_iter

logger = logging.getLogger("knowledge_base.retriever")

# کلمات توقف فارسی برای keyword extraction
_STOP_WORDS = {
    "است", "و", "در", "به", "از", "که", "را", "این", "با", "برای", "های",
    "یا", "هم", "می", "ت", "ها", "هر", "آن", "بود", "شد", "بر", "تا", "اگر",
    "ولی", "اما", "کنند", "کنید", "کنیم", "شده", "شوند", "باشند", "باشد", "ما",
    "شما", "او", "آنها", "خود", "همه", "هیچ", "بعضی", "چند", "چون", "پس",
    "بنابراین", "یعنی", "مثل", "مانند", "قرار", "طبق", "باید", "توان", "زیرا",
    "می‌باشد", "گردید", "می‌شود", "کرده", "خواهد", "شده‌است", "گردیده",
    "اولاً", "ثانیاً", "سوماً", "همچنین", "بعلاوه", "علاوه",
}


def _extract_keywords(text: str, top_n: int = 10) -> list[str]:
    """استخراج ساده‌ی واژگان کلیدی با شمارش فراوانی (بدون AI)."""
    if not text:
        return []
    # حذف کاراکترهای غیرفارسی/اعداد و تقسیم
    cleaned = re.sub(r"[^\u0600-\u06FF\s]", " ", text)
    cleaned = re.sub(r"\s+", " ", cleaned)
    words = [w.strip() for w in cleaned.split() if 3 < len(w.strip()) < 25]
    if not words:
        return []
    counter = Counter(words)
    keywords = [w for w, _ in counter.most_common(40) if w not in _STOP_WORDS]
    return keywords[:top_n]


def _filter_paragraphs_by_topic(paragraphs: list[str], topic: str) -> list[str]:
    """پاراگراف‌های حاوی topic (یا نزدیک‌به-آن) را برگردان."""
    if not topic:
        return paragraphs
    matches = [p for p in paragraphs if topic in p]
    if matches:
        return matches
    # fallback: فوری‌ترین واژه‌ی topic را بشکاف و هر جزء را جست‌وجو کن
    parts = [t.strip() for t in re.split(r"[\s,،]+", topic) if 3 < len(t.strip()) < 20]
    for part in parts:
        matches = [p for p in paragraphs if part in p]
        if matches:
            return matches
    return []


def _trim_to_max(paragraphs: list[str], max_chars: int) -> str:
    """به‌هم پیوستن پاراگراف‌ها تا حداکثر max_chars."""
    out: list[str] = []
    total = 0
    for p in paragraphs:
        if not p.strip():
            continue
        if total + len(p) > max_chars:
            # بریدن در انتهای پاراگراف
            remaining = max_chars - total
            if remaining > 50:
                out.append(p[:remaining] + "…")
            break
        out.append(p)
        total += len(p) + 2  # +2 برای \n\n
    return "\n\n".join(out)


def retrieve_context(kb, *, grade: str, kind: str = "official",
                     chapter_num: int | None = None,
                     topic: str | None = None,
                     query: str | None = None,
                     max_chars: int = 2000) -> dict:
    """Context Retrieval اصلی.

    kb: KnowledgeBase instance
    grade: "7" | "8" | "9"
    kind: "official" | "sampad"
    chapter_num: شماره‌ی فصل (اگر None، جست‌وجو می‌کند)
    topic: نام موضوع (مثل «تجزیه عبارت‌های جبری») — اختیاری
    query: عبارت جست‌وجوی آزاد — اختیاری
    max_chars: حداکثر متن برمی‌گردد

    خروجی: dict با chapter/concepts/prereq_chain/raw_text/keywords
    """
    if chapter_num is None:
        # تلاش برای پیدا کردن فصل بر اساس topic/query
        if topic:
            for ch in kb.chapters(grade, kind):
                if topic in ch.get("title", "") or \
                   topic in "، ".join(ch.get("concepts", [])):
                    chapter_num = ch.get("num")
                    break
        if chapter_num is None:
            # اولین فصل به‌عنوان fallback
            chapters = kb.chapters(grade, kind)
            if chapters:
                chapter_num = chapters[0].get("num")
            else:
                return {
                    "chapter": None,
                    "concepts": [],
                    "prereq_chain": [],
                    "raw_text": "",
                    "keywords": [],
                    "error": "no_chapters_for_grade_kind",
                }

    ch_meta = kb.chapter(grade, kind, chapter_num)
    if not ch_meta:
        return {
            "chapter": None,
            "concepts": [],
            "prereq_chain": [],
            "raw_text": "",
            "keywords": [],
            "error": "chapter_not_in_manifest",
        }

    # متن کامل فصل
    full_text = kb.raw_text(grade, kind, chapter_num)
    paragraphs = [p.strip() for p in full_text.split("\n\n") if p.strip()]
    # فیلتر بر اساس topic یا query
    if topic:
        paragraphs = _filter_paragraphs_by_topic(paragraphs, topic)
    if query and not topic:
        paragraphs = _filter_paragraphs_by_topic(paragraphs, query)
    # اگر فیلتر خالی شد، چند پاراگراف اول را بگیر
    if not paragraphs:
        paragraphs = [p.strip() for p in full_text.split("\n\n") if p.strip()][:8]
    raw_text = _trim_to_max(paragraphs, max_chars)

    # واژگان کلیدی
    keywords = _extract_keywords(full_text, top_n=10)

    # prereq chain
    prereq_chain = kb.prereq_chain(grade, kind, chapter_num)

    return {
        "chapter": {
            "num": ch_meta["num"],
            "title": ch_meta["title"],
            "pages": ch_meta.get("pages"),
        },
        "concepts": ch_meta.get("concepts") or [],
        "prereq_chain": prereq_chain,
        "raw_text": raw_text,
        "keywords": keywords,
        "topic_filter": topic,
        "query_filter": query,
    }


def search_concept(kb, query: str, grade: str | None = None,
                   kind: str | None = None, max_results: int = 10) -> list[dict]:
    """جست‌وجوی آزاد در Knowledge Base — برمی‌گرداند list of hits.

    هر hit: {grade, kind, chapter_num, chapter_title, score, snippet}
    """
    if not query or len(query) < 2:
        return []
    # token ساده: تقسیم با فاصله + حذف stop words
    query_terms = [t.strip() for t in re.split(r"[\s،,]+", query)
                   if 3 < len(t.strip()) < 25 and t.strip() not in _STOP_WORDS]
    if not query_terms:
        return []

    # scan همه‌ی فصل‌ها (از manifest)
    hits: list[dict] = []
    for g, k, ch in all_chapters_iter():
        if grade and g != grade:
            continue
        if kind and k != kind:
            continue
        # امتیاز بر اساس تطابق در title + concepts
        score = 0
        for term in query_terms:
            if term in ch.get("title", ""):
                score += 5
            for concept in ch.get("concepts") or []:
                if term in concept or concept in term:
                    score += 3
            if score == 0:
                # جست‌وجو در raw_text اگر شد
                raw = kb.raw_text(g, k, ch["num"])
                if raw and term in raw:
                    score += 1
        if score > 0:
            # snippet: یک پاراگراف حاوی یکی از termها
            raw = kb.raw_text(g, k, ch["num"])
            snippet = ""
            if raw:
                for term in query_terms:
                    idx = raw.find(term)
                    if idx >= 0:
                        start = max(0, idx - 100)
                        end = min(len(raw), idx + 200)
                        snippet = raw[start:end]
                        break
            hits.append({
                "grade": g,
                "kind": k,
                "chapter_num": ch["num"],
                "chapter_title": ch["title"],
                "score": score,
                "snippet": snippet[:400],
            })
    # sort by score
    hits.sort(key=lambda d: -d["score"])
    return hits[:max_results]


def get_relevant_snippets(kb, grade: str, kind: str,
                          chapter_nums: list[int],
                          max_chars: int = 1500) -> list[dict]:
    """برای چند فصل، snippet‌های کوتاه برمی‌گرداند — برای بنر «دانش مرتبط» در AI."""
    out = []
    for num in chapter_nums:
        ch = kb.chapter(grade, kind, num)
        if not ch:
            continue
        raw = kb.raw_text(grade, kind, num)
        if not raw:
            continue
        # ۲ پاراگراف اول
        paragraphs = [p.strip() for p in raw.split("\n\n") if p.strip()]
        snippet = "\n\n".join(paragraphs[:3])[:max_chars]
        out.append({
            "chapter_num": num,
            "chapter_title": ch["title"],
            "snippet": snippet,
            "concepts": ch.get("concepts") or [],
        })
    return out
