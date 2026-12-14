# -*- coding: utf-8 -*-
"""Prerequisite Graph — راند ۳۰.

گراف پیش‌نیاز فصل‌های یک پایه را می‌سازد و زنجیره‌ی پیش‌نیاز را پیدا می‌کند.

اگر دانش‌آموز در فصل C ضعیف است، سیستم می‌تواند برگردد و فصل‌های B و A
(پیش‌نیازهای C) را بررسی کند — همان منطق remediation مسیر جبرانی.
"""
from __future__ import annotations

import logging
from collections import deque

logger = logging.getLogger("knowledge_base.graph")


def build_prereq_graph(chapters: list[dict]) -> dict:
    """ساخت گراف پیش‌نیاز — dict به‌صورت:
    {chapter_num: [prereq_chapter_num, ...]}
    """
    graph: dict[int, list[int]] = {}
    for ch in chapters:
        num = ch.get("num")
        prereqs = ch.get("prereq") or []
        if num is not None:
            graph[int(num)] = [int(p) for p in prereqs if isinstance(p, (int, float, str))]
    return graph


def prereq_chain(chapters: list[dict], chapter_num: int) -> list[int]:
    """زنجیره‌ی پیش‌نیاز یک فصل — به‌ترتیب از ابتدایی‌ترین.

    با BFS از فصل شروع می‌کنیم و تمام پیش‌نیازهای transitively-مستقیم را
    پیمایش می‌کنیم. سپس با topological sort به‌ترتیب از ابتدایی‌ترین مرتب می‌کنیم.
    """
    graph = build_prereq_graph(chapters)
    if chapter_num not in graph:
        return []
    visited: set[int] = set()
    order: list[int] = []
    queue = deque([chapter_num])
    # جمع‌آوری همه‌ی پیش‌نیازها
    deps: set[int] = set()
    while queue:
        cur = queue.popleft()
        if cur in visited:
            continue
        visited.add(cur)
        for p in graph.get(cur, []):
            if p not in visited:
                queue.append(p)
                deps.add(p)
    # Topological sort روی deps: یک پیش‌نیاز قبل از قرار می‌گیرد
    # اگر هیچ پیش‌نیازی نداشت، اول است.
    sorted_deps: list[int] = []
    remaining = set(deps)
    while remaining:
        # یافتن همه‌ی گره‌هایی که هیچ پیش‌نیازی در remaining ندارند
        ready = [d for d in remaining
                 if not (set(graph.get(d, [])) & remaining)]
        if not ready:
            # چرخه‌ی احتمالی — باید شکستن
            ready = list(remaining)
        for d in sorted(ready):
            sorted_deps.append(d)
            remaining.discard(d)
    return sorted_deps


def find_root_weakness(chapters: list[dict], chapter_num: int,
                      weak_chapters: set[int]) -> list[int]:
    """اگر فصل chapter_num و چند فصل دیگر weak هستند، ریشه‌ی مشکل را پیدا کن.

    خروجی: list of chapter_num که پیش‌نیازهای ضعیف‌اند (و به‌نظر می‌رسد
    ریشه‌ی ضعف فعلی هستند).
    """
    chain = prereq_chain(chapters, chapter_num)
    # فصل‌های پیش‌نیاز که ضعیف‌اند
    return [c for c in chain if c in weak_chapters]


def detect_weak_prereqs(chapters: list[dict], mastery: dict) -> dict:
    """برای همه‌ی فصل‌ها، ضعف پیش‌نیاز را تشخیص بده.

    mastery: dict chapter_num → {elo, accuracy, attempts}
    خروجی: dict chapter_num → {weak_prereqs: [...], suggestion: str}
    """
    out: dict[int, dict] = {}
    weak_threshold = 0.5  # accuracy زیر ۵۰٪ = ضعیف
    for ch in chapters:
        num = ch.get("num")
        prereqs = ch.get("prereq") or []
        weak_prereqs: list[int] = []
        for p in prereqs:
            m = mastery.get(int(p)) or {}
            acc = m.get("accuracy")
            if acc is not None and acc < weak_threshold:
                weak_prereqs.append(int(p))
            elif m.get("attempts", 0) == 0:
                # مبحث بکر — ارزش پروب دارد
                weak_prereqs.append(int(p))
        if weak_prereqs:
            out[num] = {
                "weak_prereqs": weak_prereqs,
                "suggestion": (
                    f"قبل از فصل {num}، ابتدا فصل‌های {weak_prereqs} را مرور کن — "
                    "به‌نظر می‌رسد مشکل از پیش‌نیاز است."
                ),
            }
    return out
