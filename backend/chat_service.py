"""Chat conversations and messages — per-user persistence."""
from __future__ import annotations

import logging
from datetime import datetime, timezone

logger = logging.getLogger("chat.service")

from backend.chat_ai import generate_ai_reply
from backend.chat_access import count_user_chat_messages, is_chat_allowed
from backend.chat_limits import check_chat_rate_limit, resolve_effective_device_id
from backend.user_device import resolve_device_fingerprint
from backend.database import get_db, get_insert_id

MAX_TITLE_LEN = 48


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _normalize_device_id(device_id: str | None) -> str:
    return resolve_device_fingerprint(device_id=device_id)


def _row_to_conv(row) -> dict:
    return {
        "id": row["id"],
        "user_id": row["user_id"],
        "title": row["title"],
        "device_id": row["device_id"] if "device_id" in row.keys() else None,
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def _row_to_msg(row) -> dict:
    out = {
        "id": row["id"],
        "conversation_id": row["conversation_id"],
        "role": row["role"],
        "content": row["content"],
        "created_at": row["created_at"],
    }
    if "attachment" in row.keys() and row["attachment"]:
        out["attachment"] = row["attachment"]
    if "meta_json" in row.keys() and row["meta_json"]:
        try:
            import json
            out["meta"] = json.loads(row["meta_json"])
        except Exception:
            out["meta"] = {}
    if not out.get("attachment") and out.get("meta", {}).get("generated_image"):
        out["attachment"] = out["meta"]["generated_image"]
    return out


def _validate_attachment(data_url: str | None) -> str | None:
    if not data_url:
        return None
    raw = str(data_url).strip()
    # Raster images only (no SVG — scriptable), bounded size. The payload
    # cap in app.py is 2MB; a chat photo needs far less.
    if not raw.startswith(("data:image/png;base64,", "data:image/jpeg;base64,",
                            "data:image/webp;base64,", "data:image/gif;base64,")):
        raise ValueError("فقط فایل تصویر مجاز است.")
    if len(raw) > 1_400_000:
        raise ValueError("حجم تصویر پیوست بیش از حد مجاز است.")
    return raw


def _owns_conversation(
    conn,
    user_id: int,
    conversation_id: int,
    device_id: str | None = None,
) -> bool:
    # R5 IDOR fix: ownership is the account ONLY. The old device-fingerprint
    # fallback let any signed-in user who supplied the victim's (client-
    # generated, low-entropy, shared-school-PC) device_id read/send/rename
    # another student's conversations. Chat routes require a session, so
    # no guest flow needs the fallback. device_id remains a rate-limit key.
    row = conn.execute(
        "SELECT id, user_id FROM chat_conversations WHERE id = %s",
        (conversation_id,),
    ).fetchone()
    if not row:
        return False
    try:
        return int(row.get("user_id") or 0) == int(user_id or 0) and bool(user_id)
    except Exception:
        return False


def _make_title(text: str) -> str:
    clean = " ".join((text or "").strip().split())
    if not clean:
        return "گفتگوی جدید"
    if len(clean) <= MAX_TITLE_LEN:
        return clean
    return clean[: MAX_TITLE_LEN - 1] + "…"


def list_conversations(user_id: int, device_id: str | None = None) -> list[dict]:
    conn = get_db()
    rows = conn.execute(
        """
        SELECT id, user_id, title, device_id, created_at, updated_at
        FROM chat_conversations
        WHERE user_id = %s
        ORDER BY updated_at DESC, id DESC
        """,
        (user_id,),
    ).fetchall()
    conn.close()
    return [_row_to_conv(r) for r in rows]


def create_conversation(
    user_id: int,
    title: str | None = None,
    device_id: str | None = None,
) -> dict:
    conn = get_db()
    now = _now_iso()
    label = (title or "").strip() or "گفتگوی جدید"
    fp = _normalize_device_id(device_id) or None
    is_sqlite = getattr(conn, '_is_sqlite', False)
    insert_sql = """
        INSERT INTO chat_conversations(user_id, title, device_id, created_at, updated_at)
        VALUES (%s, %s, %s, %s, %s)
        """
    if not is_sqlite:
        insert_sql += " RETURNING id"

    cursor = conn.execute(insert_sql, (user_id, label, fp, now, now))
    conv_id = get_insert_id(cursor, conn)
    if conv_id is None:
        conn.rollback()
        conn.close()
        raise RuntimeError("Failed to create chat conversation")
    conv_row = conn.execute(
        """
        SELECT id, user_id, title, device_id, created_at, updated_at
        FROM chat_conversations WHERE id = %s
        """,
        (conv_id,),
    ).fetchone()
    conn.commit()
    conn.close()
    return _row_to_conv(conv_row)


def delete_conversation(
    user_id: int,
    conversation_id: int,
    device_id: str | None = None,
) -> bool:
    conn = get_db()
    if not _owns_conversation(conn, user_id, conversation_id, device_id):
        conn.close()
        return False
    conn.execute("DELETE FROM chat_messages WHERE conversation_id = %s", (conversation_id,))
    conn.execute(
        "DELETE FROM chat_conversations WHERE id = %s AND user_id = %s",
        (conversation_id, user_id),
    )
    conn.commit()
    conn.close()
    return True


def update_conversation(
    user_id: int,
    conversation_id: int,
    title: str,
    device_id: str | None = None,
) -> dict | None:
    label = (title or "").strip()
    if not label:
        return None
    if len(label) > MAX_TITLE_LEN:
        label = label[:MAX_TITLE_LEN]

    conn = get_db()
    if not _owns_conversation(conn, user_id, conversation_id, device_id):
        conn.close()
        return None

    now = _now_iso()
    conn.execute(
        "UPDATE chat_conversations SET title = %s, updated_at = %s WHERE id = %s",
        (label, now, conversation_id),
    )
    row = conn.execute(
        """
        SELECT id, user_id, title, device_id, created_at, updated_at
        FROM chat_conversations WHERE id = %s
        """,
        (conversation_id,),
    ).fetchone()
    conn.commit()
    conn.close()
    return _row_to_conv(row) if row else None


def update_message(user_id: int, message_id: int, content: str) -> dict | None:
    text = (content or "").strip()
    if not text:
        return None

    conn = get_db()
    row = conn.execute(
        """
        SELECT m.id, m.conversation_id
        FROM chat_messages m
        JOIN chat_conversations c ON c.id = m.conversation_id
        WHERE m.id = %s AND c.user_id = %s
        """,
        (message_id, user_id),
    ).fetchone()
    if not row:
        conn.close()
        return None

    conn.execute(
        "UPDATE chat_messages SET content = %s WHERE id = %s",
        (text, message_id),
    )
    conn.execute(
        "UPDATE chat_conversations SET updated_at = %s WHERE id = %s",
        (_now_iso(), row["conversation_id"]),
    )
    updated = conn.execute(
        """
        SELECT id, conversation_id, role, content, created_at
        FROM chat_messages WHERE id = %s
        """,
        (message_id,),
    ).fetchone()
    conn.commit()
    conn.close()
    return _row_to_msg(updated) if updated else None


def get_messages(
    user_id: int,
    conversation_id: int,
    device_id: str | None = None,
) -> list[dict] | None:
    conn = get_db()
    if not _owns_conversation(conn, user_id, conversation_id, device_id):
        conn.close()
        return None
    rows = conn.execute(
        """
        SELECT id, conversation_id, role, content, created_at, attachment, meta_json
        FROM chat_messages
        WHERE conversation_id = %s
        ORDER BY id ASC
        """,
        (conversation_id,),
    ).fetchall()
    conn.close()
    return [_row_to_msg(r) for r in rows]


def send_message(
    user_id: int,
    conversation_id: int,
    content: str,
    device_id: str | None = None,
    *,
    attachment: str | None = None,
    page_context: str | None = None,
    exam_mode: bool = False,
    file_name: str | None = None,
    file_text: str | None = None,
    image_request: bool = False,
) -> dict | None:
    import json

    from backend.chat_intents import (
        detect_proof_topics,
        is_affirmative,
        is_visual_topic,
        normalize_reply,
        strip_image_marker,
        strip_proof_markers,
        wants_image_generation,
    )

    text = (content or "").strip()
    # راند ۱۸: پیوست فایل متنی — نشانِ [[FILE:نام]] در متنِ ذخیره‌شده می‌ماند
    # تا بعد از رفرش هم چیپِ فایل در حباب پیام رندر شود؛ خودِ نشان از
    # پرامپتِ AI جدا و به‌صورت بلوکِ ساخت‌یافته اضافه می‌شود.
    f_name = (str(file_name or "").strip())[:120]
    f_text = str(file_text or "").strip()
    if f_text and not f_name:
        f_name = "فایل"
    if f_name and f_text:
        text = (text + f"\n[[FILE:{f_name}]]").strip()
    try:
        attachment_data = _validate_attachment(attachment)
    except ValueError as exc:
        return {"blocked": True, "error": str(exc)}

    if not text and not attachment_data and not image_request:
        return None

    allowed, block_reason = is_chat_allowed(user_id)
    if not allowed:
        return {"blocked": True, "error": block_reason or "دسترسی چت بات قطع شده است"}

    conn = get_db()
    if not _owns_conversation(conn, user_id, conversation_id, device_id):
        conn.close()
        return None

    fp = resolve_effective_device_id(user_id, device_id) or None
    if fp:
        conn.execute(
            """
            UPDATE chat_conversations
            SET device_id = %s
            WHERE id = %s AND (device_id IS NULL OR device_id = '')
            """,
            (fp, conversation_id),
        )

    conv_meta = conn.execute(
        "SELECT title, pending_image_context FROM chat_conversations WHERE id = %s",
        (conversation_id,),
    ).fetchone()
    conv_title = conv_meta["title"] if conv_meta else "گفتگو"
    pending_ctx = conv_meta["pending_image_context"] if conv_meta else None

    rate_ok, rate_reason, limit_kind = check_chat_rate_limit(user_id, device_id)
    if not rate_ok:
        conn.close()
        return {
            "blocked": True,
            "error": rate_reason or "محدودیت پیام",
            "rate_limited": True,
        }

    history_rows = conn.execute(
        """
        SELECT role, content, meta_json FROM chat_messages
        WHERE conversation_id = %s AND role IN ('user', 'assistant')
        ORDER BY id ASC
        """,
        (conversation_id,),
    ).fetchall()
    # پیام خطای دستیار (قطعی/بدون کلید) وارد کانتکست مدل نمی‌شود؛
    # وگرنه مدل متن خطا را «حرف خودش» می‌پندارد و ادامه‌اش می‌دهد.
    history = []
    for r in history_rows:
        if r["role"] == "assistant" and r["meta_json"]:
            try:
                if json.loads(r["meta_json"]).get("is_error"):
                    continue
            except (ValueError, AttributeError):
                pass
        history.append({"role": r["role"], "content": r["content"]})
    is_first_turn = not history

    now = _now_iso()
    user_display = text or ("🎨 ساخت شکل" if image_request
                            else "[تصویر پیوست‌شده]" if attachment_data else "")
    is_sqlite = getattr(conn, '_is_sqlite', False)
    insert_sql = """
        INSERT INTO chat_messages(conversation_id, role, content, created_at, device_id, attachment)
        VALUES (%s, 'user', %s, %s, %s, %s)
        """
    if not is_sqlite:
        insert_sql += " RETURNING id"

    cursor = conn.execute(insert_sql, (conversation_id, user_display, now, fp, attachment_data))
    user_msg_id = get_insert_id(cursor, conn)
    if user_msg_id is None:
        conn.rollback()
        conn.close()
        return None
    message_count = count_user_chat_messages(user_id)
    conn.commit()
    conn.close()

    # راند ۵: ساخت شکل با gemini-2.5-flash-image از همان دروازه/کلید/رله،
    # سهمیه روزی ۵ تصویر هر دستگاه (روز تهران). دکمهٔ «ساخت شکل»، درخواست
    # متنی («شکلش رو بکش») و «بله» بعد از پیشنهاد شکل هر سه این‌جا می‌آیند.
    wants_image = (image_request or wants_image_generation(text)
                   or bool(pending_ctx and is_affirmative(text))) and not exam_mode

    assistant_text = ""
    ai_error = None
    ai_model = ""
    image_meta = None
    image_error = None
    proof_offers: list[str] = []
    pending_image_ctx_update: str | None = "__skip__"

    if wants_image:
        from backend.chat_image_gen import generate_chat_image
        topic = text
        if not topic or is_affirmative(text):
            topic = pending_ctx or next(
                (h["content"] for h in reversed(history)
                 if h.get("role") == "user" and h.get("content")), "") or "شکل آموزشی ریاضی"
        img = generate_chat_image(user_id, fp, topic, pending_context=pending_ctx)
        if img.get("ok"):
            image_meta = {"generated_image": img["data_url"],
                          "image_model": img.get("image_model"),
                          "image_usage": img.get("image_usage")}
            assistant_text = ("اینم شکلش 🦜🎨\n"
                              "اگه خواستی، بخش‌های شکل رو قدم‌به‌قدم برات توضیح می‌دم.")
            pending_image_ctx_update = None
        else:
            # سهمیه/خطا: پیام فارسی دقیق + ادامه با توضیح متنی (نه بن‌بست)
            image_error = {"kind": img.get("error_kind") or "server",
                           "message": img.get("error") or "ساخت تصویر ناموفق بود.",
                           "image_usage": img.get("image_usage")}

    if not image_meta:
        try:
            prompt_text = text or "لطفاً این تصویر را بررسی کن."
            if wants_image and image_error:
                prompt_text += (
                    "\n\n(یادداشت سیستم: ساخت تصویر انجام نشد؛ دلیل دقیق به کاربر "
                    f"نشان داده می‌شود: «{image_error['message']}» همان را تکرار نکن؛ "
                    "مفهوم را با توضیح روشن و در صورت امکان شکل متنی ساده یاد بده.)"
                )
            raw_reply, ai_error, ai_model = generate_ai_reply(
                history,
                prompt_text,
                user_id=user_id,
                device_id=fp,
                attachment_image=attachment_data,
                is_first_turn=is_first_turn,
                page_context=page_context,
                exam_mode=exam_mode,
                file_context={"name": f_name, "text": f_text} if (f_name and f_text) else None,
            )
        except Exception:
            logger.exception("AI reply failed for user %s", user_id)
            # بخش ۳: خطای سرویس ≠ قطعی اینترنت کاربر — پیام درست + جزئیات فنی فقط در لاگ
            raw_reply = "سرویس هوش مصنوعی موقتاً در دسترس نیست. لطفاً چند لحظه بعد دوباره تلاش کنید."
            ai_error = "api_error"
            ai_model = ""

        assistant_text, offered = strip_image_marker(raw_reply or "")
        if offered:
            # مدل پیشنهاد شکل داده؛ «بله»ی بعدی ساخت تصویر را فعال می‌کند
            pending_image_ctx_update = (text or assistant_text)[:300]
        assistant_text, proof_offers = strip_proof_markers(assistant_text)
        if not assistant_text.strip():
            assistant_text = normalize_reply(raw_reply or "") or "پاسخی دریافت نشد."

        # Auto-attach proof button when a proof topic is discussed, even if the
        # model forgot the [[PROOF:...]] marker. Look at the user's message, the
        # reply, and the last assistant turn (covers "بله" after a proof offer).
        last_assistant = ""
        for item in reversed(history):
            if item.get("role") == "assistant":
                last_assistant = item.get("content") or ""
                break
        detect_sources = [text, assistant_text]
        if is_affirmative(text):
            detect_sources.append(last_assistant)
        auto_proofs = detect_proof_topics(*detect_sources)
        for pid in auto_proofs:
            if pid not in proof_offers:
                proof_offers.append(pid)
        proof_offers = proof_offers[:2]

        if pending_ctx and pending_image_ctx_update == "__skip__":
            pending_image_ctx_update = None

    if not (assistant_text or "").strip():
        assistant_text = "پاسخی دریافت نشد. لطفاً دوباره تلاش کنید."

    meta_obj: dict = {}
    if image_meta:
        meta_obj.update({k: v for k, v in image_meta.items()
                         if k != "generated_image"})
        meta_obj["generated_image_stored"] = True
    if image_error:
        meta_obj["image_error"] = image_error
    if proof_offers:
        meta_obj["proof_offers"] = proof_offers
    if ai_error in ("api_error", "not_configured"):
        meta_obj["is_error"] = True
        meta_obj["error_type"] = ai_error
    meta_json = json.dumps(meta_obj, ensure_ascii=False) if meta_obj else None

    conn = get_db()
    if pending_image_ctx_update != "__skip__":
        conn.execute(
            "UPDATE chat_conversations SET pending_image_context = %s WHERE id = %s",
            (pending_image_ctx_update, conversation_id),
        )

    assistant_row = None
    is_sqlite = getattr(conn, '_is_sqlite', False)
    insert_sql = """
        INSERT INTO chat_messages(conversation_id, role, content, created_at, meta_json, attachment)
        VALUES (%s, 'assistant', %s, %s, %s, %s)
        """
    if not is_sqlite:
        insert_sql += " RETURNING id"

    cursor = conn.execute(
        insert_sql,
        (
            conversation_id,
            assistant_text,
            _now_iso(),
            meta_json,
            image_meta.get("generated_image") if image_meta else None,
        ),
    )
    assistant_msg_id = get_insert_id(cursor, conn)
    if assistant_msg_id is None:
        conn.rollback()
        conn.close()
        return None

    title_src = text or "گفتگوی تصویری"
    # راند ۱۸: نشان فایل در عنوان گفتگو نیاید
    title_src = title_src.replace("\n[[FILE:", " ").replace("]]", "").strip() or "فایل پیوست"
    if not history:
        conn.execute(
            "UPDATE chat_conversations SET title = %s, updated_at = %s WHERE id = %s",
            (_make_title(title_src), now, conversation_id),
        )
    else:
        conn.execute(
            "UPDATE chat_conversations SET updated_at = %s WHERE id = %s",
            (now, conversation_id),
        )

    user_row = conn.execute(
        """
        SELECT id, conversation_id, role, content, created_at, attachment, meta_json
        FROM chat_messages WHERE id = %s
        """,
        (user_msg_id,),
    ).fetchone()
    assistant_row = conn.execute(
        """
        SELECT id, conversation_id, role, content, created_at, attachment, meta_json
        FROM chat_messages WHERE id = %s
        """,
        (assistant_msg_id,),
    ).fetchone()
    conv_row = conn.execute(
        """
        SELECT id, user_id, title, device_id, created_at, updated_at
        FROM chat_conversations WHERE id = %s
        """,
        (conversation_id,),
    ).fetchone()

    conn.commit()
    conn.close()

    return {
        "conversation": _row_to_conv(conv_row),
        "user_message": _row_to_msg(user_row),
        "assistant_message": _row_to_msg(assistant_row),
        "ai_error": ai_error,
        "ai_model": ai_model,
        "image_generated": bool(image_meta),
        "image_model": image_meta.get("image_model") if image_meta else None,
        "image_error": image_error,
        "image_usage": (image_meta or image_error or {}).get("image_usage"),
    }
