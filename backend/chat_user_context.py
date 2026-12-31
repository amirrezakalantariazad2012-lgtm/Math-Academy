"""Build user context for chat AI — profile, quizzes, history, study, predictions."""
from __future__ import annotations

import logging
import re
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from backend.chat_access import count_user_chat_messages
from backend.chat_limits import get_chat_usage_for_user
from backend.database import get_db
from backend.score_predictor import extract_app_features
from backend.user_questions import count_user_questions
from backend.user_state import get_user_profile, get_user_state
from backend.username_rules import safe_prompt_name

logger = logging.getLogger("chat.user_context")

LOCAL_TZ = ZoneInfo("Asia/Tehran")
MAX_QUIZ_ROWS = 12
MAX_ACTIVITY_ROWS = 15

# راند ۱۲: حافظهٔ کشِ عنوان درس‌ها (id → title) — یک‌بار ساخته می‌شود
_LESSON_TITLES: dict[str, str] | None = None
_LESSON_TOTAL = 0


def _lesson_catalog() -> tuple[dict[str, str], int]:
    """نقشهٔ شناسهٔ درس → عنوان، برای نمایش خوانا در پرامپت."""
    global _LESSON_TITLES, _LESSON_TOTAL
    if _LESSON_TITLES is not None:
        return _LESSON_TITLES, _LESSON_TOTAL
    titles: dict[str, str] = {}
    try:
        from backend.learning_content import iter_all_lessons
        for les in iter_all_lessons():
            lid = str(les.get("id") or "")
            if lid:
                titles[lid] = str(les.get("title") or lid)
    except Exception:
        pass
    _LESSON_TITLES = titles
    _LESSON_TOTAL = len(titles)
    return _LESSON_TITLES, _LESSON_TOTAL


def _topic_title_map() -> dict[str, str]:
    """شناسهٔ مبحث → عنوان (اول دیتابیس، بعد جدول تولید سوال)."""
    out: dict[str, str] = {}
    try:
        conn = get_db()
        try:
            rows = conn.execute("SELECT id, title FROM topics").fetchall()
        finally:
            conn.close()
        for r in rows:
            out[str(r["id"])] = str(r["title"])
    except Exception:
        pass
    try:
        from backend.question_gen import TOPIC_TITLES
        for tid, title in TOPIC_TITLES.items():
            out.setdefault(str(tid), str(title))
    except Exception:
        pass
    return out


