"""تغییر نام کاربری (session-based) — /api/user/username

قواعد هم‌تراز با username_rules.py: ۳ تا ۳۲ نویسهٔ لاتین، ارقام و «_ . -»؛
یکتایی بدون حساسیت به بزرگی/کوچکی (نمایهٔ یکتای LOWER(username)).
نام‌های رزروشده (admin، guest، معلم/مدیر) قابل انتخاب نیستند.
"""
from __future__ import annotations

import logging

from flask import Blueprint, jsonify, request

from backend.auth_session import current_user_id
from backend.database import get_db
from backend.username_rules import (
    RESERVED_USERNAMES,
    normalize_username,
    validate_username as _validate_username_rules,
)

user_username_bp = Blueprint("user_username", __name__)
logger = logging.getLogger("app.user_username")


def validate_username(username: str) -> str | None:
    """مقدار پاک‌شده را می‌گیرد و در صورت خطا پیام فارسی برمی‌گرداند."""
    ok, err = _validate_username_rules(username, check_reserved=True)
    return None if ok else err


@user_username_bp.route("/api/user/username", methods=["POST", "PUT"])
def change_username():
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    data = request.get_json(silent=True) or {}
    username = normalize_username(data.get("username"))
    if not username:
        return jsonify({"success": False, "error": "نام کاربری الزامی است"}), 400
    err = validate_username(username)
    if err:
        return jsonify({"success": False, "error": err}), 400

    conn = get_db()
    try:
        me = conn.execute("SELECT id, username, role FROM users WHERE id = %s", (uid,)).fetchone()
        if not me:
            return jsonify({"success": False, "error": "کاربر یافت نشد"}), 404
        if str(me["username"] or "").lower() in ("guest", "مهمان"):
            return jsonify({"success": False, "error": "حساب مهمان نام کاربری ندارد؛ اول وارد حساب خودت شو"}), 403
        if str(me["username"] or "") == username:
            return jsonify({"success": True, "username": username, "message": "نام کاربری تغییری نکرد"})
        other = conn.execute(
            "SELECT id FROM users WHERE LOWER(username) = LOWER(%s) AND id <> %s",
            (username, uid),
        ).fetchone()
        if other:
            return jsonify({"success": False, "error": "این نام کاربری قبلاً ثبت شده است؛ نام دیگری انتخاب کنید"}), 409
        cur = conn.execute("UPDATE users SET username = %s WHERE id = %s", (username, uid))
        if getattr(cur, "rowcount", 1) == 0:
            conn.rollback()
            return jsonify({"success": False, "error": "کاربر یافت نشد"}), 404
        conn.commit()
    except Exception as exc:  # unique index (race) or DB failure
        try:
            conn.rollback()
        except Exception:
            pass
        name = type(exc).__name__.lower()
        msg = str(exc).lower()
        if "unique" in name or "integrity" in name or "duplicate" in name or "unique" in msg:
            return jsonify({"success": False, "error": "این نام کاربری قبلاً ثبت شده است؛ نام دیگری انتخاب کنید"}), 409
        logger.exception("change_username failed uid=%s", uid)
        return jsonify({"success": False, "error": "خطا در ذخیره؛ دوباره تلاش کن"}), 500
    finally:
        conn.close()
    return jsonify({"success": True, "username": username, "message": "نام کاربری تغییر کرد"})
