"""
Honest, mastery-based grade estimation (replaces the old synthetic-data ML model).

Key design principles (addresses the reviewer feedback):
1. NO synthetic training data — the estimate is computed deterministically from
   the student's OWN real performance records (quiz results, adaptive Elo,
   lesson mastery from the learning path).
2. NO non-conceptual variables — file-open time, highlight counts, note counts
   are NOT score inputs. Lifestyle survey answers are shown as context only.
3. NO single fake number — the report gives an honest INTERVAL with explicit
   confidence, or refuses to estimate when there is not enough evidence.
4. Fully explainable — every factor and its contribution is listed.
"""
from __future__ import annotations

import re

from backend.learning_path import extract_learning_state

MIN_EVIDENCE_FOR_ESTIMATE = 5  # answered questions needed before any estimate


def _clip(v, lo, hi):
    return max(lo, min(hi, v))


def _band(score_20: float) -> tuple[str, str]:
    if score_20 >= 17:
        return "excellent", "عالی"
    if score_20 >= 14:
        return "good", "خوب"
    if score_20 >= 10:
        return "average", "متوسط"
    return "needs_work", "نیاز به تلاش بیشتر"


def _fa_num(n) -> str:
    return str(n).translate(str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹"))


# ---------------------------------------------------------------------------
# Evidence extraction from the user's real records
# ---------------------------------------------------------------------------

def extract_performance_evidence(state: dict, profile: dict | None = None) -> dict:
    """Collect only REAL performance signals (never engagement proxies)."""
    state = state or {}
    learning = extract_learning_state(state)
    log = state.get("activityLog") or []

    quiz_records = []
    for e in log:
        if e.get("type") != "quiz":
            continue
        meta = e.get("meta") or {}
        total = int(meta.get("total") or 0)
        if total <= 0:
            continue
        quiz_records.append(
            {
                "at": e.get("at"),
                "percent": float(meta.get("percent") or 0),
                "correct": int(meta.get("correct") or 0),
                "total": total,
                "topics": meta.get("topics") or [],
            }
        )
    quiz_records.reverse()  # oldest first

    answered = sum(r["total"] for r in quiz_records)
    correct = sum(r["correct"] for r in quiz_records)

    # adaptive engine records (server-graded, Elo-based)
    topic_mastery = learning.get("topicMastery") or {}
    adaptive_attempts = sum(int(r.get("attempts", 0)) for r in topic_mastery.values())
    adaptive_correct = sum(int(r.get("correct", 0)) for r in topic_mastery.values())

    # learning-path lesson mastery (teaching + exercises, real answers)
    skill_mastery = learning.get("skillMastery") or {}
    completed_lessons = sum(
        1 for p in (learning.get("progress") or {}).values()
        if isinstance(p, dict) and p.get("completed")
    )

    # per-topic accuracy from quiz records that carry topic names
    per_topic_pct: dict[str, list[float]] = {}
    for r in quiz_records:
        for t in r.get("topics") or []:
            per_topic_pct.setdefault(t, []).append(r["percent"])

    evidence = {
        "quizCount": len(quiz_records),
        "answeredQuestions": answered,
        "overallAccuracy": round(correct / answered * 100, 1) if answered else None,
        "recentAccuracy": None,
        "trend": None,
        "adaptiveAttempts": adaptive_attempts,
        "adaptiveAccuracy": round(adaptive_correct / adaptive_attempts * 100, 1)
        if adaptive_attempts
        else None,
        "topicElo": {k: v.get("elo") for k, v in topic_mastery.items()},
        "skillMastery": skill_mastery,
        "completedLessons": completed_lessons,
        "perTopicAccuracy": {
            t: round(sum(v) / len(v), 1) for t, v in per_topic_pct.items() if v
        },
        "hasEnoughEvidence": answered + adaptive_attempts >= MIN_EVIDENCE_FOR_ESTIMATE,
    }

    pcts = [r["percent"] for r in quiz_records]
    if pcts:
        recent = pcts[-3:]
        evidence["recentAccuracy"] = round(sum(recent) / len(recent), 1)
        evidence["trend"] = round(evidence["recentAccuracy"] - (sum(pcts) / len(pcts)), 1)
    return evidence


def extract_app_features(state: dict, profile: dict | None = None) -> dict:
    """خلاصهٔ ویژگی‌های اپ برای زمینهٔ چت AI — راند ۱۱.

    این تابع از ابتدا در ریپو غایب بود و ایمپورت آن در chat_user_context
    می‌شکست (خطای ImportError هنگام پاسخ AI). اکنون دقیقاً همان کلیدهایی
    را برمی‌گرداند که build_user_context مصرف می‌کند.
    """
    state = state or {}
    log = state.get("activityLog") or []

    quiz_records = []
    for e in log:
        if e.get("type") != "quiz":
            continue
        meta = e.get("meta") or {}
        total = int(meta.get("total") or 0)
        if total <= 0:
            continue
        quiz_records.append(
            {
                "at": e.get("at"),
                "percent": float(meta.get("percent") or 0),
                "correct": int(meta.get("correct") or 0),
                "total": total,
                "topics": meta.get("topics") or [],
            }
        )
    quiz_records.reverse()  # oldest first

    pcts = [r["percent"] for r in quiz_records]
    n = len(pcts)
    avg = round(sum(pcts) / n, 1) if n else 0
    recent_avg = round(sum(pcts[-3:]) / min(n, 3), 1) if n else 0
    best = round(max(pcts), 1) if n else 0
    worst = round(min(pcts), 1) if n else 0
    trend = round(recent_avg - avg, 1) if n else 0

    if n >= 5:
        variance = sum((p - avg) ** 2 for p in pcts) / n
        std = variance ** 0.5
        consistency = "بالا" if std <= 7 else ("متوسط" if std <= 15 else "پایین")
    elif n:
        consistency = "متوسط"
    else:
        consistency = "—"

    solver_uses = sum(1 for e in log if e.get("type") == "solver")
    proof_uses = sum(1 for e in log if e.get("type") == "proof")

    # ساعت مطالعهٔ ثبت‌شده — فقط از رویدادهایی که ثانیهٔ مطالعه دارند
    study_seconds = 0
    for e in log:
        meta = e.get("meta") or {}
        for k in ("studySeconds", "seconds", "durationSec"):
            if meta.get(k):
                try:
                    study_seconds += int(meta[k])
                except (TypeError, ValueError):
                    pass
                break

    return {
        "quiz_count": n,
        "quiz_avg_pct": avg,
        "recent_quiz_avg": recent_avg,
        "quiz_best_pct": best,
        "quiz_worst_pct": worst,
        "quiz_trend": trend,
        "quiz_consistency": consistency,
        "quiz_records": quiz_records,
        "app_study_hours": round(study_seconds / 3600, 1),
        "solver_uses": solver_uses,
        "proof_uses": proof_uses,
    }


# ---------------------------------------------------------------------------
# Mastery → score mapping (transparent, deterministic)
# ---------------------------------------------------------------------------

def _mastery_to_score(mastery_pct: float) -> float:
    """
    Map mastery 0-100 to a 0-20 scale with a conservative, explainable curve:
    100% mastery maps to ~19, 60% maps to ~13, 0% maps to ~3 (never zero —
    presence at the exam still earns partial credit).
    """
    return 3.0 + (mastery_pct / 100.0) * 16.0


def estimate_score(state: dict, profile: dict | None = None) -> dict:
    evidence = extract_performance_evidence(state, profile)
    learning = extract_learning_state(state)

    if not evidence["hasEnoughEvidence"]:
        return {
            "success": True,
            "insufficient_data": True,
            "evidence": evidence,
            "message": (
                "هنوز شواهد کافی برای تخمین وجود ندارد. حداقل "
                f"{_fa_num(MIN_EVIDENCE_FOR_ESTIMATE)} سوال پاسخ‌داده‌شده (آزمون یا تمرین درس‌ها) لازم است. "
                "از مسیر یادگیری یا آزمون هوشمند شروع کن تا گزارش واقعی و قابل‌اتکا ساخته شود."
            ),
        }

    # ---- component 1: quiz accuracy (weighted toward recent attempts) ----
    quiz_weight = 0.55
    quiz_accuracy = evidence["recentAccuracy"] or evidence["overallAccuracy"] or 0.0

    # ---- component 2: adaptive Elo accuracy (server-graded, harder to game) ----
    adaptive_weight = 0.25
    adaptive_accuracy = evidence["adaptiveAccuracy"]

    # ---- component 3: learning-path mastery average ----
    skill_values = list(evidence["skillMastery"].values())
    lessons_weight = 0.20
    lessons_mastery = sum(skill_values) / len(skill_values) if skill_values else None

    # weighted mastery percentage
    parts = []
    parts.append(("عملکرد آزمون‌ها (تمرکز روی آزمون‌های اخیر)", quiz_accuracy, quiz_weight))
    if adaptive_accuracy is not None:
        parts.append(("دقت در تمرین تطبیقی تصحیح‌شده توسط سرور", adaptive_accuracy, adaptive_weight))
    else:
        # redistribute
        quiz_weight += adaptive_weight * 0.6
        lessons_weight += adaptive_weight * 0.4
        parts[0] = ("عملکرد آزمون‌ها (تمرکز روی آزمون‌های اخیر)", quiz_accuracy, quiz_weight)
        adaptive_weight = 0.0
    if lessons_mastery is not None:
        parts.append(("تسلط در درس‌های مسیر یادگیری", lessons_mastery, lessons_weight))
    else:
        if adaptive_weight:
            quiz_weight += lessons_weight
            lessons_weight = 0.0
            parts[0] = ("عملکرد آزمون‌ها (تمرکز روی آزمون‌های اخیر)", quiz_accuracy, quiz_weight)

    total_w = sum(w for _, _, w in parts) or 1.0
    mastery_pct = sum(p * w for _, p, w in parts) / total_w

    point = _mastery_to_score(mastery_pct)

    # ---- honest confidence interval ----
    data_volume = evidence["answeredQuestions"] + evidence["adaptiveAttempts"]
    volume_margin = 3.0 if data_volume < 10 else (2.0 if data_volume < 25 else (1.2 if data_volume < 60 else 0.8))
    spread = 0.0
    if evidence["overallAccuracy"] is not None:
        spread = max(0.0, (100 - evidence["overallAccuracy"]) * 0.02)
    # unreliable trend widens the interval
    if evidence["trend"] is not None and abs(evidence["trend"]) > 10:
        spread += 0.4
    margin = round(min(4.0, volume_margin + spread), 1)

    low = _clip(point - margin, 0, 20)
    high = _clip(point + margin, 0, 20)
    confidence = "پایین" if margin >= 2.5 else ("متوسط" if margin >= 1.5 else "نسبتاً بالا")

    band, band_fa = _band(point)

    # ---- per-topic breakdown ----
    topic_rows = []
    for topic_title, pct in evidence["perTopicAccuracy"].items():
        topic_rows.append(
            {
                "topic": topic_title,
                "accuracy": pct,
                "estimatedRange": [
                    round(_clip(_mastery_to_score(pct) - margin, 0, 20), 1),
                    round(_clip(_mastery_to_score(pct) + margin, 0, 20), 1),
                ],
            }
        )
    topic_rows.sort(key=lambda r: r["accuracy"])

    # ---- explainable factors ----
    factors = [
        {
            "label": label,
            "value": round(value, 1) if value is not None else None,
            "weight": round(weight / total_w * 100, 0),
            "note": None if value is not None else "داده‌ای موجود نیست — با تمرین فعال می‌شود",
        }
        for label, value, weight in parts
    ]

    # ---- improvement plan ----
    tips = []
    if evidence["quizCount"] < 3:
        tips.append("آزمون‌های بیشتری بده تا بازه‌ی تخمین تنگ‌تر و دقیق‌تر شود.")
    if adaptive_accuracy is None:
        tips.append("آزمون هوشمند (تطبیقی) را امتحان کن؛ تصحیح آن در سرور انجام می‌شود و شواهد قوی‌تری می‌سازد.")
    if lessons_mastery is None or evidence["completedLessons"] < 5:
        tips.append("چند درس از مسیر یادگیری را کامل کن تا تسلط مفهومی‌ات در تخمین لحاظ شود.")
    weakest = topic_rows[0] if topic_rows else None
    if weakest and weakest["accuracy"] < 60:
        tips.append(f"ضعیف‌ترین مبحث تو «{weakest['topic']}» است — از تحلیل خطا، درس جبرانی‌اش را ببین.")
    if evidence["trend"] is not None and evidence["trend"] < -5:
        tips.append("روند اخیر نزولی است؛ برنامه‌ی روزانه‌ی کوتاه و منظم، مؤثرتر از مطالعه‌ی پراکنده است.")
    if not tips:
        tips.append("روند یادگیری‌ات سالم است؛ برای حفظ زنجیره‌ی روزانه ادامه بده.")

    return {
        "success": True,
        "insufficient_data": False,
        "evidence": evidence,
        "estimate": {
            "point": round(point, 1),
            "low": round(low, 1),
            "high": round(high, 1),
            "margin": margin,
            "confidence": confidence,
            "band": band,
            "bandFa": band_fa,
            "masteryPercent": round(mastery_pct, 1),
        },
        "factors": factors,
        "topicBreakdown": topic_rows,
        "tips": tips[:4],
        "disclaimer": (
            "این گزارش یک «تخمین آموزشی» بر پایه‌ی عملکرد واقعی خودت در همین برنامه است؛ "
            "جایگزین کارنامه‌ی رسمی یا نظر معلم نیست و با تکمیل شدن داده‌ها به‌روزرسانی می‌شود."
        ),
    }


# ---------------------------------------------------------------------------
# Backward-compatible API (old routes keep working with the new honest model)
# ---------------------------------------------------------------------------

def get_model_accuracy_info(app: dict | None = None) -> dict:
    return {
        "model_mode": "mastery_deterministic",
        "note_fa": (
            "تخمین مبتنی بر تسلط واقعی شماست (نه داده‌ی شبیه‌سازی‌شده). "
            "گزارش به‌صورت بازه‌ی اطمینان ارائه می‌شود و وقتی شواهد کم باشد، از تخمین خودداری می‌کند."
        ),
    }


def warmup_prediction_models() -> None:
    """No ML warm-up needed anymore — deterministic engine."""
    return None


def predict_score(app: dict, user: dict) -> dict:
    """Legacy entrypoint: now returns the honest mastery report."""
    state = app.get("_raw_state") or {}
    report = estimate_score(state, user)
    # keep the old response envelope keys the frontend knew about
    report["legacy"] = {
        "internal": None,
        "external": None,
        "combined": None,
        "replacedBy": "mastery_estimate",
    }
    report["app_features"] = {
        k: v
        for k, v in (app.items() if isinstance(app, dict) else [])
        if k != "_raw_state"
    }
    return report
