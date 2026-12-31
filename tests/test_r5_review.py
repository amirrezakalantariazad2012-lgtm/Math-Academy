# -*- coding: utf-8 -*-
"""راند ۵۴ — موتور یادگیری: SM-2، دفتر اشتباه‌ها، صف مرور، تسلط، احراز/IDOR.

Blueprint جدید (review_srs) هنوز در app.py ثبت نشده (کار هماهنگ‌کننده است)،
پس این‌جا روی یک اپ Flask موقت ثبت می‌شود و هویت مثل گارد واقعی برنامه
از g.user_id خوانده می‌شود (هدر تستی فقط نقش نشست را بازی می‌کند).
دیتابیس همان SQLite موقت conftest است.
"""
from __future__ import annotations

import time

import pytest
from flask import Flask, g, request

from backend.mastery import (
    LEVEL_LEARNING, LEVEL_MASTERED, LEVEL_NOT_STARTED,
    build_mastery_report, lesson_mastery, quality_for, sm2_update,
    topic_mastery,
)
from backend.mistake_log import record_mistakes
from backend.review_engine import grade_card_answer, srs_bp

NOW = 1_800_000_000.0


# ───────────────────────── SM-2 scheduling math ─────────────────────────

def test_sm2_first_success_one_day():
    out = sm2_update(2.5, 0, 0, quality=4, now=NOW)
    assert out["passed"] is True
    assert out["interval_days"] == 1.0
    assert out["repetitions"] == 1
    assert out["due_at"] == NOW + 86400
    assert out["ease"] == pytest.approx(2.5)  # q=4 → ease ثابت


def test_sm2_second_success_six_days_then_ease_multiplies():
    out = sm2_update(2.5, 1, 1, quality=4, now=NOW)
    assert out["interval_days"] == 6.0 and out["repetitions"] == 2
    out2 = sm2_update(out["ease"], out["interval_days"], out["repetitions"],
                      quality=5, now=NOW)
    assert out2["ease"] == pytest.approx(2.6)          # q=5 → +0.1
    assert out2["interval_days"] == pytest.approx(6 * 2.6)
    assert out2["repetitions"] == 3


def test_sm2_lapse_resets_and_is_due_immediately():
    out = sm2_update(2.5, 15, 3, quality=1, now=NOW)
    assert out["passed"] is False
    assert out["repetitions"] == 0
    assert out["interval_days"] == 0.0
    assert out["due_at"] == NOW                        # تلاش مجدد همان جلسه
    assert out["ease"] == pytest.approx(2.5 - 0.54)    # جریمهٔ q=1


def test_sm2_ease_floor_and_interval_cap():
    ease = 1.35
    for _ in range(10):
        ease = sm2_update(ease, 0, 0, quality=0, now=NOW)["ease"]
    assert ease == 1.3                                 # کف ease
    out = sm2_update(2.8, 59, 9, quality=5, now=NOW)
    assert out["interval_days"] == 60.0                # سقف فاصله
    assert out["ease"] == 2.8                          # سقف ease


def test_sm2_hard_pass_lowers_ease_slightly():
    out = sm2_update(2.5, 6, 2, quality=3, now=NOW)
    assert out["passed"] is True
    assert out["ease"] == pytest.approx(2.36)
    assert quality_for(True, "easy") == 5
    assert quality_for(True, "hard") == 3
    assert quality_for(True) == 4
    assert quality_for(False, "easy") == 1


def test_sm2_garbage_input_never_raises():
    out = sm2_update("x", None, "y", quality="z", now=NOW)
    assert out["passed"] is False and out["ease"] >= 1.3


# ───────────────────────── mastery computation ─────────────────────────

def test_topic_mastery_levels():
    assert topic_mastery(0, 0)["level"] == LEVEL_NOT_STARTED
    assert topic_mastery(2, 2, elo=1600)["level"] == LEVEL_LEARNING  # نمونه کم
    strong = topic_mastery(50, 46, elo=1500)
    assert strong["level"] == LEVEL_MASTERED and strong["score"] >= 0.8
    weak = topic_mastery(50, 20, elo=900)
    assert weak["level"] == LEVEL_LEARNING and weak["score"] < 0.6
    # دقت بالا ولی Elo پایین نباید «مسلط» شود
    assert topic_mastery(20, 19, elo=750)["level"] == LEVEL_LEARNING


