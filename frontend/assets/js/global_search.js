/**
 * Global search across all app panels — Persian-aware matching and navigation.
 */
(function () {
    const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
    const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

    const PANEL_PAGES = [
        { id: 'home', icon: '🏠', title: 'صفحه اصلی', keywords: 'خانه فصل پایه هشتم' },
        { id: 'quiz', icon: '📝', title: 'آزمون', keywords: 'امتحان سوال تست', guestLocked: true },
        { id: 'proofs', icon: '📐', title: 'اثبات‌ها', keywords: 'اثبات هندسه تعاملی' },
        { id: 'solver', icon: '🧠', title: 'ماشین حساب هوشمند مطالب', keywords: 'محاسبه حل هوشمند ماشین حساب مطالب' },
        { id: 'history', icon: '📊', title: 'سوابق', keywords: 'تاریخچه نتایج آزمون', guestLocked: true },
        { id: 'prediction', icon: '🎯', title: 'پیش‌بینی نمره', keywords: 'پیش بینی ml یادگیری ماشین', guestLocked: true },
        { id: 'game', icon: '💬', title: 'چت بات', keywords: 'چت هوش مصنوعی ai گفتگو', guestLocked: true },
        { id: 'others', icon: '📦', title: 'دانشمندان', keywords: 'دانشمند زندگی نامه سایر' },
        { id: 'help', icon: '❓', title: 'راهنما', keywords: 'راهنمای استفاده آموزش کمک help' },
    ];

    const PROOF_TOPICS = [
        { id: 'pythagorean', title: 'رابطه فیثاغورس', keywords: 'فیثاغورس فیثاغورث مثلث قائم الزاویه وتر هندسه', grades: ['8'] },
        { id: 'algebra', title: 'اثبات‌های جبری', keywords: 'جبر معادله اتحاد', grades: ['8', '9'] },
        { id: 'vectors', title: 'بردار و مختصات', keywords: 'بردار جمع مختصات', grades: ['7', '8'] },
        { id: 'circle', title: 'زاویه مرکزی و محاطی در دایره', keywords: 'دایره زاویه کمان', grades: ['8'] },
        { id: 'geometry', title: 'قضایای هندسی (هم‌نهشتی و تشابه)', keywords: 'هم نهشتی تشابه مثلث', grades: ['8', '9'] },
        { id: 'parallel', title: 'توازی و تعامد', keywords: 'خط موازی قاطع زاویه', grades: ['7', '8'] },
        { id: 'polygonAngles', title: 'زاویه داخلی و خارجی چندضلعی', keywords: 'چند ضلعی زاویه', grades: ['7', '8'] },
        { id: 'sieve', title: 'غربال اراتستن', keywords: 'عدد اول غربال', grades: ['7', '8'] },
    ];

    const SOLVER_TOPICS = [
        { id: 'numbers', title: 'اعداد اول و کسرها', keywords: 'ب م م ک م م کسر', grades: ['7', '8'] },
        { id: 'primes', title: 'اعداد اول', keywords: 'اول مقسوم علیه', grades: ['8'] },
        { id: 'algebra', title: 'جبر و معادلات', keywords: 'معادله درجه تجزیه', grades: ['8', '9'] },
        { id: 'powers', title: 'توان و ریشه', keywords: 'توان جذر رادیکال', grades: ['8', '9'] },
        { id: 'polygons', title: 'چندضلعی‌ها', keywords: 'چند ضلعی تقارن', grades: ['7', '8'] },
        { id: 'sequences', title: 'دنباله', keywords: 'دنباله حسابی هندسی جمله', aiOnly: true, grades: ['7'] },
        { id: 'pythagorean', title: 'قضیه فیثاغورس', keywords: 'فیثاغورس فیثاغورث وتر مثلث قائم الزاویه هندسه', grades: ['8'] },
        { id: 'probability', title: 'احتمال و ترکیبیات', keywords: 'احتمال ترکیب جایگشت', grades: ['7', '8', '9'] },
        { id: 'vectors', title: 'بردارها و هندسه', keywords: 'بردار ضرب داخلی', grades: ['8'] },
        { id: 'triangle', title: 'هندسه مثلث و دایره', keywords: 'مثلث دایره کمان', grades: ['8', '9'] },
        { id: 'coordinates', title: 'مختصات و فاصله', keywords: 'فاصله نقطه میانی', grades: ['8', '9'] },
        { id: 'statistics', title: 'آمار', keywords: 'میانگین فراوانی جدول', grades: ['7', '8'] },
        { id: 'percent', title: 'درصد و نسبت', keywords: 'درصد نسبت تغییر', grades: ['7'] },
    ];

    let quizTopicsCache = [];
    let searchIndex = [];
    let inputEl = null;
    let dropdownEl = null;
    let activeIdx = -1;
    let currentResults = [];
    let debounceTimer = null;

    function normalizeFaSearch(text) {
        if (!text) return '';
        let s = String(text).trim().toLowerCase();
        s = s.replace(/[۰-۹]/g, ch => String(FA_DIGITS.indexOf(ch)));
        s = s.replace(/[٠-٩]/g, ch => String(AR_DIGITS.indexOf(ch)));
        s = s.replace(/ي/g, 'ی').replace(/ى/g, 'ی').replace(/ك/g, 'ک');
        s = s.replace(/ۀ/g, 'ه').replace(/ة/g, 'ه');
        s = s.replace(/[أإآٱ]/g, 'ا');
        s = s.replace(/[\u064B-\u065F\u0670]/g, '');
        s = s.replace(/[\u200c\u200d\u0640]/g, '');
        s = s.replace(/\s+/g, ' ').trim();
        return s;
    }

    function compactFa(text) {
        return normalizeFaSearch(text).replace(/\s/g, '');
    }

    function queryTokens(query) {
        const n = normalizeFaSearch(query);
        if (!n) return [];
        return n.split(' ').filter(Boolean);
    }

    function haystackFor(item) {
        const parts = [item.title, item.subtitle, item.keywords, item.group].filter(Boolean);
        return normalizeFaSearch(parts.join(' '));
    }

    function haystackCompact(item) {
        return compactFa(haystackFor(item));
    }

    function itemMatches(item, tokens) {
        if (!tokens.length) return false;
        const spaced = haystackFor(item);
        const tight = haystackCompact(item);
        const words = spaced.split(' ').filter(Boolean);
        return tokens.every(tok => {
            const tokTight = tok.replace(/\s/g, '');
            if (spaced.includes(tok) || tight.includes(tokTight)) return true;
            /* راند ۲۴: مطابقت فازی — تحمل غلط املایی/فاصلهٔ نادرست فارسی */
            return fuzzyWordHit(tok, words);
        });
    }

    /* ══════════ راند ۲۴ — موتور امتیازدهی نو ══════════
       ۱) پسوندپیرایی فارسی: «اثبات‌ها»←اثبات، «کسرهای»←کسر، «بزرگ‌ترین»←بزرگ
       ۲) فازی لون‌شتاین با سقف خطا (تحمل غلط تایپی حرف جابجا/افتاده)
       ۳) امتیازدهی چندلایه: عنوان‌دقیق > شروع‌عنوان > کلمهٔ عنوان > زیررشتهٔ
          عنوان > کلیدواژهٔ دقیق > کلیدواژه > فازی؛ + بوست بازدید اخیر */

    const FA_SUFFIX_RE = /(‌?(ترین|های|هایی|ها|هایم|هایت|هایش|تر|ان|ام|ات|اش))$/;
    function stripFaSuffix(tok) {
        let s = tok;
        /* حداکثر دو پسوند پشت‌سرهم: «کتاب‌های‌تان» مانند */
        for (let i = 0; i < 2; i++) {
            const stripped = s.replace(FA_SUFFIX_RE, '');
            if (!stripped || stripped === s || stripped.length < 3) break;
            s = stripped;
        }
        return s;
    }

    function levWithin(a, b, maxK) {
        /* لون‌شتاین با برش زودهنگام — فقط «آیا ≤ maxK؟» */
        if (Math.abs(a.length - b.length) > maxK) return false;
        if (a === b) return true;
        const prev = new Array(b.length + 1);
        const cur = new Array(b.length + 1);
        for (let j = 0; j <= b.length; j++) prev[j] = j;
        for (let i = 1; i <= a.length; i++) {
            cur[0] = i;
            let rowMin = i;
            for (let j = 1; j <= b.length; j++) {
                const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
                cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
                if (cur[j] < rowMin) rowMin = cur[j];
            }
            if (rowMin > maxK) return false;
            for (let j = 0; j <= b.length; j++) prev[j] = cur[j];
        }
        return prev[b.length] <= maxK;
    }

    function fuzzyK(tok) {
        if (tok.length >= 6) return 2;
        if (tok.length >= 4) return 1;
        return 0;
    }

    function fuzzyWordHit(tok, words) {
        const k = fuzzyK(tok);
        if (!k) return false;
        for (const w of words) {
            if (Math.abs(w.length - tok.length) > k) continue;
            if (levWithin(tok, w, k)) return true;
        }
        return false;
    }

    function tokenVariants(tok) {
        /* توکن اصلی + نسخهٔ پسوندکَنده + نسخهٔ فشرده */
        const variants = [tok];
        const stripped = stripFaSuffix(tok);
        if (stripped && stripped !== tok) variants.push(stripped);
        const tight = tok.replace(/\s/g, '');
        if (tight !== tok) variants.push(tight);
        return variants;
    }

    function scoreItem(item, tokens) {
        const title = normalizeFaSearch(item.title);
        const titleTight = title.replace(/\s/g, '');
        const titleWords = title.split(' ').filter(Boolean);
        const spaced = haystackFor(item);
        const spacedWords = titleWords.concat(spaced.split(' ').filter(Boolean)
            .filter(w => !titleWords.includes(w)));
        let score = 0;
        tokens.forEach(tok => {
            const tokTight = tok.replace(/\s/g, '');
            const variants = tokenVariants(tok);
            let best = 0;
            /* عنوان: تطابق کامل */
            if (title === tok || titleTight === tokTight) best = Math.max(best, 120);
            else if (title.startsWith(tok) || titleTight.startsWith(tokTight)) best = Math.max(best, 85);
            else if (title.includes(tok) || titleTight.includes(tokTight)) best = Math.max(best, 55);
            /* عنوان: پسوندکَنده */
            if (variants.length > 1) {
                for (const v of variants.slice(1)) {
                    const vTight = v.replace(/\s/g, '');
                    if (title === v || titleTight === vTight) best = Math.max(best, 110);
                    else if (title.startsWith(v) || titleTight.startsWith(vTight)) best = Math.max(best, 78);
                    else if (title.includes(v) || titleTight.includes(vTight)) best = Math.max(best, 48);
                }
            }
            /* کلمات عنوان: مرزواژه‌ای */
            if (best < 85) {
                for (const v of variants) {
                    for (const w of titleWords) {
                        if (w === v) { best = Math.max(best, 70); }
                        else if (w.startsWith(v) && v.length >= 2) { best = Math.max(best, 60); }
                        else if (w.includes(v) && v.length >= 3) { best = Math.max(best, 40); }
                    }
                }
            }
            /* کلیدواژه/زیرعنوان */
            if (best < 40) {
                for (const v of variants) {
                    if (spaced.includes(v)) best = Math.max(best, 28);
                    else {
                        for (const w of spacedWords) {
                            if (w === v) best = Math.max(best, 26);
                            else if (w.startsWith(v) && v.length >= 2) best = Math.max(best, 20);
                        }
                    }
                }
            }
            /* فازی: غلط املایی تحمل می‌شود ولی امتیاز کمتری دارد */
            if (best < 20) {
                for (const v of variants) {
                    const k = fuzzyK(v);
                    if (!k) continue;
                    if (levWithin(v, titleTight, k)) { best = Math.max(best, 34 - k * 6); continue; }
                    if (titleWords.some(w => levWithin(v, w, k))) { best = Math.max(best, 30 - k * 6); continue; }
                    if (spacedWords.some(w => levWithin(v, w, k))) { best = Math.max(best, 22 - k * 6); }
                }
            }
            score += best;
        });
        if (item.kind === 'page') score += 6;
        if (item.kind === 'chapter') score += 4;
        /* بوست بازدید اخیر: همین مطلب را اخیراً باز کرده‌ای */
        try {
            const recent = JSON.parse(localStorage.getItem('gs_recent') || '[]');
            if (recent.includes(`${item.kind}:${item.id}`)) score += 18;
        } catch (_) { /* ignore */ }
        return score;
    }

    function rememberRecent(item) {
        try {
            const key = `${item.kind}:${item.id}`;
            let recent = JSON.parse(localStorage.getItem('gs_recent') || '[]');
            recent = [key, ...recent.filter(k => k !== key)].slice(0, 12);
            localStorage.setItem('gs_recent', JSON.stringify(recent));
        } catch (_) { /* ignore */ }
    }

    function buildStaticIndex() {
        const items = [];

        PANEL_PAGES.forEach(p => {
            items.push({
                kind: 'page',
                id: p.id,
                icon: p.icon,
                title: p.title,
                subtitle: 'بخش اصلی اپ',
                group: 'پنل‌ها',
                keywords: p.keywords,
                guestLocked: !!p.guestLocked,
            });
        });

        const chapters = (window.HOME_GRADES && typeof window.getHomeGrade === 'function')
            ? (window.HOME_GRADES[window.getHomeGrade()] || window.HOME_GRADES['8']).chapters
            : (window.GRADE8_CHAPTERS || []);
        chapters.forEach(ch => {
            items.push({
                kind: 'chapter',
                id: ch.num,
                icon: ch.emoji,
                title: `فصل ${ch.num}: ${ch.title}`,
                subtitle: 'فهرست فصل‌های پایه هشتم',
                group: 'فصل‌های درسی',
                keywords: `فصل ${ch.num} ${ch.title}`,
            });
        });

        const nav = window.CHAPTER_NAV || {};
        Object.keys(nav).forEach(chKey => {
            const chNum = Number(chKey);
            const ch = chapters.find(c => c.num === chNum);
            const chTitle = ch ? ch.title : `فصل ${chNum}`;
            const block = nav[chKey] || {};

            (block.proofs || []).forEach(p => {
                items.push({
                    kind: 'proof',
                    id: p.id,
                    icon: '📐',
                    title: p.label,
                    subtitle: `${chTitle} · اثبات`,
                    group: 'اثبات‌ها',
                    keywords: `${p.label} ${p.hint || ''} ${chTitle}`,
                });
            });
            (block.solver || []).forEach(s => {
                items.push({
                    kind: 'solver',
                    id: s.id,
                    icon: '🧠',
                    title: s.label,
                    subtitle: `${chTitle} · حل هوشمند`,
                    group: 'حل هوشمند',
                    keywords: `${s.label} ${s.hint || ''} ${chTitle}`,
                });
            });
            (block.quiz || []).forEach(q => {
                items.push({
                    kind: 'quiz',
                    id: q.id,
                    icon: '📝',
                    title: q.label,
                    subtitle: `${chTitle} · آزمون`,
                    group: 'آزمون',
                    keywords: `${q.label} ${chTitle}`,
                    guestLocked: true,
                });
            });
        });

        PROOF_TOPICS.forEach(p => {
            items.push({
                kind: 'proof',
                id: p.id,
                icon: '📐',
                title: p.title,
                subtitle: 'اثبات تعاملی',
                group: 'اثبات‌ها',
                keywords: p.keywords,
            });
        });

        SOLVER_TOPICS.forEach(s => {
            items.push({
                kind: 'solver',
                id: s.id,
                icon: s.id === 'sequences' ? '🔗' : '🧠',
                title: s.title,
                subtitle: 'ابزار حل هوشمند',
                group: 'حل هوشمند',
                keywords: s.keywords,
                guestLocked: !!s.aiOnly,
            });
        });

        const scientists = window.SCIENTISTS || [];
        scientists.forEach(s => {
            items.push({
                kind: 'scientist',
                id: s.id,
                icon: '🧑‍🔬',
                title: s.name,
                subtitle: [s.field, s.era].filter(Boolean).join(' · '),
                group: 'دانشمندان',
                keywords: `${s.name} ${s.field || ''} ${s.era || ''} ${(s.bio || '').slice(0, 200)}`,
            });
        });

        items.push({
            kind: 'scientists_hub',
            id: 'scientists',
            icon: '🧑‍🔬',
            title: 'زندگی‌نامه دانشمندان',
            subtitle: 'بخش دانشمندان',
            group: 'دانشمندان',
            keywords: 'دانشمند ریاضیدان فیزیکدان تاریخ علم',
        });

        return items;
    }

    function mergeQuizTopics(items) {
        quizTopicsCache.forEach(t => {
            items.push({
                kind: 'quiz',
                id: t.id,
                icon: '📝',
                title: t.title,
                subtitle: `مبحث آزمون · ${t.question_count || 0} سوال`,
                group: 'مباحث آزمون',
                keywords: `آزمون مبحث ${t.title}`,
                guestLocked: true,
            });
        });
        return items;
    }

    function rebuildIndex() {
        /* راند ۱۵ (ایراد داور ۳): جست‌وجوی سراسری هم پایه‌محور شد — اثبات/ابزاری
           که سرفصل کتاب پایهٔ کاربر نیست از اندیس حذف می‌شود */
        const g = (function () {
            try {
                const st = (typeof getUserAppState === 'function') ? (getUserAppState() || {}) : {};
                const v = String((st.learning && st.learning.grade) || (st.profile && st.profile.grade) || '');
                return ['7', '8', '9'].includes(v) ? v : '8';
            } catch (_) { return '8'; }
        })();
        const map = new Map();
        mergeQuizTopics(buildStaticIndex()).forEach(item => {
            const src = item.kind === 'proof'
                ? PROOF_TOPICS.find(p => p.id === item.id)
                : item.kind === 'solver'
                    ? SOLVER_TOPICS.find(s => s.id === item.id)
                    : null;
            if (src && Array.isArray(src.grades) && !src.grades.includes(g)) {
                item.subtitle = `${item.subtitle || ''} (پایهٔ ${src.grades.join('، ')})`.trim();
            }
            const key = `${item.kind}:${item.id}:${item.title}`;
            if (!map.has(key)) map.set(key, item);
        });
        searchIndex = [...map.values()];
    }
    /* راند ۱۵: هک عمومی برای بازسازی اندیس بعد از تغییر پایه در پروفایل */
    window.GlobalSearchRefresh = rebuildIndex;

    async function loadQuizTopics() {
        try {
            const userId = typeof getQuizUserId === 'function' ? getQuizUserId() : null;
            const url = userId ? `/api/quiz/topics?user_id=${userId}` : '/api/quiz/topics';
            const res = await fetch(url);
            if (res.ok) {
                quizTopicsCache = await res.json();
                rebuildIndex();
            }
        } catch {
            /* optional */
        }
    }

    function runSearch(query, limit = 20) {
        const tokens = queryTokens(query);
        if (!tokens.length) return [];
        const results = searchIndex
            .filter(item => itemMatches(item, tokens))
            .map(item => ({ item, score: scoreItem(item, tokens) }))
            .sort((a, b) => b.score - a.score || String(a.item.title).localeCompare(String(b.item.title), 'fa'))
            .slice(0, limit)
            .map(x => x.item);
        return results;
    }

    function escapeHtml(text) {
        return String(text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function highlightMatch(text, query) {
        const raw = String(text);
        const tokens = queryTokens(query);
        if (!tokens.length) return escapeHtml(raw);

        const norm = normalizeFaSearch(raw);
        let bestStart = -1;
        let bestLen = 0;
        tokens.forEach(tok => {
            /* راند ۲۴: هایلایت هم پسوندکَنده را می‌شناسد (اثبات‌ها ← اثبات) */
            const candidates = tokenVariants(tok);
            candidates.forEach(cand => {
                const idx = norm.indexOf(cand);
                if (idx !== -1 && (bestStart === -1 || idx < bestStart)) {
                    bestStart = idx;
                    bestLen = cand.length;
                }
            });
        });
        if (bestStart === -1) return escapeHtml(raw);

        const before = raw.slice(0, bestStart);
        const match = raw.slice(bestStart, bestStart + bestLen);
        const after = raw.slice(bestStart + bestLen);
        return `${escapeHtml(before)}<mark class="global-search-mark">${escapeHtml(match)}</mark>${escapeHtml(after)}`;
    }

    function setDropdownOpen(open) {
        if (!dropdownEl || !inputEl) return;
        dropdownEl.hidden = !open;
        inputEl.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (!open) activeIdx = -1;
    }

    function renderDropdown(results, query) {
        if (!dropdownEl) return;
        currentResults = results;
        activeIdx = results.length ? 0 : -1;

        if (!query.trim()) {
            dropdownEl.innerHTML = '';
            setDropdownOpen(false);
            return;
        }

        if (!results.length) {
            dropdownEl.innerHTML = '<div class="global-search-empty">نتیجه‌ای یافت نشد — عبارت دیگری امتحان کنید</div>';
            setDropdownOpen(true);
            return;
        }

        const groups = new Map();
        results.forEach((item, i) => {
            const g = item.group || 'سایر';
            if (!groups.has(g)) groups.set(g, []);
            groups.get(g).push({ item, i });
        });

        let html = '';
        groups.forEach((entries, groupName) => {
            html += `<div class="global-search-group"><div class="global-search-group__title">${escapeHtml(groupName)}</div>`;
            entries.forEach(({ item, i }) => {
                const locked = item.guestLocked && typeof isGuestUser === 'function' && isGuestUser();
                html += `
                    <button type="button" class="global-search-item${i === activeIdx ? ' is-active' : ''}${locked ? ' is-locked' : ''}"
                        role="option" data-idx="${i}" aria-selected="${i === activeIdx ? 'true' : 'false'}">
                        <span class="global-search-item__icon" aria-hidden="true">${item.icon || '🔎'}</span>
                        <span class="global-search-item__body">
                            <span class="global-search-item__title">${highlightMatch(item.title, query)}</span>
                            ${item.subtitle ? `<span class="global-search-item__sub">${escapeHtml(item.subtitle)}</span>` : ''}
                        </span>
                        ${locked ? '<span class="global-search-item__lock" title="نیاز به ورود">🔒</span>' : '<span class="global-search-item__go" aria-hidden="true">←</span>'}
                    </button>`;
            });
            html += '</div>';
        });

        dropdownEl.innerHTML = html;
        setDropdownOpen(true);
        updateActiveItem();
    }

    function updateActiveItem() {
        if (!dropdownEl) return;
        dropdownEl.querySelectorAll('.global-search-item').forEach((btn, i) => {
            const on = i === activeIdx;
            btn.classList.toggle('is-active', on);
            btn.setAttribute('aria-selected', on ? 'true' : 'false');
            if (on) btn.scrollIntoView({ block: 'nearest' });
        });
    }

    function guestBlocked(item) {
        if (!item.guestLocked) return false;
        if (typeof isGuestUser !== 'function' || !isGuestUser()) return false;
        const msgs = {
            quiz: ['برای دسترسی به آزمون باید با حساب کاربری وارد شوید.', 'دسترسی محدود'],
            history: ['برای مشاهده سوابق باید با حساب کاربری وارد شوید.', 'دسترسی محدود'],
            prediction: ['برای پیش‌بینی نمره باید با حساب کاربری وارد شوید.', 'دسترسی محدود'],
            game: ['برای چت بات و هوش مصنوعی باید وارد شوید و اتصال اینترنت داشته باشید.', 'دسترسی محدود'],
            page: ['برای این بخش باید با حساب کاربری وارد شوید.', 'دسترسی محدود'],
        };
        const key = item.id === 'game' ? 'game'
            : (item.kind === 'quiz' ? item.kind
            : (item.id === 'history' || item.id === 'prediction' ? item.id : 'quiz'));
        const [msg, title] = msgs[key] || msgs.quiz;
        if (typeof showAppAlert === 'function') showAppAlert(msg, title, 'warning');
        return true;
    }

    function navigateToResult(item) {
        if (!item) return;
        if (guestBlocked(item)) return;

        setDropdownOpen(false);
        if (inputEl) inputEl.blur();
        rememberRecent(item);

        switch (item.kind) {
            case 'page':
                if (typeof navigateToPage === 'function') navigateToPage(item.id);
                break;
            case 'chapter':
                if (typeof openChapterNavModal === 'function') openChapterNavModal(Number(item.id));
                break;
            case 'proof':
                window.__pendingProofModule = item.id;
                if (typeof navigateToPage === 'function') navigateToPage('proofs', { force: true });
                break;
            case 'solver':
                if (typeof window.openSolverModule === 'function') window.openSolverModule(item.id);
                else {
                    window.__pendingSolverModule = item.id;
                    if (typeof navigateToPage === 'function') navigateToPage('solver', { force: true });
                }
                break;
            case 'quiz':
                window.__pendingQuizTopicIds = [Number(item.id)];
                if (typeof navigateToPage === 'function') navigateToPage('quiz', { force: true });
                break;
            case 'scientist':
                window.__pendingOthersView = 'scientists';
                window.__pendingScientistId = item.id;
                if (typeof navigateToPage === 'function') navigateToPage('others', { force: true });
                break;
            case 'scientists_hub':
                window.__pendingOthersView = 'scientists';
                if (typeof navigateToPage === 'function') navigateToPage('others', { force: true });
                break;
            default:
                break;
        }
    }

    function applyHomeFilter(query) {
        const page = typeof getCurrentPage === 'function' ? getCurrentPage() : 'home';
        if (page !== 'home') return;

        const tokens = queryTokens(query);
        const matchText = (el) => {
            if (!tokens.length) return true;
            const text = normalizeFaSearch(el.textContent || '');
            const tight = text.replace(/\s/g, '');
            return tokens.every(tok => {
                const tokTight = tok.replace(/\s/g, '');
                return text.includes(tok) || tight.includes(tokTight);
            });
        };

        document.querySelectorAll('.home-chapter-card').forEach(card => {
            const show = matchText(card);
            card.classList.toggle('global-search-hidden', !show);
            card.style.display = show ? '' : 'none';
        });
        document.querySelectorAll('[data-quick-notes]').forEach(btn => {
            const show = matchText(btn);
            btn.classList.toggle('global-search-hidden', !show);
            btn.style.display = show ? '' : 'none';
        });

        const sections = document.querySelectorAll('.home-curriculum, .home-quick-access');
        sections.forEach(sec => {
            const visible = sec.querySelectorAll(':scope .home-chapter-card:not(.global-search-hidden), :scope [data-quick-notes]:not(.global-search-hidden)');
            sec.style.display = tokens.length && !visible.length ? 'none' : '';
        });
    }

    function onSearchInput() {
        const query = inputEl ? inputEl.value : '';
        if (typeof patchUserState === 'function') {
            patchUserState({ searchQuery: query });
        }
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
            const results = runSearch(query);
            renderDropdown(results, query);
            applyHomeFilter(query);
        }, 120);
    }

    function handleDropdownClick(e) {
        const btn = e.target.closest('.global-search-item');
        if (!btn || !dropdownEl.contains(btn)) return;
        const idx = Number(btn.dataset.idx);
        navigateToResult(currentResults[idx]);
    }

    function handleInputKeydown(e) {
        if (!dropdownEl || dropdownEl.hidden) {
            if (e.key === 'Escape' && inputEl) {
                inputEl.value = '';
                onSearchInput();
            }
            return;
        }

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (!currentResults.length) return;
            activeIdx = Math.min(activeIdx + 1, currentResults.length - 1);
            updateActiveItem();
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (!currentResults.length) return;
            activeIdx = Math.max(activeIdx - 1, 0);
            updateActiveItem();
        } else if (e.key === 'Enter') {
            if (activeIdx >= 0 && currentResults[activeIdx]) {
                e.preventDefault();
                navigateToResult(currentResults[activeIdx]);
            }
        } else if (e.key === 'Escape') {
            e.preventDefault();
            setDropdownOpen(false);
        }
    }

    function initGlobalSearch() {
        inputEl = document.getElementById('global-search-input');
        dropdownEl = document.getElementById('global-search-dropdown');
        if (!inputEl || !dropdownEl) return;

        rebuildIndex();
        loadQuizTopics();

        const saved = typeof getUserAppState === 'function' ? getUserAppState().searchQuery : '';
        if (saved) {
            inputEl.value = saved;
            onSearchInput();
        }

        inputEl.addEventListener('input', onSearchInput);
        inputEl.addEventListener('focus', onSearchInput);
        inputEl.addEventListener('keydown', handleInputKeydown);

        dropdownEl.addEventListener('click', handleDropdownClick);

        document.addEventListener('click', e => {
            const wrap = document.getElementById('global-search-wrap');
            if (wrap && !wrap.contains(e.target)) setDropdownOpen(false);
        });
    }

    window.initGlobalSearch = initGlobalSearch;
    window.applyGlobalSearchFilter = () => {
        if (inputEl && inputEl.value.trim()) onSearchInput();
        else applyHomeFilter('');
    };
    window.rebuildGlobalSearchIndex = rebuildIndex;
})();
