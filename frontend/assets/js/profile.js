/**
 * راند ۲۳ — پروفایل حرفه‌ای (بازنویسی کامل از صفر)
 * ─ بنر گرادیانی متحرک + آواتار حلقه‌دار + سطح و نوار پیشرفت
 * ─ تب «سرگذر»: کارت‌های آماری + نمودار XP ۱۴روزه + شمارنده‌ها + آخرین فعالیت‌ها
 * ─ تب «اطلاعات»: نام/پایه/آواتار (آپلود، دوربین، حذف)
 * ─ تب «دستاوردها»: شبکهٔ نشان با قفل/باز
 * ─ تب «امنیت»: تغییر رمز + سنجش قدرت رمز زنده
 * همهٔ ذخیره‌سازی‌ها همان مسیرهای رسمی قبلی (/api/user/profile و change-password)
 */
(function () {
    'use strict';

    let avatarDataUrl = null;
    let clearAvatar = false;
    let cameraStream = null;
    let cameraActive = false;
    let statsCache = null;

    /* راند ۴۰: کش آمار به پایه وابسته است — با تغییر پایه بی‌اعتبار می‌شود */
    function invalidateStatsCache() { statsCache = null; }
    window.addEventListener('grade:changed', invalidateStatsCache);
    if (typeof window.onGradeChanged === 'function') window.onGradeChanged(invalidateStatsCache);

    const FA = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
    const faNum = (n) => String(n ?? '').replace(/\d/g, (d) => FA[+d]);
    const esc = (s) => String(s ?? '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    /* ═══════════════ آواتار: کوچک‌سازی سمت کلاینت (خالص و قابل‌آزمون) ═══════════════ */
    /* AVATAR_KIT_START */
    const AvatarKit = (function () {
        const MAX_SIDE = 256;            // بزرگ‌ترین ضلع خروجی
        const BASE_QUALITY = 0.85;       // کیفیت JPEG اولیه
        const RETRY_QUALITIES = [0.85, 0.7, 0.55, 0.4];
        const MAX_DATAURL_LEN = 190000;  // کمتر از سقف ۲۰۰٬۰۰۰ نویسهٔ سرور
        const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
        const MIME_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/webp': 'webp' };

        function isAllowedAvatarType(file) {
            if (!file) return false;
            if (ALLOWED_TYPES.includes(String(file.type || '').toLowerCase())) return true;
            // برخی مرورگرها type خالی می‌دهند؛ پسوند تصمیم نهایی نیست ولی به‌عنوان پشتیبان بررسی می‌شود
            return /\.(png|jpe?g|webp)$/i.test(String(file.name || ''));
        }

        function avatarMimeOf(file) {
            const t = String(file?.type || '').toLowerCase();
            if (MIME_EXT[t]) return t === 'image/jpg' ? 'image/jpeg' : t;
            if (/\.(png|jpe?g|webp)$/i.test(String(file?.name || ''))) return 'image/jpeg';
            return '';
        }

        // فقط کوچک می‌کند؛ تصویر کوچک‌تر از سقف هرگز بزرگ‌نمایی نمی‌شود
        function decideAvatarPlan(width, height, maxSide = MAX_SIDE) {
            const w = Math.max(1, Math.round(Number(width) || 0));
            const h = Math.max(1, Math.round(Number(height) || 0));
            const longest = Math.max(w, h);
            if (longest <= maxSide) return { width: w, height: h, scaled: false };
            const ratio = maxSide / longest;
            return {
                width: Math.max(1, Math.round(w * ratio)),
                height: Math.max(1, Math.round(h * ratio)),
                scaled: true,
            };
        }

        function fitsAvatarBudget(dataUrl) {
            return typeof dataUrl === 'string' && dataUrl.length > 0 && dataUrl.length <= MAX_DATAURL_LEN;
        }

        function nextAvatarQuality(index) {
            return RETRY_QUALITIES[Math.min(index, RETRY_QUALITIES.length - 1)];
        }

        return {
            MAX_SIDE, BASE_QUALITY, MAX_DATAURL_LEN, ALLOWED_TYPES, RETRY_QUALITIES,
            isAllowedAvatarType, avatarMimeOf, decideAvatarPlan, fitsAvatarBudget, nextAvatarQuality,
        };
    })();
    /* AVATAR_KIT_END */
    window.ProfileAvatar = AvatarKit;

    function ensureProfileExtraCss() {
        if (document.getElementById('prf-extra-css')) return;
        const link = document.createElement('link');
        link.id = 'prf-extra-css';
        link.rel = 'stylesheet';
        link.href = '/assets/css/features_extra.css?v=2';
        document.head.appendChild(link);
    }

    function decodeImageFile(file) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => { resolve({ img, url }); };
            img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
            img.src = url;
        });
    }

    /* بوم → data-URL JPEG در سقف ۲۵۶×۲۵۶؛ اگر از بودجه گذشت، کیفیت پایین‌تر می‌آید */
    function canvasToAvatarDataUrl(canvas) {
        const plan = AvatarKit.decideAvatarPlan(canvas.width, canvas.height);
        const out = document.createElement('canvas');
        out.width = plan.width;
        out.height = plan.height;
        const ctx = out.getContext('2d');
        if (!ctx) return null;
        // پس‌زمینهٔ سفید تا شفافیت PNG/WebP سیاه دیده نشود
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, out.width, out.height);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(canvas, 0, 0, out.width, out.height);
        for (let i = 0; i < AvatarKit.RETRY_QUALITIES.length; i++) {
            const q = AvatarKit.nextAvatarQuality(i);
            const url = out.toDataURL('image/jpeg', q);
            if (AvatarKit.fitsAvatarBudget(url) || i === AvatarKit.RETRY_QUALITIES.length - 1) return url;
        }
        return null;
    }

    async function downscaleAvatarFile(file) {
        const { img, url } = await decodeImageFile(file);
        try {
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth || img.width || 320;
            canvas.height = img.naturalHeight || img.height || 320;
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('canvas');
            ctx.drawImage(img, 0, 0);
            return canvasToAvatarDataUrl(canvas);
        } finally {
            URL.revokeObjectURL(url);
        }
    }

    /* ═══════════════ همگام‌سازی پروفایل در همین تب و سایر تب‌ها ═══════════════ */
    const USER_BROADCAST_KEY = 'math-app-user-broadcast';

    function safeAvatarImgHtml(src) {
        const safe = safeAvatarSrc(src);
        return safe ? `<img src="${safe}" alt="">` : '<span class="chat-msg__avatar-fallback">👤</span>';
    }

    /* عکس و نام پیام‌های کاربر که همین حالا در چت دیده می‌شوند */
    function syncVisibleChatUser(user) {
        if (!user) return;
        const name = (user.fullname || user.username || '').trim() || 'شما';
        document.querySelectorAll('.chat-msg--user').forEach((msg) => {
            const avatar = msg.querySelector('.chat-msg__avatar');
            if (avatar) {
                const hasPhoto = !!user.avatar;
                avatar.classList.toggle('chat-msg__avatar--photo', hasPhoto);
                avatar.innerHTML = hasPhoto ? safeAvatarImgHtml(user.avatar) : '<span class="chat-msg__avatar-fallback">👤</span>';
            }
            const nameEl = msg.querySelector('.chat-msg__name');
            if (nameEl) nameEl.textContent = name;
        });
        const composer = document.getElementById('chat-composer-avatar');
        if (composer) {
            const hasPhoto = !!user.avatar;
            composer.classList.toggle('chat-composer__avatar--photo', hasPhoto);
            composer.innerHTML = hasPhoto ? safeAvatarImgHtml(user.avatar) : '<span>👤</span>';
        }
    }

    /* پس از ذخیرهٔ موفق: همه‌چیز همین حالا به‌روز شود */
    function applyProfileUpdate(user) {
        if (!user) return;
        if (typeof setCurrentUser === 'function') setCurrentUser(user);
        else { try { sessionStorage.setItem('user', JSON.stringify(user)); } catch (_) { /* noop */ } }
        try {
            if (typeof window.refreshUserUI === 'function') window.refreshUserUI();
            else if (typeof refreshUserUI === 'function') refreshUserUI();
        } catch (_) { /* noop */ }
        try {
            if (typeof window.refreshUserSidebarUI === 'function') window.refreshUserSidebarUI();
            else if (typeof refreshUserSidebarUI === 'function') refreshUserSidebarUI();
        } catch (_) { /* noop */ }
        try { window.dispatchEvent(new Event('hud:refresh')); } catch (_) { /* noop */ }
        try { window.dispatchEvent(new CustomEvent('user:profile-changed', { detail: user })); } catch (_) { /* noop */ }
        syncVisibleChatUser(user);
    }

    function broadcastProfileUpdate(user) {
        try {
            localStorage.setItem(USER_BROADCAST_KEY, JSON.stringify({ user, t: Date.now() }));
        } catch (_) { /* حافظهٔ محلی پر یا مسدود: تب‌های دیگر از راه سرور همگام می‌شوند */ }
    }

    function sameUserProfile(a, b) {
        try {
            return JSON.stringify(a) === JSON.stringify(b);
        } catch (_) { return false; }
    }

    function onProfileBroadcast(e) {
        if (!e || e.key !== USER_BROADCAST_KEY) return;
        let payload = null;
        try { payload = JSON.parse(e.newValue || 'null'); } catch (_) { return; }
        const incoming = payload && payload.user;
        if (!incoming || incoming.id == null) return;
        const current = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
        if (sameUserProfile(current, incoming)) return;           // پژمرد خودمان
        if (!current || String(current.id) !== String(incoming.id)) return; // حساب دیگر در این تب
        applyProfileUpdate(incoming);
        if (typeof window.refreshChatbotAvatars === 'function') window.refreshChatbotAvatars();
        try { fillProfileForm(incoming); } catch (_) { /* مودال بسته است */ }
    }

    window.addEventListener('storage', onProfileBroadcast);

    /* ═══════════════ مودال ═══════════════ */

    function ensureProfileModal() {
        if (document.getElementById('profile-modal')) return;
        ensureProfileExtraCss();

        const modal = document.createElement('div');
        modal.id = 'profile-modal';
        modal.className = 'profile-modal';
        modal.hidden = true;
        modal.innerHTML = `
            <div class="profile-modal__backdrop" data-profile-dismiss></div>
            <div class="profile-modal__panel" role="dialog" aria-labelledby="profile-modal-title">
                <button type="button" class="profile-modal__close" data-profile-dismiss aria-label="بستن">
                    <svg viewBox="0 0 24 24" width="16" height="16"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>
                </button>

                <!-- بنر -->
                <div class="prf-cover">
                    <div class="prf-cover__mesh" aria-hidden="true"></div>
                    <div class="prf-cover__rings" aria-hidden="true"><i></i><i></i><i></i></div>
                    <div class="prf-cover__sparkles" aria-hidden="true">✦</div>
                </div>

                <!-- هویت -->
                <div class="prf-identity">
                    <div class="prf-avatar-wrap">
                        <div class="prf-avatar" id="profile-avatar-preview"><span>👤</span></div>
                        <div class="prf-avatar-ring" aria-hidden="true"></div>
                        <div class="prf-level-chip" id="prf-level-chip" title="سطح فعلی">
                            <span class="prf-level-chip__num" id="prf-level-num">۱</span>
                            <span class="prf-level-chip__lbl">سطح</span>
                        </div>
                    </div>
                    <div class="prf-id-copy">
                        <h2 class="prf-id-name" id="profile-modal-title">پروفایل</h2>
                        <div class="prf-id-sub">
                            <span class="prf-id-username" id="profile-username-display"></span>
                            <span class="prf-pill prf-pill--grade" id="prf-grade-pill"></span>
                            <span class="prf-pill prf-pill--role" id="prf-role-pill" hidden>مدیر</span>
                        </div>
                        <div class="prf-xpbar" id="prf-xpbar" title="پیشرفت تا سطح بعد">
                            <div class="prf-xpbar__head">
                                <span class="prf-xpbar__title" id="prf-level-title">—</span>
                                <span class="prf-xpbar__nums" id="prf-xp-nums"></span>
                            </div>
                            <div class="prf-xpbar__track"><div class="prf-xpbar__fill" id="prf-xp-fill"></div><div class="prf-xpbar__glow"></div></div>
                        </div>
                    </div>
                    <div class="prf-mini-stats" id="prf-mini-stats"></div>
                </div>

                <!-- تب‌ها -->
                <div class="prf-tabs" role="tablist">
                    <button type="button" class="prf-tab prf-tab--active" data-profile-tab="dash" role="tab">📊 سرگذر</button>
                    <button type="button" class="prf-tab" data-profile-tab="history" role="tab">🕓 سوابق</button>
                    <button type="button" class="prf-tab" data-profile-tab="info" role="tab">🪪 اطلاعات</button>
                    <button type="button" class="prf-tab" data-profile-tab="badges" role="tab">🏅 دستاوردها</button>
                    <button type="button" class="prf-tab" data-profile-tab="security" role="tab">🔒 امنیت</button>
                </div>

                <div class="profile-modal__body">
                    <!-- سرگذر -->
                    <div class="profile-tab-panel profile-tab-panel--active" data-profile-panel="dash">
                        <div class="prf-dash" id="prf-dash">
                            <div class="prf-skeleton"><div class="prf-skeleton__spin"></div>در حال آماده‌سازی سرگذر…</div>
                        </div>
                    </div>

                    <!-- اطلاعات -->
                    <div class="profile-tab-panel" data-profile-panel="info">
                        <div class="prf-avatar-actions">
                            <div class="prf-avatar-actions__preview" id="prf-info-avatar"></div>
                            <div class="prf-avatar-actions__btns">
                                <input type="file" id="profile-photo-input" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" hidden>
                                <button type="button" class="prf-btn prf-btn--ghost" id="profile-upload-btn" title="PNG، JPG یا WEBP؛ عکس پیش از ارسال کوچک می‌شود">📁 آپلود عکس</button>
                                <button type="button" class="prf-btn prf-btn--ghost" id="profile-camera-btn">📷 دوربین</button>
                                <button type="button" class="prf-btn prf-btn--ghost prf-btn--danger" id="profile-remove-avatar">🗑️ حذف عکس</button>
                            </div>
                        </div>
                        <label class="prf-field">
                            <span>نام و نام خانوادگی</span>
                            <input type="text" id="profile-fullname" autocomplete="name" placeholder="مثلاً امیر رضایی">
                        </label>
                        <!-- نام کاربری: جدا از نام ذخیره می‌شود (/api/user/username) -->
                        <div class="prf-field">
                            <span>نام کاربری (برای ورود و نمایش با @)</span>
                            <div class="prf-username-row">
                                <input type="text" id="profile-username" autocomplete="username" maxlength="20" dir="ltr" inputmode="text" placeholder="مثلاً amir_84 یا رضا۱۳۸۵">
                                <button type="button" class="prf-btn prf-btn--ghost" id="profile-save-username">ثبت نام کاربری</button>
                            </div>
                            <p class="prf-username-hint" id="profile-username-hint">۳ تا ۲۰ نویسه؛ فقط حروف فارسی یا لاتین، عدد و «_»؛ باید با حرف شروع شود. فاصله و نشانه مجاز نیست.</p>
                            <p class="profile-msg" id="profile-username-msg" hidden></p>
                        </div>
                        <label class="prf-field">
                            <span>پایه تحصیلی</span>
                            <select id="profile-grade">
                                <option value="۷">پایه هفتم</option>
                                <option value="۸">پایه هشتم</option>
                                <option value="۹">پایه نهم</option>
                            </select>
                        </label>
                        <p class="prf-field__hint">با تغییر پایه، همهٔ محتوا (آزمون، یادگیری، بازی‌ها) هم‌سطح پایهٔ جدید می‌شود.</p>
                        <!-- راند ۲۴: وضعیت سمپاد -->
                        <label class="prf-sampad" for="profile-is-sampad">
                            <input type="checkbox" id="profile-is-sampad">
                            <span class="prf-sampad__box" aria-hidden="true">
                                <svg viewBox="0 0 24 24" fill="none"><path d="M5 12.5L10 17.5L19 7" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
                            </span>
                            <span class="prf-sampad__text">
                                <b>🏅 دانش‌آموز سمپاد</b>
                                <i>مسیر یادگیری، سوال‌ها، اثبات‌ها و بازی‌های ویژهٔ سمپاد فعال می‌شود</i>
                            </span>
                        </label>
                        <button type="button" class="prf-btn prf-btn--primary prf-btn--wide" id="profile-save-info">💾 ذخیره تغییرات</button>
                        <p class="profile-msg" id="profile-info-msg" hidden></p>

                        <!-- راند ۴۰: تنظیمات صدا — ولوم + سوییچ (سازگار با سوییچ سایدبار) -->
                        <div class="prf-sound" id="prf-sound-card">
                            <h4>🔊 افکت‌های صوتی</h4>
                            <div class="prf-sound__row">
                                <label class="prf-sound__switch">
                                    <input type="checkbox" id="prf-sound-on">
                                    <span>پخش افکت‌ها</span>
                                </label>
                                <input type="range" id="prf-sound-vol" min="0" max="100" step="5" aria-label="بلندی صدا">
                                <span class="prf-sound__val" id="prf-sound-val">۸۰٪</span>
                            </div>
                            <p class="prf-sound__hint">یک سوییچ برای کل اپ — هماهنگ با دکمهٔ صدا در سایدبار؛ آزمون/بازی/مسیر همه از همین تنظیم تبعیت می‌کنند.</p>
                        </div>
                    </div>

                    <!-- دستاوردها -->
                    <div class="profile-tab-panel" data-profile-panel="badges">
                        <div class="prf-badges" id="prf-badges">
                            <div class="prf-skeleton"><div class="prf-skeleton__spin"></div>در حال بازکردن ویترین…</div>
                        </div>
                    </div>

                    <!-- سوابق (راند ۲۸: انتقال از صفحهٔ مستقل به پروفایل) -->
                    <div class="profile-tab-panel" data-profile-panel="history">
                        <section class="page-section history-module prf-history-embed" id="history-section">
                            <div id="history-stats" class="history-stats"></div>
                            <div id="history-progress-chart" class="history-progress-chart" hidden>
                                <div class="history-progress-chart__head">
                                    <h3 class="history-subtitle">📈 نمودار پیشرفت آزمون‌ها</h3>
                                    <p class="history-progress-chart__hint">روند درصد نمره در آزمون‌های ثبت‌شده</p>
                                </div>
                                <div class="history-progress-chart__canvas-wrap">
                                    <canvas id="history-progress-canvas" aria-label="نمودار پیشرفت آزمون"></canvas>
                                </div>
                                <div id="history-progress-legend" class="history-progress-legend"></div>
                            </div>
                            <div id="history-quiz-scores" class="history-quiz-scores"></div>
                            <div class="history-filters">
                                <button type="button" class="history-filter-btn history-filter-btn--active" data-filter="all">همه</button>
                                <button type="button" class="history-filter-btn" data-filter="learn">🚀 یادگیری</button>
                                <button type="button" class="history-filter-btn" data-filter="smart">🤖 تمرین هوشمند</button>
                                <button type="button" class="history-filter-btn" data-filter="quiz">📝 آزمون</button>
                                <button type="button" class="history-filter-btn" data-filter="solver">🧠 حل هوشمند</button>
                                <button type="button" class="history-filter-btn" data-filter="proof">📐 اثبات</button>
                            </div>
                            <div id="history-timeline" class="history-timeline"></div>
                        </section>
                    </div>

                    <!-- امنیت -->
                    <div class="profile-tab-panel" data-profile-panel="security">
                        <div class="prf-sec-note">🔑 رمزت را قوی انتخاب کن: حداقل ۵ نویسه؛ ترکیب حروف و عدد آن را امن‌تر می‌کند. رمزت را با کسی در میان نگذار.</div>
                        <label class="prf-field">
                            <span>رمز عبور فعلی</span>
                            <input type="password" id="profile-current-pass" autocomplete="current-password">
                        </label>
                        <label class="prf-field">
                            <span>رمز عبور جدید</span>
                            <input type="password" id="profile-new-pass" autocomplete="new-password">
                        </label>
                        <div class="prf-strength" id="prf-strength" hidden>
                            <div class="prf-strength__track"><i id="prf-strength-fill"></i></div>
                            <span class="prf-strength__lbl" id="prf-strength-lbl"></span>
                        </div>
                        <label class="prf-field">
                            <span>تکرار رمز جدید</span>
                            <input type="password" id="profile-confirm-pass" autocomplete="new-password">
                        </label>
                        <button type="button" class="prf-btn prf-btn--primary prf-btn--wide" id="profile-save-password">🔐 تغییر رمز عبور</button>
                        <p class="profile-msg" id="profile-pass-msg" hidden></p>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        bindProfileModalEvents(modal);
    }

    /* ═══════════════ پیام‌ها ═══════════════ */

    function showMsg(el, text, type) {
        if (!el) return;
        el.hidden = false;
        el.textContent = text;
        el.className = `profile-msg profile-msg--${type || 'info'}`;
    }

    function hideMsgs() {
        ['profile-info-msg', 'profile-pass-msg'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.hidden = true;
        });
    }

    /* ═══════════════ آواتار / دوربین ═══════════════ */

    function stopCamera() {
        if (cameraStream) {
            cameraStream.getTracks().forEach(t => t.stop());
            cameraStream = null;
        }
        cameraActive = false;
        const btn = document.getElementById('profile-camera-btn');
        if (btn) btn.textContent = '📷 دوربین';
    }

    function safeAvatarSrc(src) {
        const s = String(src || '').trim();
        if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(s)) return s;
        if (/^\/assets\/[^\s"'<>]+$/.test(s)) return s;
        return '';
    }

    function avatarHtml(dataUrl) {
        const safe = safeAvatarSrc(dataUrl);
        return safe ? `<img src="${safe}" alt="avatar">` : '<span>👤</span>';
    }

    function setAvatarPreview(dataUrl) {
        avatarDataUrl = dataUrl;
        clearAvatar = false;
        stopCamera();
        const preview = document.getElementById('profile-avatar-preview');
        if (preview) preview.innerHTML = avatarHtml(dataUrl);
        const infoPrev = document.getElementById('prf-info-avatar');
        if (infoPrev) infoPrev.innerHTML = avatarHtml(dataUrl);
    }

    async function startCamera() {
        const btn = document.getElementById('profile-camera-btn');
        try {
            cameraStream = await navigator.mediaDevices.getUserMedia({ video: true });
            const preview = document.getElementById('profile-avatar-preview');
            const video = document.createElement('video');
            video.autoplay = true;
            video.playsInline = true;
            video.muted = true;
            video.srcObject = cameraStream;
            video.className = 'prf-camera-video';
            if (preview) { preview.innerHTML = ''; preview.appendChild(video); }
            const infoPrev = document.getElementById('prf-info-avatar');
            if (infoPrev) { infoPrev.innerHTML = ''; infoPrev.appendChild(video.cloneNode()); }
            cameraActive = true;
            if (btn) btn.textContent = '📸 ثبت عکس';
        } catch {
            if (typeof showAppAlert === 'function') showAppAlert('دوربین در دسترس نیست.', 'خطا', 'error');
        }
    }

    function capturePhoto() {
        const preview = document.getElementById('profile-avatar-preview');
        const video = preview?.querySelector('video');
        if (!video) return;
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth || 320;
        canvas.height = video.videoHeight || 320;
        canvas.getContext('2d').drawImage(video, 0, 0);
        // مثل آپلود: خروجی حداکثر ۲۵۶×۲۵۶ و JPEG
        const shot = canvasToAvatarDataUrl(canvas);
        if (!shot) {
            if (typeof showAppAlert === 'function') showAppAlert('ثبت عکس ناموفق بود.', 'خطا', 'error');
            return;
        }
        setAvatarPreview(shot);
    }

    /* ═══════════════ پر کردن فرم ═══════════════ */

    function gradeFa(g) {
        const map = { '7': 'هفتم', '8': 'هشتم', '9': 'نهم', '۷': 'هفتم', '۸': 'هشتم', '۹': 'نهم' };
        return map[String(g ?? '').trim()] || String(g ?? '');
    }

    function fillProfileForm(user) {
        document.getElementById('profile-fullname').value = user.fullname || '';
        const usernameInput = document.getElementById('profile-username');
        if (usernameInput) usernameInput.value = user.username || '';
        document.getElementById('profile-username-display').textContent = `@${user.username || 'بدون نام کاربری'}`;
        document.getElementById('profile-modal-title').textContent = user.fullname || 'کاربر';

        const gradePill = document.getElementById('prf-grade-pill');
        if (gradePill) gradePill.textContent = `🎓 پایه ${gradeFa(user.grade)}`;
        const rolePill = document.getElementById('prf-role-pill');
        if (rolePill) {
            // راند ۵۳: نقش «معلم» هم نشان داده شود (قبلاً فقط مدیر)
            if (user.role === 'admin') { rolePill.hidden = false; rolePill.textContent = 'مدیر'; }
            else if (user.role === 'teacher') { rolePill.hidden = false; rolePill.textContent = 'معلم'; }
            else rolePill.hidden = true;
        }

        const gradeSel = document.getElementById('profile-grade');
        if (gradeSel && user.grade) {
            const opts = [...gradeSel.options];
            const faOf = { '7': '۷', '8': '۸', '9': '۹' };
            const enOf = { '۷': '7', '۸': '8', '۹': '9' };
            const gRaw = String(user.grade).trim();
            const gFa = faOf[gRaw] || gRaw;
            const match = opts.find(o => o.value === gFa
                || o.value === (enOf[gRaw] || gRaw)
                || o.text.includes(gFa));
            if (match) gradeSel.value = match.value;
        }
        /* راند ۵۳: اگر پایهٔ حساب یکی از سه پایهٔ کتاب نبود، select روی گزینهٔ غلط نمی‌ماند */
        if (gradeSel && gradeSel.value && !['۷', '۸', '۹'].includes(gradeSel.value)) gradeSel.value = '۷';

        /* راند ۲۴: وضعیت سمپاد */
        const sampadCb = document.getElementById('profile-is-sampad');
        if (sampadCb) sampadCb.checked = !!user.is_sampad;

        avatarDataUrl = null;
        clearAvatar = false;
        setAvatarPreview(user.avatar || null);
    }

    /* ═══════════════ سرگذر (آمار) ═══════════════ */

    async function loadDashboard(user) {
        const box = document.getElementById('prf-dash');
        if (!box) return;
        try {
            const res = await fetch(`/api/user/profile-stats${user?.id ? `?user_id=${user.id}` : ''}`, { credentials: 'same-origin' });
            const data = await res.json();
            if (!data.success) throw new Error(data.error || 'خطا');
            statsCache = data.stats;
            paintIdentityStats(data.stats);
            box.innerHTML = renderDashboard(data.stats, user);
            renderBadges(data.stats);
            if (!mountMistakeSummary()) {
                const empty = document.getElementById('prf-ai-mistakes');
                if (empty) empty.innerHTML = '<p class="prf-empty-line">برای دیدن تحلیل اشتباه‌ها، چند تمرین یا آزمون انجام بده.</p>';
            }
        } catch (e) {
            paintIdentityStats(null);
            box.innerHTML = `<div class="prf-dash__error">⚠️ ${esc(e.message || 'آمار در دسترس نیست')}</div>`;
        }
    }

    /* راند ۵۳: تا رسیدن آمار واقعی هیچ عددی ساختگی نشان داده نمی‌شود (قبلاً سطح ۱،
       استریک ۰ و رتبهٔ «—» موقتاً چاپ می‌شد و در خطا همان می‌ماند). */
    function paintIdentityStats(st) {
        const num = document.getElementById('prf-level-num');
        const title = document.getElementById('prf-level-title');
        const nums = document.getElementById('prf-xp-nums');
        const fill = document.getElementById('prf-xp-fill');
        const mini = document.getElementById('prf-mini-stats');
        if (!st) {
            if (num) num.textContent = '…';
            if (title) title.textContent = 'در حال دریافت آمار…';
            if (nums) nums.textContent = '';
            if (fill) fill.style.width = '0%';
            if (mini) mini.innerHTML = '';
            return;
        }
        if (num) num.textContent = faNum(st.level ?? 1);
        if (title) title.textContent = `🏅 ${esc(st.level_title || 'تازه‌کار')}`;
        if (nums) nums.innerHTML = `<b>${faNum(st.xp ?? 0)}</b> XP · ${faNum(st.level_next_need ?? 0)} تا سطح بعد`;
        if (fill) fill.style.width = `${Math.max(0, Math.min(100, st.level_progress || 0))}%`;

        if (mini) {
            const rankTxt = st.rank ? `${faNum(st.rank)} از ${faNum(st.total_in_leaderboard || 0)}` : '—';
            const streakTip = st.streak_active_today
                ? 'امروز هم فعال بودی — استریک امروز هم حفظ شد ✔'
                : (st.streak ? 'امروز هنوز فعالیتی نداشتی؛ با یک فعالیت امروز، استریک حفظ می‌شود' : 'با یک فعالیت امروز، استریک شروع می‌شود');
            mini.innerHTML = `
                <div class="prf-mini" title="${esc(streakTip)}"><span class="prf-mini__ico">🔥</span><b>${faNum(st.streak ?? 0)}</b><span>روز پیاپی</span></div>
                <div class="prf-mini" title="طولانی‌ترین دورهٔ فعالیت پیاپی"><span class="prf-mini__ico">🌟</span><b>${faNum(st.streak_best ?? 0)}</b><span>رکورد روز پیاپی</span></div>
                <div class="prf-mini" title="جایگاه تو بر اساس XP کل، بین همهٔ دانش‌آموزانِ لیدربورد (جدا از لیگ هفتگی)"><span class="prf-mini__ico">🏆</span><b>${rankTxt}</b><span>رتبهٔ XP کل</span></div>
                <div class="prf-mini"><span class="prf-mini__ico">⭐</span><b>${faNum(st.xp ?? 0)}</b><span>XP</span></div>
            `;
        }
    }

    /* راند ۵۳: ستون‌ها برچسب روز دارند (امروز/دیروز/نام روز هفته) و راهنمای
       هر ستون تاریخ و مبلغ دقیق را نشان می‌دهد — قبلاً نمودار بدون محور بود. */
    function sparkline(xp14) {
        const rows = xp14 || [];
        const vals = rows.map(d => d.amount || 0);
        const max = Math.max(1, ...vals);
        const bars = rows.map((d, i) => {
            const v = vals[i];
            const pct = v > 0 ? Math.max(6, Math.round((v / max) * 100)) : 0;
            const hot = v >= max && v > 0;
            const isToday = d.label === 'امروز';
            const isYest = d.label === 'دیروز';
            const day = isToday || isYest ? d.label : (d.wd || '');
            const tip = `${d.label || ''} — ${faNum(v)} XP`;
            return `<div class="prf-spark__col${hot ? ' prf-spark__col--hot' : ''}" title="${esc(tip)}">
                <span class="prf-spark__val">${v > 0 ? faNum(v) : ''}</span>
                <span class="prf-spark__track"><span class="prf-spark__fill" style="height:${pct}%"></span></span>
                <span class="prf-spark__day${isToday ? ' prf-spark__day--now' : (isYest ? ' prf-spark__day--yest' : '')}">${esc(day)}</span>
            </div>`;
        }).join('');
        return `<div class="prf-spark" role="img" aria-label="نمودار XP چهارده روز اخیر">${bars}</div>`;
    }

    /* راند ۵۳: زمان فعالیت به وقت تهران — سرور `at` را با منطقهٔ زمانی برمی‌گرداند.
       برای مقدار قدیمیِ بدون منطقه، UTC فرض می‌شود (همهٔ نویسنده‌ها utcnow می‌نویسند). */
    function parseActivityTime(at) {
        if (!at) return null;
        let s = String(at).trim();
        if (!s) return null;
        // «2026-12-11T14:06:39.679321» بدون منطقه → UTC
        if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) s += 'Z';
        const t = new Date(s);
        return Number.isNaN(t.getTime()) ? null : t;
    }

    function dayLabel(d) {
        const t = parseActivityTime(d);
        if (!t) return '';
        const start = (x) => { const c = new Date(x); c.setHours(0, 0, 0, 0); return c.getTime(); };
        const now = new Date();
        if (start(t) === start(now)) return 'امروز';
        if (start(t) === start(new Date(now.getTime() - 864e5))) return 'دیروز';
        try { return t.toLocaleDateString('fa-IR', { month: 'long', day: 'numeric' }); } catch (_) { return ''; }
    }

    function clockLabel(d) {
        const t = parseActivityTime(d);
        if (!t) return '';
        return `${faNum(t.getHours())}:${faNum(String(t.getMinutes()).padStart(2, '0'))}`;
    }

    function renderDashboard(st, user) {
        const c = st.counters || {};
        const totalActs = (c.quiz || 0) + (c.learn || 0) + (c.solver || 0) + (c.proof || 0) + (c.game || 0) + (c.prediction || 0);
        const cells = [
            ['📝', c.quiz || 0, 'آزمون پایان‌یافته'],
            ['🚀', c.learn || 0, 'درس تکمیل‌شده'],
            ['🧮', c.solver || 0, 'استفاده از حل هوشمند'],
            ['⚖️', c.proof || 0, 'اثبات'],
            ['🎮', c.game || 0, 'بازی'],
            ['💬', st.chat_messages || 0, 'پیام چت'],
            ['🎯', st.challenges_approved || 0, 'چالش تأییدشده'],
            ['✨', totalActs, 'مجموع فعالیت‌های یادگیری'],
        ];
        const recent = (st.recent || []).map(r => {
            const ico = { quiz: '📝', learn: '🚀', solver: '🧮', proof: '⚖️', game: '🎮', prediction: '🔮', smart: '🤖' }[r.type] || '•';
            const day = dayLabel(r.at);
            const clock = clockLabel(r.at);
            const when = [day, clock].filter(Boolean).join(' · ');
            return `<li class="prf-recent__item"><span class="prf-recent__ico">${ico}</span><span class="prf-recent__title">${esc(r.title || 'فعالیت')}</span><span class="prf-recent__when">${esc(when)}</span></li>`;
        }).join('');

        const html = `
            <div class="prf-dash__grid">
                <section class="prf-card prf-card--chart">
                    <header class="prf-card__head"><h3>📈 XP چهارده روز اخیر</h3><span class="prf-card__hint">مجموع: ${faNum((st.xp14 || []).reduce((s, d) => s + (d.amount || 0), 0))}</span></header>
                    ${sparkline(st.xp14)}
                </section>
                <section class="prf-card">
                    <header class="prf-card__head"><h3>🧾 شناسنامهٔ فعالیت</h3></header>
                    <div class="prf-counters">
                        ${cells.map(([ico, v, lbl]) => `
                            <div class="prf-counter"><span class="prf-counter__ico">${ico}</span><b class="prf-counter__val">${faNum(v)}</b><span class="prf-counter__lbl">${lbl}</span></div>
                        `).join('')}
                    </div>
                </section>
                <section class="prf-card prf-card--recent">
                    <header class="prf-card__head"><h3>🕒 آخرین فعالیت‌ها</h3><span class="prf-card__hint">${esc(st.member_since ? `عضو از ${(() => { try { return new Date(st.member_since + 'T12:00:00').toLocaleDateString('fa-IR', { year: 'numeric', month: 'long', day: 'numeric' }); } catch (_) { return faNum(st.member_since); } })()}` : '')}</span></header>
                    ${recent ? `<ul class="prf-recent">${recent}</ul>` : '<p class="prf-empty-line">هنوز فعالیتی ثبت نشده — یک آزمون بده یا بازی کن! ✨</p>'}
                </section>
                <section class="prf-card prf-card--ai">
                    <header class="prf-card__head"><h3>🧩 تحلیل هوشمند اشتباه‌ها</h3></header>
                    <div id="prf-ai-mistakes"></div>
                </section>
            </div>
        `;
        return html;
    }

    /* راند ۵۳: کارت «تحلیل هوشمند» باید بعد از درج HTML در صفحه نصب شود —
       قبلاً این قطعه بعد از return قرار داشت و هرگز اجرا نمی‌شد (کارت همیشه خالی). */
    function mountMistakeSummary() {
        const mistakesEl = document.getElementById('prf-ai-mistakes');
        if (!mistakesEl) return false;
        if (!window.AIEverywhere || typeof isGuestUser !== 'function' || isGuestUser()) return false;
        if (mistakesEl.dataset.mounted !== '1') {
            mistakesEl.dataset.mounted = '1';
            setTimeout(() => window.AIEverywhere.mountMistakeSummary(mistakesEl), 300);
        }
        return true;
    }

    /* ═══════════════ دستاوردها ═══════════════ */

    function renderBadges(st) {
        const box = document.getElementById('prf-badges');
        if (!box) return;
        const c = st.counters || {};
        const unlocked = (cond) => !!cond;
        const list = [
            ['🌱', 'اولین قدم', 'اولین فعالیتت را ثبت کن', unlocked((c.quiz || 0) + (c.learn || 0) + (c.solver || 0) + (c.proof || 0) + (c.game || 0) > 0)],
            ['📝', 'آزمون‌ده', 'اولین آزمونت را کامل کن', unlocked((c.quiz || 0) >= 1)],
            ['🏅', 'آزمون‌باز حرفه‌ای', '۱۰ آزمون کامل کن', unlocked((c.quiz || 0) >= 10)],
            ['🚀', 'مسیرباز', 'اولین درس مسیر یادگیری', unlocked((c.learn || 0) >= 1)],
            ['🎓', 'راه‌روندهٔ پیگیر', '۱۰ جلسهٔ مسیر یادگیری', unlocked((c.learn || 0) >= 10)],
            ['🧮', 'حل‌گر', 'یک سوال را با حل‌گر هوشمند حل کن', unlocked((c.solver || 0) >= 1)],
            ['⚖️', 'اثبات‌کن', 'اولین اثبات را کامل کن', unlocked((c.proof || 0) >= 1)],
            ['📚', 'ریاضی‌دان کوچک', '۱۰ اثبات کامل کن', unlocked((c.proof || 0) >= 10)],
            ['🎮', 'بازی‌باز', 'اولین بازی ریاضی', unlocked((c.game || 0) >= 1)],
            ['🕹️', 'استاد زمین بازی', '۲۰ بازی انجام بده', unlocked((c.game || 0) >= 20)],
            ['💬', 'گویندهٔ اول', 'اولین گفتگو با دستیار هوشمند', unlocked((st.chat_messages || 0) >= 1)],
            ['🎯', 'چالش‌کش', 'یک چالش تأییدشده داشته باش', unlocked((st.challenges_approved || 0) >= 1)],
            ['🔥', 'زنجیرهٔ آتشین', '۳ روز پیاپی فعال باش', unlocked((st.streak || 0) >= 3)],
            ['🌋', 'آتشفشان عادت', '۷ روز پیاپی فعال باش', unlocked((st.streak || 0) >= 7)],
            ['⭐', 'ستارهٔ صد XP', 'به ۱۰۰ XP برس', unlocked((st.xp || 0) >= 100)],
            ['💫', 'کهکشان ۱۰۰۰', 'به ۱۰۰۰ XP برس', unlocked((st.xp || 0) >= 1000)],
            ['🥇', 'بالای سکو', 'در لیدربورد ۳تای اول شو', unlocked(st.rank != null && st.rank <= 3)],
            ['📅', 'مهمان قدیمی', 'یک ماه عضو باش', unlocked(!!st.member_since && (Date.now() - new Date(st.member_since).getTime()) > 30 * 864e5)],
        ];
        const got = list.filter(b => b[3]).length;
        box.innerHTML = `
            <header class="prf-badges__head">
                <h3>🏆 ویترین دستاوردها</h3>
                <span class="prf-badges__count">${faNum(got)} از ${faNum(list.length)} باز شده</span>
            </header>
            <div class="prf-badges__bar"><i style="width:${Math.round(100 * got / list.length)}%"></i></div>
            <div class="prf-badges__grid">
                ${list.map(([ico, name, desc, open]) => `
                    <div class="prf-badge ${open ? 'prf-badge--open' : 'prf-badge--locked'}">
                        <span class="prf-badge__ico">${open ? ico : '🔒'}</span>
                        <b class="prf-badge__name">${esc(name)}</b>
                        <span class="prf-badge__desc">${esc(desc)}</span>
                    </div>
                `).join('')}
            </div>`;
    }

    /* ═══════════════ تب‌ها ═══════════════ */

    function switchTab(tab) {
        document.querySelectorAll('.prf-tab').forEach(btn => {
            btn.classList.toggle('prf-tab--active', btn.dataset.profileTab === tab);
        });
        document.querySelectorAll('.profile-tab-panel').forEach(panel => {
            panel.classList.toggle('profile-tab-panel--active', panel.dataset.profilePanel === tab);
        });
        /* راند ۲۸: تب سوابق — پنل تاریخچه داخل مودال رندر/نوسازی شود */
        if (tab === 'history' && typeof window.initHistoryPanel === 'function') {
            try { window.initHistoryPanel(); } catch (_) {}
        }
    }

    /* ═══════════════ ذخیره ═══════════════ */

    /* راند ۲۸: فیکس «ذخیره تغییرات» — دیگر هیچ‌وقت ساکت شکست نمی‌خورد */
    async function saveProfileInfo() {
        const msgEl = document.getElementById('profile-info-msg');
        const saveBtn = document.getElementById('profile-save-info');
        const user = typeof getCurrentUser === 'function' ? getCurrentUser() : null;

        try {
            if (!user?.id) {
                showMsg(msgEl, 'برای ذخیرهٔ تغییرات اول وارد حساب کاربری شوید 🔐', 'error');
                return;
            }

            const fullnameEl = document.getElementById('profile-fullname');
            const gradeEl = document.getElementById('profile-grade');
            if (!fullnameEl || !gradeEl) {
                showMsg(msgEl, 'فرم پروفایل کامل بارگذاری نشده — مودال را ببندید و دوباره باز کنید', 'error');
                return;
            }
            const fullname = fullnameEl.value.trim();
            const grade = gradeEl.value;

            const allowedGrades = ['۷', '۸', '۹', '7', '8', '9'];
            if (!allowedGrades.includes(String(grade).trim())) {
                showMsg(msgEl, 'پایه تحصیلی باید هفتم، هشتم یا نهم باشد', 'error');
                return;
            }
            if (!fullname) {
                showMsg(msgEl, 'نام و نام خانوادگی نمی‌تواند خالی باشد', 'error');
                return;
            }

            const payload = { user_id: user.id, fullname, grade };
            /* راند ۲۴: وضعیت سمپاد هم ارسال شود */
            const sampadCb = document.getElementById('profile-is-sampad');
            if (sampadCb) payload.is_sampad = !!sampadCb.checked;
            if (clearAvatar) payload.clear_avatar = true;
            else if (avatarDataUrl) payload.avatar = avatarDataUrl;

            /* راند ۲۸: بازخورد فوری روی خود دکمه */
            const prevBtnHtml = saveBtn ? saveBtn.innerHTML : '';
            if (saveBtn) { saveBtn.disabled = true; saveBtn.innerHTML = '⏳ در حال ذخیره…'; }

            try {
            const res = await fetch('/api/user/profile', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            let data = null;
            try { data = await res.json(); } catch (_) { data = null; }
            if (res.status === 401 || (data && data.auth_required)) {
                showMsg(msgEl, 'نشست شما منقضی شده — لطفاً دوباره وارد شوید 🔐', 'error');
                return;
            }
            if (res.status === 403) {
                showMsg(msgEl, (data && data.error) || 'اجازهٔ ویرایش این حساب را ندارید', 'error');
                return;
            }
            if (!res.ok || !data || !data.success) {
                showMsg(msgEl, (data && data.error) || ('خطا در ذخیره (کد ' + res.status + ')'), 'error');
                return;
            }
            const updated = { ...user, ...data.user };
            // به‌روزرسانی فوری: سایدبار، HUD، چت، رویدادها و تب‌های دیگر
            applyProfileUpdate(updated);
            broadcastProfileUpdate(updated);

            const latinGrade = { '۷': '7', '۸': '8', '۹': '9' }[String(grade).trim()] || String(grade).trim();
            const prevGrade = (() => {
                try {
                    const st = (typeof getUserAppState === 'function') ? (getUserAppState() || {}) : {};
                    return String((st.learning && st.learning.grade) || '');
                } catch (_) { return ''; }
            })();
            if (typeof patchUserState === 'function') {
                patchUserState({ learning: { grade: latinGrade }, profile: { grade: latinGrade } });
            }
            /* راند ۲۴: اگر وضعیت سمپاد تغییر کرد، محتوا بازسازی شود */
            const prevSampad = !!user.is_sampad;
            const nowSampad = !!(sampadCb && sampadCb.checked);
            if (prevSampad !== nowSampad && typeof window.GlobalSearchRefresh === 'function') {
                try { window.GlobalSearchRefresh(); } catch (_) {}
            }
            if (typeof refreshUserUI === 'function') refreshUserUI();
            if (typeof window.refreshChatbotAvatars === 'function') window.refreshChatbotAvatars();
            fillProfileForm(updated);
            showMsg(msgEl, 'پروفایل با موفقیت به‌روز شد ✔', 'success');

            if (latinGrade !== prevGrade) {
                try { if (window.Hoosha) window.Hoosha.say(`پایه‌ات عوض شد! حالا محتوای <b>پایهٔ ${gradeFa(latinGrade)}</b> برایت نمایش داده می‌شود 🎓`, 3600); } catch (_) {}
                if (typeof window.GlobalSearchRefresh === 'function') { try { window.GlobalSearchRefresh(); } catch (_) {} }
                /* راند ۴۰: انتشار تغییر پایه به همهٔ ماژول‌ها — پاک‌سازی حافظهٔ ماژولی
                   (مسیر یادگیری/ابزارها/آزمون/آمار/توصیه‌ها/…) قبل از رندر مجدد */
                invalidateStatsCache();
                try {
                    (window.__gradeResetHooks || []).forEach(fn => { try { fn(latinGrade); } catch (_) {} });
                    window.dispatchEvent(new CustomEvent('grade:changed', { detail: { grade: latinGrade } }));
                } catch (_) {}
                setTimeout(() => {
                    if (typeof window.navigateToPage === 'function' && typeof window.getCurrentPage === 'function') {
                        const pg = window.getCurrentPage();
                        if (pg) { window.navigateToPage('home', { force: true }); window.navigateToPage(pg, { force: true }); }
                    }
                }, 350);
                if (typeof refreshCurrentUserFromServer === 'function') refreshCurrentUserFromServer();
            }
            } finally {
                if (saveBtn) { saveBtn.disabled = false; saveBtn.innerHTML = prevBtnHtml; }
            }
        } catch (err) {
            console.warn('[profile] save error:', err);
            showMsg(msgEl, 'خطا در ارتباط با سرور — اتصال اینترنت را بررسی کنید', 'error');
        }
    }

    /* ═══════════════ نام کاربری ═══════════════ */
    const USERNAME_RE = /^[A-Za-z\u0621-\u063A\u0641-\u064A\u067E\u0686\u0698\u06A9\u06AF\u06CC][A-Za-z0-9\u0660-\u0669\u06F0-\u06F9_\u0621-\u063A\u0641-\u064A\u067E\u0686\u0698\u06A9\u06AF\u06CC]{2,19}$/;

    function normalizeUsernameInput(raw) {
        let s = String(raw || '').replace(/[\u200c\u200f\u200e]/g, '').trim();
        return s.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
            .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
    }

    async function saveUsername() {
        const msgEl = document.getElementById('profile-username-msg');
        const btn = document.getElementById('profile-save-username');
        const input = document.getElementById('profile-username');
        const user = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
        if (!user?.id || user.id === 0 || (typeof isGuestUser === 'function' && isGuestUser())) {
            showMsg(msgEl, 'حساب مهمان نام کاربری ندارد؛ اول وارد حساب خودت شو 🔐', 'error');
            return;
        }
        const username = normalizeUsernameInput(input?.value || '');
        if (!username) {
            showMsg(msgEl, 'نام کاربری نمی‌تواند خالی باشد', 'error');
            return;
        }
        if (username.length < 3 || username.length > 20) {
            showMsg(msgEl, 'نام کاربری باید بین ۳ تا ۲۰ نویسه باشد', 'error');
            return;
        }
        if (!USERNAME_RE.test(username)) {
            showMsg(msgEl, 'نام کاربری فقط می‌تواند از حروف فارسی/لاتین، عدد و _ ساخته شود و با حرف شروع شود', 'error');
            return;
        }
        const prevHtml = btn ? btn.innerHTML : '';
        if (btn) { btn.disabled = true; btn.textContent = '⏳ در حال ثبت…'; }
        try {
            const res = await fetch('/api/user/username', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify({ username }),
            });
            let data = null;
            try { data = await res.json(); } catch (_) { data = null; }
            if (res.status === 401) {
                showMsg(msgEl, 'نشست شما منقضی شده — لطفاً دوباره وارد شوید 🔐', 'error');
                return;
            }
            if (!res.ok || !data || data.success === false) {
                // پیام فارسی سرور همان‌طور که هست نمایش داده می‌شود
                showMsg(msgEl, (data && data.error) || ('خطا در ثبت نام کاربری (کد ' + res.status + ')'), 'error');
                return;
            }
            const updated = { ...user, username: data.username || username };
            applyProfileUpdate(updated);
            broadcastProfileUpdate(updated);
            showMsg(msgEl, (data && data.message) || 'نام کاربری تغییر کرد ✔', 'success');
        } catch (_) {
            showMsg(msgEl, 'خطا در ارتباط با سرور — اتصال اینترنت را بررسی کن', 'error');
        } finally {
            if (btn) { btn.disabled = false; btn.innerHTML = prevHtml; }
        }
    }

    async function savePassword() {
        const user = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
        if (!user?.id) return;

        const current = document.getElementById('profile-current-pass').value;
        const newPass = document.getElementById('profile-new-pass').value;
        const confirm = document.getElementById('profile-confirm-pass').value;
        const msgEl = document.getElementById('profile-pass-msg');

        if (!current) {
            showMsg(msgEl, 'رمز عبور فعلی را وارد کن', 'error');
            return;
        }
        if (newPass.length < 5) {
            showMsg(msgEl, 'رمز جدید باید حداقل ۵ نویسه باشد', 'error');
            return;
        }
        if (newPass === current) {
            showMsg(msgEl, 'رمز جدید باید با رمز فعلی متفاوت باشد', 'error');
            return;
        }
        if (newPass !== confirm) {
            showMsg(msgEl, 'تکرار رمز با رمز جدید یکسان نیست', 'error');
            return;
        }

        try {
            const res = await fetch('/api/user/change-password', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    user_id: user.id,
                    current_password: current,
                    new_password: newPass,
                }),
            });
            const data = await res.json();
            if (!data.success) {
                showMsg(msgEl, data.error || 'خطا', 'error');
                return;
            }
            document.getElementById('profile-current-pass').value = '';
            document.getElementById('profile-new-pass').value = '';
            document.getElementById('profile-confirm-pass').value = '';
            const meter = document.getElementById('prf-strength');
            if (meter) meter.hidden = true;
            showMsg(msgEl, 'رمز عبور با موفقیت تغییر کرد ✔', 'success');
        } catch {
            showMsg(msgEl, 'خطا در ارتباط با سرور', 'error');
        }
    }

    function strengthOf(pass) {
        let s = 0;
        if (String(pass).length >= 6) s++;
        if (String(pass).length >= 10) s++;
        if (/[a-zA-Z]/.test(pass) && /\d/.test(pass)) s++;
        if (/[^a-zA-Z0-9]/.test(pass)) s++;
        return Math.min(4, s);
    }

    function bindStrengthMeter() {
        const input = document.getElementById('profile-new-pass');
        const wrap = document.getElementById('prf-strength');
        const fill = document.getElementById('prf-strength-fill');
        const lbl = document.getElementById('prf-strength-lbl');
        if (!input || !wrap) return;
        input.addEventListener('input', () => {
            const v = input.value;
            if (!v) { wrap.hidden = true; return; }
            wrap.hidden = false;
            const s = strengthOf(v);
            fill.style.width = `${[10, 35, 60, 82, 100][s]}%`;
            wrap.dataset.s = String(s);
            lbl.textContent = ['خیلی ضعیف 😟', 'ضعیف', 'متوسط', 'خوب', 'عالی! 💪'][s];
        });
    }

    /* ═══════════════ باز/بستن ═══════════════ */

    function openProfileModal() {
        if (typeof isGuestUser === 'function' && isGuestUser()) {
            if (typeof showAppAlert === 'function') showAppAlert('برای ویرایش پروفایل باید با حساب کاربری وارد شوید.', 'دسترسی محدود', 'warning');
            return;
        }
        const user = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
        if (!user) return;

        ensureProfileModal();
        hideMsgs();
        fillProfileForm(user);
        switchTab('dash');
        paintIdentityStats(null);
        loadDashboard(user);

        const modal = document.getElementById('profile-modal');
        modal.hidden = false;
        document.body.classList.add('profile-modal-open');
        try { window.dispatchEvent(new Event('profile:opened')); } catch (_) {}
    }

    /* راند ۲۸: بازکردن مستقیم تب «سوابق» (لینک‌های قدیمی صفحهٔ سوابق اینجا می‌آیند) */
    function openProfileHistory() {
        if (typeof isGuestUser === 'function' && isGuestUser()) {
            if (typeof showAppAlert === 'function') showAppAlert('برای مشاهدهٔ سوابق باید با حساب کاربری وارد شوید.', 'دسترسی محدود', 'warning');
            return;
        }
        openProfileModal();
        if (!document.getElementById('profile-modal')?.hidden) switchTab('history');
    }

    function closeProfileModal() {
        stopCamera();
        const modal = document.getElementById('profile-modal');
        const wasOpen = modal && !modal.hidden;
        if (modal) modal.hidden = true;
        document.body.classList.remove('profile-modal-open');
        if (wasOpen) { try { window.dispatchEvent(new Event('profile:closed')); } catch (_) {} }
    }

    /* ═══════════════ رویدادها ═══════════════ */

    function bindProfileModalEvents(modal) {
        modal.querySelectorAll('[data-profile-dismiss]').forEach(el => {
            el.addEventListener('click', closeProfileModal);
        });

        modal.querySelectorAll('.prf-tab').forEach(btn => {
            btn.addEventListener('click', () => switchTab(btn.dataset.profileTab));
        });

        document.getElementById('profile-upload-btn')?.addEventListener('click', () => {
            document.getElementById('profile-photo-input')?.click();
        });

        document.getElementById('profile-photo-input')?.addEventListener('change', async (e) => {
            const input = e.target;
            const file = input.files?.[0];
            input.value = ''; // انتخاب دوبارهٔ همان فایل هم رویداد بدهد
            if (!file) return;
            if (!AvatarKit.isAllowedAvatarType(file)) {
                showMsg(document.getElementById('profile-info-msg'), 'فقط عکس با قالب PNG، JPG یا WEBP قبول می‌شود', 'error');
                return;
            }
            const uploadBtn = document.getElementById('profile-upload-btn');
            const prevHtml = uploadBtn ? uploadBtn.innerHTML : '';
            if (uploadBtn) { uploadBtn.disabled = true; uploadBtn.textContent = '⏳ در حال آماده‌سازی…'; }
            try {
                hideMsgs();
                const dataUrl = await downscaleAvatarFile(file);
                if (!dataUrl) throw new Error('canvas');
                setAvatarPreview(dataUrl);
            } catch (_) {
                showMsg(document.getElementById('profile-info-msg'), 'این عکس خوانده نشد؛ فایل دیگری (PNG، JPG یا WEBP) انتخاب کن', 'error');
            } finally {
                if (uploadBtn) { uploadBtn.disabled = false; uploadBtn.innerHTML = prevHtml; }
            }
        });

        document.getElementById('profile-save-username')?.addEventListener('click', saveUsername);
        document.getElementById('profile-username')?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); saveUsername(); }
        });

        document.getElementById('profile-camera-btn')?.addEventListener('click', () => {
            if (cameraActive) capturePhoto();
            else startCamera();
        });

        document.getElementById('profile-remove-avatar')?.addEventListener('click', () => {
            setAvatarPreview(null);
            clearAvatar = true;
        });

        document.getElementById('profile-save-info')?.addEventListener('click', saveProfileInfo);
        document.getElementById('profile-save-password')?.addEventListener('click', savePassword);

        /* راند ۴۰: تنظیمات صدا — یک منبع حقیقت (SoundFX) برای کل اپ */
        const soundOn = document.getElementById('prf-sound-on');
        const soundVol = document.getElementById('prf-sound-vol');
        const soundVal = document.getElementById('prf-sound-val');
        const faPct = (v) => String(Math.round(v)).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[+d]) + '٪';
        if (soundOn && soundVol && window.SoundFX) {
            const paint = () => {
                soundOn.checked = !window.SoundFX.muted();
                const v = Math.round((window.SoundFX.volume() || 0) * 100);
                soundVol.value = String(v);
                soundVal.textContent = faPct(v);
            };
            paint();
            soundOn.addEventListener('change', () => {
                window.SoundFX.mute(!soundOn.checked);
                if (soundOn.checked) { try { window.SoundFX.pop(); } catch (_) {} }
            });
            soundVol.addEventListener('input', () => {
                const v = Number(soundVol.value) || 0;
                soundVal.textContent = faPct(v);
                window.SoundFX.setVolume(v / 100);
            });
            soundVol.addEventListener('change', () => {
                try { if (!window.SoundFX.muted()) window.SoundFX.pop(); } catch (_) {}
            });
            window.SoundFX.onPref(paint); /* سوییچ سایدبار هم این‌جا منعکس شود */
        }
        bindStrengthMeter();

        document.addEventListener('keydown', e => {
            if (e.key === 'Escape' && !modal.hidden) closeProfileModal();
        });
    }

    function initProfileInteractions() {
        ensureProfileModal();
        const userInfo = document.getElementById('user-info');
        if (userInfo && !userInfo.dataset.profileBound) {
            userInfo.dataset.profileBound = '1';
            userInfo.setAttribute('role', 'button');
            userInfo.setAttribute('tabindex', '0');
            userInfo.setAttribute('title', 'پروفایل و سرگذر من');
            userInfo.addEventListener('click', openProfileModal);
            userInfo.addEventListener('keydown', e => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openProfileModal();
                }
            });
        }
    }

    window.openProfileModal = openProfileModal;
    window.closeProfileModal = closeProfileModal;
    window.openProfileHistory = openProfileHistory;
    window.initProfileInteractions = initProfileInteractions;
})();
