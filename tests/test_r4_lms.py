"""راند ۴ — LMS: ادمین معلم می‌سازد ← معلم کلاس+تکلیف ← دانش‌آموز عضو+تحویل
← معلم نمره می‌دهد ← گزارش منعکس می‌کند؛ به‌علاوهٔ تست‌های مجوز/IDOR.

اپ مستقل با register_lms ساخته می‌شود تا تست به سیم‌کشی app.py وابسته نباشد
(دیتابیس همان SQLite ایزولهٔ conftest است).
"""
from __future__ import annotations

import uuid

import pytest
from flask import Flask

from backend.auth_session import COOKIE_NAME, create_session
from backend.database import get_db, hash_password
from backend.lms import register_lms


@pytest.fixture(scope="module")
def lms_app():
    app = Flask(__name__)
    app.config["TESTING"] = True
    register_lms(app)
    return app


def _mk_user(role="user", grade="8", xp=0):
    uname = f"lms_{uuid.uuid4().hex[:10]}"
    pw = hash_password("password-123")
    conn = get_db()
    try:
        cur = conn.execute(
            "INSERT INTO users(fullname, username, password, password_hash, grade, xp, role) "
            "VALUES(%s,%s,%s,%s,%s,%s,%s)",
            (f"کاربر {uname[-4:]}", uname, pw, pw, grade, xp, role))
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
def admin(lms_app):
    uid, _ = _mk_user("admin")
    return _client(lms_app, uid), uid


def _make_teacher(admin_client, lms_app):
    uname = f"tch_{uuid.uuid4().hex[:8]}"
    r = admin_client.post("/api/lms/admin/teachers", json={
        "fullname": "سارا محمدی", "username": uname,
        "password": "teacher-pass-1", "grade": "8", "subject": "ریاضی"})
    assert r.status_code == 201, r.get_json()
    teacher = r.get_json()["teacher"]
    assert teacher["is_active"] and teacher["subject"] == "ریاضی"
    return _client(lms_app, teacher["id"]), teacher


def test_full_flow_admin_teacher_student_grade_report(admin, lms_app):
    admin_c, _ = admin
    teacher_c, teacher = _make_teacher(admin_c, lms_app)

    # معلم کلاس می‌سازد و کد ورود می‌گیرد
    r = teacher_c.post("/api/lms/classes", json={
        "name": "ریاضی هشتم الف", "grade": "۸", "subject": "ریاضی"})
    assert r.status_code == 201, r.get_json()
    cls = r.get_json()["class"]
    assert cls["code"] and cls["grade"] == "8"

    # تکلیف + اطلاعیه + جلسه
    r = teacher_c.post(f"/api/lms/classes/{cls['id']}/assignments", json={
        "title": "تمرین معادله", "description": "سؤال ۱ تا ۵ صفحهٔ ۴۰",
        "kind": "homework", "max_score": 20, "due_at": "2099-01-01T10:00:00Z",
        "ref_type": "lesson", "ref_id": "8-3-2"})
    assert r.status_code == 201, r.get_json()
    asg = r.get_json()["assignment"]
    assert asg["ref_id"] == "8-3-2"
    assert teacher_c.post(f"/api/lms/classes/{cls['id']}/announcements",
                          json={"title": "امتحان هفتهٔ بعد", "body": "فصل ۳"}).status_code == 201
    assert teacher_c.post(f"/api/lms/classes/{cls['id']}/sessions", json={
        "title": "کلاس رفع اشکال", "starts_at": "2099-01-02T15:00:00Z",
        "location": "آنلاین"}).status_code == 201

    # دانش‌آموز با کد عضو می‌شود و تحویل می‌دهد
    sid, _ = _mk_user("user", xp=350)
    student_c = _client(lms_app, sid)
    r = student_c.post("/api/lms/classes/join", json={"code": cls["code"].lower()})
    assert r.status_code == 200 and "code" not in r.get_json()["class"]
    detail = student_c.get(f"/api/lms/classes/{cls['id']}").get_json()
    assert len(detail["announcements"]) == 1 and len(detail["sessions"]) == 1
    r = student_c.post(f"/api/lms/assignments/{asg['id']}/submit",
                       json={"answer_text": "x = ۴"})
    assert r.status_code == 200, r.get_json()
    sub = r.get_json()["submission"]
    assert sub["status"] == "submitted" and not sub["late"]

    # داشبورد معلم: یک تحویل در انتظار
    dash = teacher_c.get("/api/lms/teacher/dashboard").get_json()
    assert dash["pending_grading"] >= 1

    # نمره‌دهی + بازخورد؛ نمرهٔ خارج از بازه رد می‌شود
    assert teacher_c.post(f"/api/lms/submissions/{sub['id']}/grade",
                          json={"score": 25}).status_code == 400
    r = teacher_c.post(f"/api/lms/submissions/{sub['id']}/grade",
                       json={"score": 18, "feedback": "آفرین!"})
    assert r.status_code == 200 and r.get_json()["submission"]["status"] == "graded"

    # ارسال دوباره بعد از نمره ممنوع
    assert student_c.post(f"/api/lms/assignments/{asg['id']}/submit",
                          json={"answer_text": "دوباره"}).status_code == 409

    # گزارش کلاس و دانش‌آموز منعکس‌کنندهٔ نمره و XP
    rep = teacher_c.get(f"/api/lms/classes/{cls['id']}/report").get_json()
    mine = [s for s in rep["students"] if s["student_id"] == sid][0]
    assert mine["submitted"] == 1 and mine["average_percent"] == 90.0
    assert mine["completion_percent"] == 100.0 and mine["xp"] == 350
    assert rep["summary"]["average_percent"] == 90.0
    my = student_c.get("/api/lms/my/assignments").get_json()
    assert my["report"]["average_percent"] == 90.0
    assert my["assignments"][0]["my_submission"]["feedback"] == "آفرین!"

    # نمای کلی ادمین
    ov = admin_c.get("/api/lms/admin/overview").get_json()
    assert ov["stats"]["teachers"] >= 1 and ov["stats"]["classes"] >= 1


