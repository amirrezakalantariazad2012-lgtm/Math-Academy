# -*- coding: utf-8 -*-
"""
backend/ai_brain.py — حافظه و مغز واحد هوش مصنوعی برای کل برنامه
تمام بخش‌ها (چت‌بات، جمنای زندهٔ صفحه، معلم هوشمند حل‌گر، برنامه‌ریز تسک شخصی)
از این ماژول وضعیت واقعی، نقاط ضعف، خطاهای اخیر و پیشرفت کاربر را می‌گیرند.
"""
from __future__ import annotations

import logging
from backend.database import get_db

logger = logging.getLogger("app.ai_brain")


def build_unified_ai_context(user_id: int | None, page_hint: str = "") -> str:
    """ساخت خلاصهٔ دقیق و یکپارچه از پروفایل، نقاط ضعف و پیشرفت دانش‌آموز."""
    if not user_id or int(user_id) <= 0:
        return "کاربر مهمان است (هنوز وارد حساب نشده)."

    uid = int(user_id)
    parts: list[str] = []

    try:
        conn = get_db()
        try:
            u = conn.execute(
                "SELECT username, fullname, grade, role, xp, is_sampad FROM users WHERE id = %s",
                (uid,),
            ).fetchone()
            if u:
                ud = dict(u) if not isinstance(u, dict) else u
                import re as _re
                _raw_name = str(ud.get('fullname') or ud.get('username') or '')
                _clean_name = _re.sub(r'<[^>]*>?|[$\\{}<>`]', '', _raw_name).strip()[:40] or 'دانش‌آموز'
                parts.append(
                    f"دانش‌آموز: {_clean_name} | "
                    f"پایه: {ud.get('grade') or '8'} | "
                    f"سمپاد: {'بله' if ud.get('is_sampad') else 'خیر'} | "
                    f"XP: {ud.get('xp') or 0}"
                )

            # تسک‌های شخصی فعال
            try:
                pt_rows = conn.execute(
                    "SELECT title, status, completed_pomodoros, estimated_pomodoros "
                    "FROM personal_tasks WHERE user_id = %s ORDER BY id DESC LIMIT 5",
                    (uid,),
                ).fetchall()
                if pt_rows:
                    pt_txt = "، ".join(
                        f"{(r['title'] if isinstance(r, dict) else r[0])} ({(r['status'] if isinstance(r, dict) else r[1])})"
                        for r in pt_rows
                    )
                    parts.append(f"تسک‌های شخصی اخیر: {pt_txt}")
            except Exception:
                pass
        finally:
            conn.close()
    except Exception:
        logger.debug("ai_brain db lookup failed", exc_info=True)

    # وضعیت یادگیری، تسلط، Elo و اشتباهات اخیر
    try:
        from backend.user_state import get_user_state
        st = get_user_state(uid) or {}
        learning = st.get("learning") or {}
        streak = (learning.get("streak") or {}).get("count", 0)
        if streak:
            parts.append(f"زنجیرهٔ روزانه (Streak): {streak} روز")

        # مهارت‌های ضعیف بر اساس skillMastery و Elo
        mastery = learning.get("skillMastery") or {}
        weak_skills = sorted(
            ((k, int(v)) for k, v in mastery.items() if isinstance(v, (int, float)) and v < 70),
            key=lambda x: x[1],
        )[:5]
        if weak_skills:
            parts.append(
                "مهارت‌های نیازمند تقویت (تسلط زیر ۷۰٪): "
                + "، ".join(f"{k}: {v}٪" for k, v in weak_skills)
            )

        elo = learning.get("elo") or {}
        weak_elo = sorted(
            ((k, int(v)) for k, v in elo.items() if isinstance(v, (int, float)) and v < 1150),
            key=lambda x: x[1],
        )[:4]
        if weak_elo:
            parts.append(
                "موضوعات با ریتینگ Elo پایین‌تر: "
                + "، ".join(f"مبحث {k} ({v})" for k, v in weak_elo)
            )

        mistakes = learning.get("mistakes") or learning.get("mistakeLog") or []
        if isinstance(mistakes, list) and mistakes:
            recent_m = []
            for m in mistakes[-4:]:
                if isinstance(m, dict):
                    q = str(m.get("question") or m.get("topic") or "").strip()[:80]
                    if q:
                        recent_m.append(q)
            if recent_m:
                parts.append("اشتباهات اخیر برای مرور جبرانی: " + " | ".join(recent_m))

        done_proofs = learning.get("proofsDone") or {}
        if isinstance(done_proofs, dict) and done_proofs:
            parts.append(f"اثبات‌های تکمیل‌شده ({len(done_proofs)}): " + "، ".join(list(done_proofs.keys())[:8]))

        prog = learning.get("progress") or {}
        if isinstance(prog, dict) and prog:
            completed_lessons = [k for k, v in prog.items() if isinstance(v, dict) and v.get("completed")]
            if completed_lessons:
                parts.append(f"درس‌های کامل‌شده در مسیر یادگیری: {len(completed_lessons)} درس")

        daily_xp = learning.get("dailyXp") or {}
        if isinstance(daily_xp, dict) and daily_xp.get("xp"):
            parts.append(f"XP امروز: {daily_xp.get('xp')} از هدف {learning.get('dailyGoal', 30)}")
    except Exception:
        logger.debug("ai_brain state lookup failed", exc_info=True)

    if page_hint:
        parts.append(f"بخش فعلی در برنامه: {page_hint}")

    # راند ۴۹: حافظهٔ مشترک همهٔ هوش‌ها به کانتکست واحد اضافه شود
    try:
        from backend.ai_memory import recall_block
        shared = recall_block(uid)
        if shared:
            parts.append("\n" + shared)
    except Exception:
        logger.debug("ai_memory block failed", exc_info=True)
    return "\n".join(parts) if parts else "اطلاعات یادگیری اولیه ثبت شده است."


