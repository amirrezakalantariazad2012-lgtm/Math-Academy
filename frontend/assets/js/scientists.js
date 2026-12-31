/**
 * زندگی‌نامه دانشمندان — بخش سایر
 * برای افزودن دانشمند جدید، یک آبجکت به SCIENTISTS اضافه کنید.
 */
(function () {
    /**
     * @typedef {Object} ScientistEntry
     * @property {string} id
     * @property {string} name
     * @property {string} [era] — دوره / سال
     * @property {string} [field] — حوزه
     * @property {string} [image] — مسیر عکس، مثلاً /assets/images/scientists/euclid.jpg
     * @property {string} bio — متن کامل زندگی‌نامه
     * @property {string} [emoji] — اگر عکس نباشد
     */

    const IMG = '/assets/images';

    /** @type {ScientistEntry[]} */
    const SCIENTISTS = [
        {
            id: 'khwarizmi',
            name: 'محمد بن موسی خوارزمی',
            era: 'قرن ۹ میلادی',
            field: 'جبر و حساب',
            image: `${IMG}/محمد بن موسی خوارزمی.jpeg`,
            bio: 'خوارزمی ریاضیدان و دانشمند بزرگ ایرانی در دوره خلافت عباسی بود. کتاب «الجبر و المقابله» او پایهٔ علم جبر امروزی را بنا نهاد و واژهٔ algebra از عنوان همین کتاب گرفته شده است.\n\nاو همچنین در انتقال اعداد هندی (۰ تا ۹) به جهان اسلام و اروپا نقش داشت؛ به همین دلیل گاهی او را «پدر حساب» می‌نامند. روش‌هایش برای حل معادلات خطی و درجهٔ دوم، هنوز در کتاب‌های درسی دیده می‌شود.\n\nنام «الگوریتم» نیز از تلفظ لاتینی نام او (Algoritmi) برگرفته شده — پلی میان ریاضی کلاسیک و دنیای امروز کامپیوتر.',
        },
        {
            id: 'ibn-haytham',
            name: 'ابوعلی بن هیثم',
            era: '۹۶۵–۱۰۴۰ میلادی',
            field: 'ریاضی و فیزیک',
            image: `${IMG}/ابوعلی حسن بن حسن بن هیثم.jpeg`,
            bio: 'ابن هیثم (Alhazen) دانشمند مسلمان بود که با روش تجربی و استدلال ریاضی به مطالعهٔ نور پرداخت. کتاب «مناظر» او قرن‌ها مرجع اصلی اپتیک در اروپا بود.\n\nاو نشان داد که بینایی به ورود نور به چشم بستگی دارد، نه پرتوهایی که از چشم بیرون می‌آید — تحولی بزرگ در فهم فیزیک. در ریاضی نیز در هندسه، حساب و احتمال کار کرد.\n\nابن هیثم از نخستین کسانی بود که «روش علمی» را با مشاهده، فرضیه و آزمایش ترکیب کرد؛ الگویی که هنوز در علوم و ریاضی پیروی می‌کنیم.',
        },
        {
            id: 'mirzakhani',
            name: 'مریم میرزاخانی',
            era: '۱۹۷۷–۲۰۱۷',
            field: 'هندسه',
            image: `${IMG}/مریم میرزاخانی.jpeg`,
            bio: 'مریم میرزاخانی ریاضیدان ایرانی و استاد دانشگاه استنفورد بود. در سال ۲۰۱۴ اولین زن برندهٔ مدال فیلدز — بالاترین افتخار ریاضی — شد.\n\nاو روی سطوح ریمانی و دینامیک سیستم‌ها کار می‌کرد و با ترسیم‌های روی کاغذهای بزرگ، مسائل پیچیدهٔ هندسی را حل می‌کرد. معلم‌هایش در ایران او را تشویق کردند و او مسیر درخشانی را در دانشگاه‌های برتر جهان طی کرد.\n\nمیرزاخانی نماد این است که استعداد ریاضی مرز نمی‌شناسد؛ داستان او برای دانش‌آموزان ایرانی، به‌ویژه دختران، الهام‌بخش ماندگار است.',
        },
        {
            id: 'euclid',
            name: 'اقلیدس',
            era: 'حدود ۳۰۰ قبل از میلاد',
            field: 'هندسه',
            image: `${IMG}/اقلیدس.jpeg`,
            bio: 'اقلیدس ریاضیدان یونانیِ اسکندریه است که با کتاب «اصول» (Elements) هندسه را برای دو هزار سال سامان داد. این کتاب از پنج اصل پایه شروع می‌کرد و با استدلال منطقی به قضایا می‌رسید.\n\nاثبات فیثاغورث، خواص مثلث و نظریهٔ اعداد اول در «اصول» آمده است. سبک «تعریف → اصل → قضیه → اثبات» هنوز در کتاب درسی شما دیده می‌شود.\n\nاقلیدس نشان داد ریاضی فقط محاسبه نیست؛ زبانی دقیق برای فکر کردن و اثبات کردن است.',
        },
        {
            id: 'archimedes',
            name: 'ارشمیدس',
            era: '۲۸۷–۲۱۲ قبل از میلاد',
            field: 'ریاضی و فیزیک',
            image: `${IMG}/ارشمیدس.jpeg`,
            bio: 'ارشمیدس در یونان باستان زندگی می‌کرد و یکی از بزرگ‌ترین ذهن‌های باستان بود. قانون شناوری، اهرم و محاسبهٔ مساحت و حجم با روش‌های نوآورانه از کارهای اوست.\n\nاو مساحت دایره و حجم کره را با روش برش و حد — پیش‌درآمد حساب دیفرانسیل و انتگرال — تقریب زد. داستان «هورا!» (Eureka) وقتی در حمام کشف شناوری کرد، معروف است.\n\nارشمیدس ثابت کرد ریاضی در زندگی روزمره، مهندسی و علم کاربرد دارد — از پیچ تا ماشین‌های جنگی (که خودش برای دفاع از شهر ساخت).',
        },
        {
            id: 'newton',
            name: 'اسحاق نیوتن',
            era: '۱۶۴۳–۱۷۲۷',
            field: 'فیزیک و حساب',
            image: `${IMG}/اسحاق نیوتن.jpeg`,
            bio: 'نیوتن فیزیک‌دان و ریاضیدان انگلیسی بود. قوانین حرکت و قانون گرانش جهانی او انقلابی در علم ایجاد کرد و حرکت سیارات را با معادلات ریاضی توضیح داد.\n\nاو و لایبنیتس، مستقل از هم، حساب دیفرانسیل و انتگرال را توسعه دادند — ابزاری که امروز در فیزیک، مهندسی و بسیاری از مدل‌های ریاضی به کار می‌رود.\n\nنیوتن همچنین در نظریهٔ رنگ نور، روش‌های عددی و حتی سکه‌سازی فعال بود. اغلب او را یکی از تأثیرگذارترین چهره‌های تاریخ علم می‌دانند.',
        },
        {
            id: 'leibniz',
            name: 'گوتفرید لایبنیتس',
            era: '۱۶۴۶–۱۷۱۶',
            field: 'حساب و فلسفه',
            image: `${IMG}/گوتفرید ویلهلم لایبنیتس.jpeg`,
            bio: 'لایبنیتس فیلسوف، ریاضیدان و مخترع آلمانی بود. نمادهای ∫ و dx که در انتگرال می‌بینید، بیشتر از اوست — نگارشی که هنوز در کتاب‌ها استفاده می‌شود.\n\nاو سیستم دودویی (۰ و ۱) را برای منطق ریاضی پیشنهاد کرد؛ ایده‌ای که قرن‌ها بعد پایهٔ رایانه شد. لایبنیتس همچنین در حقوق، تاریخ و زبان‌شناسی فعال بود.\n\nهمکاری و رقابت او با نیوتن دربارهٔ حساب، یکی از بحث‌برانگیزترین داستان‌های تاریخ ریاضی است؛ اما سهم هر دو در ساخت این شاخهٔ عظیم انکارناپذیر است.',
        },
        {
            id: 'euler',
            name: 'لئونارد اویلر',
            era: '۱۷۰۷–۱۷۸۳',
            field: 'ریاضیات محض',
            image: `${IMG}/لئونارد اویلر.jpeg`,
            bio: 'اویلر سوئیسی بیش از هر ریاضیدان دیگری مقاله نوشت و در تقریباً همهٔ شاخه‌های ریاضی آن زمان کار کرد: تحلیل، هندسه، نظریهٔ اعداد، گراف و…\n\nنماد e برای پایهٔ لگاریتم طبیعی، نماد i برای واحد موهومی، و فرمول معروف e^(iπ)+1=0 از میراث اوست. حتی پس از از دست دادن بینایی، همچنان در ذهن محاسبه می‌کرد.\n\nدر کتاب درسی پایه هشتم، دنباله‌ها، توان و نمادها — همه جایی هستند که روح کار اویلر در ریاضی مدرن جریان دارد.',
        },
        {
            id: 'gauss',
            name: 'کارل فریدریش گاوس',
            era: '۱۷۷۷–۱۸۵۵',
            field: 'نظریهٔ اعداد',
            image: `${IMG}/کارل فریدریش گاوس.jpeg`,
            bio: 'گاوس آلمانی را «شاهزادهٔ ریاضی» می‌نامند. در کودکی جمع اعداد ۱ تا ۱۰۰ را با یک ضرب ساده حل کرد — داستان‌ای که هنوز در کلاس‌ها تعریف می‌شود.\n\nاو در نظریهٔ اعداد، هندسه، احتمال و مغناطیس کار کرد. روش کمترین مربعات و توزیع گاوس در آمار امروز از نام اوست.\n\nگاوس به دقت و سخت‌گیری در اثبات معروف بود؛ باور داشت هر قضیه باید «به اندازهٔ کافی زیبا» باشد تا درست باشد — نگاهی که الهام‌بخش نسل‌های بعد از ریاضیدانان شد.',
        },
        {
            id: 'riemann',
            name: 'برنارد ریمان',
            era: '۱۸۲۶–۱۸۶۶',
            field: 'هندسه',
            image: `${IMG}/برنارد ریمان.jpeg`,
            bio: 'ریمان ریاضیدان آلمانی بود که هندسه را از فضای مسطح به سطوح خمیده و بعدهای بالاتر گسترش داد. «هندسهٔ ریمانی» پایهٔ نظریهٔ نسبیت انیشتین شد.\n\nاو همچنین در نظریهٔ اعداد و تابع zeta کار کرد؛ حدس معروف ریمان هنوز یکی از مسائل باز و مشهور ریاضی است.\n\nریمان با زندگی کوتاه ولی فکر عمیق، نشان داد چگونه یک ایدهٔ انتزاعی می‌تواند سال‌ها بعد جهان فیزیک را تغییر دهد.',
        },
        {
            id: 'cantor',
            name: 'گئورگ کانتور',
            era: '۱۸۴۵–۱۹۱۸',
            field: 'نظریهٔ مجموعه‌ها',
            image: `${IMG}/گئورگ فردیناند لودویگ فیلیپ کانتور.jpeg`,
            bio: 'کانتور آلمانی بنیان‌گذار نظریهٔ مجموعه‌هاست. او اندازهٔ بی‌نهایت‌ها را با «مرتبه» مقایسه کرد و ثابت کرد بی‌نهایت‌ها اندازه‌های مختلف دارند.\n\nایدهٔ «مجموعهٔ همهٔ مجموعه‌ها» و سلسله‌مراتب اعداد ترانس‌فینیت، انقلابی در فلسفه و ریاضی بود؛ در ابتدا مخالفت‌های زیادی دید.\n\nامروز نظریهٔ مجموعه‌ها زبان مشترک ریاضیات است — از احتمال تا منطق — و همه از کار کانتور شروع می‌شود.',
        },
        {
            id: 'hilbert',
            name: 'دیوید هیلبرت',
            era: '۱۸۶۲–۱۹۴۳',
            field: 'ریاضیات پایه',
            image: `${IMG}/دیوید هیلبرت.jpeg`,
            bio: 'هیلبرت ریاضیدان آلمانی یکی از بزرگ‌ترین سازمان‌دهندگان ریاضی مدرن بود. در سخنرانی ۱۹۰۰ لیست ۲۳ مسئلهٔ حل‌نشده را مطرح کرد که مسیر ریاضی قرن بیستم را تعیین کرد.\n\nاو در هندسه، جبر، منطق و فیزیک ریاضی کار کرد و برنامه‌ای برای «پایه‌گذاری کامل» ریاضی دنبال کرد.\n\nجملهٔ معروفش «باید بتوانیم فکر کنیم، پس وجود دارد» روح اعتماد به قدرت استدلال ریاضی را نشان می‌دهد.',
        },
        {
            id: 'ramanujan',
            name: 'سرینیواسا رامانوجان',
            era: '۱۸۸۷–۱۹۲۰',
            field: 'نظریهٔ اعداد',
            image: `${IMG}/سرینیواسا رامانوجان.jpeg`,
            bio: 'این ریاضیدان هندی با آموزش رسمی محدود، از روی علاقهٔ شخصی به ریاضی پی برد. هزاران فرمول و هویت عددی را بدون اثبات کامل کشف کرد — بسیاری بعداً درست از آب درآمد.\n\nگ. ه. هاردی او را به انگلستان دعوت کرد و سال‌ها با همکاری هاردی کار کرد. دفترچه‌هایش پر از نتایج درخشان در سری‌ها، کسرها و توابع خاص است.\n\nداستان او یادآور این است که کنجکاوی، تمرین مداوم و استعداد می‌توانند از هر پیش‌زمینه‌ای جوانه بزنند.',
        },
        {
            id: 'turing',
            name: 'آلن تورینگ',
            era: '۱۹۱۲–۱۹۵۴',
            field: 'علوم رایانه',
            image: `${IMG}/آلن ماتیسون تورینگ.jpeg`,
            bio: 'تورینگ ریاضیدان و منطق‌دان بریتانیایی، ماشین تورینگ را تعریف کرد — مدل نظری که پایهٔ علم کامپیوتر شد. در جنگ جهانی دوم در شکستن رمز Enigma نقش حیاتی داشت.\n\n«آزمون تورینگ» برای سنجش هوش مصنوعی از نام اوست. کارش پیوند ریاضی، منطق و محاسبه را محکم کرد.\n\nتورینگ نشان داد که ریاضیات فقط فرمول نیست؛ می‌تواند جهان واقعی — از امنیت تا رایانه — را دگرگون کند.',
        },
        {
            id: 'godel',
            name: 'کورت گودل',
            era: '۱۹۰۶–۱۹۷۸',
            field: 'منطق ریاضی',
            image: `${IMG}/کورت گودل.jpeg`,
            bio: 'گودل منطق‌دان اتریشی–آمریکایی بود. دو قضیهٔ ناتمامیت او (۱۹۳۱) نشان داد در هر سیستم رسمی به اندازهٔ کافی قوی، گزاره‌هایی هست که یا اثبات نمی‌شوند یا با خود سیستم سازگار نیستند.\n\nاین نتیجه مرز «کامل بودن» ریاضی را روشن کرد و برنامهٔ هیلبرت را به چالش کشید. گودل در نظریهٔ مجموعه و نسبیت هم کار کرد.\n\nقضایای گودل یادآور این است که ریاضی همیشه جایی برای پرسش و کشف باز می‌گذارد.',
        },
    ];

    if (typeof window.SCIENTIST_BIOS === 'object') {
        SCIENTISTS.forEach(s => {
            if (window.SCIENTIST_BIOS[s.id]) s.bio = window.SCIENTIST_BIOS[s.id];
        });
    }

    const OTHERS_HEADER_DEFAULT = {
        badge: 'دانشمندان',
        title: 'دانشمندان ریاضی',
        desc: 'زندگی‌نامهٔ دانشمندان ریاضی و دربارهٔ سازندگان برنامه',
        breadcrumb: 'خانه / دانشمندان',
    };

    const SCIENTISTS_HEADER = {
        badge: 'تاریخ علم',
        title: 'زندگی‌نامه دانشمندان',
        desc: 'آشنایی با چهره‌های برجسته ریاضی و علوم',
        breadcrumb: 'خانه / دانشمندان / زندگی‌نامه',
    };

    let modalEl = null;
    let bioZoom = 1;
    let modalReaderFs = false;

    const BIO_ZOOM_MIN = 0.85;
    const BIO_ZOOM_MAX = 1.75;
    const BIO_ZOOM_STEP = 0.1;

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function setBioZoom(level) {
        bioZoom = Math.min(BIO_ZOOM_MAX, Math.max(BIO_ZOOM_MIN, level));
        const bio = modalEl?.querySelector('.scientist-modal__bio');
        if (bio) bio.style.setProperty('--bio-zoom', String(bioZoom));
        const resetBtn = modalEl?.querySelector('[data-zoom="reset"]');
        if (resetBtn) resetBtn.textContent = `${Math.round(bioZoom * 100)}٪`;
    }

    function toggleModalReaderFullscreen() {
        const panel = modalEl?.querySelector('.scientist-modal__panel');
        const btn = modalEl?.querySelector('[data-read-fs]');
        if (!panel) return;
        modalReaderFs = !modalReaderFs;
        panel.classList.toggle('scientist-modal__panel--reader', modalReaderFs);
        if (btn) {
            btn.setAttribute('aria-pressed', modalReaderFs ? 'true' : 'false');
            btn.title = modalReaderFs ? 'خروج از تمام‌صفحه' : 'تمام‌صفحه برای خواندن';
        }
    }

    function exitModalReaderFullscreen() {
        if (!modalReaderFs) return;
        toggleModalReaderFullscreen();
    }

    function bindModalTools() {
        if (!modalEl) return;
        modalEl.querySelectorAll('[data-zoom]').forEach(btn => {
            btn.addEventListener('click', () => {
                const action = btn.getAttribute('data-zoom');
                if (action === 'in') setBioZoom(bioZoom + BIO_ZOOM_STEP);
                else if (action === 'out') setBioZoom(bioZoom - BIO_ZOOM_STEP);
                else setBioZoom(1);
            });
        });
        const fsBtn = modalEl.querySelector('[data-read-fs]');
        if (fsBtn) fsBtn.addEventListener('click', toggleModalReaderFullscreen);
    }

    function teaser(text, maxLen) {
        const t = String(text || '').trim();
        if (t.length <= maxLen) return t;
        return `${t.slice(0, maxLen).trim()}…`;
    }

    const LATIN_RE = /([A-Za-zÀ-ÿΑ-ω][A-Za-zÀ-ÿΑ-ω0-9.,;:'"()\-–—\/&\s°²³π∫Σ_^]*)/g;

    function wrapLatinSegments(text) {
        return escapeHtml(text).replace(LATIN_RE, '<span class="scientist-latin">$1</span>');
    }

    function formatBioHtml(bio) {
        const lines = String(bio || '').split('\n');
        return lines.map(line => {
            const trimmed = line.trim();
            if (!trimmed) return '';
            if (/^[۰-۹\d]+\.\s/.test(trimmed)) {
                return `<p class="scientist-bio__section">${wrapLatinSegments(trimmed)}</p>`;
            }
            return `<p class="scientist-bio__para">${wrapLatinSegments(trimmed)}</p>`;
        }).join('');
    }

    const CARD_ACCENTS = ['sky', 'amber', 'emerald', 'violet', 'rose', 'teal'];

    function accentForScientist(id) {
        const i = SCIENTISTS.findIndex(s => s.id === id);
        return CARD_ACCENTS[i >= 0 ? i % CARD_ACCENTS.length : 0];
    }

    function setPageHeader({ badge, title, desc, breadcrumb }) {
        const copy = document.querySelector('#page-header .page-header-copy');
        if (!copy) return;
        copy.innerHTML = `
            <span class="page-badge">${escapeHtml(badge)}</span>
            <h1>${escapeHtml(title)}</h1>
            <p>${escapeHtml(desc)}</p>
            <div class="page-breadcrumbs">${escapeHtml(breadcrumb)}</div>
        `;
    }

    function showHub() {
        const hub = document.getElementById('others-hub');
        const scientists = document.getElementById('others-scientists');
        if (hub) hub.hidden = false;
        if (scientists) scientists.hidden = true;
        closeModal();
        setPageHeader(OTHERS_HEADER_DEFAULT);
    }

    function showScientistsView() {
        const hub = document.getElementById('others-hub');
        const scientists = document.getElementById('others-scientists');
        if (hub) hub.hidden = true;
        if (scientists) scientists.hidden = false;
        setPageHeader(SCIENTISTS_HEADER);
        renderScientistsGrid();
    }

    function imageSrc(path) {
        return encodeURI(String(path || ''));
    }

    function renderPhoto(image, emoji, classPrefix, alt) {
        if (image) {
            return `<img class="${classPrefix}__photo" src="${escapeHtml(imageSrc(image))}" alt="${escapeHtml(alt || '')}" loading="lazy">`;
        }
        return `<div class="${classPrefix}__photo-placeholder">${escapeHtml(emoji || '🧑‍🔬')}</div>`;
    }

    function renderScientistsGrid() {
        const grid = document.getElementById('scientists-grid');
        const empty = document.getElementById('scientists-empty');
        if (!grid) return;

        if (!SCIENTISTS.length) {
            grid.innerHTML = '';
            if (empty) empty.hidden = false;
            return;
        }

        if (empty) empty.hidden = true;
        grid.innerHTML = SCIENTISTS.map((s, i) => `
            <button type="button" class="scientist-card" data-scientist-id="${escapeHtml(s.id)}" data-accent="${CARD_ACCENTS[i % CARD_ACCENTS.length]}">
                <div class="scientist-card__photo-wrap">
                    ${renderPhoto(s.image, s.emoji, 'scientist-card', s.name)}
                </div>
                <div class="scientist-card__body">
                    <div class="scientist-card__name">${escapeHtml(s.name)}</div>
                    <div class="scientist-card__meta">
                        ${s.era ? `<span class="scientist-tag scientist-tag--era">${escapeHtml(s.era)}</span>` : ''}
                        ${s.field ? `<span class="scientist-tag scientist-tag--field">${escapeHtml(s.field)}</span>` : ''}
                    </div>
                    <p class="scientist-card__teaser">${escapeHtml(teaser(s.bio, 120))}</p>
                </div>
            </button>
        `).join('');

        grid.querySelectorAll('[data-scientist-id]').forEach(btn => {
            btn.addEventListener('click', () => {
                const id = btn.getAttribute('data-scientist-id');
                const entry = SCIENTISTS.find(x => x.id === id);
                if (entry) openModal(entry);
            });
        });
    }

    function ensureModal() {
        if (modalEl) return modalEl;
        modalEl = document.createElement('div');
        modalEl.id = 'scientist-modal';
        modalEl.className = 'scientist-modal';
        modalEl.hidden = true;
        modalEl.innerHTML = `
            <div class="scientist-modal__panel" role="dialog" aria-modal="true" aria-labelledby="scientist-modal-title">
                <div class="scientist-modal__topbar">
                    <h2 id="scientist-modal-title" class="scientist-modal__topbar-title"></h2>
                    <div class="scientist-modal__tools" aria-label="ابزار خواندن">
                        <button type="button" class="scientist-modal__tool" data-zoom="out" title="کوچک‌تر کردن متن" aria-label="کوچک‌تر">A−</button>
                        <button type="button" class="scientist-modal__tool scientist-modal__tool--zoom-label" data-zoom="reset" title="بازنشانی اندازه متن">۱۰۰٪</button>
                        <button type="button" class="scientist-modal__tool" data-zoom="in" title="بزرگ‌تر کردن متن" aria-label="بزرگ‌تر">A+</button>
                        <button type="button" class="scientist-modal__tool scientist-modal__tool--fs" data-read-fs title="تمام‌صفحه برای خواندن" aria-label="تمام‌صفحه">⛶</button>
                    </div>
                    <button type="button" class="scientist-modal__close" aria-label="بستن پنجره">
                        <span class="scientist-modal__close-icon" aria-hidden="true">✕</span>
                        <span>بستن</span>
                    </button>
                </div>
                <div id="scientist-modal-content"></div>
                <div class="scientist-modal__footer">
                    <button type="button" class="scientist-modal__close scientist-modal__close--footer">
                        <span class="scientist-modal__close-icon scientist-modal__close-icon--soft" aria-hidden="true">→</span>
                        <span>بازگشت به فهرست</span>
                    </button>
                </div>
            </div>
        `;
        document.body.appendChild(modalEl);

        bindModalTools();

        modalEl.querySelectorAll('.scientist-modal__close').forEach(btn => {
            btn.addEventListener('click', closeModal);
        });
        modalEl.addEventListener('click', e => {
            if (e.target === modalEl) closeModal();
        });
        document.addEventListener('keydown', e => {
            if (!modalEl || modalEl.hidden) return;
            if (e.key === 'Escape') {
                if (modalReaderFs) {
                    e.preventDefault();
                    exitModalReaderFullscreen();
                    return;
                }
                closeModal();
            }
        });
        return modalEl;
    }

    function openModal(entry) {
        const modal = ensureModal();
        const content = modal.querySelector('#scientist-modal-content');
        const titleEl = modal.querySelector('#scientist-modal-title');
        if (!content) return;

        if (titleEl) titleEl.textContent = entry.name;

        content.innerHTML = `
            <div class="scientist-modal__hero" data-accent="${escapeHtml(accentForScientist(entry.id))}">
                <div class="scientist-modal__photo-wrap">
                    ${renderPhoto(entry.image, entry.emoji, 'scientist-modal', entry.name)}
                </div>
                <div class="scientist-modal__info">
                    <div class="scientist-card__meta">
                        ${entry.era ? `<span class="scientist-tag scientist-tag--era">${escapeHtml(entry.era)}</span>` : ''}
                        ${entry.field ? `<span class="scientist-tag scientist-tag--field">${escapeHtml(entry.field)}</span>` : ''}
                    </div>
                </div>
            </div>
            <div class="scientist-modal__bio" data-accent="${escapeHtml(accentForScientist(entry.id))}">${formatBioHtml(entry.bio)}</div>
            <div class="scientist-modal__ai" data-accent="${escapeHtml(accentForScientist(entry.id))}">
                <div class="aie-card">
                    <div class="aie-card__head">
                        <span class="aie-card__icon" aria-hidden="true">🦜</span>
                        <div class="aie-card__copy">
                            <b>سؤال داری؟</b>
                            <small>معلم هوشمند دربارهٔ ${escapeHtml(entry.name)} و کارهایش کنار توست</small>
                        </div>
                        <span class="aie-card__badge aie-card__badge--ai">✨ هوش مصنوعی</span>
                    </div>
                    <div class="aie-card__body">
                        <button type="button" class="aie-btn" data-sci-ask-ai>💬 از معلم هوشمند بپرس</button>
                    </div>
                </div>
            </div>
        `;
        bioZoom = 1;
        modalReaderFs = false;
        modal.querySelector('.scientist-modal__panel')?.classList.remove('scientist-modal__panel--reader');
        setBioZoom(1);
        /* راند ۳۹: پل به چت معلم — سؤال آماده دربارهٔ همان دانشمند */
        modal.querySelectorAll('[data-sci-ask-ai]').forEach(btn => {
            btn.addEventListener('click', () => {
                closeModal();
                if (window.AIEverywhere) {
                    window.AIEverywhere.askTeacher(
                        `سلام! می‌خواهم بیشتر دربارهٔ «${entry.name}» بدانم — چه سهمی در ریاضی داشت و چرا کارش مهم بود؟`,
                    );
                }
            });
        });
        modal.hidden = false;
        document.body.style.overflow = 'hidden';
    }

    function closeModal() {
        if (modalEl) {
            exitModalReaderFullscreen();
            modalEl.hidden = true;
        }
        document.body.style.overflow = '';
    }

    function faCount(n) {
        return String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[+d]);
    }

    function updateScientistsHubMeta() {
        const card = document.querySelector('[data-others-view="scientists"] .others-card__desc');
        const hero = document.querySelector('#others-scientists .scientists-hero p');
        const count = SCIENTISTS.length;
        if (card && count) {
            card.textContent = `${faCount(count)} چهرهٔ برجسته — عکس و زندگی‌نامه کامل`;
        }
        if (hero && count) {
            hero.textContent = `${faCount(count)} دانشمند — روی هر کارت بزنید تا عکس و زندگی‌نامهٔ کامل را ببینید.`;
        }
    }

    function initOthersPanel() {
        showHub();
        renderScientistsGrid(); /* QA راند ۴: کارت‌ها از همان ورود آماده باشند */
        updateScientistsHubMeta();

        document.querySelectorAll('[data-others-view="scientists"]').forEach(btn => {
            btn.addEventListener('click', showScientistsView);
        });

        document.querySelectorAll('[data-others-goto]').forEach(btn => {
            btn.addEventListener('click', () => {
                const page = btn.getAttribute('data-others-goto');
                if (page && typeof window.navigateToPage === 'function') {
                    window.navigateToPage(page);
                }
            });
        });

        const backBtn = document.getElementById('others-scientists-back');
        if (backBtn) {
            backBtn.addEventListener('click', showHub);
        }

        if (window.__pendingOthersView === 'scientists') {
            window.__pendingOthersView = null;
            showScientistsView();
            const pendingId = window.__pendingScientistId;
            if (pendingId) {
                window.__pendingScientistId = null;
                const entry = SCIENTISTS.find(s => s.id === pendingId);
                if (entry) requestAnimationFrame(() => openModal(entry));
            }
        }
    }

    window.initOthersPanel = initOthersPanel;
    window.SCIENTISTS = SCIENTISTS;
})();
