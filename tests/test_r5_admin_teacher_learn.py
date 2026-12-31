"""راند ۵ (موج ۲) — ادمین + معلم + یادگیری.

پوشش منطق بک‌اند جدید:
- نمای کلی ادمین: teachers_total / grade_distribution / آمار LMS
- داشبورد معلم LMS: students_total / overdue_assignments / upcoming_sessions
- گزارش کلاس: آمار هر تکلیف (assignments) + weak_lessons دانش‌آموز
- مأموریت‌های روزانه: از هر متریک حداکثر یکی
- exerciseCount در مسیر یادگیری و کتاب درسی
- تزریق سؤال کیفی: سؤال تکراری با تمرین موجود اضافه نمی‌شود
"""
from __future__ import annotations

import random
import uuid

import pytest
from flask import Flask

from backend.auth_session import COOKIE_NAME, create_session
from backend.database import get_db, hash_password
from backend.lms import register_lms


# ── نمای کلی ادمین ──────────────────────────────────────────────────────────

def test_admin_overview_has_new_kpis(admin_client):
    client, _admin = admin_client
    resp = client.get("/api/admin/panel/overview")
    assert resp.status_code == 200
    data = resp.get_json() or {}
    assert data.get("success"), data
    stats = data.get("stats") or data
    for key in ("teachers_total", "classes_total", "classes_active",
                "students_enrolled", "pending_grading", "assignments_total"):
        assert isinstance(stats.get(key), int), (key, stats.get(key))
    dist = stats.get("grade_distribution") or {}
    for g in ("7", "8", "9", "other"):
        assert isinstance(dist.get(g), int), (g, dist)


# ── LMS: داشبورد معلم + گزارش کلاس ──────────────────────────────────────────

@pytest.fixture(scope="module")
def lms_app():
    app = Flask(__name__)
    app.config["TESTING"] = True
    register_lms(app)
    return app


def _mk_user(role="user", grade="8"):
    uname = f"r5_{uuid.uuid4().hex[:10]}"
    pw = hash_password("password-123")
    conn = get_db()
    try:
        cur = conn.execute(
            "INSERT INTO users(fullname, username, password, password_hash, grade, xp, role) "
            "VALUES(%s,%s,%s,%s,%s,%s,%s)",
            (f"کاربر {uname[-4:]}", uname, pw, pw, grade, 0, role))
        conn.commit()
        uid = cur.lastrowid
    finally:
        conn.close()
    return uid, uname


def _client(app, uid):
    c = app.test_client()
    with app.test_request_context():
        token = create_session(uid)
    c.set_cookie(COOKIE_NAME, token)
    return c


@pytest.fixture()
def teacher_class(lms_app):
    """معلم + کلاس + یک دانش‌آموز عضو + یک تکلیف سررسیدگذشته."""
    admin_uid, _ = _mk_user("admin")
    admin = _client(lms_app, admin_uid)
    t_uname = f"tch_{uuid.uuid4().hex[:8]}"
    r = admin.post("/api/lms/admin/teachers", json={
        "fullname": "معلم تست", "username": t_uname, "password": "teacher-pass-1",
        "grade": "8"})
    assert r.status_code in (200, 201), r.get_json()
    teacher_uid = (r.get_json() or {}).get("teacher", {}).get("id") or \
        (r.get_json() or {}).get("id")
    if not teacher_uid:
        conn = get_db()
        try:
            row = conn.execute("SELECT id FROM users WHERE username=%s",
                               (t_uname,)).fetchone()
            teacher_uid = row["id"]
        finally:
            conn.close()
    teacher = _client(lms_app, teacher_uid)
    r = teacher.post("/api/lms/classes", json={
        "name": "کلاس تست راند پنج", "grade": "8", "subject": "ریاضی"})
    assert r.status_code in (200, 201), r.get_json()
    cls = (r.get_json() or {}).get("class") or {}
    class_id, code = cls["id"], cls["code"]

    stu_uid, _ = _mk_user("user")
    student = _client(lms_app, stu_uid)
    r = student.post("/api/lms/classes/join", json={"code": code})
    assert r.status_code in (200, 201), r.get_json()

    r = teacher.post(f"/api/lms/classes/{class_id}/assignments", json={
        "title": "تکلیف گذشته", "kind": "homework", "max_score": 20,
        "due_at": "2020-01-01T10:00"})
    assert r.status_code in (200, 201), r.get_json()
    asg_id = ((r.get_json() or {}).get("assignment") or {})["id"]

    r = teacher.post(f"/api/lms/classes/{class_id}/sessions", json={
        "title": "جلسهٔ آینده", "starts_at": "2099-01-01T10:00"})
    assert r.status_code in (200, 201), r.get_json()
    return teacher, student, class_id, asg_id, stu_uid


