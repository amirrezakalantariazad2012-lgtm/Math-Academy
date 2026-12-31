"""مهاجرت‌های خودکار و idempotent اسکیما — SQLite و PostgreSQL (راند ۴).

چرا این ماژول هست؟ قبلاً اسکیما فقط با ``CREATE TABLE IF NOT EXISTS`` و
افزودن ستون‌های پراکنده در ``init_db``/``ensure_*_schema`` ساخته می‌شد و
هیچ رکوردی از «دیتابیس روی کدام نسخه است» وجود نداشت؛ روی سرور نمی‌شد
فهمید آپدیت واقعاً اعمال شده یا نه.

قواعد:
* هر مهاجرت شمارهٔ یکتا و نام دارد، فقط **افزودنی** است (جدول/ستون/ایندکس
  تازه؛ هرگز DROP یا تغییر مخرب) و در تراکنش خودش اجرا و در جدول
  ``schema_migrations`` ثبت می‌شود.
* اجرای دوباره بی‌خطر است: مهاجرتِ ثبت‌شده رد می‌شود و خود DDL هم
  ``IF NOT EXISTS``/چک ستون دارد، پس حتی اگر جدول ثبت پاک شده باشد،
  اجرای مجدد خرابی نمی‌سازد.
* هنگام استارت‌آپ (``backend/startup.py``) بعد از ``init_db`` صدا زده
  می‌شود؛ برای اجرای دستی/دیپلوی: ``python3 -m backend.migrations``.
* مهاجرت تازه = یک تابع + یک ردیف در ``MIGRATIONS`` + بالا بردن
  ``SCHEMA_VERSION`` در ``backend/version.py``.
"""
from __future__ import annotations

import hashlib
import logging
import re

from backend.database import get_db, get_table_columns, is_sqlite
from backend.version import APP_VERSION, CONTENT_VERSION, SCHEMA_VERSION

logger = logging.getLogger("backend.migrations")

# کلیدهای مهرِ نسخه در جدول app_settings (key/value موجود پروژه).
META_SCHEMA_VERSION = "meta.schema_version"
META_APP_VERSION = "meta.app_version"
META_CONTENT_VERSION = "meta.content_version"
META_LAST_MIGRATED_AT = "meta.last_migrated_at"


# ─── ابزارهای مشترک ─────────────────────────────────────────────────────────

def ensure_table_app_settings(conn) -> None:
    conn.execute(
        "CREATE TABLE IF NOT EXISTS app_settings(key TEXT PRIMARY KEY, value TEXT NOT NULL)"
    )


def ensure_column(conn, table: str, column: str, definition: str) -> bool:
    """افزودن ستون اگر نیست. True یعنی ستون تازه ساخته شد."""
    if column in get_table_columns(conn, table):
        return False
    # نام جدول/ستون فقط از کد خودمان می‌آید، نه از ورودی کاربر.
    conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")
    logger.info("migration: added column %s.%s", table, column)
    return True


def ensure_index(conn, name: str, table: str, columns: str, *, unique: bool = False,
                 where: str = "") -> bool:
    """ساخت ایندکس اگر نیست؛ شکستِ ایندکس یکتا (دادهٔ تکراری قدیمی) کشنده نیست."""
    sql = (f"CREATE {'UNIQUE ' if unique else ''}INDEX IF NOT EXISTS {name} "
           f"ON {table}({columns})")
    if where:
        sql += f" WHERE {where}"
    # SAVEPOINT: اگر ایندکس یکتا به‌خاطر دادهٔ تکراری قدیمی شکست خورد،
    # در PostgreSQL کل تراکنش مهاجرت خراب نمی‌شود و بقیهٔ مهاجرت می‌ماند.
    try:
        conn.execute("SAVEPOINT sp_ensure_index")
    except Exception:
        pass
    try:
        conn.execute(sql)
        try:
            conn.execute("RELEASE SAVEPOINT sp_ensure_index")
        except Exception:
            pass
        return True
    except Exception as exc:
        try:
            conn.execute("ROLLBACK TO SAVEPOINT sp_ensure_index")
            conn.execute("RELEASE SAVEPOINT sp_ensure_index")
        except Exception:
            try:
                conn.rollback()
            except Exception:
                pass
        logger.warning("migration: index %s not created (%s); continuing", name, exc)
        return False