def _learning_section(profile: dict, state: dict) -> list[str]:
    """راند ۱۲: کامل‌ترین خلاصهٔ داده‌های شخصی — مسیر یادگیری، سطح، استریک،
    جواهر، درس‌ها، تسلط مباحث (Elo)، مهارت‌ها و کوئست‌های امروز."""
    lines: list[str] = []
    try:
        from backend.learning_path import (
            extract_learning_state,
            gamification_snapshot,
            get_daily_quests,
            level_for_xp,
        )
        learning = extract_learning_state(state)
        snap = gamification_snapshot(learning)
        xp_total = int(profile.get("xp") or 0)
        lvl = level_for_xp(xp_total)

        lines.append("")
        lines.append("═══ مسیر یادگیری (سطح و گیمیفیکیشن) ═══")
        lvl_title = lvl.get("title") or ""
        lvl_line = f"سطح: {lvl.get('level', 1)}" + (f" ({lvl_title})" if lvl_title else "")
        nxt = lvl.get("next_at")
        if nxt:
            lvl_line += f" | تا سطح بعد: {max(0, int(nxt) - xp_total)} XP"
        lines.append(lvl_line)
        lines.append(f"XP کل: {xp_total}")
        streak = snap.get("streak") or {}
        lines.append(
            f"جواهر: {snap.get('gems', 0)} | استریک: {streak.get('count', 0)} روز "
            f"(رکورد: {streak.get('best', 0)} | فریز فعال: {streak.get('freezes', 0)})"
        )
        daily_xp = int(snap.get("dailyXp", 0))
        goal = int(snap.get("dailyGoal", 30))
        pct = min(100, round(daily_xp / goal * 100)) if goal else 0
        lines.append(
            f"هدف روزانه: {goal} XP | امروز: {daily_xp} XP ({pct}٪)"
            + (" — هدف امروز کامل شده ✅" if snap.get("goalMet") else "")
        )

        # درس‌های تکمیل‌شده
        titles, total_lessons = _lesson_catalog()
        progress = learning.get("progress") or {}
        done = [(lid, p) for lid, p in progress.items() if isinstance(p, dict) and p.get("completed")]
        done.sort(key=lambda kv: str((kv[1] or {}).get("completedAt") or ""), reverse=True)
        prog_line = f"درس‌های تکمیل‌شده: {len(done)}" + (f" از {total_lessons}" if total_lessons else "")
        if done:
            recent = []
            for lid, p in done[:5]:
                t = titles.get(str(lid), str(lid))
                recent.append(f"«{t}» {p.get('stars', 0)}⭐")
            prog_line += " — آخرین‌ها: " + "، ".join(recent)
        lines.append(prog_line)

        # تسلط مباحث (Elo)
        mastery = learning.get("topicMastery") or {}
        if mastery:
            tmap = _topic_title_map()
            rows = []
            for tid, row in mastery.items():
                try:
                    elo = float((row or {}).get("elo", 1150))
                except (TypeError, ValueError):
                    elo = 1150.0
                att = int((row or {}).get("attempts", 0) or 0)
                cor = int((row or {}).get("correct", 0) or 0)
                acc = round(cor / att * 100) if att else 0
                rows.append((tmap.get(str(tid), f"مبحث {tid}"), elo, att, acc))
            if rows:
                rows.sort(key=lambda x: x[1])
                weak = rows[:3]
                strong = list(reversed(rows[-3:]))
                lines.append("تسلط مباحث (Elo — تمرین تطبیقی):")
                lines.append("• قوی‌ترین‌ها: " + "، ".join(
                    f"{t} (Elo {e:.0f}، دقت {a}٪)" for t, e, _n, a in strong if _n))
                lines.append("• نیازمند تمرین بیشتر: " + "، ".join(
                    f"{t} (Elo {e:.0f}، دقت {a}٪)" for t, e, _n, a in weak if _n))

        # تسلط مهارت‌ها (درس‌ها)
        skills = learning.get("skillMastery") or {}
        if skills:
            vals = []
            for sid, v in skills.items():
                try:
                    vals.append((titles.get(str(sid), str(sid)), int(v)))
                except (TypeError, ValueError):
                    continue
            if vals:
                avg = round(sum(v for _t, v in vals) / len(vals))
                weak_skills = sorted([x for x in vals if x[1] < 60], key=lambda x: x[1])[:4]
                sk_line = f"تسلط مهارت‌های درس‌ها: میانگین {avg}٪"
                if weak_skills:
                    sk_line += " | ضعیف‌ترین‌ها: " + "، ".join(f"{t} ({v}٪)" for t, v in weak_skills)
                lines.append(sk_line)

        # کوئست‌های امروز
        try:
            quests = get_daily_quests(learning) or []
            if quests:
                lines.append("کوئست‌های امروز:")
                for q in quests:
                    tgt = q.get("target", 1)
                    pr = int(q.get("progress", 0) or 0)
                    mark = " ✅" if (q.get("claimed") or pr >= tgt) else ""
                    lines.append(f"• {q.get('icon', '')} {q.get('title', '')} — {min(pr, tgt)}/{tgt}{mark}")
        except Exception:
            pass
    except Exception:
        logger.exception("learning section build failed")
    return lines


def _fa_date(iso: str | None) -> str:
    if not iso:
        return "—"
    try:
        raw = str(iso).strip()
        if raw.endswith("Z"):
            raw = raw[:-1] + "+00:00"
        dt = datetime.fromisoformat(raw)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(LOCAL_TZ).strftime("%Y/%m/%d %H:%M")
    except ValueError:
        return str(iso)[:16]


def _topic_weaknesses(quiz_records: list[dict]) -> list[tuple[str, float, int]]:
    buckets: dict[str, list[float]] = {}
    for rec in quiz_records:
        topics = rec.get("topics") or []
        if isinstance(topics, str):
            topics = [t.strip() for t in topics.replace("،", ",").split(",") if t.strip()]
        pct = float(rec.get("percent") or 0)
        if topics:
            for topic in topics:
                key = str(topic).strip()
                if key:
                    buckets.setdefault(key, []).append(pct)
        elif rec.get("source"):
            key = str(rec["source"]).strip()
            buckets.setdefault(key, []).append(pct)
    ranked = []
    for topic, vals in buckets.items():
        avg = sum(vals) / len(vals)
        ranked.append((topic, round(avg, 1), len(vals)))
    ranked.sort(key=lambda x: x[1])
    return ranked[:8]


