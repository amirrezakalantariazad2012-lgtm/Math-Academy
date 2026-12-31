import json
import re
import threading
from backend.database import get_db, get_upsert_query
from backend.username_rules import validate_fullname


# ─── راند ۴۳: قفل در سطح کاربر — ضد race در خواندن-اصلاح-نوشتن blob ───
# دو درخواست هم‌زمان تکمیل درس، blob را خوانده/نوشته و پیشرفت یکی پاک می‌شد
# (lost update). هر کاربر RLock اختصاصی دارد؛ مسیرهای RMW در app.py آن را می‌گیرند.
_STATE_LOCKS: dict[int, threading.RLock] = {}
_STATE_LOCKS_GUARD = threading.Lock()


def state_lock(user_id) -> threading.RLock:
    """قفل برای رشتهٔ جاری این کاربر — RLock تا فراخوانی تودرتو (save داخل RMW) هم امن باشد."""
    try:
        uid = int(user_id or 0)
    except (TypeError, ValueError):
        uid = 0
    with _STATE_LOCKS_GUARD:
        lock = _STATE_LOCKS.get(uid)
        if lock is None:
            lock = threading.RLock()
            _STATE_LOCKS[uid] = lock
        return lock


def _deep_merge(base: dict, patch: dict) -> dict:
    """ادغام عمیق دیکشنری‌ها — راند ۴۲: ضدکرش.

    اگر base یا patch اصلاً dict نباشد (دادهٔ خراب/قدیمی مثل لیست یا رشته)،
    دیگر ValueError نمی‌گیریم: base نامعتبر → {} و patch نامعتبر → نادیده.
    """
    if not isinstance(base, dict):
        base = {}
    if not isinstance(patch, dict):
        return dict(base)
    result = dict(base)
    for key, value in patch.items():
        if (
            key in result
            and isinstance(result[key], dict)
            and isinstance(value, dict)
        ):
            result[key] = _deep_merge(result[key], value)
        else:
            result[key] = value
    return result


# ─── راند ۴۲: نرمال‌سازی دادهٔ learning — ریشه‌یابی «مسیر یادگیری کار نمی‌کند» ───
# کلاینت‌های قدیمی/آفلاین فرمت‌های دیگری از progress ذخیره کرده‌اند
# (مثلاً True/"done"/لیست). با این داده‌ها:
#   _lesson_state →  AttributeError: 'bool' object has no attribute 'get'
#   _deep_merge   →  ValueError: dictionary update sequence element ...
# و در نتیجه GET /api/learn/curriculum برای همیشه ۵۰۰ می‌شد.
# این نرمال‌ساز «شکل داده» را تعمیر می‌کند — بدون هیچ شناسهٔ هاردکد.

_FA2EN_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
_TRUTHY = ("done", "true", "completed", "1", "passed", "yes", "درست", "بله", "تمام", "پایان")
_FALSY = ("false", "0", "no", "غلط", "خیر", "نادرست", "نه", "هیچ")


def _to_bool(v) -> bool:
    """بولی — رشته‌های ناشناخته False اند (قبلاً هر رشتهٔ غیرخالی True می‌شد و
    گره «completed: no» به‌صورت تکمیل‌شده رندر می‌شد)."""
    if isinstance(v, bool):
        return v
    if isinstance(v, (int, float)):
        return bool(v)
    if isinstance(v, str):
        s = v.strip().lower().translate(_FA2EN_DIGITS)
        if s in _FALSY:
            return False
        return s in _TRUTHY
    return False


def _to_int(v, default: int = 0, lo: int | None = None, hi: int | None = None):
    try:
        if isinstance(v, bool):
            n = int(v)
        elif isinstance(v, (int, float)):
            n = int(round(v))
        else:
            n = int(round(float(str(v).strip().translate(_FA2EN_DIGITS))))
    except (ValueError, TypeError, OverflowError):
        return default
    if lo is not None:
        n = max(lo, n)
    if hi is not None:
        n = min(hi, n)
    return n


def _to_float01(v):
    try:
        f = float(str(v).strip().translate(_FA2EN_DIGITS))
    except (ValueError, TypeError):
        return None
    return round(max(0.0, min(1.0, f)), 3)