def stamp_meta(conn, key: str, value: str) -> None:
    """نوشتن مهر نسخه در app_settings (upsert سازگار با هر دو دیتابیس)."""
    ensure_table_app_settings(conn)
    if is_sqlite(conn):
        conn.execute(
            "INSERT OR REPLACE INTO app_settings(key, value) VALUES (%s, %s)",
            (key, str(value)),
        )
    else:
        conn.execute(
            "INSERT INTO app_settings(key, value) VALUES (%s, %s) "
            "ON CONFLICT (key) DO UPDATE SET value = excluded.value",
            (key, str(value)),
        )


def read_meta(conn, key: str) -> str | None:
    try:
        ensure_table_app_settings(conn)
        row = conn.execute(
            "SELECT value FROM app_settings WHERE key = %s", (key,)
        ).fetchone()
    except Exception:
        try:
            conn.rollback()
        except Exception:
            pass
        return None
    if not row:
        return None
    value = row["value"] if isinstance(row, dict) else row[0]
    return str(value) if value is not None else None


_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")


def normalize_question_text(text: str) -> str:
    """نرمال‌سازی متن سؤال برای کلید طبیعی (همان منطق dedupe در seed)."""
    return re.sub(r"\s+", " ", str(text or "").translate(_DIGITS)).strip().lower()


def content_key_for(topic_id, text: str) -> str:
    """کلید طبیعی پایدار سؤال: مبحث + متن نرمال‌شده.

    با این کلید، سیدِ نسخهٔ تازه همان ردیف قبلی را update می‌کند (id و
    ارجاع‌های پیشرفت/آزمون حفظ می‌شود) و سؤال تازه insert می‌شود.
    """
    raw = f"{int(topic_id)}|{normalize_question_text(text)}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


# ─── مهاجرت‌ها ──────────────────────────────────────────────────────────────

def _m001_content_sync_columns(conn) -> None:
    """ستون‌های لازم برای سیدِ upsert و مهر نسخه (راند ۴)."""
    ensure_table_app_settings(conn)
    # questions ممکن است روی دیتابیس خیلی قدیمی هنوز نباشد؛ init_db قبل از
    # ما صدا زده می‌شود، ولی برای اجرای مستقلِ migrations هم امن باشیم.
    serial_pk = ("INTEGER PRIMARY KEY AUTOINCREMENT" if is_sqlite(conn)
                 else "BIGSERIAL PRIMARY KEY")
    conn.execute(
        f"CREATE TABLE IF NOT EXISTS topics(id INTEGER PRIMARY KEY, title TEXT NOT NULL)"
    )
    conn.execute(
        f"""CREATE TABLE IF NOT EXISTS questions(
            id {serial_pk},
            topic_id INTEGER NOT NULL,
            number_in_topic INTEGER,
            difficulty TEXT,
            text TEXT NOT NULL,
            options TEXT NOT NULL,
            correct TEXT NOT NULL,
            explanation TEXT,
            qtype TEXT DEFAULT '',
            hint TEXT DEFAULT '',
            quality INTEGER DEFAULT 1
        )"""
    )
    # کلید طبیعی سؤال برای upsert بدون حذف (حفظ id و پیشرفت کاربر).
    ensure_column(conn, "questions", "content_key", "TEXT")
    # منشأ ردیف: 'bank' = سید بانک سؤال؛ خالی = قدیمی/سایر سیدها (kinds).
    # فقط ردیف‌های 'bank' که از بانک تازه حذف شده‌اند بازنشسته می‌شوند.
    ensure_column(conn, "questions", "source", "TEXT DEFAULT ''")
    ensure_column(conn, "questions", "quality", "INTEGER DEFAULT 1")
    ensure_column(conn, "questions", "qtype", "TEXT DEFAULT ''")
    ensure_column(conn, "questions", "hint", "TEXT DEFAULT ''")
    ensure_column(conn, "questions", "explanation", "TEXT")
    ensure_column(conn, "questions", "kind", "TEXT DEFAULT ''")
    ensure_column(conn, "questions", "learning_objective", "TEXT DEFAULT ''")
    ensure_column(conn, "questions", "figure", "TEXT DEFAULT ''")
    # بک‌فیل کلید برای ردیف‌های قدیمی تا سید اول بعد از آپدیت، همان
    # ردیف‌ها را بشناسد و تکراری نسازد.
    rows = conn.execute(
        "SELECT id, topic_id, text FROM questions "
        "WHERE content_key IS NULL OR content_key = ''"
    ).fetchall()
    updates = [
        (content_key_for(row["topic_id"], row["text"]), row["id"])
        for row in rows
    ]
    if updates:
        conn.executemany(
            "UPDATE questions SET content_key = %s WHERE id = %s", updates
        )
        logger.info("migration: backfilled content_key for %d questions", len(updates))
    ensure_index(conn, "idx_questions_content_key", "questions", "content_key")
    # یکتایی کلید طبیعی؛ اگر دادهٔ قدیمی تکراری داشته باشد، فقط هشدار
    # می‌دهیم و سید با نگاشت در حافظه کارش را درست انجام می‌دهد.
    ensure_index(
        conn, "uq_questions_topic_content_key", "questions",
        "topic_id, content_key", unique=True,
        where="content_key IS NOT NULL AND content_key <> ''",
    )
    ensure_index(conn, "idx_questions_topic_source", "questions", "topic_id, source")


