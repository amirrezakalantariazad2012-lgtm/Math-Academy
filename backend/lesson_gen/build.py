"""
Builder قطعی درسنامه — نسخه ۱.۰
================================
Turns skill packs (skills_g7/8/9.py) into adventure units with EXACTLY
(500 - handwritten) lessons per grade. Deterministic: same inputs → same JSON.

Output unit schema matches backend/learning_content hand-written units:
    {id, title, subtitle, icon, color, topicIds, lessons:[...], test:{xpReward, questions:[{ref:[lessonId, idx]}]}}
"""
from __future__ import annotations

import random

from backend.lesson_gen import kit
from backend.lesson_gen.kit import (
    diff_of, kind_of, title_of, theory_window, validate_exercise, xp_of,
)

BANK_VERSION = "g1.0"
TARGET_PER_GRADE = 500

# per-lesson exercise count (index range used by unit tests: 0..5)
N_EX = 6


def _levels_per_skill(n_skills: int, target_lessons: int) -> list[int]:
    """>=6 levels each; extra distributed round-robin so each skill gets 8-9ish."""
    base = 6
    levels = [base] * n_skills
    extra = max(0, target_lessons - base * n_skills)
    i = 0
    while extra > 0:
        levels[i % n_skills] += 1
        extra -= 1
        i += 1
    return levels


def build_lessons_for_skill(skill: dict, lv: int, lvmax: int, seed: str) -> dict:
    """One lesson dict from a skill pack at level lv."""
    rng = kit.rnd(seed, skill["key"], lv)
    title, subtitle = title_of(skill["titles"], lv)
    exs = skill["exercises"](lv, rng)
    if len(exs) > N_EX:
        exs = rng.sample(list(exs), N_EX)   # variety across levels, still deterministic
    lesson = {
        "id": f"{seed}-l{lv}" if False else None,  # id set by caller (unit key)
        "title": title,
        "subtitle": subtitle,
        "icon": "🏆" if lv == lvmax else skill["icon"],
        "xp": xp_of(lv, lvmax),
        "kind": kind_of(lv, lvmax),
        "theory": theory_window(skill["theory"], lv),
        "examples": [skill["example"](lv, rng)],
        "exercises": exs[:N_EX],
        # راند ۵۳: مبحث و کلید مهارتِ خودِ این درس — تا مبحث درس نه «اولین مبحث فصل»
        # باشد (قبلاً مثلاً درس تناسب، درسِ «عدد اول یا مرکب» را جبران پیشنهاد می‌کرد).
        "skillKey": skill["key"],
        "topicId": skill.get("topic"),
    }
    while len(lesson["exercises"]) < N_EX:
        raise ValueError(
            f"skill {skill['key']} lv{lv}: needs >= {N_EX} exercises, "
            f"got {len(lesson['exercises'])}")
    for ex in lesson["exercises"]:
        validate_exercise(ex)
    return lesson


def build_grade(grade: str, skills: list[dict], unit_plan: list[dict],
                existing_count: int) -> list[dict]:
    """unit_plan: [{key,title,subtitle,icon,color,topics:[ids],skills:[skill keys]}]"""
    keys = [s["key"] for s in skills]
    if len(set(keys)) != len(keys):
        raise ValueError("duplicate skill keys")
    by_key = {s["key"]: s for s in skills}
    planned = [k for u in unit_plan for k in u["skills"]]
    if set(planned) != set(keys):
        missing = set(keys) - set(planned)
        unknown = set(planned) - set(keys)
        raise ValueError(f"unit_plan mismatch; missing={missing} unknown={unknown}")

    target = TARGET_PER_GRADE - existing_count
    levels = _levels_per_skill(len(skills), target)
    if sum(levels) != target:
        raise AssertionError("level distribution bug")
    lvmap = dict(zip(keys, levels))

    units = []
    for plan in unit_plan:
        unit_id = plan["key"]
        lessons: list[dict] = []
        for sk in plan["skills"]:
            skill = by_key[sk]
            lvmax = lvmap[sk]
            for lv in range(1, lvmax + 1):
                lesson = build_lessons_for_skill(skill, lv, lvmax, seed=unit_id)
                lesson["id"] = f"{unit_id}-l{len(lessons) + 1}"
                lessons.append(lesson)
        # unit test: 10 refs spread across lessons (2 per lesson, idx 0..5)
        rng = kit.rnd("test", unit_id)
        questions = []
        pickable = [l for l in lessons if len(l["exercises"]) >= 6]
        step = max(1, len(pickable) // 6)
        chosen = pickable[::step][:6]
        li = 0
        while len(questions) < 10 and chosen:
            l = chosen[li % len(chosen)]
            idx = rng.randint(0, 5)
            questions.append({"ref": [l["id"], idx]})
            li += 1
        units.append({
            "id": unit_id,
            "title": plan["title"],
            "subtitle": plan["subtitle"],
            "icon": plan["icon"],
            "color": plan["color"],
            "topicIds": plan["topics"],
            "lessons": lessons,
            "test": {"xpReward": 40, "questions": questions},
        })
    return units


def build_all() -> dict:
    """Returns {"7": units, "8": units, "9": units} for the generated banks."""
    from backend.lesson_gen.skills_g7 import SKILLS as S7, UNIT_PLAN as P7
    from backend.lesson_gen.skills_g8 import SKILLS as S8, UNIT_PLAN as P8
    from backend.lesson_gen.skills_g9 import SKILLS as S9, UNIT_PLAN as P9
    from backend.learning_content import _GRADE_UNITS

    out = {}
    for grade, skills, plan in (("7", S7, P7), ("8", S8, P8), ("9", S9, P9)):
        existing = sum(len(u["lessons"]) for u in _GRADE_UNITS[grade])
        out[grade] = build_grade(grade, skills, plan, existing)
    return out


def emit_json(out_dir: str | None = None) -> dict:
    """Build and persist the generated banks as JSON files (idempotent)."""
    import json
    import os
    banks = build_all()
    base = out_dir or os.path.join(
        os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
        "learning_content", "generated")
    os.makedirs(base, exist_ok=True)
    manifest = {"version": BANK_VERSION, "counts": {}}
    for grade, units in banks.items():
        path = os.path.join(base, f"g{grade}.json")
        payload = {"version": BANK_VERSION, "units": units}
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, ensure_ascii=False, separators=(",", ":"))
        n = sum(len(u["lessons"]) for u in units)
        manifest["counts"][grade] = {"units": len(units), "lessons": n}
    with open(os.path.join(base, "manifest.json"), "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=1)
    return manifest


if __name__ == "__main__":
    import sys
    if "--emit" in sys.argv:
        man = emit_json()
        for g, c in man["counts"].items():
            print(f"grade {g}: wrote {c['units']} units, {c['lessons']} generated lessons")
    else:
        banks = build_all()
        for g, units in banks.items():
            n = sum(len(u["lessons"]) for u in units)
            print(f"grade {g}: {len(units)} units, {n} generated lessons")
