# -*- coding: utf-8 -*-
"""Knowledge Base package — راند ۳۰.

این package یک Knowledge Base ساختاریافته برای آموزش ریاضی پایه‌های ۷/۸/۹
فارسی ارائه می‌دهد که:

1. فصل‌بندی رسمی و سمپاد هر پایه را نگه می‌دارد (chapter_manifest.py)
2. متن استخراج‌شده از PDF‌ها را در data/*.json ذخیره می‌کند (extract.py)
3. گراف پیش‌نیاز مفاهیم را می‌سازد (graph.py)
4. Context Retrieval برای AI Tutor ارائه می‌کند (retriever.py)
   — به‌جای ارسال کل PDF به AI، فقط دانش مرتبط را برمی‌گرداند.

هدف: کاهش token، افزایش دقت AI، جلوگیری از Context Overload.

استفاده:
    from backend.knowledge_base import get_kb
    kb = get_kb()
    ctx = kb.context_for(grade="8", kind="official",
                        chapter_num=4, topic="تجزیه عبارت‌های جبری")
    # ctx = {chapter, subtopic, raw_text_snippet, concepts, prereq}
"""
from __future__ import annotations

import json
import logging
import os
from functools import lru_cache
from pathlib import Path

from backend.knowledge_base.chapter_manifest import (
    OFFICIAL_CHAPTERS,
    SAMPAD_CHAPTERS,
    get_chapters,
    all_chapters_iter,
)
from backend.knowledge_base.graph import build_prereq_graph, prereq_chain
from backend.knowledge_base.retriever import (
    retrieve_context,
    search_concept,
    get_relevant_snippets,
)

logger = logging.getLogger("knowledge_base")

BASE_DIR = Path(__file__).parent
DATA_DIR = BASE_DIR / "data"