# (شماره، نام، تابع) — فقط به انتها اضافه کنید؛ شماره‌ها هرگز عوض نشوند.
MIGRATIONS: list[tuple[int, str, object]] = [
    (1, "content_sync_columns", _m001_content_sync_columns),
]

assert MIGRATIONS[-1][0] == SCHEMA_VERSION, (
    "SCHEMA_VERSION در backend/version.py باید با آخرین مهاجرت یکی باشد"
)


# ─── اجرا ───────────────────────────────────────────────────────────────────

def _ensure_migrations_table(conn) -> None:
    conn.execute(
        """CREATE TABLE IF NOT EXISTS schema_migrations(
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )"""
    )
    conn.commit()


def applied_versions(conn) -> set[int]:
    _ensure_migrations_table(conn)
    rows = conn.execute("SELECT version FROM schema_migrations").fetchall()
    return {int(row["version"]) for row in rows}


def get_schema_version(conn=None) -> int:
    """نسخهٔ اسکیمای اعمال‌شده روی دیتابیس (۰ یعنی هنوز هیچ مهاجرت)."""
    own = conn is None
    if own:
        conn = get_db()
    try:
        versions = applied_versions(conn)
        return max(versions) if versions else 0
    finally:
        if own:
            conn.close()


def run_migrations(conn=None) -> dict:
    """اجرای مهاجرت‌های اعمال‌نشده + مهر نسخه. idempotent و امن برای تکرار.

    برمی‌گرداند: {from_version, to_version, applied: [شماره‌ها]}.
    """
    own = conn is None
    if own:
        conn = get_db()
    try:
        done = applied_versions(conn)
        from_version = max(done) if done else 0
        applied: list[int] = []
        for version, name, fn in MIGRATIONS:
            if version in done:
                continue
            logger.info("migration: applying v%d %s", version, name)
            try:
                fn(conn)  # type: ignore[operator]
                conn.execute(
                    "INSERT INTO schema_migrations(version, name) VALUES (%s, %s)",
                    (version, name),
                )
                conn.commit()
            except Exception:
                conn.rollback()
                logger.exception("migration v%d %s FAILED", version, name)
                raise
            applied.append(version)
        # مهر نسخه همیشه تازه می‌شود تا /api/version حقیقت را نشان دهد،
        # حتی وقتی مهاجرتی برای اجرا نبوده (فقط کد آپدیت شده).
        stamp_meta(conn, META_SCHEMA_VERSION, str(SCHEMA_VERSION))
        stamp_meta(conn, META_APP_VERSION, APP_VERSION)
        stamp_meta(conn, META_CONTENT_VERSION, CONTENT_VERSION)
        if is_sqlite(conn):
            stamp_meta(conn, META_LAST_MIGRATED_AT, _now_sqlite(conn))
        else:
            row = conn.execute("SELECT NOW() AS ts").fetchone()
            stamp_meta(conn, META_LAST_MIGRATED_AT, str(row["ts"]))
        conn.commit()
        result = {
            "from_version": from_version,
            "to_version": SCHEMA_VERSION,
            "applied": applied,
        }
        logger.info("migrations done: %s", result)
        return result
    finally:
        if own:
            conn.close()


def _now_sqlite(conn) -> str:
    row = conn.execute("SELECT CURRENT_TIMESTAMP AS ts").fetchone()
    return str(row["ts"])


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    from backend.database import init_db

    init_db()
    print(run_migrations())