def test_lesson_mastery_both_skill_formats():
    assert lesson_mastery(90)["level"] == LEVEL_MASTERED       # فرمت واقعی ۰..۱۰۰
    assert lesson_mastery(40)["level"] == LEVEL_LEARNING
    assert lesson_mastery(None)["level"] == LEVEL_NOT_STARTED
    assert lesson_mastery({"mastery": 0.9, "attempts": 5})["level"] == LEVEL_MASTERED
    assert lesson_mastery({"mastery": 0.9, "attempts": 0})["score"] == pytest.approx(0.9)


def test_mastery_report_weakest_first_and_card_topics():
    learning = {
        "topicMastery": {
            "1": {"elo": 1500, "attempts": 40, "correct": 38},
            "2": {"elo": 900, "attempts": 40, "correct": 15},
        },
        "skillMastery": {"g8-u1-l1": 30, "g8-u1-l2": 95},
    }
    report = build_mastery_report(
        learning, {1: "عدد صحیح", 2: "کسر", 3: "هندسه"},
        {3: {"cards": 4, "due": 2, "masteredCards": 0}})
    assert [t["topicId"] for t in report["topics"]][0] == 3   # فقط کارت اشتباه
    assert report["topics"][-1]["topicId"] == 1
    assert report["summary"]["topicsMastered"] == 1
    assert report["summary"]["dueCards"] == 2
    assert report["lessons"][0]["lessonId"] == "g8-u1-l1"     # ضعیف‌ترین اول


# ───────────────────────── server-side grading ─────────────────────────

def test_grade_letter_options_and_text():
    card = {"correct_answer": "ب",
            "options_json": '["الف) $-9$", "ب) $9$", "ج) $0$"]'}
    assert grade_card_answer(card, chosen="ب) $9$") is True
    assert grade_card_answer(card, chosen="الف) $-9$") is False
    assert grade_card_answer(card, chosen_index=1) is True
    assert grade_card_answer(card, chosen_index=0) is False
    assert grade_card_answer({"correct_answer": "۹"}, chosen="9") is True
    assert grade_card_answer({"correct_answer": "-3"}, chosen="−۳") is True
    assert grade_card_answer({"correct_answer": "درست"}, chosen="غلط") is False
    assert grade_card_answer({"correct_answer": None}, chosen="x") is None
    assert grade_card_answer({"correct_answer": "5"}, chosen="") is None


# ───────────────────────── API (throwaway app) ─────────────────────────

@pytest.fixture()
def srs_client():
    app = Flask(__name__)

    @app.before_request
    def _fake_session_guard():
        uid = request.headers.get("X-Test-Uid")
        g.user_id = int(uid) if uid and uid.isdigit() else None

    app.register_blueprint(srs_bp)
    return app.test_client()


def _seed_user(create_user_client, wrong_items, topic_mastery_data=None,
               skill_mastery_data=None):
    """کاربر واقعی + اشتباه‌های ثبت‌شده در mistakeLog مثل مسیر آزمون/درس."""
    _c, user = create_user_client(grade="8")
    from backend.gamification import _load_state, _save_state

    state = _load_state(user["id"]) or {}
    learning = state.setdefault("learning", {})
    record_mistakes(learning, wrong_items, source="quiz")
    if topic_mastery_data:
        learning["topicMastery"] = topic_mastery_data
    if skill_mastery_data:
        learning["skillMastery"] = skill_mastery_data
    state["learning"] = learning
    _save_state(user["id"], state)
    return user


def _hdr(user):
    return {"X-Test-Uid": str(user["id"])}


MCQ = {
    "question": "مقدار $|-9|$ کدام است؟",
    "options": ["الف) $-9$", "ب) $9$", "ج) $0$", "د) $1/9$"],
    "chosen": "الف) $-9$",
    "correct": "ب",
    "explanation": "قدر مطلق فاصله از صفر است.",
    "topic_id": 101, "topic_title": "عددهای صحیح", "difficulty": "ساده",
}
MCQ2 = {
    "question": "حاصل $-4+7$ چیست؟",
    "options": ["الف) $-3$", "ب) $3$", "ج) $11$"],
    "chosen": "الف) $-3$",
    "correct": "ب",
    "explanation": "از $-4$ هفت واحد به راست: $3$.",
    "topic_id": 101, "topic_title": "عددهای صحیح", "difficulty": "ساده",
}


def test_due_queue_syncs_notebook_and_hides_answers(srs_client, create_user_client):
    user = _seed_user(create_user_client, [MCQ, MCQ2])
    resp = srs_client.get("/api/review/due", headers=_hdr(user))
    data = resp.get_json()
    assert resp.status_code == 200 and data["success"]
    assert data["dueCount"] == 2 and len(data["cards"]) == 2
    card = data["cards"][0]
    assert card["options"] and card["topicTitle"] == "عددهای صحیح"
    assert "correctAnswer" not in card and "explanation" not in card  # عدم افشا

    nb = srs_client.get("/api/review/mistakes", headers=_hdr(user)).get_json()
    assert nb["total"] == 2
    item = nb["items"][0]
    assert item["correctAnswer"] == "ب"
    assert item["explanation"]                       # توضیح ذخیره شده
    assert item["lastChosen"].startswith("الف")
    assert item["due"] is True