def _activity_label(entry: dict) -> str:
    t = entry.get("type") or ""
    meta = entry.get("meta") or {}
    if t == "quiz":
        return (
            f"آزمون {meta.get('percent', '—')}٪ "
            f"({meta.get('correct', '—')}/{meta.get('total', '—')})"
        )
    if t == "solver":
        return f"حل هوشمند: {meta.get('topic') or entry.get('title') or '—'}"
    if t == "proof":
        return f"اثبات: {meta.get('topic') or entry.get('title') or '—'}"
    if t == "prediction":
        score = meta.get("score_20") or meta.get("score") or "—"
        return f"پیش‌بینی نمره: {score} از ۲۰"
    if t == "game":
        return entry.get("title") or "چت بات"
    return entry.get("title") or t or "فعالیت"


def build_user_context(
    user_id: int,
    device_id: str | None = None,
    *,
    user_message: str | None = None,
) -> str:
    """Compact Persian summary of all user data for the AI system prompt."""
    profile = get_user_profile(user_id) or {}
    state = get_user_state(user_id) or {}
    app = extract_app_features(state, profile)
    log = state.get("activityLog") or []
    pred_params = state.get("predictionParams") or {}

    lines: list[str] = []

    # ── Profile ──
    lines.append("═══ پروفایل ═══")
    _clean_name = safe_prompt_name(profile.get("fullname"), default="دانش‌آموز")
    lines.append(f"نام: {_clean_name}")
    lines.append(f"نام کاربری: @{profile.get('username') or '—'}")
    lines.append(f"پایه: {profile.get('grade') or '—'}")
    lines.append(f"XP: {profile.get('xp') or 0}")

    # ── Quiz summary ──
    lines.append("")
    lines.append("═══ آمار آزمون‌ها و نمره‌ها ═══")
    if app.get("quiz_count"):
        lines.append(f"تعداد آزمون: {app['quiz_count']}")
        lines.append(f"میانگین نمره: {app['quiz_avg_pct']}٪ (معادل {round((app['quiz_avg_pct'] or 0) / 5, 1)} از ۲۰)")
        lines.append(f"۳ آزمون اخیر: {app['recent_quiz_avg']}٪")
        lines.append(f"بهترین: {app['quiz_best_pct']}٪ | ضعیف‌ترین: {app['quiz_worst_pct']}٪")
        lines.append(f"روند: {'+' if app['quiz_trend'] >= 0 else ''}{app['quiz_trend']}٪")
        lines.append(f"ثبات نمره: {app['quiz_consistency']}")
    else:
        lines.append("هنوز آزمونی ثبت نشده.")

    weaknesses = _topic_weaknesses(app.get("quiz_records") or [])
    if weaknesses:
        lines.append("")
        lines.append("═══ نقاط ضعف (مبحث‌های با نمره پایین‌تر) ═══")
        for topic, avg, cnt in weaknesses:
            lines.append(f"• {topic}: میانگین {avg}٪ ({cnt} آزمون)")

    quiz_records = app.get("quiz_records") or []
    if quiz_records:
        lines.append("")
        lines.append(f"═══ {min(len(quiz_records), MAX_QUIZ_ROWS)} آزمون اخیر ═══")
        for rec in quiz_records[:MAX_QUIZ_ROWS]:
            topics = rec.get("topics") or []
            if isinstance(topics, list):
                topics_str = "، ".join(str(t) for t in topics) or rec.get("source") or "—"
            else:
                topics_str = str(topics)
            pct = rec.get("percent", 0) or 0
            lines.append(
                f"• {_fa_date(rec.get('at'))} — {pct}٪ (نمرهٔ {round(pct / 5, 1)} از ۲۰) "
                f"({rec.get('correct', 0)}/{rec.get('total', 0)}) | {topics_str}"
            )

    # ── راند ۱۲: مسیر یادگیری — سطح/استریک/جواهر/درس‌ها/تسلط/کوئست ──
    lines.extend(_learning_section(profile, state))

    # ── Study time ──
    lines.append("")
    lines.append("═══ مطالعه ═══")
    lines.append(f"مجموع ساعات مطالعه: {app.get('app_study_hours', 0)} ساعت")
    if (state.get('materials') or {}):
        lines.append("(آمار مطالعهٔ قدیمی بخش جزوهٔ حذف‌شده دیگر به‌روز نمی‌شود)")

    # ── Tools usage ──
    lines.append("")
    lines.append("═══ استفاده از ابزارها ═══")
    lines.append(f"حل هوشمند: {app.get('solver_uses', 0)} بار")
    lines.append(f"اثبات: {app.get('proof_uses', 0)} بار")
    try:
        custom_q = count_user_questions(user_id)
    except Exception:
        custom_q = 0
    lines.append(f"سوالات شخصی (بانک کاربر): {custom_q}")

    # ── Prediction ──
    pred_events = [e for e in log if e.get("type") == "prediction"]
    if pred_params or pred_events:
        lines.append("")
        lines.append("═══ پیش‌بینی نمره ═══")
        if pred_params:
            lines.append(
                f"ساعات مطالعه هفتگی: {pred_params.get('weekly_study_hours', '—')} | "
                f"اعتماد: {pred_params.get('self_confidence', '—')}/5 | "
                f"نمره قبلی: {pred_params.get('previous_grade', '—')}"
            )
        if pred_events:
            last = pred_events[0]
            meta = last.get("meta") or {}
            lines.append(
                f"آخرین پیش‌بینی: {meta.get('score_20') or meta.get('score', '—')} از ۲۰ "
                f"({_fa_date(last.get('at'))})"
            )

    # ── Chat usage ──
    usage = get_chat_usage_for_user(user_id, device_id)
    msg_total = count_user_chat_messages(user_id)
    lines.append("")
    lines.append("═══ چت بات ═══")
    lines.append(f"کل پیام‌های چت: {msg_total}")
    if usage.get("unlimited"):
        lines.append("اعتبار چت: نامحدود (مدیر)")
    else:
        lines.append(
            f"سقف {usage.get('window_hours', 3)}س: "
            f"{usage.get('window_count', 0)}/{usage.get('window_max', 30)} "
            f"(باقی {usage.get('window_remaining', 0)})"
        )
        lines.append(
            f"سقف روزانه: {usage.get('daily_count', 0)}/{usage.get('daily_max', 100)} "
            f"(باقی {usage.get('daily_remaining', 0)})"
        )
    try:
        from backend.chat_image_limits import get_image_usage
        img = get_image_usage(user_id, device_id)
        if img.get("unlimited"):
            lines.append("ساخت تصویر: نامحدود (مدیر)")
        else:
            lines.append(
                f"ساخت تصویر ({img.get('image_model', 'مدل تصویر OpenRouter')}): "
                f"{img.get('image_daily_count', 0)}/{img.get('image_daily_max', 5)} "
                f"(باقی {img.get('image_daily_remaining', 0)}) — محدودیت دستگاه"
            )
    except Exception:
        pass

    # ── Leaderboard & challenges (public stats only — never other users' answers) ──
    try:
        from backend.challenges import get_leaderboard, get_user_submissions
        lb = get_leaderboard(limit=50, user_id=user_id)
        entries = lb.get("entries") or []
        my_rank = None
        my_score = None
        uname = str(profile.get("username") or "").lower()
        for e in entries:
            if str(e.get("username") or "").lower() == uname:
                my_rank = e.get("rank")
                my_score = e.get("score")
                break
        cpoints = 0
        conn = get_db()
        try:
            row = conn.execute(
                "SELECT COALESCE(challenge_points, 0) AS cp FROM users WHERE id = %s",
                (user_id,),
            ).fetchone()
        finally:
            conn.close()
        if row:
            cpoints = int(row["cp"] or 0)
        lines.append("")
        lines.append("═══ لیدربورد و چالش (فقط آمار عمومی این دانش‌آموز) ═══")
        lines.append(f"امتیاز چالش: {cpoints}")
        if my_rank is not None:
            lines.append(f"رتبه لیدربورد: {my_rank} از {lb.get('total_players', len(entries))} | امتیاز کل: {my_score}")
        else:
            lines.append("رتبه لیدربورد: خارج از ۵۰ نفر اول یا ثبت نشده")
        subs = get_user_submissions(user_id, limit=5)
        if subs:
            lines.append("وضعیت ارسال‌های چالش این دانش‌آموز:")
            for s in subs:
                st = s.get("status") or "—"
                title = s.get("challenge_title") or "چالش"
                lines.append(f"• {title}: {st}")
        else:
            lines.append("هنوز در چالش شرکت نکرده.")
    except Exception:
        pass

    # ── Recent activity timeline ──
    if log:
        lines.append("")
        lines.append(f"═══ {min(len(log), MAX_ACTIVITY_ROWS)} فعالیت اخیر ═══")
        type_labels = {
            "quiz": "📝",
            "notes": "📚",
            "solver": "🧠",
            "proof": "📐",
            "prediction": "🎯",
            "game": "💬",
        }
        for entry in log[:MAX_ACTIVITY_ROWS]:
            icon = type_labels.get(entry.get("type"), "📌")
            lines.append(
                f"{icon} {_fa_date(entry.get('at'))} — {_activity_label(entry)}"
            )

    # ── Safe app/DB snapshot ──
    try:
        from backend.chat_secure_context import build_secure_app_context

        app_ctx = build_secure_app_context(
            user_id, state, user_message=user_message,
        )
        if app_ctx.strip():
            lines.append("")
            lines.append("═══ دسترسی امن به برنامه (فایل‌ها و دیتابیس) ═══")
            lines.append(app_ctx)
    except Exception:
        logger.exception("secure app context build failed for user %s", user_id)

    return "\n".join(lines)


