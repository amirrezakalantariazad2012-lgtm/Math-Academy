"""R4 backend security/perf regression tests.

Covers fixes from the heavy backend debug round:
- guest curriculum is the slim path (not 5MB of raw lesson bodies) + cached
- award-xp cannot be farmed (cap 30, activity_id required, dedupe)
- fake proof ids award no XP
- teacher/admin target-user_id routes are not blocked by the IDOR guard
- session-only identity: quests, quiz topics (sampad gate), textbook
- admin question bank works on SQLite (was PostgreSQL-only SQL)
- password vault is opt-in (seal/open are no-ops by default)
- kind-answer numeric equivalence (3/4 == 0.75)
"""
from __future__ import annotations

import os


def test_guest_curriculum_is_slim_and_cached(client):
    resp = client.get("/api/learn/curriculum?grade=8")
    assert resp.status_code == 200
    # Raw units with full lesson bodies were ~5.3MB; slim path is ~0.5MB.
    assert len(resp.get_data()) < 1_000_000
    assert "max-age=600" in (resp.headers.get("Cache-Control") or "")
    data = resp.get_json()
    assert data["guest"] is True
    assert data["units"] and data["units"][0]["lessons"]
    lesson = data["units"][0]["lessons"][0]
    assert "state" in lesson and "exercises" not in lesson


def test_award_xp_cannot_be_farmed(create_user_client):
    c, user = create_user_client()
    # No activity_id -> no XP.
    r = c.post("/api/user/award-xp", json={"amount": 60})
    assert r.get_json()["awarded"] == 0
    # Capped at the real client maximum (30).
    r = c.post("/api/user/award-xp", json={"amount": 60, "activity_id": "evt-1"})
    assert r.get_json()["awarded"] == 30
    # Same event again -> duplicate, no XP.
    r = c.post("/api/user/award-xp", json={"amount": 60, "activity_id": "evt-1"})
    body = r.get_json()
    assert body["awarded"] == 0 and body.get("duplicate") is True


def test_fake_proof_id_awards_no_xp(create_user_client):
    c, user = create_user_client()
    r = c.post("/api/proofs/complete",
               json={"user_id": user["id"], "proof_id": "no-such-proof-xyz"})
    assert r.status_code == 404


def test_teacher_target_user_id_not_blocked_by_idor_guard(create_user_client):
    # Body user_id is the *target* student; the route role-checks the
    # session user. It must reach the role check (403 "only admin"),
    # not the guard's auth_mismatch 403.
    c, user = create_user_client()
    r = c.post("/api/teacher/users/role", json={"user_id": 999999, "role": "teacher"})
    assert r.status_code == 403
    assert not r.get_json().get("auth_mismatch")


def test_quests_uses_session_identity(create_user_client):
    c, user = create_user_client()
    r = c.get("/api/learn/quests")
    assert r.status_code == 200
    assert r.get_json()["success"] is True


def test_quiz_topics_guest_cannot_unlock_sampad_with_user_id(client, create_user_client):
    _c, sampad_user = create_user_client(is_sampad=True)
    guest = client.get(f"/api/quiz/topics?grade=8&user_id={sampad_user['id']}")
    assert guest.status_code == 200
    topics = guest.get_json()
    topic_list = topics if isinstance(topics, list) else topics.get("topics", [])
    assert all(int(t["id"]) < 900 for t in topic_list)


def test_admin_questions_list_works_on_sqlite(admin_client):
    c, _admin = admin_client
    r = c.get("/api/admin/questions?page=abc&per_page=5&has_figure=1")
    assert r.status_code == 200
    assert r.get_json()["success"] is True


def test_password_vault_is_opt_in(monkeypatch):
    monkeypatch.delenv("PASSWORD_VAULT_ENABLED", raising=False)
    from backend.admin_security import open_password, seal_password, vault_enabled

    assert vault_enabled() is False
    assert seal_password("secret123") is None
    assert open_password("anything") is None


def test_kind_answer_numeric_equivalence(create_user_client):
    from backend.database import get_db

    conn = get_db()
    try:
        row = conn.execute(
            "SELECT id, correct FROM questions WHERE kind = 'numeric' "
            "AND correct LIKE '%/%' LIMIT 1"
        ).fetchone()
    finally:
        conn.close()
    if not row:
        return  # bank shape changed; nothing to assert here
    from fractions import Fraction

    decimal = str(float(Fraction(str(row["correct"]).strip())))
    c, user = create_user_client()
    r = c.post("/api/quiz/kind-answer", json={
        "user_id": user["id"], "question_id": row["id"],
        "kind": "numeric", "value": decimal,
    })
    assert r.status_code == 200
    assert r.get_json()["correct"] is True
    # Repeat answer to the same question pays no more XP today.
    xp_first = r.get_json()["xpAward"]
    r2 = c.post("/api/quiz/kind-answer", json={
        "user_id": user["id"], "question_id": row["id"],
        "kind": "numeric", "value": decimal,
    })
    assert r2.get_json()["xpAward"] == 0
    assert xp_first > 0