def test_answer_correct_awards_xp_once_and_reschedules(srs_client, create_user_client):
    user = _seed_user(create_user_client, [MCQ])
    card = srs_client.get("/api/review/due", headers=_hdr(user)).get_json()["cards"][0]

    resp = srs_client.post("/api/review/answer", headers=_hdr(user), json={
        "card_id": card["id"], "chosen": "ب) $9$", "chosen_index": 1,
        "user_id": 999999,  # باید نادیده گرفته شود (IDOR)
    })
    data = resp.get_json()
    assert resp.status_code == 200 and data["correct"] is True
    assert data["verified"] is True and data["xpAward"] == 3
    assert data["intervalDays"] == 1.0 and data["repetitions"] == 1
    assert data["explanation"] == MCQ["explanation"]
    assert data["nextDueAt"] > time.time() + 80000

    # پاسخ دوباره به کارت سررسیدنشده: ۴۰۹ و XP اضافه صفر (ضد فارم)
    again = srs_client.post("/api/review/answer", headers=_hdr(user), json={
        "card_id": card["id"], "chosen": "ب) $9$", "chosen_index": 1})
    assert again.status_code == 409
    due = srs_client.get("/api/review/due", headers=_hdr(user)).get_json()
    assert due["dueCount"] == 0 and due["xpToday"] == 3 and due["nextDueAt"]


def test_answer_wrong_lapses_and_stays_due(srs_client, create_user_client):
    user = _seed_user(create_user_client, [MCQ])
    card = srs_client.get("/api/review/due", headers=_hdr(user)).get_json()["cards"][0]
    resp = srs_client.post("/api/review/answer", headers=_hdr(user), json={
        "card_id": card["id"], "chosen": "ج) $0$", "chosen_index": 2})
    data = resp.get_json()
    assert resp.status_code == 200 and data["correct"] is False
    assert data["xpAward"] == 0 and data["repetitions"] == 0
    assert data["nextDueAt"] <= time.time() + 5       # تلاش مجدد همان جلسه
    # و واقعاً می‌شود دوباره جواب داد
    retry = srs_client.post("/api/review/answer", headers=_hdr(user), json={
        "card_id": card["id"], "chosen": "ب) $9$", "chosen_index": 1})
    assert retry.status_code == 200 and retry.get_json()["correct"] is True


def test_auth_required_and_idor(srs_client, create_user_client):
    owner = _seed_user(create_user_client, [MCQ])
    other = _seed_user(create_user_client, [MCQ2])
    card = srs_client.get("/api/review/due", headers=_hdr(owner)).get_json()["cards"][0]

    for url in ("/api/review/due", "/api/review/mistakes", "/api/review/mastery"):
        assert srs_client.get(url).status_code == 401
    assert srs_client.post("/api/review/answer", json={
        "card_id": card["id"], "chosen_index": 1}).status_code == 401

    # کاربر دیگر کارت مالک را نمی‌بیند و نمی‌تواند جواب دهد
    resp = srs_client.post("/api/review/answer", headers=_hdr(other), json={
        "card_id": card["id"], "chosen": "ب) $9$", "chosen_index": 1,
        "user_id": owner["id"]})
    assert resp.status_code == 404
    other_nb = srs_client.get(
        f"/api/review/mistakes?user_id={owner['id']}", headers=_hdr(other)).get_json()
    assert other_nb["total"] == 1
    assert other_nb["items"][0]["question"] == MCQ2["question"]


def test_answer_validation(srs_client, create_user_client):
    user = _seed_user(create_user_client, [MCQ])
    card = srs_client.get("/api/review/due", headers=_hdr(user)).get_json()["cards"][0]
    h = _hdr(user)
    assert srs_client.post("/api/review/answer", headers=h,
                           json={"card_id": "x"}).status_code == 400
    assert srs_client.post("/api/review/answer", headers=h,
                           json={"card_id": card["id"], "chosen_index": 99}).status_code == 400
    assert srs_client.post("/api/review/answer", headers=h,
                           json={"card_id": card["id"], "self_correct": "yes"}).status_code == 400
    assert srs_client.post("/api/review/answer", headers=h,
                           data="not-json", content_type="application/json").status_code == 400
    assert srs_client.get("/api/review/mistakes?status=hack",
                          headers=h).status_code == 400
    assert srs_client.get("/api/review/due?limit=abc", headers=h).status_code == 400