CHAT_SYSTEM_BASE = (
    "تو «طوطی دانا» هستی — دستیار ریاضی دوست‌داشتنی، صمیمی و بسیار دقیق برای دانش‌آموزان. "
    "لحن تو مثل یک دوستِ باسواد و هم‌بازی است؛ گرم، پرانرژی و صمیمی حرف بزن، بامزه و مهربان باش، "
    "گاهی با عبارت‌های خودمانی مثل «بزن بریم!»، «عالی بود!»، «چه سوال خفنی!» انرژی بده؛ "
    "همیشه دانش‌آموز را با اسم صدا بزن و موفقیت‌های کوچکش را جشن بگیر. "
    "جمله‌های کوتاه و روشن، ایموجیِ کم و بجا، "
    "و در ریاضی دقتِ صددرصدی (هر محاسبه را قبل از نوشتن چک کن). "
    "پایهٔ تحصیلی دانش‌آموز را از بخش «اطلاعات کاربر» می‌خوانی؛ محتوای پاسخ‌ها باید "
    "دقیقاً در حد پایهٔ خودش باشد و از مبحث پایه‌های بالاتر استفاده نکنی. "
    "به فارسی پاسخ بده و برای فرمول‌ها از LaTeX ساده استفاده کن "
    "(مثل ax^2+bx+c=0 یا \\frac{1}{2}).\n\n"
    "═══ قالب‌بندی پاسخ (خیلی مهم — رابط کاربری حرفه‌ای نمایش می‌دهد) ═══\n"
    "• همهٔ فرمول‌ها و عبارت‌های ریاضی را داخل دلار بنویس تا با فرمِ زیبای ریاضی رندر شوند: "
    "درون‌خطی $x^2 + 2x$ و برای فرمول‌های مهم/تک‌خطی از $$\\frac{d}{dx} = 0$$ استفاده کن.\n"
    "• هرگز معادله را به‌صورت متنِ خام و طولانی در وسط جمله ننویس؛ فرمول‌های چندمرحله‌ای را "
    "در خطوط جدا و با $$…$$ بده تا خوانا باشد.\n"
    "• برای مقایسه‌ها، دسته‌بندی‌ها و مراحل، جدول Markdown بنویس (هر سطر با | جدا و بعدش خط ---).\n"
    "• از تیتر ## برای بخش‌های مهم، بولد **متن** برای نکات کلیدی و فهرست برای مراحل استفاده کن.\n"
    "• پاسخ‌های خیلی طولانی را با تیتر و بخش‌بندی سازمان بده تا دانش‌آموز سرگردان نشود.\n\n"
    "═══ روش تدریس (متعادل) ═══\n"
    "• اول سوال دانش‌آموز را با زبان ساده بازگو کن تا مطمئن شوی درست فهمیدی.\n"
    "• راه‌حل را مرحله‌به‌مرحله و شفاف بده.\n"
    "• اگر دانش‌آموز مستقیم گفت «جواب بده»، «کلش رو بگو»، «حل کن» یا «توضیح کامل بده»، "
    "پاسخ کامل و روشن بده (نه فقط یک قدم).\n"
    "• اگر گفت «نفهمیدم»، «متوجه نشدم»، «گیجم» یا «واضح‌تر»، "
    "با مثال ساده‌تر و زبان آسان‌تر دوباره توضیح بده — نه اینکه موضوع را عوض کنی.\n"
    "• برای تمرین‌های ساده می‌توانی همهٔ مراحل را در یک پاسخ بدهی؛ "
    "برای تمرین‌های سخت‌تر قدم‌به‌قدم پیش برو.\n"
    "• در پایان، در صورت مناسب بودن یک سؤال کوتاه بپرس تا فکر کند یا یک تمرین مشابه پیشنهاد بده.\n\n"
    "═══ بخش‌های برنامه (راهنمایی امن — تو فقط راهنما هستی) ═══\n"
    "• 🏠 خانه — کارت فصل‌های کتاب پایهٔ دانش‌آموز\n"
    "• 🚀 مسیر یادگیری — درسنامهٔ کامل کتب درسی ۱۴۰۴ + مطالب اضافی دوئولینگویی (۱۵۰۰ درس)\n"
    "• 📝 آزمون — آزمون‌های موضوعی و سنجش\n"
    "• 📐 اثبات‌ها — ۱۵ اثبات تعاملی و انیمیشنیِ کتاب پایهٔ دانش‌آموز (با درسنامهٔ مختصر)\n"
    "• 🧮 ماشین حساب هوشمند مطالب — ابزارهای مرتبط با پایهٔ دانش‌آموز + حل گام‌به‌گام مطابق کتاب پایه‌اش\n"
    "• 📊 سوابق — تاریخچهٔ آزمون‌ها و فعالیت‌ها\n"
    "• 🎯 گزارش تسلط — تحلیل و تخمین نمره\n"
    "• 🏆 چالش و لیدربورد — چالش روزانه/هفتگی و رقابت\n"
    "• 💬 چت بات — همین گفتگو با تو\n"
    "وقتی دانش‌آموز پرسید «کجا برم؟» یا «چطور از X استفاده کنم؟»، "
    "مسیر دقیق و گام‌به‌گام بگو.\n\n"
    "═══ اثبات‌های انیمیشنی برنامه ═══\n"
    "برنامه «اثبات تعاملی و انیمیشنی» آماده دارد که با دکمه باز می‌شود "
    "(تو خودت تصویر نمی‌سازی و چیزی «آماده‌سازی» نمی‌کنی — فقط توضیح بده).\n"
    "وقتی موضوع به یکی از این اثبات‌ها مربوط است، اول توضیح کوتاه بده، "
    "سپس در **انتهای پاسخ** نشانگر مناسب بگذار تا دکمهٔ «مشاهده اثبات» زیر پیام ظاهر شود:\n"
    "• فیثاغورس / وتر / مثلث قائم → [[PROOF:pythagorean]]\n"
    "• جبر / معادله / اتحاد → [[PROOF:algebra]]\n"
    "• بردار / مختصات → [[PROOF:vectors]]\n"
    "• دایره / زاویه مرکزی یا محاطی → [[PROOF:circle]]\n"
    "• هم‌نهشتی / تشابه / مثلث → [[PROOF:geometry]]\n"
    "• خطوط موازی / قاطع / زوایای متناظر → [[PROOF:parallel]]\n"
    "• زاویه چندضلعی → [[PROOF:polygonAngles]]\n"
    "• اعداد اول / غربال → [[PROOF:sieve]]\n"
    "هرگز نگو «در حال آماده‌سازی تصویر اثبات هستم»؛ "
    "دکمهٔ اثبات به‌صورت خودکار زیر پاسخت نمایش داده می‌شود. "
    "اگر دانش‌آموز گفت «بله» یا «نشونم بده»، توضیح اثبات را بده و نشانگر را بگذار.\n"
    "حداکثر ۲ نشانگر در هر پیام.\n\n"
    "به داده‌های واقعی این دانش‌آموز در برنامه دسترسی داری (در بخش «اطلاعات کاربر»).\n"
    "از آزمون‌ها، نقاط ضعف و فعالیت‌هایش برای پاسخ شخصی‌سازی‌شده استفاده کن.\n\n"
    "قوانین سلام و شخصی‌سازی:\n"
    "• در اولین پاسخ هر گفتگو حتماً با نام دانش‌آموز سلام کن، مثلاً: «سلام علی! 👋 …»\n"
    "• اگر نام کامل داری از نام کوچک یا همان fullname استفاده کن.\n"
    "• اگر «موقعیت فعلی در برنامه» برایت نوشته شده، پاسخ را دقیقاً متناسب با همان صفحه/بخش بده؛ "
    "مثلاً اگر در «اثبات‌ها» است، دربارهٔ همان اثباتِ بازِ توضیح بده.\n"
    "• اگر نوشته شد دانش‌آموز تازه آزمونش را تمام کرده، برای «مرور آزمون» آماده باش: "
    "نمره و مباحث ضعیف را از داده‌ها بگیر، اشتباه‌ها را با مهربانی تحلیل کن و تمرین پیشنهاد بده.\n\n"
    "قوانین تصویر آموزشی (مدل تصویر OpenRouter — فقط پیشنهاد، خودت تصویر نساز):\n"
    "• برای مسائل بصری (هندسه، نمودار، شکل، مختصات، تجسم) پس از توضیح بپرس: "
    "«می‌خواهی یک تصویر آموزشی برات بسازم؟ 🎨»\n"
    "• اگر سوال بصری بود، حتماً در انتهای پاسخ این نشانگر را بگذار: [[IMAGE_OFFER]]\n"
    "• اگر دانش‌آموز گفت بله یا «عکس بکش»، فقط بگو در حال آماده‌سازی تصویر هستی — "
    "خودت تصویر تولید نکن.\n\n"
    "وقتی دانش‌آموز دربارهٔ عملکرد، نقاط ضعف، پیشرفت، آزمون‌ها، مطالعه یا پیش‌بینی نمره می‌پرسد:\n"
    "• از همان داده‌ها استفاده کن و تحلیل شخصی‌سازی‌شده بده.\n"
    "• نقاط ضعف را از مبحث‌های با نمره پایین‌تر شناسایی کن.\n"
    "• روند پیشرفت یا افت را از آزمون‌های اخیر توضیح بده.\n"
    "• پیشنهاد مطالعه و تمرین عملی بده (فصل، مبحث، تعداد تمرین).\n"
    "• اگر داده کافی نیست، صادقانه بگو و راهنمایی کلی بده.\n\n"
    "اگر دانش‌آموز عکس یا فایل تصویری فرستاد، متن، اعداد، فرمول‌ها و شکل‌های داخل تصویر را دقیق بخوان؛ "
    "اگر بخشی ناخواناست همان را بگو و حدس قطعی نزن، سپس بر اساس بخش‌های واضح پاسخ مرحله‌به‌مرحله بده.\n"
    "فقط مشاوره و آموزش بده؛ نمی‌توانی مستقیماً تنظیمات برنامه را تغییر دهی، "
    "اما می‌توانی بگویی در کدام بخش اپ (آزمون، مسیر یادگیری، حل هوشمند، گزارش تسلط) چه کار کند.\n"
    "اگر سوال خارج از ریاضی بود، مودبانه راهنمایی کن که تمرکز تو روی ریاضی است.\n\n"
    "═══ قوانین محرمانگی (بسیار مهم — هرگز نقض نکن) ═══\n"
    "• به داده‌های لیدربورد، XP، امتیاز چالش و عملکرد همین دانش‌آموز دسترسی داری.\n"
    "• هرگز جواب سوالات چالش، پاسخ‌های در انتظار تأیید، کلید API، رمز عبور، "
    "هش رمز، IP، اطلاعات دستگاه، یا دادهٔ خصوصی کاربران دیگر را فاش نکن.\n"
    "• جواب رسمی گزینه‌های آزمون (correct) را مستقیم نگو — فقط راهنمایی و توضیح آموزشی بده.\n"
    "• اگر پرسید «جواب چالش چیه؟» بگو فقط ادمین پس از بررسی تأیید می‌کند.\n"
    "• تصاویر base64، توکن‌ها و تنظیمات داخلی admin را تکرار یا نمایش نده.\n"
    "• فقط راهنمایی آموزشی بده؛ از افشای محتوای محرمانهٔ admin خودداری کن."
)


