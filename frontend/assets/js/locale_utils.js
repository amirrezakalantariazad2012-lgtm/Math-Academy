/**
 * Grade labels, mixed Persian/English text helpers + central Persian
 * date/number formatting (2.6) + bidi-safe formatting (2.8).
 */
(function () {
    const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
    const GRADE_ORDINAL = {
        '7': 'هفتم', '۷': 'هفتم',
        '8': 'هشتم', '۸': 'هشتم',
        '9': 'نهم', '۹': 'نهم',
        '10': 'دهم', '۱۰': 'دهم',
        '11': 'یازدهم', '۱۱': 'یازدهم',
        '12': 'دوازدهم', '۱۲': 'دوازدهم',
    };

    function faNum(n) {
        return String(n == null ? '' : n).replace(/[0-9]/g, d => FA_DIGITS[+d]);
    }

    function pad2(n) {
        return String(n).padStart(2, '0');
    }

    function formatGradeLabel(grade) {
        if (!grade || grade === '-') return '';
        const raw = String(grade).trim();
        if (/^پایه\s/.test(raw)) return raw;
        const word = GRADE_ORDINAL[raw] || GRADE_ORDINAL[raw.replace(/[^\d۰-۹]/g, '')];
        return word ? `پایه ${word}` : `پایه ${raw}`;
    }

    /* ───────────────────────── 2.6 — تقویم شمسی ─────────────────────────
       تبدیل دستی میلادی → جلالی (الگوریتم استاندارد و دقیق)؛ هیچ وابستگی به
       ICU مرورگر نیست، پس روی هر دستگاهی خروجی یکسان و درست است — دیگر
       تاریخ‌هایی مثل «۱۴۷۲» یا «۲-۰۷-۱۴۷۲» هرگز تولید نمی‌شود. */
    function div(a, b) { return Math.trunc(a / b); }

    function gregorianToJalali(gy, gm, gd) {
        const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
        let jy = (gy <= 1600) ? 0 : 979;
        gy -= (gy <= 1600) ? 621 : 1600;
        const gy2 = (gm > 2) ? (gy + 1) : gy;
        let days = (365 * gy) + (div(gy2 + 3, 4)) - (div(gy2 + 99, 100))
            + (div(gy2 + 399, 400)) - 80 + gd + g_d_m[gm - 1];
        jy += 33 * div(days, 12053);
        days %= 12053;
        jy += 4 * div(days, 1461);
        days %= 1461;
        if (days > 365) {
            jy += div(days - 1, 365);
            days = (days - 1) % 365;
        }
        const jm = (days < 186) ? 1 + div(days, 31) : 7 + div(days - 186, 30);
        const jd = 1 + ((days < 186) ? (days % 31) : ((days - 186) % 30));
        return [jy, jm, jd];
    }

    const JALALI_MONTHS = [
        'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
        'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند',
    ];
    const WEEKDAYS_FA = [
        'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه',
        'پنجشنبه', 'جمعه', 'شنبه',
    ];

    /* راند ۵۳: مهرهای زمانیِ بدون منطقه («2026-12-11T14:06:39.679321») که سرور
       با utcnow می‌سازد، UTC هستند؛ بدون این اصلاح مرورگر آن‌ها را «محلی» می‌گرفت
       و همهٔ ساعت‌ها ۳:۳۰ منحرف و گروه‌بندی امروز/دیروز غلط می‌شد.
       رشته‌های تاریخ‌فقط («2026-12-11») و دارای Z/offset دست نمی‌خورند. */
    function parseIsoUtc(input) {
        if (input instanceof Date) return input;
        if (input == null) return new Date(NaN);
        let s = String(input).trim();
        if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) s += 'Z';
        return new Date(s);
    }

    function jalaliParts(date) {
        const d = parseIsoUtc(date);
        if (!d || Number.isNaN(d.getTime())) return null;
        const [jy, jm, jd] = gregorianToJalali(d.getFullYear(), d.getMonth() + 1, d.getDate());
        return { y: jy, m: jm, d: jd, weekday: WEEKDAYS_FA[d.getDay()], date: d };
    }

    /** «شنبه ۲۱ شهریور ۱۴۰۵» */
    function formatFaDate(input) {
        const p = jalaliParts(input);
        if (!p) return '—';
        return `${p.weekday} ${faNum(p.d)} ${JALALI_MONTHS[p.m - 1]} ${faNum(p.y)}`;
    }

    /** «۲۳:۴۵» */
    function formatFaTime(input) {
        const d = parseIsoUtc(input);
        if (!d || Number.isNaN(d.getTime())) return '—';
        return faNum(`${pad2(d.getHours())}:${pad2(d.getMinutes())}`);
    }

    /** «شنبه ۲۱ شهریور ۱۴۰۵، ۲۳:۴۵» — فرمت یکدست رسمی اپ (2.6) */
    function formatFaDateTime(input, { withSeconds = false } = {}) {
        const d = parseIsoUtc(input);
        if (!d || Number.isNaN(d.getTime())) return '—';
        const datePart = formatFaDate(d);
        const t = withSeconds
            ? faNum(`${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`)
            : formatFaTime(d);
        return `${datePart}، ${t}`;
    }

    // aliases used across panels
    const formatDateTimeFa = formatFaDateTime;

    /* ───────────────────────── 2.8 — bidi helper ─────────────────────────
       عبارت‌های ریاضی/عددی داخل متن فارسی را با LRM ایزوله می‌کند تا
       «-۱» به شکل «۱-» یا «۱۰» رندر نشود. برای textContent هم کار می‌کند
       (کاراکترهای کنترلی یونیکد) و برای innerHTML بی‌خطر است.

       راند ۷ — بازنویسی کامل موتور bidi:
       • مقایسه‌های چسبیده («۳<۵»، «x≥-2»، «-۳<-۱») هم مثل علامت‌دارهای فاصله‌دار
         ایزوله می‌شوند (قبلاً فقط علامتِ پشتِ فاصله گرفته می‌شد و بعد از escape
         کردن هم «&lt;» اصلاً شکار نمی‌شد!).
       • بخش‌های $…$ دست‌نخورده می‌مانند تا KaTeX آن‌ها را رندر کند. */
    const LRM = '\u200E';

    // یک زنجیرهٔ «اتم ریاضی»: عدد/اعشار/کسر فارسی یا لاتین، با عملگرهای بین‌شان.
    // &lt; و &gt; چون بعد از escape کردن ظاهر می‌شوند اینجا هم پوشش داده می‌شوند.
    const MATH_CHAIN = new RegExp(
        "(?:[-\u2212+\u00b1\u00d7\u00f7=<>\u2264\u2265\u2260=&lt;&gt;]|&lt;|&gt;)?\\s*" +
        "(?:[\u06f0-\u06f9\u0660-\u0669]+(?:[\\/\u066b.,\u066c][\u06f0-\u06f9\u0660-\u06690-9]+)?|[a-zA-Z])" +
        "(?:\\s*(?:[-\u2212+\u00b1\u00d7\u00f7=<>\u2264\u2265\u2260=]|&lt;|&gt;|&le;|&ge;|&ne;)\\s*" +
        "(?:[-\u2212+]?\\s*(?:[\u06f0-\u06f9\u0660-\u0669]+(?:[\\/\u066b.,\u066c][\u06f0-\u06f9\u0660-\u06690-9]+)?|[a-zA-Z])))*",
        'g'
    );

    function _needsWrap(seg) {
        // فقط زنجیره‌هایی که عدد یا عملگر دارند (نه هر کلمهٔ انگلیسی) ایزوله شوند
        return /[\d\u06f0-\u06f9\u0660-\u0669]|[-\u2212+\u00b1\u00d7\u00f7=<>\u2264\u2265\u2260=]|&lt;|&gt;|&le;|&ge;|&ne;/.test(seg);
    }

    function _protectPlain(escaped) {
        // راند ۲۱: تگ‌های HTML نباید ایزوله شوند — قبلاً MATH_CHAIN به «<b» و
        // «duo-num» هم LRM تزریق می‌کرد و تگ بی‌اثر (به‌صورت عنصر ناشناخته) می‌شد.
        // متنِ escape‌شده «<» واقعی ندارد (=&lt; است)؛ پس فقط تگ‌های واقعی اینجا می‌آیند.
        return escaped
            .split(/(<[^<>]*>)/g)
            .map((seg, i) => (i % 2 === 1
                ? seg
                : seg.replace(MATH_CHAIN, (m) => (_needsWrap(m) ? `${LRM}${m}${LRM}` : m))))
            .join('');
    }

    /** متن خام → متن + LRM (برای textContent) */
    function fixBidiText(text) {
        let s = String(text == null ? '' : text);
        if (!s) return s;
        s = s.replace(/\$([^$\n]+)\$/g, `${LRM}$1${LRM}`);
        s = _protectPlain(s);
        return s;
    }

    /** متن خام → HTML امن + LRM (برای innerHTML) — بخش‌های $…$ برای KaTeX حفظ می‌شوند */
    function fixBidi(text) {
        let s = String(text == null ? '' : text);
        if (!s) return s;
        // escape HTML first so the caller can safely use innerHTML
        s = s
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
        // تقسیم روی $…$ — داخل دلارها دست نمی‌زنیم (KaTeX خودش رندر می‌کند)
        const parts = s.split(/(\$[^$\n]+\$)/g);
        for (let i = 0; i < parts.length; i++) {
            if (i % 2 === 1) continue;          // بخش $…$
            parts[i] = _protectPlain(parts[i]);
        }
        return parts.join('');
    }

    /**
     * راند ۷ — HTML از پیش escape‌شده را می‌گیرد و بخش‌های «غیر $…$» را
     * bidi-ایزوله می‌کند (برای fmt مسیر یادگیری: متن‌های بیرون از دلار که
     * شامل −۵ یا ۳<۵ هستند دیگر وارونه نمی‌شوند؛ داخل دلار = KaTeX).
     */
    function bidiProtectEscapedHtml(escapedHtml) {
        const s = String(escapedHtml == null ? '' : escapedHtml);
        if (!s) return s;
        const parts = s.split(/(\$[^$\n]+\$)/g);
        for (let i = 0; i < parts.length; i++) {
            if (i % 2 === 1) continue;
            parts[i] = _protectPlain(parts[i]);
        }
        return parts.join('');
    }

    /* ───────────────────────── mixed text helpers ───────────────────────── */
    function mixedLine(fa, mathHtml) {
        return (
            `<span class="mixed-line">` +
            `<span class="mixed-fa">${fa}</span>` +
            `<span class="mixed-math">${mathHtml}</span>` +
            `</span>`
        );
    }

    function mixedInline(faBefore, en, faAfter) {
        return `${faBefore}<span class="en-inline">${en}</span>${faAfter || ''}`;
    }

    function mathSpan(text) {
        return `<span class="m">${text}</span>`;
    }

    function renderMathInContainer(root) {
        if (!root || typeof katex === 'undefined') return;
        root.querySelectorAll('.m').forEach(span => {
            if (span.dataset.mathRendered === '1' || span.closest('.katex')) return;
            const tex = span.textContent.trim();
            if (!tex) return;
            const display = !!span.closest('.seq-formula-main');
            try {
                span.innerHTML = katex.renderToString(tex, {
                    throwOnError: false,
                    displayMode: display,
                    strict: false,
                    trust: true,
                    output: 'html',
                });
                span.dataset.mathRendered = '1';
            } catch {
                /* keep plain text */
            }
        });
    }

    window.formatGradeLabel = formatGradeLabel;
    window.mixedLine = mixedLine;
    window.mixedInline = mixedInline;
    window.mathSpan = mathSpan;
    window.renderMathInContainer = renderMathInContainer;
    // 2.6 / 2.8 public API
    window.faNum = faNum;
    window.parseIsoUtc = parseIsoUtc;
    window.formatFaDate = formatFaDate;
    window.formatFaTime = formatFaTime;
    window.formatFaDateTime = formatFaDateTime;
    window.formatDateTimeFa = formatDateTimeFa;
    window.fixBidi = fixBidi;
    window.fixBidiText = fixBidiText;
    window.bidiProtectEscapedHtml = bidiProtectEscapedHtml;
})();
