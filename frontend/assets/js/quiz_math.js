/**
 * Unified math text pipeline for quiz question bank.
 * Normalizes Persian/LaTeX/plain fractions and renders with KaTeX once.
 */
(function (global) {
    'use strict';

    const QUIZ_MATH_DELIMS = [
        { open: '\\[', close: '\\]', display: true },
        { open: '$$', close: '$$', display: true },
        { open: '\\(', close: '\\)', display: false },
        { open: '$', close: '$', display: false },
    ];

    function escapeHtml(text) {
        return String(text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function persianDigitsToAscii(text) {
        return String(text)
            .replace(/[۰-۹]/g, ch => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(ch)))
            .replace(/[٠-٩]/g, ch => String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch)));
    }

    function parseFractionToken(raw) {
        let token = persianDigitsToAscii(String(raw).trim());
        let sign = '';
        if (/\s-\s*$/.test(token)) {
            sign = '-';
            token = token.replace(/\s*-\s*$/, '').trim();
        }
        const mixed = token.match(/^(\d+)\/(\d+)\s+(\d+)$/);
        if (mixed) {
            return `${sign}${mixed[3]}\\frac{${mixed[1]}}{${mixed[2]}}`;
        }
        const frac = token.match(/^(\d+)\/(\d+)$/);
        if (frac) {
            return `${sign}\\frac{${frac[1]}}{${frac[2]}}`;
        }
        return token;
    }

    function fixMisplacedCarets(text) {
        let s = String(text);
        // AI sometimes writes "^2 bx" instead of "bx^2"
        s = s.replace(/\^(\d+)\s*([a-zA-Z])([a-zA-Z0-9]*)/g, (_, exp, first, rest) => `${first}${rest}^{${exp}}`);
        return s;
    }

    function convertCaretToLatex(text) {
        let s = String(text);
        let prev;
        do {
            prev = s;
            s = s.replace(/\(([^()]+)\)\^(\d+)/g, '($1)^{$2}');
            s = s.replace(/\(([^()]+)\)\^([a-zA-Z]+)/g, '($1)^{$2}');
            s = s.replace(/([a-zA-Z0-9]+)\^(\d+)/g, '$1^{$2}');
            s = s.replace(/([a-zA-Z0-9]+)\^([a-zA-Z]+)/g, '$1^{$2}');
        } while (s !== prev);
        return s;
    }

    function replaceMathSymbols(text) {
        return String(text)
            .replace(/Δ/g, '\\Delta ')
            .replace(/π/g, '\\pi ');
    }

    function fixBareLatexCommands(text) {
        let s = String(text);
        s = s.replace(/\\frac(\d+)\{(\d+)\}/g, '\\frac{$1}{$2}');
        s = s.replace(/\\frac(\d)(\d)(?![0-9{])/g, '\\frac{$1}{$2}');
        s = s.replace(/\\frac\{(\d+)\}(\d)(?![0-9{])/g, '\\frac{$1}{$2}');
        s = s.replace(/\\sqrt(\d+)(?![0-9{])/g, '\\sqrt{$1}');
        return s;
    }

    function protectDelimitedMath(text, saved) {
        return String(text).replace(
            /(\$\$[\s\S]*?\$\$|\$[^$\n]+\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\))/g,
            (match) => {
                saved.push(match);
                return `\x00M${saved.length - 1}\x00`;
            }
        );
    }

    function restoreDelimitedMath(text, saved) {
        return String(text).replace(/\x00M(\d+)\x00/g, (_, index) => saved[Number(index)] || '');
    }

    function backtickContentToLatex(content) {
        let c = persianDigitsToAscii(content.trim());
        let sign = '';
        if (/\s-\s*$/.test(c) || /-\s*$/.test(c)) {
            sign = '-';
            c = c.replace(/\s*-\s*$/, '').trim();
        } else if (/^\s*-\s*/.test(c)) {
            sign = '-';
            c = c.replace(/^\s*-\s*/, '').trim();
        }

        c = c.replace(/÷/g, ' \\div ');
        c = c.replace(/×/g, ' \\times ');
        c = c.replace(/\(([^)]+)\)/g, (match, inner) => {
            const parsed = parseFractionToken(inner.trim());
            return parsed.includes('\\frac') ? parsed : match;
        });
        c = c.replace(/(^|[\s+\-])(\d+)\/(\d+)(\s*-\s*)?(?=[\s+\-)÷×]|$)/g, (match, pre, n, d, neg) => {
            const fracSign = neg ? '-' : '';
            return `${pre}${fracSign}\\frac{${n}}{${d}}`;
        });
        c = c.replace(/\s+/g, ' ').trim();
        c = c.replace(/\s*\+\s*-/g, ' - ');
        c = c.replace(/\s*-\s*-/g, ' - ');
        c = convertCaretToLatex(c);
        if (sign && !c.startsWith('-')) c = `${sign}${c}`;
        return c;
    }

    function looksLikeMathExpression(text) {
        const s = persianDigitsToAscii(String(text || '').trim());
        if (!s) return false;
        if (/\\[a-zA-Z]/.test(s)) return true;
        if (/\d+\/\d+/.test(s)) return true;
        if (/[÷×^=+\-*/]|\\frac|\\sqrt|\\times|\\div/.test(s)) return true;
        return false;
    }

    function convertPlainMathParentheses(text) {
        return String(text).replace(/(?<!\\)\(([^()]+)\)/g, (match, inner) => {
            const trimmed = inner.trim();
            if (!looksLikeMathExpression(trimmed)) return match;
            const latex = backtickContentToLatex(trimmed);
            if (!latex || latex === trimmed) return match;
            return `\\(${latex}\\)`;
        });
    }

    function convertBracketDisplayMath(text) {
        return String(text).replace(/\[\s*([^\]]+)\s*\]/g, (match, inner) => {
            const body = inner.trim();
            if (/\\|[\^_{=+\-*/]|frac|sqrt|times|div|pm|cdot|leq|geq|pi|alpha|beta|theta|\^\{/.test(body)) {
                return `\\[${body}\\]`;
            }
            return match;
        });
    }

    function convertAsciiParenLatex(text) {
        return String(text).replace(/(?<!\\)\(([^()]*\\[a-zA-Z][^()]*)\)/g, (match, inner) => `\\(${inner.trim()}\\)`);
    }

    function normalizeMathDelimiters(text) {
        if (!text) return '';
        const saved = [];
        let s = replaceMathSymbols(fixBareLatexCommands(String(text)));
        s = convertCaretToLatex(s);
        s = protectDelimitedMath(s, saved);
        s = convertPlainMathParentheses(s);
        s = convertBracketDisplayMath(s);
        s = convertAsciiParenLatex(s);
        s = restoreDelimitedMath(s, saved);
        return s;
    }

    /** 2.2: bare LaTeX like \frac{5}{6} or \sqrt{2} without delimiters never
     *  reached KaTeX — wrap them so the fraction renders instead of showing
     *  raw code (or being swallowed). */
    function wrapBareLatexBlocks(text) {
        let s = String(text || '');
        if (!s.includes('\\')) return s;
        const saved = [];
        s = protectDelimitedMath(s, saved);
        s = s.replace(
            /(?<!\\)(\\(?:frac|dfrac|tfrac|sqrt)\s*\{[^{}]*\}\s*\{[^{}]*\}|\\(?:frac|dfrac|tfrac|sqrt)\s*\{[^{}]*\})/g,
            (m) => `\\(${m}\\)`,
        );
        s = s.replace(
            /(?<!\\)(\\(?:pi|Delta|alpha|beta|theta|pm|cdot|times|div|leq|geq|neq|approx|perp|parallel)\b)/g,
            (m) => `\\(${m}\\)`,
        );
        s = restoreDelimitedMath(s, saved);
        return s;
    }

    function wrapInlineMathSnippets(text) {
        if (!text) return text;
        let s = String(text);
        if (!/\\|\^\{|[0-9۰-۹٠-٩]+\s*\/\s*[0-9۰-۹٠-٩]+|\\pi/.test(s)) return s;

        const saved = [];
        s = protectDelimitedMath(s, saved);

        // کسرهای نمادین شامل π (مثل ۳۲\pi /۳ یا 2\pi/3) پیش از بستنِ \pi تبدیل شوند
        s = s.replace(
            /(^|[^0-9۰-۹٠-٩\\/:])([0-9۰-۹٠-٩]*\s*\\pi(?:\s*[0-9۰-۹٠-٩]*)?)\s*\/\s*([0-9۰-۹٠-٩]+(?:\s*\\pi)?)(?![0-9۰-۹٠-٩\/])/g,
            (m, pre, a, b) => `${pre}\\(\\frac{${persianDigitsToAscii(a).replace(/\s+/g, '')}}{${persianDigitsToAscii(b).replace(/\s+/g, '')}}\\)`
        );

        s = s.replace(
            /(^|[\s:،؛.]|[^\u0600-\u06FF])([0-9a-zA-Z().+\-*/=±\\^_{}]+(?:\^\{[^}]+\}[0-9a-zA-Z().+\-*/=±\\^_{}]*)*)/g,
            (match, prefix, body) => {
                const trimmed = body.trim();
                if (!trimmed || trimmed.length < 2 || !/\^\{/.test(trimmed)) return match;
                if (!/^[0-9a-zA-Z().+\-*/=±\\^_{}\s]+$/.test(trimmed)) return match;
                return `${prefix}\\(${trimmed}\\)`;
            }
        );

        s = s.replace(
            /\\[a-zA-Z]+(?:\{[^}]*\}|\d+)*(?:[\s=+\-*/^_,0-9]|\\[a-zA-Z]+(?:\{[^}]*\}|\d+)*)*/g,
            (match) => {
                const trimmed = match.trim();
                if (!trimmed || !/\\[a-zA-Z]/.test(trimmed)) return match;
                return `\\(${trimmed}\\)`;
            }
        );

        // راند ۴۴: کسرهای ساده (۷/۱۴ یا 7/14) بیرون از $...$ هم به \frac تبدیل شوند تا در RTL جابجا نشوند
        s = s.replace(
            /(^|[^0-9۰-۹٠-٩\/:])([0-9۰-۹٠-٩]+)\s*\/\s*([0-9۰-۹٠-٩]+)(?![0-9۰-۹٠-٩\/])/g,
            (m, pre, a, b) => `${pre}\\(\\frac{${persianDigitsToAscii(a)}}{${persianDigitsToAscii(b)}}\\)`
        );

        return restoreDelimitedMath(s, saved);
    }

    function prepareMathText(text) {
        let result = replaceMathSymbols(String(text || ''));
        result = fixBareLatexCommands(result);
        result = fixMisplacedCarets(result);
        result = result.replace(/`([^`]+)`/g, (match, inner) => `\\(${backtickContentToLatex(inner)}\\)`);
        result = normalizeMathDelimiters(result);
        result = wrapInlineMathSnippets(result);
        result = wrapBareLatexBlocks(result);
        return result;
    }

    function renderLatex(latex, displayMode) {
        const body = String(latex || '').trim();
        if (!body) return '';
        // راند ۲۱: «عدد سادهٔ داخل $…$» با فونت KaTeX رندر نشود (کوچک/ناهماهنگ) —
        // کسرها ($3/4$، \frac) و هر عبارتِ دارای حرف/بک‌اسلش مسیر KaTeX را می‌روند.
        const plainRe = /^[\d\u06F0-\u06F9\u0660-\u0669\s+\u2212×÷*.,،٫()%°=<>-]+$/;
        if (!displayMode && plainRe.test(body) && /[\d\u06F0-\u06F9\u0660-\u0669]/.test(body)) {
            const faBody = persianDigitsToAscii(body).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d]);
            return `<span class="duo-num quiz-num-plain" dir="ltr" style="unicode-bidi:isolate">${escapeHtml(faBody)}</span>`;
        }
        if (typeof katex === 'undefined') {
            // راند ۷: حتی فالبک هم bidi-ایزوله باشد تا علامت‌ها وارونه نشوند
            const esc = `<span class="quiz-math-fallback">${escapeHtml(body)}</span>`;
            return (typeof window !== 'undefined' && typeof window.bidiProtectEscapedHtml === 'function')
                ? window.bidiProtectEscapedHtml(esc) : esc;
        }
        try {
            const texBody = persianDigitsToAscii(body)
                .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
            return katex.renderToString(texBody, {
                throwOnError: false,
                displayMode: !!displayMode,
                strict: false,
                trust: true,
                output: 'html',
            });
        } catch {
            return `<span class="quiz-math-fallback">${escapeHtml(body)}</span>`;
        }
    }

    const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

    function formatPlainChunk(chunk, boldParts) {
        if (!chunk) return '';
        // راند ۴۷ (قانون ۹ پروژه: اعداد فارسی در UI) — متن سادهٔ بیرون از $…$، مثل
        // «زاویه‌ی محاطی 40 درجه»، با ارقام لاتین می‌ماند. داخل لاتکس دست نمی‌خورد.
        const faChunk = String(chunk).replace(/[0-9]/g, (d) => FA_DIGITS[+d]);
        let out = escapeHtml(faChunk);
        out = out.replace(/\x00B(\d+)\x00/g, (_, index) => {
            const inner = boldParts[Number(index)] || '';
            return `<strong>${escapeHtml(inner)}</strong>`;
        });
        // راند ۷: ایزوله‌سازی bidi برای متن سادهٔ بیرون از $…$ —
        // تا «-۵» به شکل «۵-» و «۳<۵» وارونه رندر نشود (موتور locale_utils).
        if (typeof window !== 'undefined' && typeof window.bidiProtectEscapedHtml === 'function') {
            try { out = window.bidiProtectEscapedHtml(out); } catch (_) { /* بی‌خطر */ }
        }
        return out;
    }

    const _fmtCache = new Map();
    const _FMT_CACHE_MAX = 600;

    function formatText(text) {
        if (!text) return '';
        const key = String(text);
        let hit = _fmtCache.get(key);
        if (hit !== undefined) return hit;

        let src = prepareMathText(key);
        const boldParts = [];
        src = src.replace(/\*\*([^*]+)\*\*/g, (match, inner) => {
            boldParts.push(inner);
            return `\x00B${boldParts.length - 1}\x00`;
        });

        let html = '';
        let pos = 0;

        while (pos < src.length) {
            let bestIdx = -1;
            let bestDelim = null;
            for (const delim of QUIZ_MATH_DELIMS) {
                const idx = src.indexOf(delim.open, pos);
                if (idx !== -1 && (bestIdx === -1 || idx < bestIdx)) {
                    bestIdx = idx;
                    bestDelim = delim;
                }
            }

            if (!bestDelim) {
                html += formatPlainChunk(src.slice(pos), boldParts);
                break;
            }

            html += formatPlainChunk(src.slice(pos, bestIdx), boldParts);
            const contentStart = bestIdx + bestDelim.open.length;
            const closeIdx = src.indexOf(bestDelim.close, contentStart);
            if (closeIdx === -1) {
                html += formatPlainChunk(src.slice(bestIdx), boldParts);
                break;
            }

            const latex = src.slice(contentStart, closeIdx);
            const rendered = renderLatex(latex, bestDelim.display);
            const cls = bestDelim.display ? ' quiz-math-span--block' : ' quiz-math-span--inline';
            html += `<span class="quiz-math-span${cls}" dir="ltr" style="unicode-bidi:isolate">${rendered}</span>`;
            pos = closeIdx + bestDelim.close.length;
        }

        // memoize (LRU-ish) — lesson pages re-render identical strings often
        if (_fmtCache.size >= _FMT_CACHE_MAX) {
            const firstKey = _fmtCache.keys().next().value;
            _fmtCache.delete(firstKey);
        }
        _fmtCache.set(key, html);
        return html;
    }

    global.QuizMath = {
        formatText,
        prepareMathText,
        escapeHtml,
    };

    /* ═══ راند ۴۵ — رندرر مشترک مرور سؤال (QuizReviewRenderer) ═══
       مرور پس از آزمون و تب «آزمون‌های من» از یک تابع مشترک استفاده می‌کنند تا
       LaTeX/شکل/گزینه‌ها همه‌جا یکسان رندر شوند (رفع «لاتکس بعد از آزمون خراب است»).
       فرمت ورودی (d): {text, options[], selected, correct, isCorrect, explanation, figure} */
    function reviewLetters() { return ['الف', 'ب', 'ج', 'د', 'ه', 'و']; }

    function reviewOptionHtml(opt, index) {
        let body = String(opt == null ? '' : opt).trim();
        body = body.replace(/^\s*(?:الف|[بجد])\s*\)\s*[\u200e\u200f\u202a-\u202e\u2066-\u2069\u00a0]?\s*/, '');
        return '<span class="qrr-opt-letter">' + reviewLetters()[index] + ')</span>' +
               '<span class="qrr-opt-body quiz-math-content">' + formatText(body) + '</span>';
    }

    function renderReviewQuestion(container, d, opts) {
        opts = opts || {};
        if (!container || !d) return;
        const letters = reviewLetters();
        const options = Array.isArray(d.options) ? d.options : [];
        const correctIdx = (d.correct !== null && d.correct !== undefined) ? Number(d.correct) : -1;
        const selectedIdx = (d.selected !== null && d.selected !== undefined) ? Number(d.selected) : -1;
        const ok = !!d.isCorrect;

        const rowsHtml = options.map(function (opt, i) {
            let cls = 'qrr-option';
            if (i === correctIdx) cls += ' qrr-option--correct';
            if (i === selectedIdx && !ok) cls += ' qrr-option--wrong';
            if (i === selectedIdx) cls += ' qrr-option--picked';
            const mark = i === correctIdx ? '✓' : (i === selectedIdx && !ok ? '✗' : '');
            return '<div class="' + cls + '">' + reviewOptionHtml(opt, i) +
                   (mark ? '<span class="qrr-mark">' + mark + '</span>' : '') + '</div>';
        }).join('');

        /* راند ۵۷: شکل خودکار برای سؤال بدون figure */
        const autoSpec = (!d.figure && global.AutoFigure) ? global.AutoFigure.specFor(d) : null;
        const selectedTxt = (selectedIdx >= 0 && options[selectedIdx] != null)
            ? letters[selectedIdx] : '—';
        const correctTxt = (correctIdx >= 0 && options[correctIdx] != null)
            ? letters[correctIdx] : '—';

        container.innerHTML =
            '<div class="qrr-item ' + (ok ? 'qrr-item--ok' : 'qrr-item--bad') + '">' +
              '<div class="qrr-head">' +
                '<span class="qrr-badge ' + (ok ? 'qrr-badge--ok' : 'qrr-badge--bad') + '">' +
                  (ok ? '✅ درست' : (selectedIdx < 0 ? '⬜ بی‌پاسخ' : '❌ غلط')) + '</span>' +
                (d.topic_title ? '<span class="qrr-topic">' + escapeHtml(d.topic_title) + '</span>' : '') +
                (d.difficulty ? '<span class="qrr-diff">' + escapeHtml(d.difficulty) + '</span>' : '') +
              '</div>' +
              '<div class="qrr-text quiz-math-content">' + formatText(d.text || '') + '</div>' +
              ((d.figure || autoSpec) ? '<div class="qrr-fig" data-qrr-fig="1"></div>' : '') +
              (rowsHtml ? '<div class="qrr-options">' + rowsHtml + '</div>' : '') +
              '<div class="qrr-ansrow"><span>پاسخ شما: <b class="' + (ok ? 'qrr-ok' : 'qrr-bad') + '">' + selectedTxt + '</b></span>' +
              '<span> · پاسخ درست: <b class="qrr-ok">' + correctTxt + '</b></span></div>' +
              (d.explanation ? '<div class="qrr-expl quiz-math-content"><b>💡 پاسخ تشریحی:</b> ' + formatText(d.explanation) + '</div>' : '') +
            '</div>';

        // شکل هندسی GeoFigure (فقط-خواندنی)
        const figBox = container.querySelector('[data-qrr-fig]');
        const figSpec = d.figure || autoSpec;   // راند ۵۷: figure موجود یا شکل خودکار از متن
        if (figBox && figSpec && global.GeoFigure) {
            try {
                if (global.GeoFigure.validate && !global.GeoFigure.validate(figSpec).ok) {
                    figBox.remove();
                } else {
                    const renderFig = global.GeoFigure.renderCached || global.GeoFigure.render;
                    renderFig(figBox, figSpec);
                }
            } catch (e) { try { figBox.remove(); } catch (_) { /* noop */ } }
        } else if (figBox) {
            try { figBox.remove(); } catch (_) { /* noop */ }
        }
    }

    global.QuizReviewRenderer = { render: renderReviewQuestion };
})(typeof window !== 'undefined' ? window : globalThis);
