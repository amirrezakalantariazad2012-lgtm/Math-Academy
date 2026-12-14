/**
 * md_render.js — موتور حرفه‌ای رندر مارک‌داون (راند ۱۷)
 * Chatbot + Parrot — یک موتور واحد برای نمایش «در بهترین شکل»ِ پاسخ هوش مصنوعی:
 *   • پارسر کامل marked (GFM): جدول با ترازبندی، فهرست تودرتو، تیتر، نقل‌قول، خط افقی
 *   • ضدعفونی DOMPurify — امنیت کامل در برابر HTML/اسکریپت ناخواسته
 *   • فرمول‌های ریاضی با KaTeX: $…$ و $$…$$ و \(…\) و \[…\]
 *     (فرمول‌ها قبل از پارس جدا و بعد از پارس بازگردانده می‌شوند تا
 *      زیرنویس‌ها مثل a_n یا x_i توسط ایتالیکِ مارک‌داون خراب نشوند)
 *   • کد درون‌خطی و بلوک کد با جهت LTR و تم تیره
 *   • جدول‌ها: کلاس حرفه‌ای + wrapper با اسکرول افقی + RTL-safe
 * خودکفا — همهٔ کتابخانه‌ها به‌صورت محلی در assets/vendor باندل شده‌اند (اپ دسکتاپ).
 */