def test_teacher_dashboard_extras(lms_app, teacher_class):
    teacher, _student, _cid, _aid, _uid = teacher_class
    r = teacher.get("/api/lms/teacher/dashboard")
    assert r.status_code == 200, r.get_json()
    data = r.get_json() or {}
    dash = data.get("dashboard") or data
    assert dash.get("students_total") == 1
    assert dash.get("overdue_assignments") == 1
    upcoming = dash.get("upcoming_sessions") or []
    assert any(s.get("title") == "جلسهٔ آینده" for s in upcoming)


def test_class_report_assignment_stats_and_weak_lessons(lms_app, teacher_class):
    teacher, student, class_id, asg_id, stu_uid = teacher_class
    r = student.post(f"/api/lms/assignments/{asg_id}/submit",
                     json={"answer_text": "پاسخ من"})
    assert r.status_code in (200, 201), r.get_json()

    # تسلط ضعیف برای دانش‌آموز ثبت کن تا weak_lessons پر شود
    conn = get_db()
    try:
        conn.execute(
            "INSERT INTO user_app_state(user_id, state_json) VALUES(%s,%s) "
            "ON CONFLICT(user_id) DO UPDATE SET state_json=excluded.state_json",
            (stu_uid, '{"learning": {"skillMastery": '
                      '{"tb:g8-u1-l1": {"mastery": 0.3},'
                      ' "tb:g8-u1-l2": {"mastery": 0.9}}}}'))
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()

    r = teacher.get(f"/api/lms/classes/{class_id}/report")
    assert r.status_code == 200, r.get_json()
    report = r.get_json() or {}
    asgs = report.get("assignments") or []
    assert len(asgs) == 1
    a = asgs[0]
    assert a["submitted"] == 1
    assert a["completion_percent"] == 100
    assert a["pending"] == 1
    students = report.get("students") or []
    weak = [s.get("weak_lessons") for s in students if s.get("weak_lessons")]
    assert weak and weak[0][0]["lesson_id"] == "g8-u1-l1"
    assert weak[0][0]["mastery_percent"] == 30


# ── مأموریت‌های روزانه: متریک تکراری ممنوع ──────────────────────────────────

def test_daily_quests_unique_metrics():
    from backend import learning_path as lp

    for offset in range(60):
        learning = {}
        # تاریخ‌های مختلف را با دست‌کاری _today شبیه‌سازی کن
        orig = lp._today
        try:
            import datetime
            day = datetime.date(2026, 1, 1) + datetime.timedelta(days=offset)
            lp._today = lambda d=day: d.isoformat()
            lp._ensure_quests_for_today(learning)
        finally:
            lp._today = orig
        ids = learning["quests"]["ids"]
        assert len(ids) == 3
        metrics = [lp._QUEST_DEFS[q]["metric"] for q in ids]
        assert len(set(metrics)) == 3, (offset, ids)


# ── exerciseCount ────────────────────────────────────────────────────────────

def test_exercise_count_in_path_payloads():
    from backend.learning_path import get_path_with_progress
    from backend.textbook_path import get_textbook_path

    for payload in (get_path_with_progress({}, "8"), get_textbook_path({}, "8")):
        units = payload.get("units") or payload.get("chapters") or []
        assert units
        lessons = [l for u in units for l in (u.get("lessons") or [])]
        assert lessons
        for lesson in lessons:
            assert isinstance(lesson.get("exerciseCount"), int), lesson.get("id")
            assert lesson["exerciseCount"] >= 0


# ── تزریق سؤال کیفی: بدون تکرار ─────────────────────────────────────────────

def test_quality_inject_dedupes_existing(monkeypatch):
    from backend import lesson_quality_inject as lqi

    row = {"id": 1, "text": "حاصل ۲+۲؟", "options": '["الف) ۴","ب) ۵","ج) ۶","د) ۷"]',
           "correct": "الف", "hint": "", "difficulty": "آسان"}
    monkeypatch.setattr(lqi, "_fetch_quality_pool", lambda topic_id: [row])
    info = {"lesson": {"id": "g8-u1-l1",
                       "exercises": [{"q": "حاصل ۲+۲؟", "options": ["۴"]}]},
            "skill": {"topic_id": 3}}
    out = lqi.inject_quality_exercises(info)
    assert len(out["lesson"]["exercises"]) == 1  # تکراری اضافه نشد

    info2 = {"lesson": {"id": "g8-u1-l2",
                        "exercises": [{"q": "سؤال دیگر؟", "options": ["۱"]}]},
             "skill": {"topic_id": 3}}
    out2 = lqi.inject_quality_exercises(info2)
    assert len(out2["lesson"]["exercises"]) == 2  # سؤال تازه اضافه شد