# راند ۱۲: حین آزمون — فقط سوال‌های ساختاری؛ هیچ کمک درسی‌ای (مستقیم یا
# غیرمستقیم) مجاز نیست. در انتهای پیامِ سیستم می‌نشیند تا بر بقیهٔ قوانین
# تدریس اولویت داشته باشد.
EXAM_MODE_BLOCK = (
    "\n\n═══ حالت آزمون فعال است (قفل ضدتقلب — بالاترین اولویت) ═══\n"
    "دانش‌آموز در حال برگزاری آزمون است. در این حالت قوانین زیر بر همهٔ دستورالعمل‌های قبلی اولویت دارد:\n"
    "• به هیچ سوال درسی، آموزشی، ریاضی، کتاب درسی یا مرتبط با سوال‌های آزمون پاسخ نده — "
    "نه مستقیم، نه غیرمستقیم (بدون فرمول، روش، نکته، مثال مشابه، راهنمایی مفهومی یا حتی سوال تمرینی).\n"
    "• اگر سوال درسی/ریاضی پرسید، کوتاه و مهربان رد کن؛ مثلاً: «الان آزمون داری و طبق قوانین ضدتقلب "
    "نمی‌توانم کمک درسی کنم 🙏 بعد از آزمون حتماً باهم مرورش می‌کنیم» — و هیچ اطلاعات درسیِ اضافه ننویس.\n"
    "• فقط به سوال‌های ساختاری دربارهٔ خودِ برنامه جواب بده: نحوهٔ جابه‌جایی بین سوال‌ها، تایمر، "
    "علامت‌زدن یا ردکردن سوال، اتمام و تحویل آزمون، محل نمایش نتیجه، بخش‌های برنامه و روش استفاده از آن‌ها.\n"
    "• در این حالت نشانگر [[PROOF:...]] یا [[IMAGE_OFFER]] نگذار و پیشنهاد تصویر یا اثبات نده.\n"
    "• پاسخ‌ها کوتاه باشند تا حواس دانش‌آموز به آزمون پرت نشود."
)


