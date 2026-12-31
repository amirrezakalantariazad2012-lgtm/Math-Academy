/* ═══════════════════════════════════════════════════════════════
   parrot_format.js — فرمت پاسخ طوطی دانا (راند ۴)
   ═══════════════════════════════════════════════════════════════
   مشکل اسکرین‌شات کاربر: پنل طوطی فهرست خام درس را مثل «دیوار متن»
   می‌ریخت. این ماژول لایهٔ نمایش است:
   • render(text)        — مارک‌داون (MDRender/KaTeX) + ضد-دیوار:
                           فهرست خام سرفصل‌ها → کارت ساخت‌یافته
   • renderStructured(s) — {title,intro,key_points,example} → کارت زیبا
   • chipsHtml/bindChips — چیپ‌های اقدام سریع (کلیک = ارسال همان متن)
   • renderBriefingActions(actions) — دکمه‌های اقدام بریفینگ روزانه
   خودکفا: استایل خودش را یک‌بار تزریق می‌کند؛ بدون MDRender هم با
   پارسر داخلی (تیتر/بولت/بولد/کد) کار می‌کند. متن کاربر همیشه escape.
   یکپارچه‌سازی (mascot.js): fmtReply = (t) => ParrotFormat.render(t)
   و بعد از pushMsg: ParrotFormat.bindChips(el, (chip)=>{input.value=chip;sendChat();})
   ═══════════════════════════════════════════════════════════════ */
