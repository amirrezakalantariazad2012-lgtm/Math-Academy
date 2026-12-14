"""Database cleanup — fresh deploy with single admin account."""
from __future__ import annotations

import logging

from backend.database import (
    ADMIN_FULLNAME,
    ADMIN_GRADE,
    ADMIN_PASSWORD,
    ADMIN_USERNAME,
    get_db,
    hash_password,
    init_db,
    seed_admin_user,
)

logger = logging.getLogger("maintenance")


def _clean_local_db(pwd: str) -> None:
    """Wipe all user-related rows from the local app.db; keep only admin."""
    conn = get_db()
    try:
        for table in (
            "chat_messages",
            "chat_conversations",
            "user_questions",
            "user_app_state",
            "user_sessions",
            "guest_sessions",
            "admin_login_requests",
            "offline_sync_queue",
            "challenge_submissions",
        ):
            try:
                conn.execute(f"DELETE FROM {table}")
            except Exception:
                pass

        conn.execute("DELETE FROM users")
        conn.execute(
            """
            INSERT INTO users(
                fullname, username, password, password_hash, grade, avatar, xp,
                chat_blocked, access_blocked
            ) VALUES (%s, %s, %s, %s, %s, %s, 0, 0, 0)
            """,
            (
                ADMIN_FULLNAME,
                ADMIN_USERNAME,
                _hash_password(admin_password),
                _hash_password(admin_password),
                0,
                None,
            ),
        )
        conn.execute("DELETE FROM app_settings")
        conn.commit()
    finally:
        conn.close()


def prepare_delivery_database(admin_password: str | None = None) -> None:
    """Full reset for delivery: local DB only.

    Keeps the question bank and recreates the single admin account. This makes
    sure no test-user data survives in the local app database.
    """
    init_db()
    pwd = admin_password or ADMIN_PASSWORD

    _clean_local_db(pwd)

    seed_admin_user()


if __name__ == "__main__":
    prepare_delivery_database()
    print(
        f"Database cleaned. Admin: username={ADMIN_USERNAME!r}, "
        f"password={ADMIN_PASSWORD!r}.\n"
        f"Local users were reset."
    )