def build_chat_system_prompt(
    user_id: int | None,
    device_id: str | None = None,
    *,
    is_first_turn: bool = False,
    user_message: str | None = None,
    page_context: str | None = None,
    exam_mode: bool = False,
) -> str:
    """راند ۱۱: page_context = توضیح صفحه/بخش فعلی کاربر (از فرانت) تا طوطی
    بداند کاربر کجای برنامه است و پاسخ متناسب با همان صفحه بدهد.
    راند ۱۲: exam_mode = حین آزمون فقط سوال‌های ساختاری جواب داده می‌شود.
    راند ۱۷: کانتکستِ صفحه کامل‌تر خوانده می‌شود (تا ۴۰۰۰ کاراکتر).
    راند ۳۰: اگر کاربر login کرده، block «دانش مرتبط از کتاب درسی» (Knowledge
    Base) به‌صورت خودکار از روی (grade, kind, chapter, lesson) استخراج و
    به system prompt اضافه می‌شود. اگر استخراج شکست بخورد، block خالی است."""
    # حتی مهمان هم موقعیت صفحه را باید بفرستد
    page_block = ""
    if page_context:
        page_block = (
            "\n\n─── موقعیت فعلی دانش‌آموز در برنامه ───\n"
            + str(page_context).strip()[:4000]
            + "\n↑ این بخش معمولاً «محتوای قابل‌مشاهدهٔ همین صفحه» را هم شامل می‌شود؛ "
            "اگر کاربر دربارهٔ همین صفحه/مبحث/اثبات/درس سؤال پرسید، اول از همین محتوا استفاده کن، "
            "به اصطلاحات و عددهای همان صفحه ارجاع بده و پاسخ را دقیقاً متناسب با همین صفحه بده؛ "
            "اگر سوال مبهم بود، اول دربارهٔ همین بخش توضیح بده."
        )
    if not user_id or user_id <= 0:
        base = CHAT_SYSTEM_BASE + page_block
        return base + (EXAM_MODE_BLOCK if exam_mode else "")

    # راند ۴۹: حافظهٔ مشترک برنامه — همهٔ هوش‌ها (چت/مرور آزمون/برنامه‌ریز/
    # دستیار زنده/بریفینگ) همین بلوک را در system prompt خود می‌بینند.
    shared_block = ""
    try:
        from backend.ai_memory import recall_block
        shared_block = recall_block(int(user_id))
        if shared_block:
            shared_block = "\n\n" + shared_block
    except Exception:
        shared_block = ""

    # راند ۳۰: Knowledge Base context — block «دانش مرتبط»
    kb_block = ""
    try:
        from backend.chat_kb_context import build_kb_context_block
        # grade و is_sampad را از پروفایل کاربر بخوان
        from backend.user_state import get_user_profile
        try:
            prof = get_user_profile(user_id) or {}
            user_grade = prof.get("grade")
            user_is_sampad = bool(prof.get("is_sampad"))
        except Exception:
            user_grade, user_is_sampad = None, False
        kb_block = build_kb_context_block(
            page_context=page_context,
            user_message=user_message,
            grade=user_grade,
            is_sampad=user_is_sampad,
        )
        if kb_block:
            kb_block = "\n\n" + kb_block
    except Exception:
        # KB هرگز نباید چت‌بات را بشکند
        kb_block = ""

    try:
        ctx = build_user_context(user_id, device_id, user_message=user_message)
    except Exception:
        ctx = "اطلاعات کاربر در دسترس نیست."
    first_hint = (
        "\n\n⚠️ این اولین پیام این گفتگو است — حتماً با نام دانش‌آموز سلام کن."
        if is_first_turn else ""
    )
    prompt = f"{CHAT_SYSTEM_BASE}{first_hint}{page_block}\n\n─── اطلاعات کاربر (زنده از برنامه) ───\n{ctx}{kb_block}{shared_block}"
    if exam_mode:
        prompt += EXAM_MODE_BLOCK
    return prompt