def test_queue_ordering_oldest_due_first(srs_client, create_user_client):
    user = _seed_user(create_user_client, [MCQ, MCQ2])
    # سررسید کارت دوم را به گذشته ببر تا اول صف بیاید
    from backend.database import get_db
    from backend.review_engine import sync_cards_from_mistakes

    sync_cards_from_mistakes(user["id"])
    conn = get_db()
    try:
        conn.execute(
            "UPDATE review_cards SET due_at=%s WHERE user_id=%s AND question=%s",
            (time.time() - 90000, user["id"], MCQ2["question"]))
        conn.execute(
            "UPDATE review_cards SET due_at=%s WHERE user_id=%s AND question=%s",
            (time.time() - 100, user["id"], MCQ["question"]))
        conn.commit()
    finally:
        conn.close()
    cards = srs_client.get("/api/review/due", headers=_hdr(user)).get_json()["cards"]
    assert [c["question"] for c in cards] == [MCQ2["question"], MCQ["question"]]


def test_mastery_endpoint(srs_client, create_user_client):
    user = _seed_user(
        create_user_client, [MCQ],
        topic_mastery_data={
            "101": {"elo": 900, "attempts": 30, "correct": 12},
            "102": {"elo": 1500, "attempts": 40, "correct": 38},
        },
        skill_mastery_data={"g8-u1-l1": 35, "g8-u1-l2": 92})
    data = srs_client.get("/api/review/mastery", headers=_hdr(user)).get_json()
    assert data["success"]
    by_id = {t["topicId"]: t for t in data["topics"]}
    assert by_id[102]["level"] == LEVEL_MASTERED
    assert by_id[101]["level"] == LEVEL_LEARNING
    assert by_id[101]["dueCards"] == 1 and by_id[101]["mistakeCards"] == 1
    assert data["summary"]["topicsMastered"] == 1
    assert data["lessons"][0]["score"] == pytest.approx(0.35)


def test_repeat_mistake_resurfaces_mastered_card(srs_client, create_user_client):
    """اشتباه تکراری در آزمون، کارت زمان‌بندی‌شده را به صف امروز برمی‌گرداند."""
    user = _seed_user(create_user_client, [MCQ])
    card = srs_client.get("/api/review/due", headers=_hdr(user)).get_json()["cards"][0]
    ok = srs_client.post("/api/review/answer", headers=_hdr(user), json={
        "card_id": card["id"], "chosen_index": 1, "chosen": "ب) $9$"})
    assert ok.get_json()["correct"] is True
    assert srs_client.get("/api/review/due", headers=_hdr(user)).get_json()["dueCount"] == 0

    # همان سؤال دوباره در آزمون اشتباه می‌شود (مسیر واقعی record_mistakes)
    from backend.gamification import _load_state, _save_state

    state = _load_state(user["id"]) or {}
    learning = state.setdefault("learning", {})
    record_mistakes(learning, [MCQ], source="quiz")
    state["learning"] = learning
    _save_state(user["id"], state)

    due = srs_client.get("/api/review/due", headers=_hdr(user)).get_json()
    assert due["dueCount"] == 1
    assert due["cards"][0]["repetitions"] == 0
    assert due["cards"][0]["wrongCount"] >= 2


def test_lesson_card_enriched_with_options_and_explanation(srs_client, create_user_client):
    """هوک درس گزینه/توضیح نمی‌فرستد؛ sync باید از محتوای درس کاملش کند."""
    from backend.learning_content import get_lesson

    ex = get_lesson("g8-u1-l1")["lesson"]["exercises"][0]
    user = _seed_user(create_user_client, [{
        "question": ex["q"], "chosen": "الف", "correct": ex["answer"],
        "lesson_id": "g8-u1-l1", "ex_index": 0,
    }])
    # _seed_user با source=quiz ثبت می‌کند؛ lessonId از خود آیتم می‌آید
    due = srs_client.get("/api/review/due", headers=_hdr(user)).get_json()
    assert due["dueCount"] == 1
    assert due["cards"][0]["options"] == ex["options"]
    nb = srs_client.get("/api/review/mistakes", headers=_hdr(user)).get_json()
    assert nb["items"][0]["explanation"] == ex["explain"]


def test_tf_answer_stored_in_persian():
    learning = {}
    record_mistakes(learning, [{
        "question": "عدد -7 از -2 کوچک‌تر است.", "chosen": "غلط", "correct": True,
    }], source="lesson")
    assert learning["mistakeLog"][0]["correct"] == "درست"
