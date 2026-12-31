let selectedAvatarDataUrl = null;
let cameraStream = null;
let cameraActive = false;

const USERNAME_PATTERN = /^[a-zA-Z0-9_.-]{3,32}$/;
const PERSIAN_PATTERN = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

function validateUsernameInput(username) {
    const raw = (username || '').trim();
    if (!raw) return 'نام کاربری الزامی است';
    if (PERSIAN_PATTERN.test(raw)) return 'نام کاربری باید انگلیسی باشد (فقط حروف لاتین)';
    if (!USERNAME_PATTERN.test(raw)) {
        return 'نام کاربری فقط حروف انگلیسی، اعداد، نقطه، خط تیره و _ (۳ تا ۳۲ کاراکتر)';
    }
    return '';
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function isAuthOnline() {
    return typeof navigator === 'undefined' || navigator.onLine !== false;
}

const AUTH_OFFLINE_MSG = 'اتصال اینترنت برقرار نیست. ورود و ثبت‌نام (حتی برای ادمین) تا زمان اتصال مجدد ممکن نیست.';

function updateAuthInternetUi() {
    const notice = document.getElementById('auth-internet-notice');
    const online = isAuthOnline();
    if (notice) {
        notice.hidden = online;
    }
    document.querySelectorAll('.auth-card button').forEach(btn => {
        const onclick = btn.getAttribute('onclick') || '';
        const isAuthAction = onclick === 'login()' || onclick === 'register()';
        if (!isAuthAction) return;
        btn.disabled = !online;
        btn.title = online ? '' : AUTH_OFFLINE_MSG;
    });
}

function initRegisterPhotoControls() {
    const preview = document.getElementById("avatar-preview");
    const photoInput = document.getElementById("photo-input");
    const captureBtn = document.getElementById("capture-photo");
    const uploadBtn = document.getElementById("upload-photo");
    const skipBtn = document.getElementById("skip-photo");

    if (!preview || !photoInput || !captureBtn || !uploadBtn || !skipBtn) return;

    function showDefaultAvatar() {
        preview.classList.add("default");
        preview.innerHTML = '<span>👤</span>';
    }

    function setAvatarPreview(dataUrl) {
        selectedAvatarDataUrl = dataUrl;
        preview.classList.remove("default");
        preview.innerHTML = `<img src="${dataUrl}" alt="avatar">`;
        stopCamera();
        captureBtn.textContent = "عکس بگیر";
        cameraActive = false;
    }

    function stopCamera() {
        if (cameraStream) {
            cameraStream.getTracks().forEach(track => track.stop());
            cameraStream = null;
        }
        const currentVideo = preview.querySelector("video");
        if (currentVideo) {
            currentVideo.remove();
        }
        cameraActive = false;
        captureBtn.textContent = "عکس بگیر";
    }

    async function startCamera() {
        try {
            cameraStream = await navigator.mediaDevices.getUserMedia({ video: true });
            const video = document.createElement("video");
            video.autoplay = true;
            video.playsInline = true;
            video.srcObject = cameraStream;
            preview.classList.remove("default");
            preview.innerHTML = "";
            preview.appendChild(video);
            captureBtn.textContent = "ثبت عکس";
            cameraActive = true;
        } catch (error) {
            console.error(error);
            if (typeof showAppAlert === 'function') showAppAlert('دوربین در دسترس نیست یا اتصال برقرار نشد.', 'خطا', 'error');
            else if (typeof window.showToast === 'function') window.showToast("دوربین در دسترس نیست یا اتصال برقرار نشد.");
            else document.getElementById("auth-error-note")?.setAttribute("data-msg", "دوربین در دسترس نیست یا اتصال برقرار نشد.");
        }
    }

    function captureCameraPhoto() {
        const video = preview.querySelector("video");
        if (!video) return;
        const canvas = document.createElement("canvas");
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
        setAvatarPreview(canvas.toDataURL("image/jpeg", 0.9));
    }

    uploadBtn.addEventListener("click", () => photoInput.click());
    photoInput.addEventListener("change", (event) => {
        const file = event.target.files[0];
        if (!file || !file.type.startsWith("image/")) return;
        const reader = new FileReader();
        reader.onload = () => setAvatarPreview(reader.result);
        reader.readAsDataURL(file);
    });

    captureBtn.addEventListener("click", () => {
        if (!cameraActive) {
            startCamera();
        } else {
            captureCameraPhoto();
        }
    });

    skipBtn.addEventListener("click", () => {
        selectedAvatarDataUrl = null;
        stopCamera();
        showDefaultAvatar();
    });

    showDefaultAvatar();
}

// ─── ورود ───────────────────────────────────────────────
async function login() {
    const username = document.getElementById("username").value.trim();
    const password = document.getElementById("password").value;
    const msg = document.getElementById("msg");

    if (!isAuthOnline()) {
        showMsg(msg, AUTH_OFFLINE_MSG, "error");
        return;
    }

    if (!username || !password) {
        showMsg(msg, "لطفاً نام کاربری و رمز عبور را وارد کنید", "error");
        return;
    }

    const nameErr = validateUsernameInput(username);
    if (nameErr) {
        showMsg(msg, nameErr, "error");
        return;
    }

    try {
        const device = typeof collectDeviceInfo === 'function' ? await (typeof collectDeviceInfoSafe === "function" ? collectDeviceInfoSafe() : collectDeviceInfo()) : {};
        const res = await fetch("/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ username, password, device })
        });

        const data = await res.json();

        if (data.success) {
            sessionStorage.setItem("user", JSON.stringify(data.user));
            showMsg(msg, "ورود موفق ✔", "success");
            setTimeout(() => { window.location.href = "/dashboard"; }, 800);
        } else {
            showMsg(msg, data.error || "نام کاربری یا رمز عبور اشتباه است", "error");
        }

    } catch (e) {
        showMsg(msg, "خطا در اتصال به سرور", "error");
    }
}

