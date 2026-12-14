"""Delete user accounts and related local data."""
from __future__ import annotations

import time

try:
    from psycopg2 import OperationalError as PsycopgOperationalError
except ImportError:  # desktop runtime
    class PsycopgOperationalError(Exception):
        pass

from backend.chat_access import find_user_for_block, set_user_access_blocked, _access_block_cache
from backend.database import get_db


def delete_user_account(identifier: str, *, block_first: bool = False, sync_online: bool = False) -> tuple[bool, str, dict | None]:
    user = find_user_for_block(identifier)
    if not user:
        return False, f"کاربر «{identifier}» یافت نشد.", None
    if str(user.get("username") or "").lower() == "admin":
        return False, "امکان حذف حساب ادمین وجود ندارد.", None

    uid = int(user["id"])

    if block_first:
        block_ok, block_msg, blocked_user = set_user_access_blocked(str(uid), True)
        if not block_ok:
            return False, f"قطع دسترسی قبل از حذف ناموفق: {block_msg}", None
        if blocked_user:
            user = blocked_user

    def _safe_del(conn, sql: str, params: tuple, is_pg: bool) -> None:
        if is_pg:
            conn.execute("SAVEPOINT sp_del")
            try:
                conn.execute(sql, params)
                conn.execute("RELEASE SAVEPOINT sp_del")
            except Exception:
                conn.execute("ROLLBACK TO SAVEPOINT sp_del")
        else:
            try:
                conn.execute(sql, params)
            except Exception:
                pass

    last_error: Exception | None = None
    for attempt in range(6):
        conn = get_db()
        is_pg = not getattr(conn, "_is_sqlite", False)
        try:
            conv_rows = conn.execute(
                "SELECT id FROM chat_conversations WHERE user_id = %s", (uid,)
            ).fetchall()
            for row in conv_rows:
                cid = row["id"] if isinstance(row, dict) or hasattr(row, "keys") else row[0]
                _safe_del(conn, "DELETE FROM chat_messages WHERE conversation_id = %s", (cid,), is_pg)

            for tbl, col in (
                ("chat_conversations", "user_id"),
                ("user_questions", "user_id"),
                ("user_app_state", "user_id"),
                ("user_sessions", "user_id"),
                ("auth_sessions", "user_id"),
                ("activity_log", "user_id"),
                ("personal_tasks", "user_id"),
                ("teacher_task_submissions", "student_id"),
                ("teacher_tasks", "teacher_id"),
                ("social_chat_messages", "user_id"),
                ("duel_participants", "user_id"),
                ("duels", "creator_id"),
                ("challenge_submissions", "user_id"),
                ("xp_events", "user_id"),
                ("proof_progress", "user_id"),
                ("topic_mastery", "user_id"),
                ("quiz_attempts", "user_id"),
                ("mistakes", "user_id"),
            ):
                _safe_del(conn, f"DELETE FROM {tbl} WHERE {col} = %s", (uid,), is_pg)

            if is_pg:
                fk_rows = conn.execute(
                    """
                    SELECT conrelid::regclass::text AS tbl, a.attname AS col
                    FROM pg_constraint c
                    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
                    WHERE c.contype = 'f' AND c.confrelid = 'users'::regclass
                    """
                ).fetchall()
                for fk in fk_rows:
                    tname = fk["tbl"] if isinstance(fk, dict) else fk[0]
                    cname = fk["col"] if isinstance(fk, dict) else fk[1]
                    _safe_del(conn, f"DELETE FROM {tname} WHERE {cname} = %s", (uid,), True)

            conn.execute("DELETE FROM users WHERE id = %s", (uid,))
            conn.commit()
            conn.close()
            _access_block_cache.pop(uid, None)
            msg = (
                f"کاربر حذف شد:\n"
                f"{user['fullname']} (@{user['username']}) — ID:{uid}"
            )
            return True, msg, user
        except PsycopgOperationalError as exc:
            last_error = exc
            conn.rollback()
            conn.close()
            if "locked" in str(exc).lower() and attempt < 5:
                time.sleep(0.25 * (attempt + 1))
                continue
            break
        except Exception as exc:
            last_error = exc
            conn.rollback()
            conn.close()
            break

    detail = str(last_error) if last_error else "خطای ناشناخته"
    if "locked" in detail.lower():
        return False, (
            f"دیتابیس قفل است (چند اپ همزمان). دوباره /del {uid} بزنید.\n"
            f"({detail})"
        ), None
    return False, f"خطا در حذف کاربر ID:{uid}. ({detail})", None