def _sanitize_progress_entry(v: dict) -> dict:
    """فیلدهای شناخته‌شدهٔ entry پیشرفت → نوع درست؛ بقیه دست‌نخورده.
    راند ۴۳: قبلاً dict-shaped entry کاملاً عبور می‌کرد و
    {"completed": "no"} / {"stars": "abc"} / {"attempts": "high"} منجر به
    رندر غلط COMPLETED یا ۵۰۰ می‌شد."""
    out = {}
    for k, val in v.items():
        if k in ("completed", "passed"):
            out[k] = _to_bool(val)
        elif k in ("stars", "attempts"):
            n = _to_int(val, default=None, lo=0, hi=(3 if k == "stars" else 9999))
            if n is not None:
                out[k] = n
        elif k in ("bestAccuracy", "accuracy", "score"):
            f = _to_float01(val)
            if f is not None:
                out[k] = f
        else:
            out[k] = val  # completedAt و کلیدهای آزاد
    return out


def _sanitize_progress_entries(progress) -> dict:
    """هر entry از progress → dict سالم (فرمت‌های قدیمی بولی/رشته ارتقا می‌یابند)."""
    if not isinstance(progress, dict):
        return {}
    out = {}
    for k, v in progress.items():
        if isinstance(v, dict):
            out[k] = _sanitize_progress_entry(v)
        elif isinstance(v, bool):
            # فرمت قدیمی: {"g7-u1-l1": true} → تکمیل‌شده
            out[k] = {"completed": bool(v), "passed": bool(v)}
        elif isinstance(v, str):
            done = v.strip().lower() in ("done", "true", "completed", "1", "passed")
            out[k] = {"completed": done, "passed": done}
        # سایر اسکالرهای نامعتبر (int/float/None/لیست) حذف می‌شوند
    return out


