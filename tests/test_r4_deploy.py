"""راند ۴ (جریان E — دیپلوی/سینک): مسیر آپگرید از دیتابیس قدیمی.

سناریوی اصلی همان مشکل کاربر است: سایت روی سرور آپدیت می‌شود ولی
دیتابیس/محتوا سینک نمی‌شود. اینجا یک دیتابیس با اسکیمای قدیمی و دادهٔ
کاربر واقعی ساخته می‌شود، بعد استارت‌آپ جدید (init_db + مهاجرت + سید)
رویش اجرا می‌شود و ثابت می‌کنیم:
  * کاربر/XP/پیشرفت دست‌نخورده می‌ماند،
  * سؤال تازه ظاهر و سؤال موجود با همان id به‌روز می‌شود،
  * مهر نسخه داخل خود دیتابیس ثبت می‌شود،
  * اجرای دوباره کاملاً idempotent است.
به‌علاوه: /api/version، کش‌باستینگ HTML/SW و توست آپدیت.
"""
from __future__ import annotations

import gzip
import json
import re
import sqlite3

import pytest

from backend import database as db
from backend import migrations, seed
from backend.version import APP_VERSION, CONTENT_VERSION, asset_version


# ─── ساخت دیتابیس قدیمی (قبل از راند ۴) ─────────────────────────────────────

def _make_old_db(path) -> dict:
    conn = sqlite3.connect(path)
    conn.executescript(
        """
        CREATE TABLE users(
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            fullname TEXT NOT NULL, username TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL, grade TEXT, xp INTEGER DEFAULT 0);
        CREATE TABLE topics(id INTEGER PRIMARY KEY, title TEXT NOT NULL);
        CREATE TABLE questions(
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            topic_id INTEGER NOT NULL, number_in_topic INTEGER,
            difficulty TEXT, text TEXT NOT NULL, options TEXT NOT NULL,
            correct TEXT NOT NULL, explanation TEXT);
        CREATE TABLE user_app_state(
            user_id INTEGER PRIMARY KEY, state_json TEXT DEFAULT '{}',
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
        """
    )
    conn.execute(
        "INSERT INTO users(fullname, username, password, grade, xp) "
        "VALUES ('دانش‌آموز نمونه', 'student1', 'legacy-hash', '۷', 1234)"
    )
    user_id = conn.execute("SELECT id FROM users WHERE username='student1'").fetchone()[0]
    conn.execute(
        "INSERT INTO user_app_state(user_id, state_json) VALUES (?, ?)",
        (user_id, json.dumps({"lessons_done": [1, 2, 3], "streak": 9})),
    )
    conn.execute("INSERT INTO topics(id, title) VALUES (1, 'عنوان قدیمی مبحث')")
    conn.execute(
        "INSERT INTO questions(topic_id, number_in_topic, difficulty, text, "
        "options, correct, explanation) VALUES (1, 1, 'ساده', ?, ?, 'الف', 'توضیح قدیمی')",
        ("حاصل ۲+۲ چند است؟", json.dumps(["۴", "۳", "۵", "۶"], ensure_ascii=False)),
    )
    q_a = conn.execute("SELECT id FROM questions").fetchone()[0]
    conn.execute(
        "INSERT INTO questions(topic_id, number_in_topic, difficulty, text, "
        "options, correct, explanation) VALUES (1, 2, 'ساده', ?, ?, 'ب', 'سؤال قدیمیِ خارج از بانک تازه')",
        ("سؤال قدیمی سرور؟", json.dumps(["۱", "۲"], ensure_ascii=False)),
    )
    q_b = conn.execute("SELECT MAX(id) FROM questions").fetchone()[0]
    conn.commit()
    conn.close()
    return {"user_id": user_id, "q_a": q_a, "q_b": q_b}


def _bank_v1() -> dict:
    return {"mabahith": [{
        "id": 1, "onvan": "عنوان تازهٔ مبحث",
        "soalat": [
            {"shomareh": 1, "sakhtgi": "ساده", "matn": "حاصل ۲+۲ چند است؟",
             "gozineha": ["۴", "۳", "۵", "۶"], "gozine_sahih": "الف",
             "pasaakh_tashrihi": "توضیح تازهٔ راند ۴", "type": "محاسباتی", "hint": "بشمار"},
            {"shomareh": 3, "sakhtgi": "متوسط", "matn": "سؤال تازهٔ راند چهار؟",
             "gozineha": ["۱", "۲", "۳", "۴"], "gozine_sahih": "ج",
             "pasaakh_tashrihi": "توضیح سؤال تازه", "type": "مفهومی", "hint": ""},
        ],
    }]}


