/**
 * mascot.js — ماسکوت «طوطیِ دانا» 🦜 (نسخهٔ ۴.۰ — راند ۷)
 * جغد قبلی جای خود را به یک طوطی زیبای مکائو‌صفت داد!
 *  • حالت‌ها: idle / happy / sad / celebrate / think  (API قدیمی window.Hoosha حفظ شده)
 *  • کلیک روی طوطی ⇦ مینی‌چت هوش مصنوعی باز می‌شود (متصل به همان /api/chat)
 */
(function () {
    'use strict';
    if (window.Hoosha) return;

    let host = null;
    let bubble = null;
    let bubbleTimer = null;
    let moodTimer = null;
    let currentMood = 'idle';

    /* ───────────────────────── طوطی — SVG ─────────────────────────
       راند ۱۳: بازطراحی کامل — ماکائوی زیبا با گرادیان‌های لایه‌لایه،
       پرهای بال، چشمِ درخشان، منقار قلاب‌دار، کاکل روان، دم سه‌رنگ،
       نشان π ریاضی و ستاره‌های چشمک‌زن. کلاس‌های CSS حفظ شده‌اند:
       hoosha__tail / pt-crest / hoosha__wing-l,r / hoosha__eyes /
       hoosha__eyeball / hoosha__brow */
    const SVG = `
    <svg viewBox="0 0 120 150" aria-hidden="true">
      <defs>
        <radialGradient id="pt13-body" cx="38%" cy="26%" r="85%">
          <stop offset="0%" stop-color="#b4f055"/>
          <stop offset="45%" stop-color="#7ed63c"/>
          <stop offset="78%" stop-color="#4fae1a"/>
          <stop offset="100%" stop-color="#2f7d02"/>
        </radialGradient>
        <linearGradient id="pt13-cap" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#a4e94a"/>
          <stop offset="100%" stop-color="#54b31d"/>
        </linearGradient>
        <linearGradient id="pt13-wing" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#ff6b8a"/>
          <stop offset="50%" stop-color="#ffa53a"/>
          <stop offset="100%" stop-color="#2fa4a8"/>
        </linearGradient>
        <linearGradient id="pt13-wingdeep" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#d94f68"/>
          <stop offset="100%" stop-color="#1d6f86"/>
        </linearGradient>
        <linearGradient id="pt13-tail1" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#38b6c9"/>
          <stop offset="100%" stop-color="#14586e"/>
        </linearGradient>
        <linearGradient id="pt13-tail2" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#e8556d"/>
          <stop offset="100%" stop-color="#9c2f47"/>
        </linearGradient>
        <linearGradient id="pt13-tail3" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#8fdd3e"/>
          <stop offset="100%" stop-color="#3f9c04"/>
        </linearGradient>
        <radialGradient id="pt13-belly" cx="50%" cy="28%" r="85%">
          <stop offset="0%" stop-color="#fffdf4"/>
          <stop offset="62%" stop-color="#ffeec4"/>
          <stop offset="100%" stop-color="#f2cf85"/>
        </radialGradient>
        <linearGradient id="pt13-beak" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#d3dae6"/>
          <stop offset="55%" stop-color="#98a2b5"/>
          <stop offset="100%" stop-color="#6a7386"/>
        </linearGradient>
        <radialGradient id="pt13-iris" cx="40%" cy="32%" r="78%">
          <stop offset="0%" stop-color="#ffedbe"/>
          <stop offset="38%" stop-color="#ffc95e"/>
          <stop offset="72%" stop-color="#f0a232"/>
          <stop offset="100%" stop-color="#a3641a"/>
        </radialGradient>
        <radialGradient id="pt13-face" cx="50%" cy="42%" r="75%">
          <stop offset="0%" stop-color="#ffffff"/>
          <stop offset="100%" stop-color="#eef4fb"/>
        </radialGradient>
        <radialGradient id="pt13-badge" cx="42%" cy="34%" r="80%">
          <stop offset="0%" stop-color="#ffefb3"/>
          <stop offset="100%" stop-color="#eec04b"/>
        </radialGradient>
        <linearGradient id="pt13-crest" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stop-color="#54b31d"/>
          <stop offset="100%" stop-color="#a8ee52"/>
        </linearGradient>
        <radialGradient id="pt13-blush" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#ff9fbe" stop-opacity=".75"/>
          <stop offset="100%" stop-color="#ff9fbe" stop-opacity="0"/>
        </radialGradient>
      </defs>

      <!-- ستاره‌های چشمک‌زن (راند ۱۳) -->
      <path class="pt-spark pt-spark1" d="M14 22 L15.6 26.4 L20 28 L15.6 29.6 L14 34 L12.4 29.6 L8 28 L12.4 26.4 Z"/>
      <path class="pt-spark pt-spark2" d="M107 12 L108.3 15.5 L112 16.8 L108.3 18.1 L107 21.6 L105.7 18.1 L102 16.8 L105.7 15.5 Z"/>
      <path class="pt-spark pt-spark3" d="M110 44 L110.9 46.4 L113.4 47.3 L110.9 48.2 L110 50.6 L109.1 48.2 L106.6 47.3 L109.1 46.4 Z"/>

      <!-- دم بلند مکائویی — سه پر سرخسی -->
      <g class="hoosha__tail">
        <path d="M53 100 C 40 122, 27 139, 17 149 C 34 143, 51 126, 59 105 Z" fill="url(#pt13-tail1)"/>
        <path d="M61 102 C 54 124, 46 141, 39 150 C 53 143, 65 124, 69 104 Z" fill="url(#pt13-tail2)"/>
        <path d="M68 103 C 66 122, 62 138, 59 150 C 71 137, 77 119, 75 104 Z" fill="url(#pt13-tail3)"/>
      </g>

      <!-- پاها — هر پا سه پنجه -->
      <g class="pt-foot">
        <ellipse cx="49" cy="126" rx="9.5" ry="3.6" fill="#ef9f37"/>
        <ellipse cx="71" cy="126" rx="9.5" ry="3.6" fill="#ef9f37"/>
        <path d="M45 124 L45 128 M49 124 L49 128.5 M53 124 L53 128" stroke="#b97a1d" stroke-width="1.1" stroke-linecap="round"/>
        <path d="M67 124 L67 128 M71 124 L71 128.5 M75 124 L75 128" stroke="#b97a1d" stroke-width="1.1" stroke-linecap="round"/>
      </g>

      <!-- بدن -->
      <ellipse cx="60" cy="84" rx="36" ry="42" fill="url(#pt13-body)"/>
      <!-- سایهٔ حجمی پایین بدن -->
      <path d="M27 92 Q32 118 52 124 Q72 126 84 110 Q76 128 58 128 Q36 126 27 92 Z" fill="#2f7d02" opacity=".28"/>
      <!-- درخشش بالاتنه -->
      <ellipse cx="47" cy="60" rx="12" ry="18" fill="#ffffff" opacity=".16" transform="rotate(-18 47 60)"/>

      <!-- شکم کرمی -->
      <ellipse cx="60" cy="99" rx="21" ry="23" fill="url(#pt13-belly)"/>
      <!-- ردیف پرهای ریز شکم -->
      <path class="pt-scallop" d="M46 108 Q53 113 60 108 Q67 113 74 108" fill="none" stroke-width="1.4"/>
      <path class="pt-scallop" d="M48 114 Q54 118.5 60 114 Q66 118.5 72 114" fill="none" stroke-width="1.3" opacity=".8"/>
      <!-- لکهٔ سینه (امضای مکائو) -->
      <path d="M41 68 Q35 82 42 97 Q51 89 53 72 Z" fill="#e8556d" opacity=".85"/>
      <path d="M79 68 Q85 82 78 97 Q69 89 67 72 Z" fill="#e8556d" opacity=".55"/>

      <!-- بال‌ها — دو لایهٔ پر با نوک‌های جدا -->
      <g class="hoosha__wing-l">
        <ellipse cx="21" cy="85" rx="10.5" ry="26" fill="url(#pt13-wingdeep)" transform="rotate(15 21 85)"/>
        <ellipse cx="25" cy="82" rx="10" ry="24" fill="url(#pt13-wing)" transform="rotate(10 25 82)"/>
        <path d="M18 100 Q21 108 25 103 Q23 110 28 108 Q25 114 31 110" fill="none" stroke="#1d6f86" stroke-width="1.6" stroke-linecap="round" opacity=".8"/>
      </g>
      <g class="hoosha__wing-r">
        <ellipse cx="99" cy="85" rx="10.5" ry="26" fill="url(#pt13-wingdeep)" transform="rotate(-15 99 85)"/>
        <ellipse cx="95" cy="82" rx="10" ry="24" fill="url(#pt13-wing)" transform="rotate(-10 95 82)"/>
        <path d="M102 100 Q99 108 95 103 Q97 110 92 108 Q95 114 89 110" fill="none" stroke="#1d6f86" stroke-width="1.6" stroke-linecap="round" opacity=".8"/>
      </g>

      <!-- کاکل روان — چهار پر -->
      <g class="pt-crest">
        <path d="M45 34 Q39 16 48 9 Q53 21 53 32 Z" fill="url(#pt13-crest)"/>
        <path d="M55 30 Q52 9 61 4 Q66 17 63 30 Z" fill="#7ed63c"/>
        <path d="M65 30 Q69 10 79 8 Q74 21 71 32 Z" fill="url(#pt13-crest)"/>
        <path d="M73 36 Q82 24 91 24 Q84 33 79 40 Z" fill="#4fb31a"/>
      </g>

      <!-- کلاهک سر -->
      <path d="M31 54 Q37 28 60 26 Q83 28 89 54 Q60 40 31 54 Z" fill="url(#pt13-cap)"/>

      <!-- ناحیهٔ صورت سفید -->
      <ellipse cx="43.5" cy="58" rx="16.5" ry="17" fill="url(#pt13-face)"/>
      <ellipse cx="76.5" cy="58" rx="16.5" ry="17" fill="url(#pt13-face)"/>
      <!-- خطوط ریز پرهای صورت -->
      <path d="M33 50 Q36 47 40 47 M33 56 Q36 53 40 53" stroke="#d7e3f0" stroke-width="1.1" fill="none" stroke-linecap="round"/>
      <path d="M87 50 Q84 47 80 47 M87 56 Q84 53 80 53" stroke="#d7e3f0" stroke-width="1.1" fill="none" stroke-linecap="round"/>

      <!-- چشم‌های درخشان — راند ۲۱: چوک‌تر، توتی‌تر و زنده‌تر (ضد زامبی):
           صلبیهٔ سفید + عنبیهٔ عسلی بزرگ + مردمک کوچک‌تر + دو برق بزرگ/کوچک -->
      <g class="hoosha__eyes">
        <g class="hoosha__eyeball">
          <circle cx="45.5" cy="58" r="10.6" fill="#ffffff" opacity=".92"/>
          <circle cx="45.5" cy="58" r="10.6" fill="none" stroke="#d9e6f4" stroke-width="1.1" opacity=".9"/>
          <circle cx="45.5" cy="58" r="8.9" fill="url(#pt13-iris)"/>
          <circle cx="45.5" cy="58" r="8.9" fill="none" stroke="#b06a17" stroke-width="1.2" opacity=".8"/>
          <circle cx="45.5" cy="58" r="3.1" fill="#1d1206"/>
          <circle cx="46.4" cy="59.1" r=".9" fill="#ffffff" opacity=".8"/>
          <circle cx="42.9" cy="55.2" r="2.7" fill="#ffffff" opacity=".95"/>
          <circle cx="48.6" cy="60.6" r="1.05" fill="#ffffff" opacity=".9"/>
        </g>
        <g class="hoosha__eyeball">
          <circle cx="74.5" cy="58" r="10.6" fill="#ffffff" opacity=".92"/>
          <circle cx="74.5" cy="58" r="10.6" fill="none" stroke="#d9e6f4" stroke-width="1.1" opacity=".9"/>
          <circle cx="74.5" cy="58" r="8.9" fill="url(#pt13-iris)"/>
          <circle cx="74.5" cy="58" r="8.9" fill="none" stroke="#b06a17" stroke-width="1.2" opacity=".8"/>
          <circle cx="74.5" cy="58" r="3.1" fill="#1d1206"/>
          <circle cx="75.4" cy="59.1" r=".9" fill="#ffffff" opacity=".8"/>
          <circle cx="71.9" cy="55.2" r="2.7" fill="#ffffff" opacity=".95"/>
          <circle cx="77.6" cy="60.6" r="1.05" fill="#ffffff" opacity=".9"/>
        </g>
        <path class="hoosha__brow" d="M35.5 41.5 Q45 35 54.5 40.5" stroke="#2d5c02" stroke-width="2.6" fill="none" stroke-linecap="round"/>
        <path class="hoosha__brow" d="M65.5 40.5 Q75 35 84.5 41.5" stroke="#2d5c02" stroke-width="2.6" fill="none" stroke-linecap="round"/>
      </g>

      <!-- منقار قلاب‌دار -->
      <path class="pt-beak-top" d="M60 60 C 69 57.5, 73.5 63, 72.5 70 C 71.7 77, 66.5 81.5, 60 81.5 C 53.5 81.5, 48.3 77, 47.5 70 C 46.5 63, 51 57.5, 60 60 Z" fill="url(#pt13-beak)"/>
      <path d="M60 61.5 C 59.2 68, 59.2 74, 60 79.5" stroke="#6a7386" stroke-width="1.4" fill="none" stroke-linecap="round" opacity=".7"/>
      <path d="M52 74 Q56 78.5 60 78.5 Q64 78.5 68 74" fill="none" stroke="#5d6678" stroke-width="1.3" stroke-linecap="round" opacity=".65"/>
      <circle cx="55.4" cy="66.2" r="1.15" fill="#4c5568" opacity=".8"/>
      <circle cx="64.6" cy="66.2" r="1.15" fill="#4c5568" opacity=".8"/>
      <!-- درخشش منقار -->
      <path d="M51.5 65 Q53 61.5 56.5 60.8" stroke="#ffffff" stroke-width="1.6" fill="none" stroke-linecap="round" opacity=".7"/>

      <!-- نافهٔ گونه -->
      <circle cx="36" cy="73" r="5.4" fill="url(#pt13-blush)"/>
      <circle cx="84" cy="73" r="5.4" fill="url(#pt13-blush)"/>

      <!-- نشان ریاضی π روی شکم -->
      <circle cx="60" cy="98" r="9" fill="url(#pt13-badge)" stroke="#d99a4a" stroke-width="1.4"/>
      <text x="60" y="102.4" text-anchor="middle" font-size="12.5" font-weight="900" fill="#7c4a12" font-family="Vazirmatn, Tahoma, sans-serif">π</text>
    </svg>`;

    /* آواتار مینیِ چت — نسخهٔ ساده و تک‌رنگ از همان طوطی */
    const MINI = `
    <svg viewBox="0 0 120 150" aria-hidden="true">
      <path d="M53 100 C 40 122, 27 139, 17 149 C 34 143, 51 126, 59 105 Z" fill="#2fa4a8"/>
      <ellipse cx="60" cy="84" rx="36" ry="42" fill="#6fbe2c"/>
      <ellipse cx="60" cy="99" rx="21" ry="23" fill="#ffeec4"/>
      <ellipse cx="21" cy="85" rx="10.5" ry="26" fill="#d94f68" transform="rotate(15 21 85)"/>
      <ellipse cx="99" cy="85" rx="10.5" ry="26" fill="#d94f68" transform="rotate(-15 99 85)"/>
      <path d="M45 34 Q39 16 48 9 Q53 21 53 32 Z" fill="#4fb31a"/>
      <path d="M55 30 Q52 9 61 4 Q66 17 63 30 Z" fill="#7ed63c"/>
      <path d="M65 30 Q69 10 79 8 Q74 21 71 32 Z" fill="#4fb31a"/>
      <path d="M31 54 Q37 28 60 26 Q83 28 89 54 Q60 40 31 54 Z" fill="#54b31d"/>
      <ellipse cx="43.5" cy="58" rx="16.5" ry="17" fill="#ffffff"/>
      <ellipse cx="76.5" cy="58" rx="16.5" ry="17" fill="#ffffff"/>
      <circle cx="45.5" cy="58" r="9" fill="#f0a232"/><circle cx="45.5" cy="58" r="3.1" fill="#1d1206"/><circle cx="42.9" cy="55.2" r="2.7" fill="#fff"/><circle cx="48.6" cy="60.6" r="1.05" fill="#fff" opacity=".9"/>
      <circle cx="74.5" cy="58" r="9" fill="#f0a232"/><circle cx="74.5" cy="58" r="3.1" fill="#1d1206"/><circle cx="71.9" cy="55.2" r="2.7" fill="#fff"/><circle cx="77.6" cy="60.6" r="1.05" fill="#fff" opacity=".9"/>
      <path d="M60 60 C 69 57.5, 73.5 63, 72.5 70 C 71.7 77, 66.5 81.5, 60 81.5 C 53.5 81.5, 48.3 77, 47.5 70 C 46.5 63, 51 57.5, 60 60 Z" fill="#98a2b5"/>
      <circle cx="60" cy="98" r="9" fill="#eec04b" stroke="#d99a4a" stroke-width="1.4"/>
      <text x="60" y="102.4" text-anchor="middle" font-size="12.5" font-weight="900" fill="#7c4a12" font-family="Vazirmatn, Tahoma, sans-serif">π</text>
    </svg>`;

    /* ───────────────────────── ابزارها ───────────────────────── */
    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function getUser() {
        try { return (window.getCurrentUser && window.getCurrentUser()) || null; } catch (_) { return null; }
    }

    function gradeTitle() {
        const u = getUser();
        const g = String((u && u.grade) || '').trim();
        return { '7': 'هفتم', '8': 'هشتم', '9': 'نهم', '۷': 'هفتم', '۸': 'هشتم', '۹': 'نهم' }[g] || '';
    }

    function pageLabel() {
        const map = {
            home: 'خانه', learn: 'مسیر یادگیری', quiz: 'آزمون', proofs: 'اثبات‌ها',
            solver: 'حل هوشمند', history: 'سوابق', prediction: 'گزارش تسلط',
            challenges: 'چالش‌ها', game: 'چت بات', others: 'دانشمندان', help: 'راهنما', about: 'دربارهٔ ما',
            lms: 'مدرسهٔ آنلاین', worksheet: 'کاربرگ چاپی', mathlab: 'آزمایشگاه ریاضی',
            review: 'مرور و دفتر اشتباه‌ها', tasks: 'تکالیف معلم', myplanner: 'برنامه و تسک‌های من',
            games: 'بازی‌ها', olympiad: 'المپیاد',
        };
        try { return map[document.body.dataset.activePage] || 'برنامه'; } catch (_) { return 'برنامه'; }
    }

    /* ── راند ۱۱: آگاهی از موقعیت دقیق کاربر ──
       طوطی باید بداند کاربر کدام صفحه و کدام بخش خاص (اثباتِ باز، درسِ باز،
       نتیجهٔ آزمون و …) را می‌بیند تا پاسخ کاملاً متناسب بدهد. */
    /* ── راند ۱۱: خواندنِ واقعیِ محتوای صفحه ──
       طوطی فقط نباید بداند کاربر «کجاست»؛ باید بتواند متنِ همان صفحه را هم
       «بخواند» تا اگر کاربر دربارهٔ همین صفحه پرسید، بر اساس محتوای واقعی
       جواب بدهد. متنِ قابل‌مشاهدهٔ #page-header و #page-content استخراج و
       به‌صورت گزیده (excerpt) همراه پیام ارسال می‌شود. */
    function readPageContent() {
        try {
            const parts = [];
            const header = document.getElementById('page-header');
            const content = document.getElementById('page-content');
            if (header) parts.push(header.innerText || '');
            if (content) parts.push(content.innerText || '');
            let text = parts.join('\n')
                .replace(/[ \t\u200c]+/g, ' ')
                .replace(/\n{2,}/g, '\n')
                .split('\n').map(l => l.trim()).filter(l => l.length > 1).join('\n')
                .trim();
            /* حذف نویز: آیکن‌های تکراری، دکمه‌های بی‌متن و … */
            text = text.replace(/^[🏠🚀📝📐🧠📊🎓🏆💬📦❓ℹ️✅🔒🦜➤⚡⬡➗🧭🔺🔵🧮🔢]+/gmu, '').trim();
            if (text.length > 2400) text = text.slice(0, 2400) + '…';
            return text;
        } catch (_) { return ''; }
    }

    function describeUserLocation() {
        const gt = gradeTitle();
        /* راند ۱۲: حین آزمون متنِ صفحه «خوانده نمی‌شود» — صفحه پر از
           سوال‌های آزمون است و نباید هیچ‌کدام به AI برسد (ضدتقلب). */
        if (examMode()) {
            return 'کاربر الان در بخش «آزمون» برنامه است' + (gt ? ' (پایهٔ ' + gt + ')' : '')
                + ' — و در حال برگزاری آزمون است. حین آزمون فقط سوال‌های ساختاریِ برنامه را جواب بده و به هیچ سوال درسی/ریاضی کمک نکن.';
        }
        let label = pageLabel();
        let detail = '';
        const tb = (typeof window !== 'undefined') ? window.__tbLessonContext : null;
        const ml = (typeof window !== 'undefined') ? window.__mlContext : null;
        const rev = (typeof window !== 'undefined') ? window.__quizReviewContext : null;
        if (ml && ml.title) {
            label = ml.kind === 'solve' ? 'حل هوشمند' : ml.kind === 'lesson' ? 'درسنامهٔ مختصر' : 'اثبات‌ها';
            detail = (ml.kind === 'solve' ? 'حل گام‌به‌گام «' : ml.kind === 'lesson' ? 'درسنامهٔ مختصر «' : 'اثبات تعاملی «')
                + ml.title + '»'
                + (ml.chTitle ? ' (فصل ' + ml.ch + ' — ' + ml.chTitle + ')' : '');
        } else if (tb && tb.title) {
            label = 'مسیر یادگیری';
            detail = 'درسنامهٔ «' + tb.title + '»' + (tb.chTitle ? ' (فصل: ' + tb.chTitle + ')' : '');
        } else if (document.body.dataset.activePage === 'quiz' && rev && rev.total) {
            detail = 'صفحهٔ نتیجهٔ آزمون — نمره ' + rev.percent + '٪ ('
                + rev.correct + ' از ' + rev.total + ' درست)'
                + (rev.topics && rev.topics.length ? ' · مباحث آزمون: ' + rev.topics.join('، ') : '');
        }
        let ctx = 'کاربر الان در بخش «' + label + '» برنامه است' + (gt ? ' (پایهٔ ' + gt + ')' : '');
        if (detail) ctx += ' — ' + detail;
        /* خلاصهٔ آزمون برای مرور — فقط تا ۹۰۰ کاراکتر */
        if (rev && rev.total && rev.wrong) {
            try {
                const wrongs = rev.wrong.slice(0, 6).map(w =>
                    'س' + w.n + ': ' + w.q + ' | انتخاب او: ' + w.chosen + ' | درست: ' + w.correct
                ).join(' // ');
                ctx += '\nسوال‌های غلط/بی‌پاسخ این آزمون: ' + wrongs.slice(0, 900);
            } catch (_) { }
        }
        /* راند ۱۱: متنِ واقعیِ صفحه — هوش مصنوعی «می‌خواند» و بر همان اساس جواب می‌دهد */
        try {
            const body = readPageContent();
            if (body && body.length > 40) {
                ctx += '\n── محتوای قابل‌مشاهدهٔ همین صفحه (برای پاسخ دقیق بخوان) ──\n' + body;
            }
        } catch (_) { }
        return ctx;
    }
    /* راند ۱۱: API مشترک — chatbot.js هم از همین توضیحِ غنی استفاده می‌کند */
    window.PageContext = { describe: describeUserLocation, readContent: readPageContent };

    function isExamLocked() {
        try { return document.body.dataset.examActive === '1'; } catch (_) { return false; }
    }

    /* ── راند ۱۲: حالت آزمون — به‌جای قفلِ مطلق ──
       حین آزمون طوطی به سوال‌های درسی جواب نمی‌دهد (ضدتقلب) ولی
       سوال‌های ساختاریِ برنامه را جواب می‌دهد (جابه‌جایی، تایمر، نتیجه…). */
    function examMode() { return isExamLocked(); }

    const EXAM_MODE_NOTICE =
        '🔒 <b>حالت آزمون فعال است.</b><br>تا پایان آزمون به سوال‌های درسی کمک نمی‌کنم (ضدتقلب) 🙏<br>' +
        'اما سوال‌های ساختاری دربارهٔ خود برنامه را جواب می‌دهم — مثل جابه‌جایی بین سوال‌ها، تایمر یا نمایش نتیجه 🦜';

    function renderTexIn(el) {
        if (!el || typeof renderMathInElement !== 'function') return;
        try {
            renderMathInElement(el, {
                delimiters: [
                    { left: '$$', right: '$$', display: true },
                    { left: '$', right: '$', display: false },
                    { left: '\\(', right: '\\)', display: false },
                ],
                output: 'html',
                throwOnError: false,
            });
        } catch (_) { /* noop */ }
    }

    /* مارک‌داون برای پاسخ طوطی — راند ۱۴: موتور مشترک با چت‌بات
       (جدول/بولد/فهرست/کد) + KaTeX در renderTexIn */
    function fmtReply(text) {
        if (window.ParrotFormat && typeof window.ParrotFormat.render === 'function') {
            return window.ParrotFormat.render(text);
        }
        if (window.MDRender && typeof window.MDRender.render === 'function') {
            return window.MDRender.render(text);
        }
        let t = esc(text == null ? '' : text);
        // خطوط جداکنندهٔ جدول را حذف کن
        t = t.split('\n').filter(l => !/^\s*\|?[\s|:\-–—]+\|?\s*$/.test(l)).join('\n');
        t = t.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
        t = t.replace(/^###?\s*(.+)$/gm, '<b>$1</b>');
        t = t.replace(/^\s*[-•*]\s+/gm, '• ');
        t = t.replace(/\n/g, '<br>');
        return t;
    }

    /* ───────────────────────── ساخت DOM ───────────────────────── */
    let chat = null;
    let chatOpen = false;
    let chatMsgs = [];
    let chatConvId = null;
    let chatBusy = false;
    let aiInfo = { checked: false, checkedAt: 0, userId: null, configured: true, model: '', allowed: true, exam_active: false };
    const AI_STATUS_TTL_MS = 60000;
    const CHAT_TIMEOUT_MS = 30000;

    async function fetchWithTimeout(url, opts = {}, timeoutMs = CHAT_TIMEOUT_MS) {
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
        try {
            return await fetch(url, ctrl ? { ...opts, signal: ctrl.signal } : opts);
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    /* ── راند ۱۱-ب: طوطیِ قابلِ کشیدن ──
       کاربر می‌تواند طوطی را با موس/لمس به هر نقطهٔ صفحه بکشد؛
       مکان جدید در localStorage ذخیره می‌شود و در همهٔ پنجره‌ها حفظ می‌ماند. */
    const POS_KEY = 'hoosha-pos';
    let justDragged = false;

    /* راند ۱۲: رفع باگِ «طوطی می‌رود گوشه» —
       در RTL خاصیت منطقی inset-inline-end و left به یک محاسبه می‌رسند؛
       اگر بعد از left بنویسیم inset-inline-end: auto، همان برنده می‌شود و
       left باطل می‌شد → طوطی به گوشهٔ پیش‌فرض CSS برمی‌گشت!
       راه‌حل: فقط left/top در استایلِ درون‌خطی می‌ماند (راند ۱۶: بقیهٔ insetها
       صریحاً auto می‌شوند تا قانون استایل‌شیت هم خنثی شود). */
    /* راند ۱۶ (رفع ریشه‌ای باگ «پنجره کامل باز نمی‌شود»):
       ۱) حذفِ prop درون‌خطی قانونِ استایل‌شیت را باطل نمی‌کند — bottom:148px قالب
          باقی می‌ماند و با top درون‌خطی ارتفاع را منفی می‌چپاند (پنل ۴px می‌شد).
       ۲) در RTL، inset-inline-end به همان ضلعِ فیزیکیِ left نگاشت می‌شود؛ پس
          «ترتیب» مهم است: اول insetهای منطقی auto، آخرِ کار left/top فیزیکی —
          وگرنه autoِ منطقی، left را می‌کُشد و عنصر به موضع ایستا می‌پرد. */
    function setAbsPos(el, x, y) {
        if (!el) return;
        const s = el.style;
        try { s.setProperty('inset-inline-start', 'auto'); s.setProperty('inset-inline-end', 'auto'); } catch (_) { }
        try { s.setProperty('right', 'auto'); s.setProperty('bottom', 'auto'); } catch (_) { }
        s.setProperty('left', x + 'px');
        s.setProperty('top', y + 'px');
    }

    /* مختصات واقعی عنصر بدون اثرِ transform (انیمیشن تنفس/هوور/مقیاس کشیدن) */
    function styleXY(el) {
        const cs = getComputedStyle(el);
        const x = parseFloat(cs.left), y = parseFloat(cs.top);
        if (Number.isFinite(x) && Number.isFinite(y)) return { x, y };
        const r = el.getBoundingClientRect();
        return { x: r.left, y: r.top };
    }

    function applyPos(x, y, save) {
        if (!host) return;
        const w = host.offsetWidth || 96, h = host.offsetHeight || 118;
        const maxX = Math.max(0, window.innerWidth - w);
        const reserve = window.innerWidth <= 720 ? 76 : 0; /* QA راند ۴: روی نوار پایین موبایل ننشیند */
        const maxY = Math.max(0, window.innerHeight - h - reserve);
        x = Math.min(Math.max(4, x), Math.max(4, maxX - 4));
        y = Math.min(Math.max(4, y), Math.max(4, maxY - 4));
        setAbsPos(host, x, y);
        clampHint();
        if (save) {
            try { localStorage.setItem(POS_KEY, JSON.stringify({ x: Math.round(x), y: Math.round(y) })); } catch (_) {}
        }
    }

    /* راند ۱۴: برچسب دعوت اگر از لبهٔ صفحه بیرون زد، جابه‌جا/برعکس می‌شود */
    function clampHint() {
        const hint = host && host.querySelector ? host.querySelector('.hoosha-hint') : null;
        if (!hint) return;
        const r = host.getBoundingClientRect();
        const hh = hint.offsetHeight || 26;
        const roomAbove = r.top >= hh + 10;
        hint.classList.toggle('hoosha-hint--bottom', !roomAbove);
        /* گیرهٔ افقی — برچسب از طوطی پهن‌تر است و در گوشه‌ها بریده می‌شود.
           لنگرِ برچسب «راست» است: margin-right منفی ← حرکت به راست، مثبت ← به چپ */
        let shift = 0;
        const hr = hint.getBoundingClientRect();
        if (hr.left < 10) shift = hr.left - 10;          // منفی → به راست (حاشیهٔ امن ۱۰px + بزرگ‌نمایی هاور)
        else if (hr.right > window.innerWidth - 10) shift = hr.right - (window.innerWidth - 10); // مثبت → به چپ
        hint.style.marginRight = shift ? Math.round(shift) + 'px' : '';
    }

    function applySavedPos() {
        try {
            const raw = localStorage.getItem(POS_KEY);
            if (!raw) return;
            const p = JSON.parse(raw);
            if (p && typeof p.x === 'number' && typeof p.y === 'number') applyPos(p.x, p.y, false);
        } catch (_) {}
    }

    function clampHostToViewport() {
        if (!host || !host.style.left) return;
        const p = styleXY(host);
        applyPos(p.x, p.y, true);
        if (chatOpen) placeChat();
    }

    /* پنل چت کنارِ مکانِ جدیدِ طوطی می‌نشیند (اگر طوطی جابه‌جا شده باشد) */
    function placeChat() {
        if (!host || !chat) return;
        if (!host.style.left && !host.style.top) return; // موقعیت پیش‌فرض — CSS کافی است
        const r = host.getBoundingClientRect();
        const pw = Math.min(chat.offsetWidth || 360, window.innerWidth - 16);
        /* راند ۱۶: ارتفاعِ «همین لحظه» سنجیده می‌شود؛ اگر پیام تازه‌ای آمده و پنل
           بلندتر شده، دوباره جای خود را پیدا می‌کند و هیچ‌وقت از پایین صفحه
           بیرون نمی‌زند (باگ «پنجره کامل باز نمی‌شود») */
        const ph = Math.min(chat.offsetHeight || 480, window.innerHeight - 24);
        const spaceLeft = r.left;
        const spaceRight = window.innerWidth - r.right;
        let left = (spaceRight >= spaceLeft) ? r.right + 10 : r.left - pw - 10;
        left = Math.max(8, Math.min(left, window.innerWidth - pw - 8));
        /* راند ۱۶: ترجیح چینش — اگر پنل زیرِ طوطی کامل جا شد، زیرِ او؛
           وگرنه ترازِ پایین (بالای طوطی)؛ در هر دو حالت گیرهٔ لبه اعمال می‌شود */
        let top;
        const roomBelow = window.innerHeight - r.bottom;
        const below = (ph + 10 <= roomBelow);
        if (below) top = r.bottom + 10;
        else top = r.bottom - ph;
        top = Math.max(8, Math.min(top, window.innerHeight - ph - 8));
        setAbsPos(chat, left, top);
        chat.style.transformOrigin = below
            ? ((spaceRight >= spaceLeft) ? 'top left' : 'top right')
            : ((spaceRight >= spaceLeft) ? 'bottom left' : 'bottom right');
    }

    /* راند ۱۶: هر تغییر اندازهٔ پنل (پیام تازه/چیپ/کاتکس) → جای پنل به‌روز شود.
       قبلاً پنل هنگام باز شدن «خالی» سنجیده و با لنگر top گذاشته می‌شد؛ بعد از
       تزریق سلام و پیام‌ها به سمت پایین رشد می‌کرد و ردیف ورودی از دید خارج
       می‌شد — یعنی «پنجره به‌صورت کامل باز نمی‌شد». ResizeObserver این را قطعی می‌کند. */
    let placePending = false;
    function schedulePlaceChat() {
        if (placePending) return;
        placePending = true;
        requestAnimationFrame(() => {
            placePending = false;
            if (chatOpen) placeChat();
        });
    }

    function attachDrag() {
        let startX = 0, startY = 0, origX = 0, origY = 0, dragging = false, moved = false, pid = null;
        host.addEventListener('pointerdown', (e) => {
            if (e.button !== undefined && e.button !== 0) return;
            pid = e.pointerId;
            dragging = true; moved = false;
            startX = e.clientX; startY = e.clientY;
            /* راند ۱۲: مبنا = left/topِ استایل (بدون اثر transform)؛
               getBoundingClientRect() انیمیشن تنفس/هوور را هم می‌سنجد و
               با هر کشیدن، جای ذخیره‌شده رانده می‌شد تا گوشه! */
            const p = styleXY(host);
            origX = p.x; origY = p.y;
            applyPos(origX, origY, false); // مادی‌سازی موقعیت قبل از شروع کشیدن
            try { host.setPointerCapture(pid); } catch (_) {}
        });
        host.addEventListener('pointermove', (e) => {
            if (!dragging || (e.pointerId !== undefined && e.pointerId !== pid)) return;
            const dx = e.clientX - startX, dy = e.clientY - startY;
            if (!moved && Math.hypot(dx, dy) < 6) return;
            if (!moved) { moved = true; host.classList.add('hoosha--drag'); }
            applyPos(origX + dx, origY + dy, false);
            if (bubble && bubble.classList.contains('hoosha-bubble--show')) placeBubble();
        });
        function endDrag(e) {
            if (!dragging || (e.pointerId !== undefined && pid !== null && e.pointerId !== pid)) return;
            dragging = false;
            justDragged = moved;
            if (moved) {
                host.classList.remove('hoosha--drag');
                /* راند ۱۲: ذخیرهٔ مختصاتِ استایل، نه rectِ آلوده به transform */
                const p = styleXY(host);
                applyPos(p.x, p.y, true);
                placeBubble();
                if (chatOpen) placeChat();
            }
            if (pid !== null) { try { host.releasePointerCapture(pid); } catch (_) {} pid = null; }
        }
        host.addEventListener('pointerup', endDrag);
        host.addEventListener('pointercancel', endDrag);

        /* کلیک/ضربه = بازکردن مینی‌چت — مگر بعد از یک کشیدنِ واقعی */
        host.addEventListener('click', () => {
            host.classList.remove('hoosha--hidden');
            try { localStorage.removeItem('hoosha-hidden'); } catch (_) {}
            if (justDragged) { justDragged = false; return; }
            toggleChat();
        });
    }

    function ensure() {
        if (host) return;
        host = document.createElement('div');
        host.className = 'hoosha hoosha--idle';
        host.id = 'hoosha-mascot';
        host.innerHTML = SVG;
        host.title = 'سالم! از طوطیِ دانا کمک بگیر 🦜 (قابل کشیدن روی صفحه)';
        host.style.touchAction = 'none';
        document.body.appendChild(host);

        bubble = document.createElement('div');
        bubble.className = 'hoosha-bubble';
        bubble.id = 'hoosha-bubble';
        document.body.appendChild(bubble);

        /* راند ۱۴: برچسب دعوت — «بزن رو من و ازم بپرس!» کنار طوطی */
        const hint = document.createElement('div');
        hint.className = 'hoosha-hint';
        hint.id = 'hoosha-hint';
        hint.innerHTML = 'بزن رو من و ازم بپرس! <span class="hoosha-hint__arrow">👆</span>';
        host.appendChild(hint);

        buildChatPanel();

        // ← راند ۱۰: ضربدرِ بستن طوطی حذف شد (به دستور کاربر) — طوطی همیشه همراه است.
        // اگر قبلاً کاربری طوطی را بسته بود، مهاجرت: دوباره ظاهر شود
        try { localStorage.removeItem('hoosha-hidden'); } catch (_) {}

        // راند ۱۱-ب: بازیابی مکانِ ذخیره‌شده + فعال‌سازی کشیدن
        applySavedPos();
        attachDrag();
        window.addEventListener('resize', clampHostToViewport);
        window.addEventListener('resize', clampHint);
        /* راند ۱۴: گیرهٔ برچسب دعوت — حتی بدون کشیدن (موقعیت پیش‌فرض CSS) */
        clampHint();
        window.addEventListener('load', clampHint);
        if (document.fonts && document.fonts.ready) {
            document.fonts.ready.then(() => clampHint());
        }
        setTimeout(clampHint, 500);
        setTimeout(clampHint, 1500);
    }

    function buildChatPanel() {
        if (chat) return;
        chat = document.createElement('div');
        chat.className = 'parrot-chat';
        chat.id = 'parrot-chat';
        chat.setAttribute('dir', 'rtl');
        chat.setAttribute('aria-hidden', 'true');
        chat.inert = true; /* بسته: نه فوکوس، نه کلیک (QA P2-7) */
        chat.innerHTML = `
            <div class="parrot-chat__head">
                <span class="parrot-chat__avatar">${MINI}</span>
                <div class="parrot-chat__meta">
                    <b>طوطیِ دانا</b>
                    <span id="parrot-chat-status">دستیار ریاضی تو</span>
                </div>
                <button type="button" class="parrot-chat__full parrot-chat__live" id="parrot-chat-live" title="طوطی زنده: صفحهٔ فعلی را ببیند، با صدا بپرس و پاسخ صوتی بگیر">👁️</button>
                <button type="button" class="parrot-chat__full" id="parrot-chat-full" title="گفتگوی کامل">💬</button>
                <button type="button" class="parrot-chat__close" id="parrot-chat-close" title="بستن">✕</button>
            </div>
            <div class="parrot-chat__msgs" id="parrot-chat-msgs"></div>
            <div class="parrot-chat__chips" id="parrot-chat-chips"></div>
            <div class="parrot-chat__inputrow">
                <input type="text" id="parrot-chat-input" placeholder="سؤالت را از طوطی بپرس…" autocomplete="off" aria-label="سؤال از طوطی دانا">
                <button type="button" class="parrot-chat__mic" id="parrot-chat-mic" title="با میکروفون بپرس">🎤</button>
                <button type="button" class="parrot-chat__send" id="parrot-chat-send" title="بفرست">➤</button>
            </div>
            <div class="parrot-chat__livebar" id="parrot-chat-livebar" hidden>
                <span class="parrot-chat__livebar-ico">👁️</span>
                <span>طوطی الان <b>صفحهٔ فعلی تو را می‌بیند</b> و می‌تواند بخش‌ها را برایت باز کند، تمرین بسازد و پاسخ را بلند بگوید.</span>
                <button type="button" class="parrot-chat__livebar-btn" id="parrot-chat-eye" title="دیدن تصویر زندهٔ صفحه (اشتراک صفحه)">📷 تصویر</button>
                <button type="button" class="parrot-chat__livebar-btn" id="parrot-chat-voice" title="پاسخ صوتی">🔊 صدا</button>
                <button type="button" class="parrot-chat__livebar-btn" id="parrot-chat-talk" title="گفت‌وگوی صوتی با طوطی (تشخیص گفتار روی همین دستگاه؛ مدل از سرور آموزشگاه)">🎙️ گفت‌وگوی صوتی</button>
            </div>`;
        document.body.appendChild(chat);

        chat.querySelector('#parrot-chat-close').addEventListener('click', (e) => { e.stopPropagation(); closeChat(); });
        chat.querySelector('#parrot-chat-live')?.addEventListener('click', (e) => {
            e.stopPropagation();
            setLiveMode(!liveMode);
            if (!chatOpen) openChat();
        });
        chat.querySelector('#parrot-chat-eye')?.addEventListener('click', async (e) => {
            e.stopPropagation();
            const LG = window.LiveGemini;
            if (!LG) return;
            const on = await LG.toggleScreen();
            refreshLiveBar();
            setStatus(on ? '👁️ تصویر زندهٔ صفحه وصل شد' : 'متن صفحه خوانده می‌شود (تصویر خاموش)');
        });
        chat.querySelector('#parrot-chat-voice')?.addEventListener('click', (e) => {
            e.stopPropagation();
            speakOn = !speakOn;
            if (window.LiveGemini) window.LiveGemini.setSpeak(speakOn);
            refreshLiveBar();
            setStatus(speakOn ? '🔊 پاسخ صوتی روشن' : '🔇 پاسخ صوتی خاموش');
        });
        /* راند ۴: گفت‌وگوی صوتی داخل همین پنل است؛ دکمهٔ شناور جدا نداریم */
        chat.querySelector('#parrot-chat-talk')?.addEventListener('click', (e) => {
            e.stopPropagation();
            if (window.ParrotLive) {
                const open = window.ParrotLive.toggle();
                e.currentTarget.classList.toggle('on', !!open);
                schedulePlaceChat();
            } else setStatus('بخش صدا هنوز بارگذاری نشده است.');
        });
        chat.querySelector('#parrot-chat-mic')?.addEventListener('click', (e) => {
            e.stopPropagation();
            if (!getUser()) return;
            const mic = chat.querySelector('#parrot-chat-mic');
            const inp = chat.querySelector('#parrot-chat-input');
            /* شنیدن روی دستگاه با TinyASR (مدل از سرور خودمان)؛ صدا آپلود نمی‌شود */
            const listen = (window.ParrotLive && window.ParrotLive.listenOnce)
                ? window.ParrotLive.listenOnce.bind(window.ParrotLive)
                : (window.LiveGemini && window.LiveGemini.startListening.bind(window.LiveGemini));
            if (!listen) { setStatus('بخش صدا هنوز بارگذاری نشده است.'); return; }
            listen({
                onState: (on) => mic?.classList.toggle('parrot-chat__mic--rec', on),
                onStatus: (t) => setStatus(t),
                onText: (t) => { if (inp) inp.value = t; sendChat(); },
            });
        });
        chat.querySelector('#parrot-chat-full').addEventListener('click', (e) => {
            e.stopPropagation();
            closeChat();
            if (typeof window.navigateToPage === 'function') window.navigateToPage('game');
        });
        chat.querySelector('#parrot-chat-send').addEventListener('click', () => sendChat());
        chat.querySelector('#parrot-chat-input').addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); sendChat(); }
        });
        chat.addEventListener('click', (e) => e.stopPropagation());

        /* راند ۱۶: ناظر اندازه — رشد پنل با هر پیام/پاسخ بلافاصله جابه‌جایی می‌شود */
        if (typeof ResizeObserver === 'function') {
            const ro = new ResizeObserver(() => schedulePlaceChat());
            ro.observe(chat);
        }
        window.addEventListener('resize', schedulePlaceChat);
    }

    function greeting() {
        const gt = gradeTitle();
        /* QA راند ۴: سلام فقط کوتاه و دوستانه است. متنِ صفحه و زمینهٔ داخلی
           (describeUserLocation) هرگز به کاربر نمایش داده نمی‌شود؛ فقط نام
           بخش فعلی در یک خط کوتاه می‌آید. زمینه هنگام ارسال پیام، داخلی می‌ماند. */
        const locLine = '<br><span class="parrot-msg__loc">📍 می‌بینم الان توی بخش «'
            + esc(pageLabel()) + '» هستی.</span>';
        return `سلام! من <b>طوطیِ دانا</b> هستم 🦜 هر سؤال ریاضی${gt ? ` پایهٔ <b>${esc(gt)}</b>` : ''} داری ازم بپرس — قدم‌به‌قدم باهم حلش می‌کنیم!${locLine}`;
    }

    function suggestionChips() {
        const g = gradeTitle() || 'هشتم';
        const page = (document.body.dataset.activePage) || '';
        const rev = window.__quizReviewContext;
        /* راند ۱۲: چیپ‌های ساختاری حین آزمون — فقط راهنمای استفاده از برنامه */
        if (examMode()) {
            return [
                'چطور بین سوال‌ها جابه‌جا شوم؟',
                'تایمر آزمون چطور کار می‌کند؟',
                'چطور سوال را رد کنم یا علامت بزنم؟',
                'نتیجهٔ آزمون کجا نمایش داده می‌شود؟',
            ];
        }
        /* راند ۱۱: چیپ‌های مرور آزمون — فقط بعد از پایان آزمون و روی نتیجه */
        if (page === 'quiz' && rev && rev.total) {
            return [
                'نقاط ضعفم در این آزمون چی بود؟',
                'اشتباه‌هام رو یکی‌یکی توضیح بده',
                'برای این مباحث چه تمرینی پیشنهاد می‌کنی؟',
                'چطور دفعهٔ بعد بهتر بشم؟',
            ];
        }
        const perPage = {
            proofs: ['این اثبات رو ساده‌تر توضیح بده', 'چرا این قضیه درسته؟', 'مثال مشابه بده', 'درسنامهٔ این بخش کجاست؟'],
            solver: ['راه حل رو از اول بگو', 'راهبرد حل این بخش چی بود؟', 'یک مسئلهٔ مشابه بده', 'فرمول‌های کلیدی این مبحث رو بگو'],
            learn: ['این درس رو خلاصه کن', 'از این درس یک سوال بده', 'کدام قسمتش مهم‌تره؟', 'تمرین عملی از همین درس بده'],
            quiz: ['برای آزمون چطور بخونم؟', 'استرس آزمون رو چیکار کنم؟', 'یک آزمون تمرینی پیشنهاد بده'],
            home: ['از کجا شروع کنم؟', 'برنامهٔ مطالعهٔ امروزم چی باشه؟', 'قابلیت‌های برنامه رو بگو'],
        };
        if (perPage[page]) return perPage[page];
        return {
            '7': ['چطور الگوهای عددی را پیدا کنم؟', 'جمع عددهای صحیح را با مثال بگو', 'یک مسئلهٔ کلامی از کسر بده', 'تفاوت محیط و مساحت چیست؟'],
            '8': ['فیثاغورس را با مثال توضیح بده', 'چطور معادلهٔ خطی حل کنم؟', 'عدد اول یعنی چه؟', 'یک تست چالشی از توان بده'],
            '9': ['تابع خطی چطور نمودار می‌شود؟', 'اتحاد مربع دوجمله‌ای را بگو', 'تشابه مثلث‌ها را توضیح بده', 'یک مسئلهٔ ترکیبی از معادله بده'],
        }[g] || ['یک مفهوم ریاضی را ساده توضیح بده', 'یک مسئلهٔ جالب بده', 'برای آزمون چه بخوانم؟', 'چطور در مسیر یادگیری سریع‌تر پیشرفت کنم؟'];
    }

    function setChips(list) {
        const box = chat.querySelector('#parrot-chat-chips');
        if (!box) return;
        box.innerHTML = (list || []).map(c => `<button type="button" class="parrot-chip">${esc(c)}</button>`).join('');
        box.querySelectorAll('.parrot-chip').forEach(btn => {
            btn.addEventListener('click', () => {
                chat.querySelector('#parrot-chat-input').value = btn.textContent;
                sendChat();
            });
        });
    }

    function pushMsg(role, displayHtml, opts = {}) {
        const box = chat.querySelector('#parrot-chat-msgs');
        if (!box) return;
        const el = document.createElement('div');
        el.className = `parrot-msg parrot-msg--${role}` + (opts.error ? ' parrot-msg--err' : '');
        const retryHtml = opts.retryText
            ? '<div class="parrot-msg__retry"><button type="button" class="parrot-retry-btn">🔄 دوباره تلاش کن</button></div>'
            : '';
        el.innerHTML = `<div class="parrot-msg__bubble">${displayHtml}${retryHtml}</div>`;
        const retryBtn = el.querySelector('.parrot-retry-btn');
        if (retryBtn) {
            retryBtn.addEventListener('click', () => {
                if (chatBusy) return;
                retryBtn.disabled = true;
                const inp = chat.querySelector('#parrot-chat-input');
                if (inp) inp.value = opts.retryText;
                sendChat();
            });
        }
        box.appendChild(el);
        box.scrollTop = box.scrollHeight;
        renderTexIn(el);
        return el;
    }

    function showTyping() {
        const box = chat.querySelector('#parrot-chat-msgs');
        if (!box) return null;
        const el = document.createElement('div');
        el.className = 'parrot-msg parrot-msg--assistant parrot-msg--typing';
        el.innerHTML = `<div class="parrot-msg__bubble"><span class="parrot-typing"><i></i><i></i><i></i></span></div>`;
        box.appendChild(el);
        box.scrollTop = box.scrollHeight;
        return el;
    }

    function setStatus(text) {
        const el = chat.querySelector('#parrot-chat-status');
        if (el) el.textContent = text;
    }

    let chatConvUserId = null;

    async function checkAiStatus(userId) {
        const now = Date.now();
        if (aiInfo.checked && aiInfo.userId === userId && aiInfo.checkedAt && (now - aiInfo.checkedAt) < AI_STATUS_TTL_MS) {
            return aiInfo;
        }
        try {
            const res = await fetchWithTimeout(`/api/chat/status?user_id=${userId}`, {
                cache: 'no-store',
                credentials: 'same-origin',
            }, 12000);
            const d = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
            aiInfo = {
                checked: true,
                checkedAt: Date.now(),
                userId,
                configured: !!d.configured,
                model: d.model || '',
                allowed: d.chat_allowed !== false,
                exam_active: !!d.exam_active,
            };
        } catch (_) {
            aiInfo = { checked: true, checkedAt: 0, userId, configured: null, model: '', allowed: true, exam_active: false };
        }
        return aiInfo;
    }

    function parrotDeviceId() {
        try {
            if (typeof getChatDeviceId === 'function') return getChatDeviceId();
        } catch (_) {}
        return undefined;
    }

    async function ensureConversation(userId) {
        if (chatConvId && chatConvUserId === userId) return chatConvId;
        const gt = gradeTitle();
        const devId = parrotDeviceId();
        const headers = { 'Content-Type': 'application/json' };
        if (devId) headers['X-Device-Id'] = devId;
        const body = { user_id: userId, title: `کمک طوطی${gt ? ' — پایه ' + gt : ''}` };
        if (devId) body.device_id = devId;
        const res = await fetchWithTimeout('/api/chat/conversations', {
            method: 'POST',
            credentials: 'same-origin',
            headers,
            body: JSON.stringify(body),
        }, 15000);
        const d = await res.json().catch(() => ({}));
        if (!res.ok || !d.success || !d.conversation) {
            const err = new Error((d && d.error) || 'گفتگو ساخته نشد');
            err.status = res.status;
            throw err;
        }
        chatConvId = d.conversation.id;
        chatConvUserId = userId;
        return chatConvId;
    }

    function friendlyHttpError(status, serverMsg) {
        // پیام سرور فقط وقتی فارسی است نشان داده می‌شود؛ خطای انگلیسی/فنی نه
        if (serverMsg && /[\u0600-\u06FF]/.test(String(serverMsg))
                && !/^<\s*!?doctype|^<\s*html/i.test(String(serverMsg).trim())) {
            return serverMsg;
        }
        if (status === 401 || status === 403) return 'نشست شما منقضی شده یا دسترسی گفتگو محدود است؛ لطفاً دوباره وارد شوید.';
        if (status === 429) return 'تعداد درخواست‌ها زیاد است؛ لطفاً چند لحظه صبر کنید و دوباره امتحان کنید.';
        if (status === 502 || status === 503 || status === 504) return 'سرور هوش مصنوعی موقتاً در دسترس نیست (خطای موقت). لطفاً چند لحظه بعد دوباره تلاش کن.';
        return 'خطا در ارتباط با هوش مصنوعی — لطفاً دوباره تلاش کن.';
    }

    /* فرمان قطعی طوطی بدون کلید AI — /api/parrot/ask + اجرای اکشن مجاز */
    async function tryParrotCommand(text, user) {
        try {
            const res = await fetchWithTimeout('/api/parrot/ask', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    text,
                    context: { grade: String(user.grade || ''), section: '' },
                }),
            }, 10000);
            const d = await res.json().catch(() => ({}));
            if (!res.ok || d.source !== 'command') return false;
            pushMsg('assistant', fmtReply(d.reply || 'چشم! 🦜'));
            const act = d.action || {};
            const pageOf = { quiz: 'quiz', review: 'review', learn: 'learn', lab: 'lab' };
            const target = pageOf[act.target] || act.target;
            if (act.type && act.type !== 'answer' && act.type !== 'none' && target) {
                if (typeof navigateToPage === 'function') navigateToPage(target);
                else document.querySelector(`.menu-btn[data-page="${target}"]`)?.click();
            }
            return true;
        } catch (_) {
            return false;
        }
    }

    async function sendChat() {
        const input = chat.querySelector('#parrot-chat-input');
        const text = (input.value || '').trim();
        if (!text || chatBusy) return;
        /* راند ۱۲: حین آزمون چتِ «ساختاری» باز است — قید ضدتقلب سمت سرور
           و پیامِ سیستم اعمال می‌شود؛ سوال درسی اینجا بلاک نمی‌شود. */
        const inExam = examMode();
        const user = getUser();
        if (!user || !user.id || user.id <= 0) {
            pushMsg('assistant', 'برای گفتگو با من باید با حساب کاربری وارد شوی — ثبت‌نام فقط ۳۰ ثانیه است! 🙂');
            return;
        }
        const offline = window.OfflineSync && !window.OfflineSync.isOnline();
        if (offline) {
            pushMsg('assistant', 'اتصال اینترنت برقرار نیست. وقتی آنلاین شدی دوباره ازم بپرس 🦜');
            return;
        }
        input.value = '';
        pushMsg('user', fmtReply(text));
        chatBusy = true;
        if (liveMode && !inExam && window.LiveGemini) { await sendLive(text); return; }
        chatMsgs.push({ role: 'user', content: text });
        setStatus('دارم فکر می‌کنم…');
        if (typeof Hoosha !== 'undefined') Hoosha.think(6000);
        const typingEl = showTyping();
        let hadError = false;
        try {
            const st = await checkAiStatus(user.id);
            if (st.configured === false) {
                // بدون کلید هم فرمان‌های قطعی طوطی («برو آزمون»…) کار می‌کنند
                const done = await tryParrotCommand(text, user);
                if (typingEl) typingEl.remove();
                if (done) { setStatus('آماده'); return; }
                hadError = true;
                aiInfo.checkedAt = 0;
                pushMsg('assistant', fmtReply('هوش مصنوعی هنوز فعال نشده است (کلید Gemini روی سرور تنظیم نشده)؛ اما فرمان‌های ساده کار می‌کنند — مثلاً بگو «برو به آزمون» یا «مرور رو شروع کن». بقیهٔ بخش‌های برنامه هم کامل کار می‌کنند. 🦜'), { error: true });
                if (typeof Hoosha !== 'undefined') Hoosha.sad(1200);
                setStatus('هوش مصنوعی فعال نشده');
                // چیپ‌های سؤال درسی بدون کلید مرده‌اند؛ فرمان‌های کارآمد نشان بده
                setChips(['برو به آزمون', 'مرور رو شروع کن', 'درس رو شروع کن', 'آزمایشگاه رو باز کن']);
                return;
            }
            let convId = await ensureConversation(user.id);
            const pageCtx = describeUserLocation();
            const content = text;
            const devId = parrotDeviceId();
            const headers = { 'Content-Type': 'application/json' };
            if (devId) headers['X-Device-Id'] = devId;
            const payload = { user_id: user.id, content, page_context: pageCtx, exam_mode: inExam };
            if (devId) payload.device_id = devId;
            let res = await fetchWithTimeout(`/api/chat/conversations/${convId}/messages`, {
                method: 'POST',
                credentials: 'same-origin',
                headers,
                body: JSON.stringify(payload),
            }, CHAT_TIMEOUT_MS);
            if (res.status === 404) {
                chatConvId = null;
                chatConvUserId = null;
                convId = await ensureConversation(user.id);
                res = await fetchWithTimeout(`/api/chat/conversations/${convId}/messages`, {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers,
                    body: JSON.stringify(payload),
                }, CHAT_TIMEOUT_MS);
            }
            const d = await res.json().catch(() => ({}));
            if (typingEl) typingEl.remove();
            if (!res.ok || !d.success) {
                hadError = true;
                const errText = friendlyHttpError(res.status, d && d.error);
                pushMsg('assistant', esc(errText), { error: true, retryText: text });
                if (typeof Hoosha !== 'undefined') Hoosha.sad(1200);
                setStatus('خطا در پاسخ‌گویی');
            } else if (d.ai_error) {
                hadError = true;
                aiInfo.checkedAt = 0;
                const errReply = (d.assistant_message && d.assistant_message.content) || 'ارتباط با هوش مصنوعی موقتاً برقرار نشد. لطفاً دوباره امتحان کن.';
                pushMsg('assistant', fmtReply(errReply), { error: true, retryText: text });
                if (typeof Hoosha !== 'undefined') Hoosha.sad(1200);
                setStatus('پاسخ ناموفق (موقت)');
            } else {
                const reply = (d.assistant_message && d.assistant_message.content) || 'پاسخی دریافت نشد.';
                chatMsgs.push({ role: 'assistant', content: reply });
                pushMsg('assistant', fmtReply(reply));
                if (window.ParrotFormat && window.ParrotFormat.chipsHtml) {
                    const chips = ['از این درس یک سؤال بده', 'این درس رو خلاصه کن', 'کدام قسمتش مهم‌تره؟', 'تمرین عملی از همین درس بده'];
                    const holder = document.createElement('div');
                    holder.innerHTML = window.ParrotFormat.chipsHtml(chips);
                    const msgsEl = chat && chat.querySelector('.parrot-chat__msgs');
                    if (msgsEl && holder.firstElementChild) {
                        msgsEl.appendChild(holder.firstElementChild);
                        window.ParrotFormat.bindChips(msgsEl, (chip) => {
                            const inp = chat.querySelector('#parrot-chat-input');
                            if (inp) { inp.value = chip; sendChat(); }
                        });
                        msgsEl.scrollTop = msgsEl.scrollHeight;
                    }
                }
                if (typeof window.runAppAiTags === 'function') {
                    try { window.runAppAiTags(reply); } catch (_) {}
                }
                if (typeof Hoosha !== 'undefined') Hoosha.happy(900);
            }
        } catch (err) {
            hadError = true;
            if (typingEl) typingEl.remove();
            const msg = (err && err.name === 'AbortError')
                ? 'زمان پاسخ‌گویی هوش مصنوعی تمام شد (تایم‌اوت ۳۰ ثانیه). لطفاً دوباره امتحان کن. 🙏'
                : friendlyHttpError(err && err.status, err && err.message && err.status ? err.message : '');
            pushMsg('assistant', esc(msg), { error: true, retryText: text });
            if (typeof Hoosha !== 'undefined') Hoosha.sad(1200);
            setStatus('خطا در اتصال');
        } finally {
            chatBusy = false;
            if (!hadError) setStatus('آماده');
            const inp = chat.querySelector('#parrot-chat-input');
            if (inp) inp.focus();
        }
    }

    /* ── راند ۵۷: «طوطی زنده» — همان پنل طوطی، با دانستن صفحه، صدا و فرمان ── */
    let liveMode = false;
    let speakOn = true;
    let liveBusy = false;

    function refreshLiveBar() {
        const bar = chat && chat.querySelector('#parrot-chat-livebar');
        if (!bar) return;
        bar.hidden = !liveMode;
        const eye = bar.querySelector('#parrot-chat-eye');
        const voice = bar.querySelector('#parrot-chat-voice');
        if (eye) eye.classList.toggle('on', Boolean(window.LiveGemini && window.LiveGemini.screenOn()));
        if (voice) { voice.classList.toggle('on', speakOn); voice.textContent = speakOn ? '🔊 صدا' : '🔇 بی‌صدا'; }
        schedulePlaceChat();
    }

    function setLiveMode(on) {
        liveMode = Boolean(on);
        chat.classList.toggle('parrot-chat--live', liveMode);
        chat.querySelector('#parrot-chat-live')?.classList.toggle('on', liveMode);
        refreshLiveBar();
        if (liveMode) {
            const box = chat.querySelector('#parrot-chat-msgs');
            if (box && !box.dataset.liveNotice) {
                box.dataset.liveNotice = '1';
                pushMsg('assistant', '<b>👁️ طوطی زنده روشن شد!</b> الان صفحه‌ای را که توش هستی می‌بینم و به همهٔ بخش‌های برنامه دسترسی دارم — می‌توانم بخشی را باز کنم، تمرین یا تسک بسازم و جوابم را بلند بگویم. با میکروفون 🎤 هم می‌توانی حرف بزنی.<br><span class="parrot-msg__loc">مثلاً: «برو آزمون»، «قضیهٔ تالس را با شکل توضیح بده»، «برایم یک تمرین بساز»</span>');
            }
        }
        schedulePlaceChat();
    }

    async function sendLive(text) {
        const typingEl = showTyping();
        setStatus('👁️ دارم صفحه را نگاه می‌کنم…');
        if (typeof Hoosha !== 'undefined') Hoosha.think(8000);
        try {
            const res = await window.LiveGemini.ask(text);
            if (typingEl) typingEl.remove();
            pushMsg('assistant', fmtReply(res.text || 'پاسخی دریافت نشد.'), { error: res.source === 'context_fallback' });
            (res.cards || []).forEach((c) => {
                pushMsg('assistant', `<div class="live-ai-card"><div class="live-ai-card__t">${esc(c.title)}</div><div class="live-ai-card__b">${esc(c.body)}</div>${c.page ? `<button type="button" class="live-ai-card__btn" data-nav="${esc(c.page)}">${esc(c.label || 'باز کردن بخش')}</button>` : ''}</div>`);
            });
            chat.querySelectorAll('.live-ai-card__btn[data-nav]').forEach((b) => {
                if (b.dataset.bound) return;
                b.dataset.bound = '1';
                b.addEventListener('click', () => {
                    const p = b.dataset.nav === 'personal-tasks' ? 'myplanner' : b.dataset.nav;
                    if (typeof navigateToPage === 'function') navigateToPage(p);
                    else document.querySelector(`.menu-btn[data-page="${p}"]`)?.click();
                });
            });
            if (speakOn) {
                window.LiveGemini.speak(res.text);
            }
            if (res.source === 'ai' && typeof Hoosha !== 'undefined') Hoosha.happy(900);
        } catch (err) {
            if (typingEl) typingEl.remove();
            pushMsg('assistant', 'الان پاسخ زنده دریافت نشد؛ چند لحظه بعد دوباره امتحان کن. 🙏', { error: true });
        } finally {
            chatBusy = false;
            setStatus('👁️ طوطی زنده · صفحه را می‌بیند');
            const inp = chat.querySelector('#parrot-chat-input');
            if (inp) inp.focus();
        }
    }

    function openChat(opts) {
        ensure();
        chatOpen = true;
        if (opts && opts.live) setLiveMode(true);
        chat.inert = false;
        chat.removeAttribute('aria-hidden');
        chat.classList.add('parrot-chat--open');
        /* راند ۱۴: هنگام باز بودن چت، برچسب دعوت مخفی شود */
        if (host) host.classList.add('hoosha--chatting');
        placeChat();  // راند ۱۱-ب: اگر طوطی جابه‌جا شده، پنل کنار او باز می‌شود
        const box = chat.querySelector('#parrot-chat-msgs');
        if (box && !box.childElementCount) {
            pushMsg('assistant', greeting());
            setChips(suggestionChips());
            /* راند ۱۶: بعد از تزریق سلام/چیپ‌ها، پنل دوباره جای خود را می‌گیرد
               (قبل از این، پنل با ارتفاعِ خالی لنگر می‌شد و از صفحه بیرون می‌زد) */
            schedulePlaceChat();
        }
        /* راند ۱۲: حین آزمون چیپ‌ها ساختاری می‌شوند + اعلان حالت آزمون */
        if (examMode()) {
            setChips(suggestionChips());
            if (box && box.childElementCount && !box.dataset.examNotice) {
                box.dataset.examNotice = '1';
                pushMsg('assistant', EXAM_MODE_NOTICE);
            }
        } else if (box && box.dataset.examNotice) {
            delete box.dataset.examNotice;
            setChips(suggestionChips());
        }
        const user = getUser();
        if (user && user.id > 0) {
            checkAiStatus(user.id).then(st => {
                /* راند ۱۲: نشانگر حالت آزمون — چت ساختاری باز است */
                if (isExamLocked() || st.exam_active) setStatus('🔒 حالت آزمون — فقط راهنمایی ساختاری');
                else if (!st.configured) setStatus('کلید AI تنظیم نشده');
                else if (st.allowed === false) setStatus('دسترسی چت محدود شده');
                else if (st.model) {
                    /* راند ۳۳: نام لاتین مدل حذف شد — قانون پروژه + درخواست کاربر:
                       UI کاملاً فارسی؛ برچسب فارسی جایگزین نقشهٔ RunInfra شد */
                    setStatus('متصل · معلم هوشمند');
                }
                else setStatus('متصل');
            });
        }
        setTimeout(() => { const i = chat.querySelector('#parrot-chat-input'); if (i) i.focus(); }, 220);
    }

    /* راند ۱۱: ورود مستقیم به مرور آزمون — از دکمهٔ نتیجهٔ آزمون */
    function openWithExamReview() {
        ensure();
        openChat();
        const input = chat.querySelector('#parrot-chat-input');
        if (!input) return;
        input.value = 'این آزمون رو باهام مرور کن — اول نتیجه رو تحلیل کن، بعد اشتباه‌هام رو یکی‌یکی توضیح بده و آخرش تمرین پیشنهاد بده';
        setTimeout(() => sendChat(), 250);
    }
    window.openParrotWithExamReview = openWithExamReview;

    function closeChat() {
        if (!chat) return;
        chatOpen = false;
        chat.classList.remove('parrot-chat--open');
        chat.setAttribute('aria-hidden', 'true');
        chat.inert = true;
        /* راند ۱۴: برچسب دعوت دوباره ظاهر شود */
        if (host) host.classList.remove('hoosha--chatting');
    }

    function toggleChat() {
        if (chatOpen) closeChat();
        else openChat();
    }

    /* بستن با کلیک بیرون و کلید Esc */
    document.addEventListener('click', (e) => {
        if (!chatOpen || !chat) return;
        if (e.target.closest('.parrot-chat') || e.target.closest('#hoosha-mascot')) return;
        closeChat();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && chatOpen) {
            // اگر بوم تمام‌صفحهٔ اثبات باز است، دست نزن (اولویت با اوست)
            if (document.querySelector('.proof-visual.canvas-fullscreen')) return;
            closeChat();
        }
    });

    /* ───────────────────────── API عمومی Hoosha ───────────────────────── */
    function setMood(mood) {
        ensure();
        if (!host.classList.contains('hoosha--idle') || mood === 'idle') {
            host.classList.remove('hoosha--happy', 'hoosha--sad', 'hoosha--celebrate', 'hoosha--think');
        }
        host.classList.toggle('hoosha--idle', mood === 'idle');
        if (mood !== 'idle') host.classList.add('hoosha--' + mood);
        currentMood = mood;
    }

    /* راند ۱۱-ب: حباب بالای طوطی می‌نشیند و اگر جا نبود، پایین —
       با گیرهٔ لبهٔ صفحه؛ تا با کشیدن طوطی به هر جای صفحه، حباب بیرون نزند */
    function placeBubble() {
        if (!host || !bubble) return;
        const r = host.getBoundingClientRect();
        const bw = Math.min(250, window.innerWidth - 24);
        const bh = bubble.offsetHeight || 90;
        const canAbove = r.top - 12 >= bh + 16;
        let top = canAbove ? (r.top - bh - 12) : (r.bottom + 12);
        top = Math.max(8, Math.min(top, window.innerHeight - bh - 8));
        let left = r.right - bw * 0.75;
        left = Math.max(8, Math.min(left, window.innerWidth - bw - 8));
        setAbsPos(bubble, left, top);
        bubble.style.maxWidth = bw + 'px';
    }

    const Hoosha = {
        say(text, ms) {
            ensure();
            bubble.innerHTML = text;   // اول متن، بعد اندازه‌گیری دقیق برای جای حباب
            placeBubble();
            bubble.classList.add('hoosha-bubble--show');
            clearTimeout(bubbleTimer);
            bubbleTimer = setTimeout(() => bubble.classList.remove('hoosha-bubble--show'), ms || 4200);
        },
        mood(mood, ms) {
            setMood(mood);
            clearTimeout(moodTimer);
            if (ms) moodTimer = setTimeout(() => setMood('idle'), ms);
        },
        happy(ms) { Hoosha.mood('happy', ms || 1100); },
        sad(ms) { Hoosha.mood('sad', ms || 1300); },
        celebrate(ms) { Hoosha.mood('celebrate', ms || 2400); },
        think(ms) { Hoosha.mood('think', ms || 2000); },
        hide() { if (host) host.classList.add('hoosha--hidden'); if (bubble) bubble.classList.remove('hoosha-bubble--show'); },
        show(force) {
            // 2.10: respect the user's close choice unless explicitly forced
            try {
                if (!force && localStorage.getItem('hoosha-hidden') === '1') return;
                if (force) { try { localStorage.removeItem('hoosha-hidden'); } catch (_) {} }
            } catch (_) {}
            if (host) host.classList.remove('hoosha--hidden');
        },
        toggleChat,
        openChat,
        setLiveMode,
        moodName() { return currentMood; },
    };

    window.Hoosha = Hoosha;
    // init on DOM ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => { ensure(); });
    } else { ensure(); }
})();