(() => {
    'use strict';
    if (window.ParrotFormat) return;

    const esc = (s) => String(s ?? '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    /* ── استایل یک‌بار ── */
    function ensureStyle() {
        if (document.getElementById('parrot-format-style')) return;
        const st = document.createElement('style');
        st.id = 'parrot-format-style';
        st.textContent = `
.pf-md{line-height:1.95;font-size:14px;word-break:break-word}
.pf-md h2,.pf-md h3,.pf-md h4{margin:.2em 0 .45em;font-size:15.5px;line-height:1.6}
.pf-md p{margin:.35em 0}
.pf-md ul,.pf-md ol{margin:.35em 0;padding-inline-start:1.25em}
.pf-md li{margin:.28em 0}
.pf-md li::marker{color:#16a34a;font-weight:800}
.pf-md code{background:rgba(100,116,139,.16);border-radius:6px;padding:0 5px;direction:ltr;unicode-bidi:embed}
.pf-card{background:linear-gradient(160deg,rgba(34,197,94,.10),rgba(56,189,248,.08));
 border:1px solid rgba(34,197,94,.30);border-radius:16px;padding:12px 14px}
.pf-card__title{font-weight:800;font-size:15.5px;margin-bottom:6px}
.pf-card__k{font-size:12px;font-weight:800;color:#15803d;margin:10px 0 2px}
.pf-card__example{background:rgba(255,255,255,.55);border:1px dashed rgba(22,163,74,.4);
 border-radius:12px;padding:8px 12px;margin-top:4px}
html[data-theme="dark"] .pf-card__example{background:rgba(15,23,42,.45)}
.pf-chips{display:flex;flex-wrap:wrap;gap:7px;margin-top:10px}
.pf-chip{font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;
 border:1px solid rgba(22,163,74,.45);color:inherit;background:rgba(34,197,94,.10);
 border-radius:999px;padding:6px 13px;min-height:36px;transition:transform .12s,background .12s}
.pf-chip:hover{background:rgba(34,197,94,.22)}
.pf-chip:active{transform:scale(.96)}
.pf-actions{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-top:12px}
.pf-act{display:flex;flex-direction:column;gap:2px;text-align:start;font:inherit;cursor:pointer;
 border:1px solid rgba(99,102,241,.35);background:rgba(99,102,241,.08);color:inherit;
 border-radius:14px;padding:10px 12px;min-height:52px;transition:transform .12s,background .12s}
.pf-act:hover{background:rgba(99,102,241,.16)}
.pf-act:active{transform:scale(.98)}
.pf-act b{font-size:13.5px}
.pf-act small{font-size:11.5px;opacity:.75;line-height:1.6}
.pf-act--primary{background:linear-gradient(120deg,#6366f1,#8b5cf6);color:#fff;border-color:transparent}
.pf-act--primary small{opacity:.9}`;
        document.head.appendChild(st);
    }

    /* ── ضد-دیوار (آینهٔ backend/parrot.py) ── */
    const OUTLINE = ['کارگاه', 'داستان استدلال', 'مثال حل شده', 'حل شده مثال',
        'فصل:', 'زنجیره دلیل', 'آزمون فصل', 'سوال طلایی'];

    function cleanLines(text) {
        const seen = new Set(); const out = [];
        String(text || '').replace(/\r/g, '\n').split('\n').forEach((raw) => {
            const line = raw.replace(/\s+/g, ' ').trim().replace(/^[•\-–—\t ]+/, '');
            if (line.length < 3 || seen.has(line)) return;
            seen.add(line); out.push(line);
        });
        return out;
    }

    function isWall(text) {
        const raw = String(text || '');
        if (raw.includes('```') || (raw.match(/\$/g) || []).length >= 4) return false;
        const lines = cleanLines(raw);
        if (lines.length >= 7) {
            const short = lines.filter((l) => l.length <= 70 && !/[.؟!؛]$/.test(l)).length;
            const markers = lines.filter((l) => OUTLINE.some((m) => l.includes(m))).length;
            if (short >= lines.length * 0.7 || markers >= 2) return true;
        }
        return raw.length > 900 && (raw.match(/\n/g) || []).length < 2
            && (raw.match(/[.۔]/g) || []).length < 3;
    }

    function structureWall(text, title) {
        const lines = cleanLines(text);
        const concepts = lines.filter((l) => !OUTLINE.some((m) => l.includes(m)));
        const picked = (concepts.length ? concepts : lines).slice(0, 5);
        let md = `## 🦜 ${title || 'خلاصهٔ این بخش'}\n\n**نکته‌های کلیدی:**\n`
            + picked.map((l) => `- ${l.slice(0, 110)}`).join('\n');
        if (lines.length > picked.length) {
            md += `\n\nاین بخش ${lines.length.toLocaleString('fa-IR')} زیرمبحث دارد؛ مهم‌ترین‌ها را بالا آوردم تا شلوغ نشود.`;
        }
        md += '\n\n**قدم بعدی:** بگو کدام نکته را با مثال باز کنم، یا «از این درس یک سوال بده» را بزن.';
        return md;
    }

    /* ── مارک‌داون داخلی (فالبک وقتی MDRender نیست) ── */
    function inline(s) {
        return esc(s)
            .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
            .replace(/`([^`]+)`/g, '<code>$1</code>');
    }

    function renderOwnMd(text) {
        const lines = String(text || '').split('\n');
        let html = ''; let list = null; let para = [];
        const flushPara = () => {
            if (para.length) html += `<p>${para.map(inline).join('<br>')}</p>`;
            para = [];
        };
        const flushList = () => {
            if (list) html += `<${list.tag}>${list.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${list.tag}>`;
            list = null;
        };
        lines.forEach((line) => {
            const t = line.trim();
            const h = t.match(/^(#{1,4})\s+(.+)$/);
            const ul = t.match(/^[-*•]\s+(.+)$/);
            const ol = t.match(/^[0-9۰-۹]+[).]\s+(.+)$/);
            if (h) { flushPara(); flushList(); html += `<h3>${inline(h[2])}</h3>`; }
            else if (ul || ol) {
                flushPara();
                const tag = ul ? 'ul' : 'ol';
                if (!list || list.tag !== tag) { flushList(); list = { tag, items: [] }; }
                list.items.push((ul || ol)[1]);
            } else if (!t) { flushPara(); flushList(); }
            else { flushList(); para.push(t); }
        });
        flushPara(); flushList();
        return html;
    }

    function mdToHtml(text) {
        try {
            if (window.MDRender && typeof window.MDRender.render === 'function') {
                return window.MDRender.render(text);
            }
        } catch (_) { /* فالبک داخلی */ }
        return renderOwnMd(text);
    }

    /* پاسخ خام طوطی → HTML زیبا (دیوار هم ساخت‌یافته می‌شود) */
    function render(text, opts = {}) {
        ensureStyle();
        let raw = String(text ?? '').trim();
        if (!raw) return '';
        if (isWall(raw)) raw = structureWall(raw, opts.title || '');
        return `<div class="pf-md">${mdToHtml(raw)}</div>`;
    }

    /* JSON ساخت‌یافتهٔ سرور → کارت عنوان/نکته/مثال */
    function renderStructured(s) {
        ensureStyle();
        if (!s || typeof s !== 'object') return '';
        const points = (Array.isArray(s.key_points) ? s.key_points : []).filter(Boolean).slice(0, 5);
        if (!s.title && !points.length && !s.example && !s.intro) return '';
        return `<div class="pf-card pf-md">
            ${s.title ? `<div class="pf-card__title">🦜 ${esc(s.title)}</div>` : ''}
            ${s.intro ? `<p>${inline(s.intro)}</p>` : ''}
            ${points.length ? `<div class="pf-card__k">نکته‌های کلیدی</div>
                <ul>${points.map((p) => `<li>${mdToHtml(String(p)).replace(/^<p>|<\/p>$/g, '')}</li>`).join('')}</ul>` : ''}
            ${s.example ? `<div class="pf-card__k">مثال</div>
                <div class="pf-card__example">${mdToHtml(String(s.example))}</div>` : ''}
        </div>`;
    }

    function chipsHtml(chips) {
        ensureStyle();
        const list = (Array.isArray(chips) ? chips : []).filter(Boolean).slice(0, 4);
        if (!list.length) return '';
        return `<div class="pf-chips">${list.map((c) =>
            `<button type="button" class="pf-chip" data-pf-chip="${esc(c)}">${esc(c)}</button>`).join('')}</div>`;
    }

    /* کلیک چیپ → onPick(text)؛ میزبان متن را در ورودی می‌گذارد و ارسال می‌کند */
    function bindChips(root, onPick) {
        if (!root || typeof onPick !== 'function') return;
        root.querySelectorAll('[data-pf-chip]').forEach((btn) => {
            if (btn.dataset.pfBound) return;
            btn.dataset.pfBound = '1';
            btn.addEventListener('click', () => onPick(btn.getAttribute('data-pf-chip') || ''));
        });
    }

    /* دکمه‌های اقدام بریفینگ: [{kind,page,icon,label,reason}] — صفحه را سرور داده */
    function briefingActionsHtml(actions) {
        ensureStyle();
        const list = (Array.isArray(actions) ? actions : []).filter((a) => a && a.page && a.label).slice(0, 3);
        if (!list.length) return '';
        return `<div class="pf-actions">${list.map((a, i) =>
            `<button type="button" class="pf-act${i === 0 ? ' pf-act--primary' : ''}" data-aie-go="${esc(a.page)}">
                <b>${esc(a.icon || '▸')} ${esc(a.label)}</b>
                ${a.reason ? `<small>${esc(a.reason)}</small>` : ''}
            </button>`).join('')}</div>`;
    }

    window.ParrotFormat = {
        render, renderStructured, chipsHtml, bindChips,
        briefingActionsHtml, isWall, structureWall, esc,
    };
})();