def _bank_v2() -> dict:
    """نسخهٔ بعد: سؤال تازهٔ v1 حذف و یک سؤال دیگر اضافه شده."""
    data = _bank_v1()
    data["mabahith"][0]["soalat"] = [
        data["mabahith"][0]["soalat"][0],
        {"shomareh": 4, "sakhtgi": "سخت", "matn": "سؤال نسخهٔ دوم بانک؟",
         "gozineha": ["۱", "۲", "۳", "۴"], "gozine_sahih": "د",
         "pasaakh_tashrihi": "توضیح", "type": "استدلالی", "hint": ""},
    ]
    return data


@pytest.fixture()
def old_db(tmp_path, monkeypatch):
    path = tmp_path / "old_server.db"
    ids = _make_old_db(path)
    monkeypatch.setattr(db, "LOCAL_SQLITE_PATH", str(path))
    return path, ids


def _fetchone(sql, params=()):
    conn = db.get_db()
    try:
        return conn.execute(sql, params).fetchone()
    finally:
        conn.close()


def _fetchall(sql, params=()):
    conn = db.get_db()
    try:
        return conn.execute(sql, params).fetchall()
    finally:
        conn.close()


# ─── مسیر آپگرید ────────────────────────────────────────────────────────────

def test_upgrade_old_db_preserves_user_and_adds_content(old_db):
    _path, ids = old_db

    # همان ترتیب استارت‌آپ: init_db ← مهاجرت ← سید
    db.init_db()
    mig = migrations.run_migrations()
    assert mig["applied"] == [1]
    assert mig["to_version"] == migrations.SCHEMA_VERSION
    total = seed.seed_questions(data=_bank_v1())
    assert total == 2

    # دادهٔ کاربر دست‌نخورده
    user = _fetchone("SELECT * FROM users WHERE username='student1'")
    assert user["id"] == ids["user_id"]
    assert user["xp"] == 1234
    state = _fetchone("SELECT state_json FROM user_app_state WHERE user_id=%s", (ids["user_id"],))
    assert json.loads(state["state_json"]) == {"lessons_done": [1, 2, 3], "streak": 9}

    # سؤال موجود با همان id به‌روز شد؛ سؤال تازه آمد؛ عنوان مبحث تازه شد
    qa = _fetchone("SELECT * FROM questions WHERE id=%s", (ids["q_a"],))
    assert qa["explanation"] == "توضیح تازهٔ راند ۴"
    assert qa["source"] == "bank"
    assert qa["content_key"]
    fresh = _fetchone("SELECT * FROM questions WHERE text='سؤال تازهٔ راند چهار؟'")
    assert fresh is not None and fresh["quality"] == 2
    assert _fetchone("SELECT title FROM topics WHERE id=1")["title"] == "عنوان تازهٔ مبحث"

    # سؤال قدیمیِ خارج از بانک حذف نشد (تاریخچه نمی‌شکند)
    qb = _fetchone("SELECT * FROM questions WHERE id=%s", (ids["q_b"],))
    assert qb is not None

    # مهر نسخه داخل خود دیتابیس است (نه فایل روی دیسک)
    status = seed.seed_status()
    assert status["digest"]
    assert status["content_version"] == CONTENT_VERSION
    assert status["stamped_count"] == "2"
    assert migrations.get_schema_version() == migrations.SCHEMA_VERSION
    rows = _fetchall("SELECT version, name FROM schema_migrations")
    assert [(r["version"], r["name"]) for r in rows] == [(1, "content_sync_columns")]


def test_upgrade_is_idempotent_and_retires_removed_questions(old_db):
    _path, ids = old_db
    db.init_db()
    migrations.run_migrations()
    seed.seed_questions(data=_bank_v1())
    before = {r["id"]: dict(r) for r in _fetchall("SELECT * FROM questions")}

    # اجرای دوبارهٔ کامل استارت‌آپ: هیچ تغییری نباید بدهد
    db.init_db()
    mig2 = migrations.run_migrations()
    assert mig2["applied"] == []
    assert seed.seed_questions(data=_bank_v1()) == 2
    after = {r["id"]: dict(r) for r in _fetchall("SELECT * FROM questions")}
    assert set(after) == set(before)
    for qid, row in before.items():
        assert after[qid]["text"] == row["text"]
        assert after[qid]["quality"] == row["quality"]

    # سؤال چندنوعی (سید kinds) نباید با سید بانک دست بخورد
    conn = db.get_db()
    try:
        conn.execute(
            "INSERT INTO questions(topic_id, number_in_topic, difficulty, text, options, "
            "correct, explanation, kind) VALUES (1, -1, 'ساده', 'درست یا غلط؟', "
            "'[\"درست\",\"غلط\"]', 'درست', '', 'tf')"
        )
        conn.commit()
    finally:
        conn.close()

    # بانک v2: سؤال تازهٔ v1 بازنشسته (quality=0، نه حذف)، سؤال v2 می‌آید
    assert seed.seed_questions(data=_bank_v2()) == 2
    retired = _fetchone("SELECT * FROM questions WHERE text='سؤال تازهٔ راند چهار؟'")
    assert retired is not None and retired["quality"] == 0
    assert _fetchone("SELECT * FROM questions WHERE text='سؤال نسخهٔ دوم بانک؟'") is not None
    kinds = _fetchone("SELECT * FROM questions WHERE kind='tf'")
    assert kinds is not None and (kinds["quality"] or 1) != 0
    user = _fetchone("SELECT xp FROM users WHERE username='student1'")
    assert user["xp"] == 1234