APP_SECTIONS_GUIDE = """[نقشهٔ کامل بخش‌های «آموزشگاه ریاضی هوشمند»]
- home (🏠 صفحه اصلی): بریفینگ زندهٔ روزانه مربی هوشمند، آمار فوری و دکمه‌های شروع سریع.
- learn (🚀 مسیر یادگیری): آزمون تعیین سطح، درس‌های تعاملی دوئولینگو-سبک (چهارگزینه‌ای، درست/غلط، جواب کوتاه، کشف سقراطی، جان/قلب)، مأموریت‌های روزانه و مرور اشتباهات.
- tasks (📋 تکالیف معلم): مشاهده و دانلود فایل‌های تکلیف معلم و ارسال پاسخ.
- myplanner (📅 تسک‌های من و AI): مدیریت تسک‌های شخصی، تولید برنامهٔ مطالعاتی هوشمند با AI و اتصال به تایمر پومودورو.
- quiz (📝 آزمون): ساخت آزمون هوشمند متناسب با نقاط ضعف، آزمون موضوعی/کتاب‌محور و تحلیل نتیجه.
- proofs (📐 اثبات‌ها): آزمایشگاه تعاملی کشف اثبات‌ها (مثل فیثاغورس، تالس، اتحادها)، Drag&Drop مراحل و چالش گام‌به‌گام با نشان ✓ و XP.
- solver (🧮 ماشین حساب هوشمند مطالب): حل تشریحی مرحله‌به‌مرحلهٔ مسائل ریاضی.
- prediction (🎓 گزارش تسلط): نمودار تسلط مباحث، نقاط قوت/ضعف و پیش‌بینی آمادگی.
- challenges (🏆 چالش و لیدربورد): جدول رتبه‌بندی XP، لیگ هفتگی و دوئل/چالش.
- games (🎮 بازی کن و سریع شو): بازی‌های فکری و سرعتی ریاضی (مسترمایند ریاضی، معادله‌چین و...).
- game (💬 چت بات): گفت‌وگوی کامل با معلم هوشمند ریاضی.
- others (📦 سایر)، help (❓ راهنما و تور)، about (ℹ️ درباره ما).
- ابزار معلق تایمر پومودورو (open_pomodoro).

[دستورات اجرایی و نمایشی (فقط وقتی کاربر خواست یا نیاز بود در انتهای پاسخ بگذار)]
- رفتن به یک بخش: [[NAV:page_id]] (مثلاً [[NAV:quiz]] یا [[NAV:proofs]] یا [[NAV:myplanner]])
- باز کردن تایمر پومودورو: [[ACTION:open_pomodoro]]
- ساخت و شروع آزمون هوشمند در صفحهٔ آزمون: [[ACTION:start_quiz]]
- باز کردن یک اثبات مشخص: [[ACTION:open_proof:pythagoras]] یا [[ACTION:open_proof:thales]]
- حل خودکار یک عبارت در ماشین حساب هوشمند: [[ACTION:solve:2x+6=14]]
- ثبت مستقیم تسک شخصی جدید (هر وقت کاربر خواست تسک بسازی/ثبت کنی/یادآور بگذاری حتماً از این تگ استفاده کن): [[ACTION:add_task:عنوان تسک|تعداد پومودورو مثلاً 2|medium]]
- نمایش کارت تعاملی با دکمه در پاسخ: [[CARD:عنوان کوتاه|توضیح خلاصه و کاربردی|برچسب دکمه:page_id]]

[قانون نگارش فرمول ریاضی]
- هرگز اعداد سادهٔ وسط جمله را داخل $ نگذار (بنویس ۶۰ نه $60$).
- داخل $...$ فقط اعداد/حروف لاتین و دستورات استاندارد LaTeX بنویس (مثل $6 \times 1 = 6$) و هرگز کلمهٔ فارسی داخل $...$ نگذار.
"""


def get_app_capabilities_prompt() -> str:
    return APP_SECTIONS_GUIDE