(function () {
    'use strict';

    function escapeHtml(text) {
        return String(text == null ? '' : text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    /* ═══════════════════════════════════════════════════════════════
       راند ۳۴ — autoTex: تشخیص محافظه‌کارانهٔ «ریاضیِ متن‌ساده» و تبدیل به KaTeX
       ─────────────────────────────────────────────────────────────
       قانون کاربر: a/b به‌جای متن ساده باید \frac{a}{b} با KaTeX رندر شود؛
       همین‌طور x² و √x و a₁ و ≤ ≥ ≠ → π …
       موتور token-محور است: هر توکنِ جداشده با فاصله اگر «نشانهٔ ریاضی»
       داشته باشد فقط همان توکن داخل $…$ می‌رود — متن فارسی دست‌نخورده
       می‌ماند (فونت Vazirmatn حفظ می‌شود؛ STIX فقط داخل .katex فالبک است).
       محافظ‌ها: کد (fenced/inline)، URL، تاریخ (دو اسلش)، ارقام فارسیِ
       بدون نشانه، توکن‌های ناخالص با حروف فارسی.
       ═══════════════════════════════════════════════════════════════ */

    const SUP_MAP = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁺': '+', '⁻': '-' };
    const SUB_MAP = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9' };
    const SYM_MAP = {
        '≤': '\\le', '≥': '\\ge', '≠': '\\ne', '≈': '\\approx', '∞': '\\infty',
        '±': '\\pm', '×': '\\times', '÷': '\\div', '→': '\\to', '⇒': '\\Rightarrow',
        '∑': '\\sum', '∠': '\\angle', '⊥': '\\perp', 'Δ': '\\Delta',
        'π': '\\pi', 'θ': '\\theta', 'α': '\\alpha', 'β': '\\beta', '°': '^{\\circ}',
    };
    const STRONG_RE = /[¹²³⁰⁴⁵⁶⁷⁸⁹⁺⁻₀₁₂₃₄₅₆₇₈₉√≤≥≠≈∞∑∏∠⊥⇒]/;
    const FA_LETTER_RE = /[\u0600-\u06FF]/;
    /* فرمان لاتکِ لختی که AI بدون $ نوشته — همان‌طور که هست ریاضی است */
    const LATEX_CMD_RE = /^\\(frac|dfrac|sqrt|le|leq|ge|geq|ne|neq|approx|infty|pm|times|div|to|Rightarrow|sum|angle|perp|Delta|pi|theta|alpha|beta|cdot|left|right|overline|underline|vec|text)\b/;

    function faDigitsToAscii(s) {
        return String(s)
            .replace(/[۰-۹]/g, ch => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(ch)))
            .replace(/[٠-٩]/g, ch => String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch)));
    }

    /* آیا توکن (بدون علائم نگارشی ابتدا/انتها) ریاضی است؟ */
    function tokenIsMath(core) {
        if (!core || core.length > 60) return false;
        if (FA_LETTER_RE.test(core)) return false;          /* کلمهٔ فارسی — هرگز */
        if (!/[a-zA-Z0-9]/.test(core)) return false;        /* بدون حرف/رقم لازم نیست */
        if (/[\\{}\[\]{}]/.test(core) && !STRONG_RE.test(core)) return false; /* رشتهٔ ناقص */
        if (LATEX_CMD_RE.test(core)) return true;            /* \frac{…} لختِ AI */
        if (STRONG_RE.test(core)) return true;              /* √ ² ≤ … → ریاضی */
        if (core.includes('=')) {                            /* x=5 ، 2x=6 ، gcd(n,x)=1 */
            return /^[a-zA-Z0-9(][a-zA-Z0-9+\-*/^_(),.]*=.*$/.test(core) && /[a-zA-Z]/.test(core);
        }
        if (/[<>]/.test(core) && /[a-zA-Z]/.test(core)) return true; /* n<50 */
        if (core.includes('^') || core.includes('_')) return /[a-zA-Z0-9]/.test(core);
        if (core.includes('/')) return fractionSides(core) !== null;  /* فقط کسرِ معتبر */
        return false;
    }

    /* کسر معتبر: دقیقاً یک اسلش؛ هر طرف یا عدد یا تک‌حرف (حداکثر ۲ رقم) یا پرانتزی ساده */
    function fractionSides(core) {
        const parts = core.split('/');
        if (parts.length !== 2) return null; /* دو اسلش = تاریخ/مسیر — نادیده */
        const ok = (s) => /^\d+(\.\d+)?$/.test(s)
            || /^[a-zA-Z]\d{0,2}$/.test(s)
            || /^\d+[a-zA-Z]$/.test(s)
            || /^\([a-zA-Z0-9+\-*/^.,\s]{1,24}\)$/.test(s);
        if (!ok(parts[0]) || !ok(parts[1])) return null;
        const strip = (s) => s.startsWith('(') && s.endsWith(')') ? s.slice(1, -1).trim() : s;
        return { left: strip(parts[0]), right: strip(parts[1]) };
    }

    /* تبدیل یونیکد ریاضی → دستور لاتک */
    function texify(core) {
        /* فرمان لاتک لخت — بدون دست‌کاری */
        if (LATEX_CMD_RE.test(core)) return core;
        let s = faDigitsToAscii(core);
        /* ریشه: √(X) یا √X */
        s = s.replace(/√\(([^()]{1,24})\)/g, '\\sqrt{$1}');
        s = s.replace(/√([a-zA-Z0-9]+)(?![\d(])/g, '\\sqrt{$1}');
        /* توان و اندیس یونیکد: base² → base^{2} ، a₁ → a_{1} */
        s = s.replace(/([a-zA-Z0-9)\]])([¹²³⁰⁴⁵⁶⁷⁸⁹⁺⁻]+)/g,
            (_, b, sup) => b + '^{' + Array.from(sup, c => SUP_MAP[c] || '').join('') + '}');
        s = s.replace(/([a-zA-Z0-9)\]])([₀₁₂₃₄₅₆₇₈₉]+)/g,
            (_, b, sub) => b + '_{' + Array.from(sub, c => SUB_MAP[c] || '').join('') + '}');
        /* نمادها */
        Object.keys(SYM_MAP).forEach(k => { s = s.split(k).join(' ' + SYM_MAP[k] + ' '); });
        /* کسر معتبر */
        const fr = fractionSides(faDigitsToAscii(core));
        if (fr && !s.includes('\\frac')) s = `\\frac{${fr.left}}{${fr.right}}`;
        /* درصد در حالت ریاضی escape شود */
        s = s.replace(/%/g, '\\%');
        return s.replace(/\s+/g, ' ').trim();
    }

    /* حفاظت از کد و لینک — روی آن‌ها اتوتکس نزنیم */
    const _AUTOTEX_STORE = [];
    /* راند ۳۶: کش autoTex — تبدیل قطعی است؛ ورودی تکراری (پیام‌های AI/درس‌های بازشنده)
       دیگر دوباره پردازش نمی‌شود ⇒ رندر سریع‌تر بدون تغییر خروجی */
    const _AUTOTEX_CACHE = new Map();
    const _AUTOTEX_CACHE_MAX = 600;
    function autoTex(text) {
        const raw = String(text == null ? '' : text);
        if (!raw.trim()) return raw;
        if (_AUTOTEX_CACHE.has(raw)) {
            const hit = _AUTOTEX_CACHE.get(raw);
            /* LRU: تازه‌سازی ترتیب */
            _AUTOTEX_CACHE.delete(raw);
            _AUTOTEX_CACHE.set(raw, hit);
            return hit;
        }
        const out = _autoTexCompute(raw);
        if (_AUTOTEX_CACHE.size >= _AUTOTEX_CACHE_MAX) {
            _AUTOTEX_CACHE.delete(_AUTOTEX_CACHE.keys().next().value);
        }
        _AUTOTEX_CACHE.set(raw, out);
        return out;
    }

    function _autoTexCompute(raw) {
        _AUTOTEX_STORE.length = 0;
        let s = raw.replace(/```[\s\S]*?```|`[^`\n]+`|(?:https?:\/\/|www\.)[^\s)]+/g, (m) => {
            _AUTOTEX_STORE.push(m);
            return `\uE200${_AUTOTEX_STORE.length - 1}\uE201`;
        });

        s = s.split(/(\s+)/).map(chunk => {
            if (!chunk.trim()) return chunk;
            /* پرانتز/آکولاد جزو ساختار ریاضی است — از pre/post کنده نمی‌شود؛
               فقط نقل‌قول/گیومه و نگارشِ انتهایی (ویرگول، نقطه، !؟…) کنده می‌شود */
            const m = chunk.match(/^([«"'“\[]*)(.*?)([»"'”\]},;:،؛!؟…]*)$/);
            if (!m) return chunk;
            const [, pre, core, post] = m;
            if (!core || !tokenIsMath(core)) return chunk;
            const texBody = texify(core);
            if (!texBody || /undefined/.test(texBody)) return chunk;
            return pre + '$' + texBody + '$' + post;
        }).join('');

        return s.replace(/\uE200(\d+)\uE201/g, (_, i) => _AUTOTEX_STORE[Number(i)] || '');
    }

    /* ─────────── KaTeX: اگر کتابخانه بار شده باشد ─────────── */
    function tex(el) {
        if (!el || typeof renderMathInElement !== 'function') return;
        try {
            renderMathInElement(el, {
                delimiters: [
                    { left: '$$', right: '$$', display: true },
                    { left: '$', right: '$', display: false },
                    { left: '\\(', right: '\\)', display: false },
                    { left: '\\[', right: '\\]', display: true },
                ],
                output: 'html',
                strict: false,
                throwOnError: false,
                ignoredTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code', 'option'],
            });
        } catch (_) { /* noop */ }
    }

    function into(el, text) {
        if (!el) return;
        el.innerHTML = render(text);
        tex(el);
    }

    /* ═══════════════ موتور جدید — marked + DOMPurify ═══════════════
       فعال فقط وقتی هر دو کتابخانهٔ باندل‌شده لود شده باشند. */
    function markedAvailable() {
        return typeof window.marked !== 'undefined' &&
            typeof window.marked.parse === 'function' &&
            typeof window.DOMPurify !== 'undefined' &&
            typeof window.DOMPurify.sanitize === 'function';
    }

    /* استخراج فرمول‌ها به placeholder — تا marked آن‌ها را نَکَوبد */
    const MATH_STORE = [];
    const PH_OPEN = '\uE100', PH_CLOSE = '\uE101';

    function normalizeInlineMath(body) {
        const b = String(body || '').trim();
        if (!b) return '';
        // عدد ساده داخل $60$ یا $۱۷$ → عدد فارسی خوانا بدون دلار خام
        if (/^[\d\u06F0-\u06F9\u0660-\u0669.,٫]+$/.test(b)) {
            return b.replace(/[0-9]/g, d => '۰۱۲۳۴۵۶۷۸۹'[+d]);
        }
        // عبارت ترکیبی دارای حروف فارسی داخل $...$ (مثل $حاصل‌ضرب = عدد ۱ \times عدد ۲$)
        if (FA_LETTER_RE.test(b)) {
            let fa = b
                .replace(/\\times\b/g, ' × ')
                .replace(/\\div\b/g, ' ÷ ')
                .replace(/\\cdot\b/g, ' · ')
                .replace(/\\le\b/g, ' ≤ ')
                .replace(/\\ge\b/g, ' ≥ ')
                .replace(/\\ne\b/g, ' ≠ ')
                .replace(/\\approx\b/g, ' ≈ ')
                .replace(/\\pm\b/g, ' ± ')
                .replace(/\\sqrt\{([^}]+)\}/g, '√($1)')
                .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '($1)/($2)')
                .replace(/\s+/g, ' ').trim();
            return `«${fa}»`;
        }
        // فرمول واقعی لاتک/اعداد — تبدیل ارقام فارسی به لاتین تا KaTeX خطا ندهد
        return '$' + faDigitsToAscii(b) + '$';
    }

    function stashMath(text) {
        MATH_STORE.length = 0;
        let guard = 0;
        const stash = (m) => {
            MATH_STORE.push(m);
            return PH_OPEN + (MATH_STORE.length - 1) + PH_CLOSE;
        };
        /* ترتیب مهم است: بلوکی‌ها قبل از درون‌خطی */
        let out = text
            // تبدیل $$...$$ کوتاهِ داخل پرانتز به فرمول درون‌خطی تا جمله نشکند
            .replace(/\(\s*\$\$([^$\n]{1,40})\$\$\s*\)/g, '($1)')
            // حذف بک‌اسلش سرگردان انتهای فرمول مثل $b^2$ - 4ac\
            .replace(/(\$[^\$\n]+\$[^$\n]*?)\\(?=\s|$)/g, '$1')
            // $$…$$ (بلوکی) — چندخطی مجاز
            .replace(/\$\$([\s\S]+?)\$\$/g, stash)
            // \[…\] (بلوکی)
            .replace(/\\\[([\s\S]+?)\\\]/g, stash);
        if (++guard > 4) return out;
        out = out
            // \(…\) (درون‌خطی)
            .replace(/\\\(([\s\S]+?)\\\)/g, stash)
            // $…$ (درون‌خطی) — حتی اگر به حروف فارسی/علائم چسبیده باشد
            .replace(/(^|[^\\])\$([^\$\n]{1,220}?)(?<!\\)\$/g, (_m, pre, body) => {
                const norm = normalizeInlineMath(body);
                if (!norm.startsWith('$')) return pre + norm;
                return pre + stash(norm);
            });
        return out;
    }

    function unstashMath(html) {
        return html.replace(new RegExp(PH_OPEN + '(\\d+)' + PH_CLOSE, 'g'), (_m, i) => {
            const src = MATH_STORE[Number(i)];
            return src == null ? '' : escapeHtml(src);
        });
    }

    /* بعد از sanitize: کلاس‌های حرفه‌ای، جهت کد، لینک‌های امن */
    function polishDom(root) {
        try {
            root.querySelectorAll('table').forEach(t => {
                if (!t.closest('.chat-table-wrap')) {
                    const wrap = document.createElement('div');
                    wrap.className = 'chat-table-wrap';
                    t.parentNode.insertBefore(wrap, t);
                    wrap.appendChild(t);
                }
                t.classList.add('chat-md-table');
            });
            root.querySelectorAll('pre').forEach(p => {
                p.classList.add('chat-code-block');
                p.setAttribute('dir', 'ltr');
            });
            root.querySelectorAll('code').forEach(c => c.classList.add('chat-inline-code'));
            root.querySelectorAll('blockquote').forEach(b => b.classList.add('chat-md-quote'));
            root.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach(h => h.classList.add('chat-md-heading'));
            root.querySelectorAll('ul,ol').forEach(l => l.classList.add('chat-md-list'));
            root.querySelectorAll('hr').forEach(h => h.classList.add('chat-md-hr'));
            root.querySelectorAll('a').forEach(a => {
                a.setAttribute('target', '_blank');
                a.setAttribute('rel', 'noopener noreferrer');
            });
        } catch (_) { /* noop */ }
    }

    function renderMarked(text) {
        const stashed = stashMath(text);
        let html = '';
        try {
            html = window.marked.parse(stashed, {
                gfm: true,
                breaks: true,
                async: false,
            });
        } catch (_) {
            return renderLegacy(text);
        }
        let clean = '';
        try {
            clean = window.DOMPurify.sanitize(html, {
                ADD_ATTR: ['dir'],
                FORBID_TAGS: ['style', 'form', 'input'],
                ALLOW_UNKNOWN_PROTOCOLS: false,
            });
        } catch (_) {
            clean = html;
        }
        /* بازگرداندن فرمول‌ها (escape شده — KaTeX بعداً روی text node کار می‌کند) */
        clean = unstashMath(clean);
        /* پالایش DOM در یک template جدا شده */
        try {
            const tpl = document.createElement('template');
            tpl.innerHTML = clean;
            polishDom(tpl.content);
            return tpl.innerHTML;
        } catch (_) {
            return clean;
        }
    }

    /* ═══════════════ موتور پشتیبان (بدون marked) — نسخهٔ راند ۱۴ ═══════════════ */

    /* ── تبدیل‌های درون‌خطی (روی متنِ از پیش escape شده) ── */
    function inline(s) {
        let out = s;
        out = out.replace(/`([^`\n]+)`/g, '\u0001$1\u0002');
        out = out.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
        out = out.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
        out = out.replace(/(^|[\s(«])\*([^*\n]+)\*(?=$|[\s).»،؛:؟!])/g, '$1<em>$2</em>');
        out = out.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
        out = out.replace(/\u0001([\s\S]*?)\u0002/g, '<code class="chat-inline-code">$1</code>');
        return out;
    }

    /* ── جدول Markdown ── */
    function isTableSep(line) {
        const s = String(line || '').trim().replace(/^\|/, '').replace(/\|$/, '');
        return !!s && /^[\s|:\-–—]+$/.test(s) && /[-–—]/.test(s);
    }
    function isTableRow(line) {
        const s = String(line || '').trim();
        return s.startsWith('|') || (s.includes('|') && /(^|\s)\|(\s|$)/.test(s));
    }
    function splitRow(line) {
        let s = String(line || '').trim();
        if (s.startsWith('|')) s = s.slice(1);
        if (s.endsWith('|')) s = s.slice(0, -1);
        return s.split('|').map(c => c.trim());
    }
    function renderTable(rows) {
        if (rows.length < 2) return '';
        let header = splitRow(rows[0]);
        let body = rows.slice(1);
        let aligns = [];
        if (body.length && isTableSep(body[0])) {
            aligns = splitRow(body[0]).map(c => {
                const l = c.startsWith(':'), r = c.endsWith(':');
                if (l && r) return ' style="text-align:center"';
                if (r) return ' style="text-align:left"';
                return '';
            });
            body = body.slice(1);
        }
        const th = header.map((c, i) => `<th${aligns[i] || ''}>${inline(c)}</th>`).join('');
        const tb = body.map(r => {
            const cells = splitRow(r);
            while (cells.length < header.length) cells.push('');
            return '<tr>' + cells.slice(0, Math.max(header.length, 1)).map((c, i) => `<td${aligns[i] || ''}>${inline(c)}</td>`).join('') + '</tr>';
        }).join('');
        return `<div class="chat-table-wrap"><table class="chat-md-table"><thead><tr>${th}</tr></thead><tbody>${tb}</tbody></table></div>`;
    }

    function renderMdBlock(text) {
        const lines = escapeHtml(text).split('\n');
        const out = [];
        let i = 0;
        let html = '';

        const flushPara = (buf) => {
            if (!buf.length) return;
            html += buf.map(l => inline(l)).join('<br>');
        };

        let para = [];
        while (i < lines.length) {
            const line = lines[i];
            const t = line.trim();

            if (isTableRow(t) && i + 1 < lines.length && (isTableSep(lines[i + 1].trim()) || isTableRow(lines[i + 1].trim()))) {
                flushPara(para); para = [];
                const rows = [];
                while (i < lines.length && isTableRow(lines[i].trim())) { rows.push(lines[i]); i++; }
                html += renderTable(rows);
                continue;
            }

            const h = t.match(/^(#{1,4})\s+(.+)$/);
            if (h) {
                flushPara(para); para = [];
                const lv = Math.min(h[1].length + 2, 6);
                html += `<h${lv} class="chat-md-heading">${inline(h[2])}</h${lv}>`;
                i++; continue;
            }

            if (/^(-{3,}|_{3,}|\*{3,})$/.test(t)) {
                flushPara(para); para = [];
                html += '<hr class="chat-md-hr">';
                i++; continue;
            }

            if (t.startsWith('&gt;')) {
                flushPara(para); para = [];
                const q = [];
                while (i < lines.length && lines[i].trim().startsWith('&gt;')) {
                    q.push(lines[i].trim().replace(/^&gt;\s?/, '')); i++;
                }
                html += `<blockquote class="chat-md-quote">${q.map(l => inline(l)).join('<br>')}</blockquote>`;
                continue;
            }

            if (/^\s*[-*•]\s+/.test(line)) {
                flushPara(para); para = [];
                const items = [];
                while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
                    items.push(lines[i].replace(/^\s*[-*•]\s+/, '')); i++;
                }
                html += `<ul class="chat-md-list">${items.map(it => `<li>${inline(it)}</li>`).join('')}</ul>`;
                continue;
            }

            if (/^\s*\d+[.)-]\s+/.test(line)) {
                flushPara(para); para = [];
                const items = [];
                while (i < lines.length && /^\s*\d+[.)-]\s+/.test(lines[i])) {
                    items.push(lines[i].replace(/^\s*\d+[.)-]\s+/, '')); i++;
                }
                html += `<ol class="chat-md-list">${items.map(it => `<li>${inline(it)}</li>`).join('')}</ol>`;
                continue;
            }

            if (!t) {
                flushPara(para); para = [];
                if (html) out.push('');
                i++; continue;
            }

            para.push(line);
            i++;
        }
        flushPara(para);
        return html;
    }

    function renderLegacy(text) {
        const raw = String(text == null ? '' : text).replace(/\r\n?/g, '\n').replace(/\u000c/g, '');
        const parts = [];
        const fenceRe = /```([\s\S]*?)(?:```|$)/g;
        let last = 0, m;
        while ((m = fenceRe.exec(raw)) !== null) {
            if (m.index > last) parts.push({ t: 'md', v: raw.slice(last, m.index) });
            parts.push({ t: 'code', v: m[1].replace(/^\w*\n/, '').replace(/\n$/, '') });
            last = m.index + m[0].length;
        }
        if (last < raw.length) parts.push({ t: 'md', v: raw.slice(last) });
        if (!parts.length) parts.push({ t: 'md', v: raw });

        return parts.map(p => p.t === 'code'
            ? `<pre class="chat-code-block" dir="ltr"><code>${escapeHtml(p.v)}</code></pre>`
            : renderMdBlock(p.v)
        ).join('');
    }

    /* ── ورودی اصلی ── */
    function render(text) {
        let raw = String(text == null ? '' : text);
        if (!raw.trim()) return '';
        /* راند ۳۴: autoTex — ریاضیِ متن‌ساده (a/b ، x² ، √x ، ≤ …) قبل از
           مارک‌داون به $…$ تبدیل می‌شود؛ بقیهٔ خط لوله (stash → marked →
           DOMPurify → unstash → KaTeX) بدون تغییر می‌ماند. */
        try {
            // تبدیل بک‌تیکِ حاوی فرمول لاتک خالص (مثل `\Delta = b^2 - 4ac`) به فرمول KaTeX
            raw = raw.replace(/`([^`\n]{2,140})`/g, (m, inner) => {
                if (/\\(?:Delta|frac|sqrt|times|div|pm|le|ge|ne|approx|pi|alpha|beta|theta|sum|cdot)\b/.test(inner)) {
                    return '$' + inner.trim() + '$';
                }
                return m;
            });
            raw = autoTex(raw);
        } catch (_) { /* بی‌خطر — متن خام */ }
        if (markedAvailable()) return renderMarked(raw);
        return renderLegacy(raw);
    }

    window.MDRender = { render, tex, into, escapeHtml, autoTex };
})();