def test_migrations_on_empty_db_twice(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "LOCAL_SQLITE_PATH", str(tmp_path / "empty.db"))
    first = migrations.run_migrations()
    assert first["applied"] == [1]
    second = migrations.run_migrations()
    assert second["applied"] == []
    assert second["from_version"] == second["to_version"] == 1
    cols = db.get_table_columns(db.get_db(), "questions")
    assert {"content_key", "source", "quality", "kind"} <= set(cols)


def test_stamp_meta_postgres_dialect():
    """شاخهٔ PostgreSQL مهر نسخه (بدون سرور PG در تست) ON CONFLICT دارد."""

    class FakeConn:
        _is_sqlite = False

        def __init__(self):
            self.sql = []

        def execute(self, sql, params=()):
            self.sql.append(sql)
            return self

        def fetchone(self):
            return None

    fake = FakeConn()
    migrations.stamp_meta(fake, "k", "v")
    assert any("ON CONFLICT (key) DO UPDATE" in s for s in fake.sql)


# ─── نسخه و سلامت ───────────────────────────────────────────────────────────

def test_api_version_and_health(app):
    client = app.test_client()
    resp = client.get("/api/version")
    assert resp.status_code == 200
    data = resp.get_json()
    assert data["version"] == APP_VERSION
    assert data["content_version"] == CONTENT_VERSION
    assert data["asset_version"] == asset_version()
    assert data["schema_version_applied"] >= 1
    assert data["questions_count"] > 0
    assert data["content_digest"]
    assert data["ready"] is True
    assert "no-store" in resp.headers["Cache-Control"]

    health = client.get("/api/health")
    assert health.status_code == 200
    h = health.get_json()
    assert h["status"] == "ok" and h["ready"] is True
    assert h["database"]["status"] == "ok"
    assert h["version"] == APP_VERSION


# ─── کش‌باستینگ HTML و Service Worker ───────────────────────────────────────

def test_html_assets_are_version_stamped(app):
    client = app.test_client()
    for path in ("/", "/dashboard"):
        resp = client.get(path)
        assert resp.status_code == 200, path
        html = resp.get_data(as_text=True)
        assert "no-cache" in resp.headers["Cache-Control"]
        assert "data-r4-version" in html
        assert f"window.APP_VERSION = '{APP_VERSION}'" in html
        assert "نسخهٔ جدید برنامه آماده است" in html  # توست آپدیت
        asset_urls = re.findall(r"/assets/[^\"'\s<>]+?\.(?:js|css)(?:\?[^\"'\s<>]*)?", html)
        assert asset_urls, path
        for url in asset_urls:
            assert url.endswith(f"?v={asset_version()}"), (path, url)


def test_html_never_304_and_gzip_still_stamped(app):
    client = app.test_client()
    resp = client.get("/", headers={"If-None-Match": '"stale-etag"',
                                     "If-Modified-Since": "Wed, 01 Jan 2020 00:00:00 GMT"})
    assert resp.status_code == 200
    resp = client.get("/dashboard", headers={"Accept-Encoding": "gzip"})
    assert resp.status_code == 200
    raw = resp.get_data()
    if resp.headers.get("Content-Encoding") == "gzip":
        raw = gzip.decompress(raw)
    assert b"data-r4-version" in raw
    assert f"?v={asset_version()}".encode() in raw


def test_lazy_loader_asset_urls_are_restamped(app):
    """lazy_sections.js اسِت‌های بعدی را با ?v= دستی قدیمی لود می‌کند؛
    بدنه‌اش هنگام سرو با هش فعلی بازنویسی می‌شود تا کش قدیمی دور زده شود."""
    client = app.test_client()
    resp = client.get(f"/assets/js/lazy_sections.js?v={asset_version()}")
    assert resp.status_code == 200
    body = resp.get_data(as_text=True)
    urls = re.findall(r"/assets/[^\"'\s<>]+?\.(?:js|css)(?:\?[^\"'\s<>]*)?", body)
    assert urls
    for url in urls:
        assert url.endswith(f"?v={asset_version()}"), url


def test_service_worker_is_stamped_no_store(app):
    client = app.test_client()
    resp = client.get("/sw.js")
    assert resp.status_code == 200
    body = resp.get_data(as_text=True)
    assert f"const VERSION = 'r4-{asset_version()}';" in body
    assert "no-store" in resp.headers["Cache-Control"]
    assert resp.headers["Service-Worker-Allowed"] == "/"
    # کش‌های قدیمی در activate پاک می‌شوند و صفحه از آپدیت خبردار می‌شود
    assert "caches.delete" in body
    assert "UPDATE_READY" in body