def _sanitize_numeric_map(m) -> dict:
    """نقشهٔ عددی (مثل quests.progress) — فقط مقادیر قابل‌تبدیل به عدد."""
    if not isinstance(m, dict):
        return {}
    out = {}
    for k, v in m.items():
        if isinstance(v, bool):
            out[k] = int(v)
        elif isinstance(v, (int, float)):
            out[k] = v
        elif isinstance(v, str):
            try:
                out[k] = int(str(v).strip().translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹", "0123456789")))
            except (ValueError, TypeError):
                continue
        # dict/list نامعتبر → حذف
    return out


def sanitize_learning_state(learning) -> dict:
    """تعمیر شکلِ زیرکلیدهای learning بدون دست‌زدن به معنای داده.

    - progress: هر entry dict (بولی/رشتهٔ قدیمی → dict)
    - quests: dict با progress عددی، ids/claimed لیست
    - topicMastery/skillMastery: dict با مقادیر عددی یا dict
    -gems/dailyGoal/streak/dailyXp: شکل درست
    کلیدهای ناشناخته دست‌نخورده می‌مانند (سازگاری رو‌به‌جلو).
    """
    if not isinstance(learning, dict):
        return {}

    learning["progress"] = _sanitize_progress_entries(learning.get("progress"))

    # mastery ها
    for mkey, allow in (("topicMastery", "dict"), ("skillMastery", "num")):
        m = learning.get(mkey)
        if not isinstance(m, dict):
            learning[mkey] = {}
            continue
        clean = {}
        for k, v in m.items():
            if isinstance(v, dict):
                # راند ۴۳: ورودی dict فقط وقتی سالم که فیلدهای عددی‌اش عددی باشند
                row = {}
                for rk, rv in v.items():
                    if rk in ("elo", "attempts", "correct"):
                        n = _to_int(rv, default=None, lo=0)
                        if n is not None:
                            row[rk] = n
                    else:
                        row[rk] = rv
                clean[k] = row
            elif isinstance(v, (int, float)) and not isinstance(v, bool):
                # راند ۴۳: عددِ خالی topicMastery → {"elo": v} — مصرف‌کنندهٔ get_elo
                # انتظار dict دارد و قبلاً AttributeError/۵۰۰ می‌گرفت
                clean[k] = ({"elo": v} if mkey == "topicMastery" else v)
            elif isinstance(v, bool) and mkey == "skillMastery":
                clean[k] = int(v)
        learning[mkey] = clean

    # quests
    q = learning.get("quests")
    if not isinstance(q, dict):
        if q in (None, "", 0, False):
            q = {}
        else:
            q = {}
    else:
        q["progress"] = _sanitize_numeric_map(q.get("progress"))
        if not isinstance(q.get("ids"), list):
            q["ids"] = []
        if not isinstance(q.get("claimed"), list):
            q["claimed"] = []
    learning["quests"] = q

    # اسکالرها
    for nkey in ("gems", "dailyGoal"):
        v = learning.get(nkey)
        if isinstance(v, bool) or not isinstance(v, (int, float)):
            # راند ۴۳: "12.5" قبلاً → 0 می‌شد (جواهر ناپدید!) — حالا گرد می‌شود
            n = _to_int(v, default=0, lo=0)
            learning[nkey] = n if n is not None else 0
    if not int(learning.get("dailyGoal") or 0):
        learning["dailyGoal"] = 30
    if not isinstance(learning.get("streak"), dict):
        learning["streak"] = {}
    if not isinstance(learning.get("dailyXp"), dict):
        learning["dailyXp"] = {}
    if learning.get("grade") is not None and not isinstance(learning.get("grade"), str):
        learning["grade"] = str(learning.get("grade"))
    return learning


def sanitize_state_blob(state) -> dict:
    """راند ۴۳ — سطح بالای تعمیر: کل blob.

    باگ راند ۴۲: sanitize_learning_state وقتی learning غیر-dict بود {} برمی‌گرداند
    ولی هیچ تماس‌گیرنده‌ای خروجی را نمی‌گرفت → رشتهٔ خراب در DB می‌ماند و
    state.setdefault("learning", {})["grade"] = g کرش TypeError می‌داد →
    GET /api/user/state و /api/learn/curriculum برای همیشه ۵۰۰ (بریک پایدار).
    حالا تعمیر «در جای خود» انجام می‌شود."""
    if not isinstance(state, dict):
        return {}
    learning = state.get("learning")
    if not isinstance(learning, dict):
        keep = {}
        if isinstance(learning, str):
            g = learning.strip().translate(_FA2EN_DIGITS)
            if g in ("7", "8", "9"):
                keep["grade"] = g
        elif isinstance(learning, (int, float)) and not isinstance(learning, bool):
            g = str(int(learning))
            if g in ("7", "8", "9"):
                keep["grade"] = g
        state["learning"] = keep
    try:
        sanitize_learning_state(state["learning"])
    except Exception:
        pass
    return state


def get_user_state(user_id: int) -> dict:
    conn = get_db()
    try:
        row = conn.execute(
            "SELECT state_json FROM user_app_state WHERE user_id = %s",
            (user_id,),
        ).fetchone()
        if not row or not row["state_json"]:
            # راند ۷: حتی بدون state، پایهٔ کاربر از جدول users برمی‌گردد تا
            # پنل‌های تازه (دستگاه دیگر) هم پایهٔ درست را ببینند.
            return {"learning": {"grade": _users_grade(user_id)}}
        state = json.loads(row["state_json"])
    except (json.JSONDecodeError, TypeError):
        return {"learning": {"grade": _users_grade(user_id)}}
    finally:
        conn.close()
    # راند ۷: اگر state پایهٔ تحصیلی ندارد، از users.grade پُر کن —
    # تا تغییر پایه روی «همهٔ پنل‌ها و همهٔ دستگاه‌ها» اعمال شود.
    # راند ۴۳: همهٔ تعمیرها از sanitize_state_blob (برای state) — نه برای learningِ جدا
    if not isinstance(state, dict):
        state = {}
    learning = state.get("learning") if isinstance(state, dict) else None
    if not isinstance(learning, dict) or not learning.get("grade"):
        g = _users_grade(user_id)
        if g:
            state.setdefault("learning", {})["grade"] = g
    # راند ۴۲/۴۳: تعمیر شکل داده هنگام خواندن — state خرابِ موجود در DB هم امن می‌شود
    sanitize_state_blob(state)
    return state


def _users_grade(user_id: int) -> str:
    """پایهٔ تحصیلی کاربر از جدول users (۷/۸/۹ یا رشتهٔ خالی)."""
    try:
        conn = get_db()
        try:
            row = conn.execute("SELECT grade FROM users WHERE id = %s", (user_id,)).fetchone()
        finally:
            conn.close()
        g = str((row or {}).get("grade") or "").strip().translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹", "0123456789"))
        return g if g in ("7", "8", "9") else ""
    except Exception:
        return ""


def save_user_state(user_id: int, state: dict, *, sync_remote: bool = True) -> dict:
    # راند ۴۲/۴۳: تعمیر شکل داده هنگام نوشتن — دیگر هیچ blob خرابی ذخیره نمی‌شود
    if not isinstance(state, dict):
        state = {}
    sanitize_state_blob(state)
    payload = json.dumps(state or {}, ensure_ascii=False)
    conn = get_db()
    try:
        # راند ۴۳: بخش نوشتن داخل قفل کاربر — شمارندهٔ version دیگر دوباره نمی‌پرد
        with state_lock(user_id):
            current = conn.execute(
                "SELECT version FROM user_app_state WHERE user_id = %s",
                (user_id,),
            ).fetchone()
            next_version = 1
            if current and current.get('version') is not None:
                next_version = int(current['version']) + 1

            query = get_upsert_query(
                conn,
                "INSERT OR REPLACE INTO user_app_state(user_id, state_json, updated_at, version) VALUES (%s, %s, CURRENT_TIMESTAMP, %s)",
                "INSERT INTO user_app_state(user_id, state_json, updated_at, version) VALUES (%s, %s, CURRENT_TIMESTAMP, %s) ON CONFLICT(user_id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at, version = excluded.version",
            )
            conn.execute(query, (user_id, payload, next_version))
            conn.commit()
        saved = state
        if sync_remote:
            _after_state_saved(user_id)
        return saved
    finally:
        conn.close()


def _after_state_saved(user_id: int) -> None:
    try:
        from backend.runtime_mode import is_server_runtime
        if not is_server_runtime():
            from backend.offline_sync import enqueue
            enqueue('sync_user_state', {}, user_id)
    except Exception:
        pass


def merge_user_state(user_id: int, patch: dict, *, sync_remote: bool = True, protect: bool = True) -> dict:
    """ادغام پچ — راند ۴۳: protect=True (پیش‌فرض) کلیدهای server-owned و grade را
    با برتریٔ سرور ادغام می‌کند؛ قبلاً PATCH کلاینت مستقیم progress می‌نوشت و
    گره‌ای بدون هیچ درسی COMPLETED می‌شد (دور زدن قفل).
    فقط مسیرهای داخلیِ سرور (مثل update_user_profile برای grade) protect=False می‌دهند."""
    with state_lock(user_id):
        current = get_user_state(user_id)
        patch = patch if isinstance(patch, dict) else {}
        if protect:
            patch = dict(patch)
            pl = patch.get("learning")
            if isinstance(pl, dict):
                pl = dict(pl)
                cur_learning = current.get("learning") if isinstance(current.get("learning"), dict) else {}
                for key in _SERVER_OWNED_LEARNING_KEYS:
                    if key in pl:
                        client_val = pl.get(key)
                        server_val = cur_learning.get(key)
                        pl[key] = _server_authoritative_value(client_val, server_val)
                # راند ۵۴: دفتر اشتباه‌ها (list) فقط سمت سرور نوشته می‌شود
                if "mistakeLog" in pl:
                    pl["mistakeLog"] = cur_learning.get("mistakeLog") or []
                for key in _SERVER_OWNED_STATE_KEYS:
                    if key in pl and key in cur_learning:
                        pl[key] = _server_owned_state_value(pl.get(key), cur_learning.get(key))
                # grade: مرجع سرور (users.grade) — پچ کلاینت فقط وقتی سرور پایه ندارد
                if "grade" in pl:
                    pl["grade"] = cur_learning.get("grade") or pl.get("grade")
                patch["learning"] = pl
        merged = _deep_merge(current, patch)
        return save_user_state(user_id, merged, sync_remote=sync_remote)


# ─── راند ۴۰: کلیدهای «مالکیت سرور» ───
# این زیرکلیدهای learning فقط توسط اندپوینت‌های تکمیل (درس/آزمون واحد/تطبیقی)
# نوشته می‌شوند. کلاینت یک blob کامل PUT می‌کند که ممکن است کهنه باشد؛
# اگر کورکورانه جایگزین شود، «تکمیل درس/آزمون» پاک و مرحلهٔ بعد دوباره قفل می‌شود
# (باگ اصلی گزارش‌شدهٔ کاربر: Unlock نمی‌شود). پس سرور برای این کلیدها ارجاع است.
_SERVER_OWNED_LEARNING_KEYS = (
    "progress",
    "placement",
    "failedAttempts",
    "adaptiveLessons",
    "topicMastery",
    "skillMastery",
)


def _server_authoritative_value(client_val, server_val) -> dict:
    """راند ۴۳ — مرجعِ مطلق سرور برای کلیدهای server-owned:
    فقط کلیدهایی که سمت سرور هم هستند حفظ می‌شوند (تداخل → نسخهٔ سرور).
    کلیدهای «فقط-کلاینت» حذف می‌شوند — قبلاً اجتماعِ کورکورانه اجازه می‌داد
    کلاینت با PATCH/PUT مستقیم برای درسی که هرگز انجام نداده entry جعل کند و
    گره COMPLETED / یونیت بعدی باز شود (دور زدن کل زنجیرهٔ قفل)."""
    if not isinstance(server_val, dict):
        return {}
    client_dict = client_val if isinstance(client_val, dict) else {}
    out = {}
    for k, sv in server_val.items():
        cv = client_dict.get(k)
        if isinstance(sv, dict) and isinstance(cv, dict):
            out[k] = _deep_merge(cv, sv)  # تداخل فیلدی → سرور
        else:
            out[k] = sv
    return out


_SERVER_OWNED_STATE_KEYS = ("streak", "dailyXp")


def _server_owned_state_value(client_val, server_val) -> dict:
    """راند ۵۳ — کلیدهای تازه‌نوشتهٔ سرور (استریک، XP امروز).

    سرور این‌ها را می‌نویسد؛ PUT کلاینت با state کهنه نبایدشان پاک کند.
    مقدار خالی سرور، مقدار موجود کلاینت را از بین نمی‌برد (دادهٔ قدیمی)."""
    if isinstance(server_val, dict) and server_val:
        return server_val
    if isinstance(client_val, dict):
        return client_val
    return server_val if isinstance(server_val, dict) else {}


def _protect_full_state(server_state: dict, client_state: dict) -> dict:
    """Blob کامل کلاینت + حفظ پیشرفتِ نوشته‌شدهٔ سرور.

    قانون عمومی (نه هاردکد کاربر خاص):
    - برای کلیدهای server-owned: مرجع سرور (راند ۴۳ — ضد جعل پیشرفت).
    - grade: users.grade منبع حقیقت است (update_user_profile آن را با blob
      همگام می‌کند)؛ blob کهنهٔ دستگاه دیگر نباید پایه را برگرداند.
    """
    merged = _deep_merge({}, client_state or {})
    # راند ۴۴: quizHistory و activityLog فقط سمت سرور نوشته می‌شوند (ثبت آزمون) —
    # PUT بعدی کلاینت (state کهنه) نباید آن‌ها را پاک کند. merge = اجتماع با
    # ترتیب زمانی (سرور آخرین نوشته‌ها را دارد).
    for _root_key in ("quizHistory", "activityLog"):
        _srv = (server_state or {}).get(_root_key)
        _cli = merged.get(_root_key)
        if isinstance(_srv, list) and isinstance(_cli, list):
            merged[_root_key] = _srv + [x for x in _cli if x not in _srv]
        elif isinstance(_srv, list):
            merged[_root_key] = _srv
    server_learning = (server_state or {}).get("learning") or {}
    if not isinstance(server_learning, dict):
        return merged
    learning_out = merged.get("learning")
    if not isinstance(learning_out, dict):
        learning_out = {}
        merged["learning"] = learning_out
    for key in _SERVER_OWNED_LEARNING_KEYS:
        server_val = server_learning.get(key)
        if isinstance(server_val, dict):
            client_val = learning_out.get(key)
            learning_out[key] = _server_authoritative_value(client_val, server_val)
    if isinstance(server_learning.get("mistakeLog"), list):
        learning_out["mistakeLog"] = server_learning["mistakeLog"]
    for key in _SERVER_OWNED_STATE_KEYS:
        if key in server_learning:
            learning_out[key] = _server_owned_state_value(learning_out.get(key), server_learning.get(key))
    if server_learning.get("grade"):
        learning_out["grade"] = server_learning["grade"]
    return merged


def save_full_state_protected(user_id: int, client_state: dict, *, sync_remote: bool = True) -> dict:
    """ذخیرهٔ PUT کامل کلاینت بدون پاک‌کردن پیشرفتِ سمت سرور (رفع race/clobber)."""
    with state_lock(user_id):
        server_state = get_user_state(user_id)
        merged = _protect_full_state(server_state, client_state)
        # راند ۴۲/۴۳: نرمال‌سازی نهایی learning (progress قدیمی بولی/رشته → dict و ...)
        sanitize_state_blob(merged)
        return save_user_state(user_id, merged, sync_remote=sync_remote)


def get_user_profile(user_id: int) -> dict | None:
    conn = get_db()
    try:
        row = conn.execute(
            "SELECT id, fullname, username, grade, xp, avatar, is_sampad FROM users WHERE id = %s",
            (user_id,),
        ).fetchone()
        if not row:
            return None
        return {
            "id": row["id"],
            "fullname": row["fullname"],
            "username": row["username"],
            "grade": row["grade"],
            "xp": row["xp"],
            "avatar": row["avatar"],
            # راند ۲۴: فلگ سمپاد
            "is_sampad": bool(int(row["is_sampad"] or 0)),
        }
    finally:
        conn.close()


def update_user_profile(user_id: int, data: dict) -> tuple[dict | None, str | None]:
    conn = get_db()
    try:
        row = conn.execute("SELECT id FROM users WHERE id = %s", (user_id,)).fetchone()
        if not row:
            return None, "کاربر یافت نشد"

        fullname, fn_err = validate_fullname(data.get("fullname"))
        if fn_err:
            return None, fn_err
        grade = (data.get("grade") or "").strip()

        # «مهمان» نام واقعی نیست؛ حساب مهمان با ورود باید نام خودش را انتخاب کند.
        # فاصله، نیم‌فاصله، تب و نویسه‌های نامرئی نادیده گرفته می‌شوند («مه مان» هم رد می‌شود).
        _guest_probe = re.sub(
            r"[\s\u200b\u200c\u200d\u200e\u200f\ufeff\u00a0\u0640\u202a-\u202e\u2066-\u2069]+",
            "",
            str(fullname),
        ).lower()
        if _guest_probe in ("مهمان", "کاربرمهمان", "guest"):
            return None, "نام «مهمان» قابل ذخیره نیست؛ لطفاً نام و نام خانوادگی واقعی خود را وارد کنید"
        if not grade:
            return None, "پایه تحصیلی الزامی است"

        # راند ۷: فقط پایه‌های کتاب درسی مجازند (۷/۸/۹ — با نرمال‌سازی ارقام فارسی).
        # این جلوی پایه‌های بالاتر (۱۰/۱۱/۱۲) و مقادیر دلخواه را می‌گیرد.
        _FA2EN = str.maketrans("۰۱۲۳۴۵۶۷۸۹", "0123456789")
        grade_latin = grade.translate(_FA2EN)
        if grade_latin not in ("7", "8", "9"):
            return None, "پایه تحصیلی باید هفتم، هشتم یا نهم باشد"
        grade = grade_latin

        avatar_val = data.get("avatar")
        if avatar_val and len(str(avatar_val)) > 200_000:
            return None, "حجم عکس پروفایل بیش از حد مجاز است (حداکثر ۲۰۰ کیلوبایت)"
        # 5.3: avatar must be a safe data-URI or a local /assets path —
        # never an arbitrary URL/HTML/JS payload.
        if avatar_val:
            if not re.match(r"^(data:image/(png|jpeg|jpg|webp);base64,|/assets/|assets/)", str(avatar_val)):
                return None, "قالب عکس پروفایل معتبر نیست"

        # راند ۲۴: وضعیت سمپاد (اختیاری در درخواست؛ مقدار قبلی حفظ می‌شود)
        sampad_val = data.get("is_sampad")
        if sampad_val is not None:
            is_sampad = 1 if (sampad_val in (True, 1, "1", "true", "True")) else 0
        else:
            try:
                prow = conn.execute("SELECT is_sampad FROM users WHERE id = %s", (user_id,)).fetchone()
                is_sampad = int(prow["is_sampad"] or 0) if prow else 0
            except (KeyError, IndexError, TypeError):
                is_sampad = 0

        if data.get("clear_avatar"):
            conn.execute(
                "UPDATE users SET fullname = %s, grade = %s, avatar = NULL, is_sampad = %s WHERE id = %s",
                (fullname, grade, is_sampad, user_id),
            )
        elif "avatar" in data:
            conn.execute(
                "UPDATE users SET fullname = %s, grade = %s, avatar = %s, is_sampad = %s WHERE id = %s",
                (fullname, grade, data.get("avatar") or None, is_sampad, user_id),
            )
        else:
            conn.execute(
                "UPDATE users SET fullname = %s, grade = %s, is_sampad = %s WHERE id = %s",
                (fullname, grade, is_sampad, user_id),
            )
        conn.commit()
        # راند ۷: پایه در user_app_state هم همگام شود تا تغییر پایه
        # روی همهٔ پنل‌ها (مسیر، کتاب، آزمون، خانه) بلافاصله اعمال شود.
        # راند ۴۳: protect=False — این تنها مسیر مجاز نوشتن grade از سمت کلاینت است
        try:
            merge_user_state(
                user_id,
                {"learning": {"grade": grade}, "profile": {"grade": grade}},
                sync_remote=False,
                protect=False,
            )
        except Exception:
            pass
        return get_user_profile(user_id), None
    finally:
        conn.close()


def change_user_password(user_id: int, current: str, new_password: str) -> str | None:
    from backend.database import hash_password, verify_user_password

    if not current or not new_password:
        return "رمز فعلی و جدید الزامی است"
    if len(new_password) < 5:
        return "رمز جدید باید حداقل ۵ کاراکتر باشد"
    if len(new_password) > 128:
        return "رمز جدید نباید بیشتر از ۱۲۸ کاراکتر باشد"
    if new_password == current:
        return "رمز جدید باید با رمز فعلی متفاوت باشد"

    conn = get_db()
    try:
        row = conn.execute(
            "SELECT * FROM users WHERE id = %s",
            (user_id,),
        ).fetchone()
        if not row:
            return "کاربر یافت نشد"
        ok, _needs_upgrade = verify_user_password(row, current)
        if not ok:
            return "رمز عبور فعلی اشتباه است"
        new_hash = hash_password(new_password)
        conn.execute(
            "UPDATE users SET password = %s, password_hash = %s WHERE id = %s",
            (new_hash, new_hash, user_id),
        )
        conn.commit()
        return None
    finally:
        conn.close()


def user_is_sampad(user_id: int | None) -> bool:
    """راند ۲۴ — آیا این کاربر دانش‌آموز سمپاد است؟ (فلگ users.is_sampad)"""
    if not user_id:
        return False
    try:
        conn = get_db()
        try:
            row = conn.execute(
                "SELECT COALESCE(is_sampad, 0) AS is_sampad FROM users WHERE id = %s",
                (user_id,),
            ).fetchone()
            return bool(int(row["is_sampad"] or 0)) if row else False
        finally:
            conn.close()
    except Exception:
        return False