// ─── ورود مهمان ─────────────────────────────────────────
async function guestLogin() {
    const device = typeof collectDeviceInfo === 'function' ? await (typeof collectDeviceInfoSafe === "function" ? collectDeviceInfoSafe() : collectDeviceInfo()) : {};
    try {
        await fetch('/guest-login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ device }),
        });
    } catch (_) { /* continue as guest */ }
    sessionStorage.setItem("user", JSON.stringify({
        id: 0,
        fullname: "مهمان",
        grade: "-",
        xp: 0,
        avatar: null
    }));
    window.location.href = "/dashboard";
}

// ─── ثبت نام ────────────────────────────────────────────
async function register() {
    const fullname = document.getElementById("fullname").value.trim();
    const username = document.getElementById("username").value.trim();
    const password = document.getElementById("password").value;
    const grade    = document.getElementById("grade").value;
    const msg      = document.getElementById("msg");
    /* راند ۲۴: دانش‌آموز سمپاد — دسترسی به محتوای ویژهٔ سمپاد */
    const isSampad = !!(document.getElementById("is-sampad")
        && document.getElementById("is-sampad").checked);

    if (!isAuthOnline()) {
        showMsg(msg, AUTH_OFFLINE_MSG, "error");
        return;
    }

    const avatar = selectedAvatarDataUrl;

    if (!fullname || !username || !password || !grade) {
        showMsg(msg, "لطفاً همه فیلدها را پر کنید", "error");
        return;
    }

    if (password.length < 8) {
        showMsg(msg, "رمز عبور باید حداقل ۸ کاراکتر باشد", "error");
        return;
    }

    const nameErr = validateUsernameInput(username);
    if (nameErr) {
        showMsg(msg, nameErr, "error");
        return;
    }

    try {
        const device = typeof collectDeviceInfo === 'function' ? await (typeof collectDeviceInfoSafe === "function" ? collectDeviceInfoSafe() : collectDeviceInfo()) : {};
        const res = await fetch("/register", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ fullname, username, password, grade, avatar, device, is_sampad: isSampad })
        });

        const data = await res.json();

        if (data.success) {
            showMsg(msg, "ثبت نام موفق! در حال ورود...", "success");
            // بعد از ثبت نام، خودکار لاگین کن
            const loginRes = await fetch("/login", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ username, password, device })
            });
            const loginData = await loginRes.json();
            if (loginData.success) {
                const userWithAvatar = { ...loginData.user, avatar };
                sessionStorage.setItem("user", JSON.stringify(userWithAvatar));
                setTimeout(() => { window.location.href = "/dashboard"; }, 800);
            } else {
                setTimeout(() => { window.location.href = "/"; }, 1000);
            }
        } else {
            showMsg(msg, data.error || "خطا در ثبت نام", "error");
        }

    } catch (e) {
        showMsg(msg, "خطا در اتصال به سرور", "error");
    }
}

