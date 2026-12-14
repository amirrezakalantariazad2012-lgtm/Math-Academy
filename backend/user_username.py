"""تغییر نام کاربری (session-based) — /api/user/username

قواعد: ۳ تا ۲۰ نویسه؛ حروف فارسی یا لاتین، ارقام (فارسی/لاتین) و «_»؛ شروع با حرف؛
یکتایی بدون حساسیت به بزرگی/کوچکی (از نمایند LOWER(username) استفاده می‌شود).
نام‌های رزروشده (admin، guest، معلم/مدیر) قابل انتخاب نیستند.
"""
from __future__ import annotations

import logging
import re

from flask import Blueprint, jsonify, request

from backend.auth_session import current_user_id
from backend.database import get_admin_username, get_db

user_username_bp = Blueprint("user_username", __name__)
logger = logging.getLogger("app.user_username")

USERNAME_MIN_LEN = 3
USERNAME_MAX_LEN = 20
# فقط «حروف» فارسی (نه نشانه‌ها و اعراب بازهٔ عربی) + لاتین + ارقام فارسی/لاتین + «_»
_FA_LETTERS = "\u0621-\u063A\u0641-\u064A\u067E\u0686\u0698\u06A9\u06AF\u06CC"
_USERNAME_RE = re.compile(
    rf"^[A-Za-z{_FA_LETTERS}][A-Za-z0-9\u0660-\u0669\u06F0-\u06F9_{_FA_LETTERS}]{{2,19}}$"
)
_FA_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
RESERVED_USERNAMES = frozenset({"admin", "administrator", "root", "guest", "teacher", "moderator", "مدیر", "معلم", "مهمان"})


def normalize_username(raw) -> str:
    return str(raw or "").strip().replace("\u200c", "").translate(_FA_DIGITS)


def validate_username(username: str) -> str | None:
    """مقدار پاک‌شده را می‌گیرد و در صورت خطا پیام فارسی برمی‌گرداند."""
    if not (USERNAME_MIN_LEN <= len(username) <= USERNAME_MAX_LEN):
        return f"نام کاربری باید بین {USERNAME_MIN_LEN} تا {USERNAME_MAX_LEN} نویسه باشد"
    if not _USERNAME_RE.match(username):
        return "نام کاربری فقط می‌تواند از حروف فارسی/لاتین، عدد و _ ساخته شود و با حرف شروع شود"
    if username.lower() in RESERVED_USERNAMES or username.lower() == get_admin_username().lower():
        return "این نام کاربری رزرو شده است؛ نام دیگری انتخاب کن"
    return None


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
            return jsonify({"success": False, "error": "این نام کاربری قبلاً انتخاب شده؛ نام دیگری امتحان کن"}), 409
        cur = conn.execute("UPDATE users SET username = %s WHERE id = %s", (username, uid))
        if getattr(cur, "rowcount", 1) == 0:
            conn.rollback()
            return jsonify({"success": False, "error": "کاربر یافت نشد"}), 404
        conn.commit()
    except Exception as exc:  #.unique index (race) or DB failure
        try:
            conn.rollback()
        except Exception:
            pass
        name = type(exc).__name__.lower()
        if "unique" in name or "integrity" in name or "duplicate" in name:
            return jsonify({"success": False, "error": "این نام کاربری قبلاً انتخاب شده؛ نام دیگری امتحان کن"}), 409
        logger.exception("change_username failed uid=%s", uid)
        return jsonify({"success": False, "error": "خطا در ذخیره؛ دوباره تلاش کن"}), 500
    finally:
        conn.close()
    return jsonify({"success": True, "username": username, "message": "نام کاربری تغییر کرد"})