def test_permissions_and_idor(admin, lms_app):
    admin_c, _ = admin
    teacher_c, teacher = _make_teacher(admin_c, lms_app)
    other_teacher_c, _ = _make_teacher(admin_c, lms_app)
    cls = teacher_c.post("/api/lms/classes",
                         json={"name": "کلاس خصوصی", "grade": "7"}).get_json()["class"]
    asg = teacher_c.post(f"/api/lms/classes/{cls['id']}/assignments",
                         json={"title": "تکلیف", "max_score": 10}).get_json()["assignment"]
    sid, suname = _mk_user()
    student_c = _client(lms_app, sid)
    outsider_id, _ = _mk_user()
    outsider_c = _client(lms_app, outsider_id)
    anon = lms_app.test_client()

    # بدون نشست / نقش اشتباه
    assert anon.get("/api/lms/classes").status_code == 401
    assert student_c.get("/api/lms/admin/teachers").status_code == 403
    assert student_c.post("/api/lms/admin/teachers", json={}).status_code == 403
    assert teacher_c.get("/api/lms/admin/overview").status_code == 403
    assert student_c.post("/api/lms/classes",
                          json={"name": "x", "grade": "8"}).status_code == 403

    # IDOR: معلم دیگر و دانش‌آموز غیرعضو هیچ دسترسی ندارند
    assert other_teacher_c.get(f"/api/lms/classes/{cls['id']}").status_code == 404
    assert other_teacher_c.post(f"/api/lms/classes/{cls['id']}/assignments",
                                json={"title": "نفوذ"}).status_code == 404
    assert other_teacher_c.get(
        f"/api/lms/assignments/{asg['id']}/submissions").status_code == 404
    assert outsider_c.get(f"/api/lms/classes/{cls['id']}").status_code == 404
    assert outsider_c.post(f"/api/lms/assignments/{asg['id']}/submit",
                           json={"answer_text": "x"}).status_code == 404
    assert outsider_c.get(f"/api/lms/students/{sid}/report").status_code == 403
    assert student_c.post("/api/lms/classes/join",
                          json={"code": "ZZZZZZ"}).status_code == 404

    # ثبت‌نام توسط معلم + تحویل + معلم دیگر نمی‌تواند نمره دهد
    assert teacher_c.post(f"/api/lms/classes/{cls['id']}/enroll",
                          json={"username": suname}).status_code == 200
    sub = student_c.post(f"/api/lms/assignments/{asg['id']}/submit",
                         json={"answer_text": "جواب"}).get_json()["submission"]
    assert other_teacher_c.post(f"/api/lms/submissions/{sub['id']}/grade",
                                json={"score": 5}).status_code == 404
    # برگرداندن برای اصلاح و ارسال دوباره
    r = teacher_c.post(f"/api/lms/submissions/{sub['id']}/grade",
                       json={"status": "returned", "feedback": "دوباره حل کن"})
    assert r.get_json()["submission"]["status"] == "returned"
    assert student_c.post(f"/api/lms/assignments/{asg['id']}/submit",
                          json={"answer_text": "جواب اصلاح‌شده"}).status_code == 200