// ─── سنجش قدرت رمز ──────────────────────────────────────
function checkPasswordStrength() {
    const p    = document.getElementById("password").value;
    const bar  = document.getElementById("bar");
    const text = document.getElementById("strength-text");

    if (p.length === 0) {
        bar.style.width = "0%";
        text.innerText = "قدرت رمز: -";
        text.className = "strength-text";
        return;
    }

    let score = 0;
    if (p.length >= 8)           score++;
    if (/[A-Z]/.test(p))         score++;
    if (/[a-z]/.test(p))         score++;
    if (/[0-9]/.test(p))         score++;
    if (/[^A-Za-z0-9]/.test(p))  score++;

    if (score <= 2) {
        bar.style.width = "30%";
        bar.style.background = "#ef4444";
        text.innerText = "قدرت رمز: ضعیف";
        text.className = "strength-text weak";
    } else if (score <= 3) {
        bar.style.width = "60%";
        bar.style.background = "#f97316";
        text.innerText = "قدرت رمز: متوسط";
        text.className = "strength-text medium";
    } else {
        bar.style.width = "100%";
        bar.style.background = "#22c55e";
        text.innerText = "قدرت رمز: قوی ✔";
        text.className = "strength-text strong";
    }
}

// ─── کمکی ────────────────────────────────────────────────
function showMsg(el, text, type) {
    el.innerText = text;
    el.className = "msg " + type;
    /* راند ۵ QA: پیام زیر دکمه‌هاست و روی گوشی زیر قاب می‌ماند؛ کاربر خطای ورود را نمی‌دید */
    el.setAttribute("role", "alert");
    try { el.scrollIntoView({ behavior: "smooth", block: "nearest" }); } catch (_) { /* noop */ }
}

document.addEventListener("DOMContentLoaded", () => {
    if (document.getElementById("photo-input")) {
        initRegisterPhotoControls();
    }
    if (document.getElementById("auth-internet-notice")) {
        updateAuthInternetUi();
        window.addEventListener('online', updateAuthInternetUi);
        window.addEventListener('offline', updateAuthInternetUi);
    }
});

async function toggleFullscreen() {
    try {
        if (window.pywebview && window.pywebview.api && window.pywebview.api.toggle_fullscreen) {
            await window.pywebview.api.toggle_fullscreen();
        } else if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen().catch(() => {});
        } else if (document.exitFullscreen) {
            document.exitFullscreen();
        }
    } catch (error) {
        console.error('Error toggling fullscreen:', error);
    }
}

document.addEventListener("keydown", (e) => {
    if (typeof shouldIgnoreAppShortcut === "function" && shouldIgnoreAppShortcut(e)) return;
    if (e.key === "Escape" || e.keyCode === 27) {
        e.preventDefault();
        toggleFullscreen();
        return;
    }
    if (e.key === "Enter") {
        if (document.getElementById("fullname")) {
            register();
        } else {
            login();
        }
    }
});