class KnowledgeBase:
    """Access layer برای Knowledge Base."""

    def __init__(self):
        self._loaded = False
        self._raw: dict[str, dict] = {}  # key: "g{grade}_{kind}" → KB dict

    def _load(self):
        if self._loaded:
            return
        self._loaded = True
        for path in DATA_DIR.glob("g*.json"):
            # راند ۳۱: نادیده گرفتن فایل‌های خام VLM (g*_vlm.json) — آن‌ها KB نیستند
            if path.stem.endswith("_vlm"):
                continue
            try:
                with open(path, encoding="utf-8") as f:
                    data = json.load(f)
                if isinstance(data, dict) and data.get("grade") and data.get("kind"):
                    key = f"g{data['grade']}_{data['kind']}"
                    self._raw[key] = data
                    logger.debug("KB loaded: %s (%d chapters)",
                                 key, len(data.get("chapters", [])))
            except (OSError, json.JSONDecodeError):
                logger.warning("KB file unreadable: %s", path)
        logger.info("KB loaded %d files", len(self._raw))

    def chapters(self, grade: str, kind: str) -> list[dict]:
        """فصل‌های رسمی یک پایه (از chapter_manifest — authoritative)."""
        return get_chapters(grade, kind)

    def chapter(self, grade: str, kind: str, num: int) -> dict | None:
        for ch in self.chapters(grade, kind):
            if ch["num"] == num:
                return ch
        return None

    def raw_text(self, grade: str, kind: str, chapter_num: int) -> str:
        """متن استخراج‌شده‌ی PDF برای یک فصل — خالی اگر در دسترس نباشد.

        راند ۳۱: برای sampad PDFها (با فونت ناقص)، اگر vlm_text موجود است
        (طول > 100 کاراکتر) و raw_text نویز فونت دارد (مثلاً حاوی کاراکترهای
        نیم‌فاصلهٔ تکراری یا حروف گسسته)، vlm_text ترجیح داده می‌شود.
        """
        self._load()
        key = f"g{grade}_{kind}"
        kb = self._raw.get(key)
        if not kb:
            return ""
        for ch in kb.get("chapters", []):
            if ch.get("num") == chapter_num:
                raw = ch.get("raw_text") or ""
                vlm = ch.get("vlm_text") or ""
                if not raw and vlm:
                    return vlm
                if not vlm:
                    return raw
                # هر دو موجود: تصمیم‌گیری بر اساس کیفیت
                # راند ۴۰: قانون قبلی فقط برای sampad بود؛ متنِ official هم ممکن است
                # گارشده باشد (فونت خراب PDF) — هرجا raw گارشده و VLM موجود است،
                # VLM ترجیح می‌گیرد تا متنِ خراب به Context AI تزریق نشود.
                if len(vlm) > 200 and _has_garbled_font(raw):
                    return vlm
                return raw
        return ""

    def has_vlm(self, grade: str, kind: str) -> bool:
        """آیا برای این پایه/نوع، استخراج VLM انجام شده است؟"""
        self._load()
        key = f"g{grade}_{kind}"
        kb = self._raw.get(key)
        if not kb:
            return False
        return bool(kb.get("vlm_extraction", {}).get("available"))

    def relevant_text(self, grade: str, kind: str, chapter_num: int,
                      topic: str | None = None, max_chars: int = 1500) -> str:
        """متن مرتبط با یک فصل/موضوع — بریده‌ی حداکثر max_chars.

        اگر topic داده شود، snippet‌های حاوی واژه‌ی topic را اولویت می‌دهد.
        """
        raw = self.raw_text(grade, kind, chapter_num)
        if not raw:
            return ""
        if not topic:
            return raw[:max_chars]
        # پیدا کردن پاراگراف‌های حاوی topic
        paragraphs = raw.split("\n\n")
        matches = [p for p in paragraphs if topic in p]
        if not matches:
            # fallback: شامل یکی از واژگان مرتبط است
            return raw[:max_chars]
        out = "\n\n".join(matches[:5])
        return out[:max_chars]

    def prereq_graph(self, grade: str, kind: str) -> dict:
        """گراف پیش‌نیاز فصل‌های یک پایه."""
        return build_prereq_graph(self.chapters(grade, kind))

    def prereq_chain(self, grade: str, kind: str, chapter_num: int) -> list[int]:
        """زنجیره‌ی پیش‌نیاز برای یک فصل (به‌ترتیب از قدیمی‌ترین)."""
        return prereq_chain(self.chapters(grade, kind), chapter_num)

    def context_for(self, *, grade: str, kind: str = "official",
                    chapter_num: int | None = None,
                    topic: str | None = None,
                    query: str | None = None,
                    max_chars: int = 2000) -> dict:
        """Context Retrieval برای AI Tutor — خروجی dict با:
        - chapter: {num, title, pages}
        - concepts: list[str]
        - prereq_chain: list[int] (شماره‌ی فصل‌های پیش‌نیاز)
        - raw_text: str (متن مرتبط با فصل/موضوع، محدود شده)
        - keywords: list[str] (واژگان کلیدی از متن)
        """
        return retrieve_context(
            kb=self, grade=grade, kind=kind,
            chapter_num=chapter_num, topic=topic, query=query,
            max_chars=max_chars,
        )

    def search(self, query: str, grade: str | None = None,
               kind: str | None = None, max_results: int = 10) -> list[dict]:
        """جست‌وجوی مفهومی در Knowledge Base — برمی‌گرداند list of
        {grade, kind, chapter_num, chapter_title, score, snippet}.
        """
        return search_concept(self, query, grade, kind, max_results)

    def stats(self) -> dict:
        """آمار کلی برای نمایش در پنل."""
        self._load()
        total_chapters = 0
        total_text_chars = 0
        per_grade = {}
        for key, kb in self._raw.items():
            chapters = kb.get("chapters") or []
            total_chapters += len(chapters)
            for ch in chapters:
                total_text_chars += len(ch.get("raw_text") or "")
            grade = kb.get("grade")
            kind = kb.get("kind")
            per_grade.setdefault(grade, {})
            per_grade[grade][kind] = {
                "chapters": len(chapters),
                "pages": kb.get("total_pages"),
                "text_chars": sum(len(c.get("raw_text") or "") for c in chapters),
                "has_vlm": bool(kb.get("vlm_extraction", {}).get("available")),
            }
        # افزودن manifest chapters
        manifest_chapters = sum(len(chs) for chs in OFFICIAL_CHAPTERS.values()) + \
                            sum(len(chs) for chs in SAMPAD_CHAPTERS.values())
        return {
            "files_loaded": len(self._raw),
            "chapters_extracted": total_chapters,
            "chapters_in_manifest": manifest_chapters,
            "total_text_chars": total_text_chars,
            "per_grade": per_grade,
        }


@lru_cache(maxsize=1)
def get_kb() -> KnowledgeBase:
    """Singleton — KB یک‌بار در حافظه بارگذاری می‌شود."""
    kb = KnowledgeBase()
    kb._load()
    return kb


def _has_garbled_font(text: str) -> bool:
    """آیا متن نشانه‌های فونت ناقص دارد؟ (تابع ماژول-level — راند ۳۱)

    علائم:
    - کاراکترهای جداشدهٔ فارسی (حروف بدون فاصله که باید به‌هم بچسبند)
    - حاوی کاراکترهای کنترلی عجیب (مثل ﻑ، ﻓ که همان «ف» است ولی isolated)
    """
    if not text:
        return False
    # نشانه ۱: حروف جداشدهٔ فارسی presentation forms که نباید در متن عادی بیایند
    # (محدهٔ U+FB50-U+FDFF و U+FE70-U+FEFF)
    garbled_chars = sum(
        1 for c in text
        if (0xFB50 <= ord(c) <= 0xFDFF) or (0xFE70 <= ord(c) <= 0xFEFF)
    )
    # اگر بیش از ۵٪ متن garbled است، نویز دارد
    return garbled_chars > len(text) * 0.05