def test_teacher_lifecycle_and_validation(admin, lms_app):
    admin_c, _ = admin
    # اعتبارسنجی ساخت معلم
    assert admin_c.post("/api/lms/admin/teachers", json={
        "fullname": "x", "username": "ab", "password": "short"}).status_code == 400
    teacher_c, teacher = _make_teacher(admin_c, lms_app)
    dup = admin_c.post("/api/lms/admin/teachers", json={
        "fullname": "تکراری", "username": teacher["username"],
        "password": "teacher-pass-1"})
    assert dup.status_code == 409

    # ارتقای کاربر موجود به معلم
    uid, uname = _mk_user()
    r = admin_c.post("/api/lms/admin/teachers",
                     json={"existing_username": uname, "subject": "هندسه"})
    assert r.status_code == 201 and r.get_json()["teacher"]["id"] == uid

    # ویرایش، ریست رمز (موقت)، غیرفعال‌سازی (دسترسی قطع) و فعال‌سازی
    r = admin_c.patch(f"/api/lms/admin/teachers/{teacher['id']}",
                      json={"subject": "جبر", "grade": "9"})
    assert r.get_json()["teacher"]["subject"] == "جبر"
    r = admin_c.post(f"/api/lms/admin/teachers/{teacher['id']}/reset-password", json={})
    assert r.get_json()["temp_password"]
    assert teacher_c.get("/api/lms/me").status_code == 401  # نشست‌ها باطل شدند
    teacher_c = _client(lms_app, teacher["id"])
    assert teacher_c.get("/api/lms/me").get_json()["role"] == "teacher"
    admin_c.post(f"/api/lms/admin/teachers/{teacher['id']}/deactivate")
    assert teacher_c.get("/api/lms/classes").status_code in (401, 403)
    admin_c.post(f"/api/lms/admin/teachers/{teacher['id']}/activate")
    teacher_c = _client(lms_app, teacher["id"])
    assert teacher_c.get("/api/lms/me").get_json()["role"] == "teacher"

    # ادمین کلاس می‌سازد و معلم را منصوب می‌کند؛ معلم می‌تواند تکلیف بدهد
    cls = admin_c.post("/api/lms/classes", json={
        "name": "کلاس ادمین", "grade": "9",
        "teacher_id": teacher["id"]}).get_json()["class"]
    assert teacher_c.post(f"/api/lms/classes/{cls['id']}/assignments",
                          json={"title": "تکلیف معلم منصوب"}).status_code == 201
    # حذف معلم از کلاس → دسترسی قطع
    admin_c.post(f"/api/lms/classes/{cls['id']}/teachers",
                 json={"teacher_id": teacher["id"], "remove": True})
    assert teacher_c.get(f"/api/lms/classes/{cls['id']}").status_code == 404

    # اعتبارسنجی تکلیف/کلاس
    assert teacher_c.post("/api/lms/classes",
                          json={"name": "بد", "grade": "5"}).status_code == 400
    cls2 = teacher_c.post("/api/lms/classes",
                          json={"name": "کلاس دوم", "grade": "8"}).get_json()["class"]
    assert teacher_c.post(f"/api/lms/classes/{cls2['id']}/assignments",
                          json={"title": "x", "max_score": -1}).status_code == 400
    assert teacher_c.post(f"/api/lms/classes/{cls2['id']}/assignments",
                          json={"title": "x", "due_at": "not-a-date"}).status_code == 400
