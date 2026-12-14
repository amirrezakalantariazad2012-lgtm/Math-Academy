"""راند ۳۸ — بانک سؤال چندنوعی (Multi-Kind Question Bank)
==========================================================
سؤال‌های درست/غلط، جای‌خالی، عددی، مرتب‌سازی و جورکردنی — Grade-Aware با
metadata کامل (grade، topic، difficulty، questionType، learningObjective).

هر پایه فقط سؤال‌های سرفصل خودش را می‌گیرد (گیت grade_allowed سرور).
این بانک در اولین اجرا داخل جدول questions می‌نشیند (idempotent).
"""
from __future__ import annotations

import json
import logging

logger = logging.getLogger("question.kinds")

_VERSION_TAG = "kinds-v1-r38"

# مبحث → عنوان برای تولید خودکار «number_in_topic»
_BANK: dict[str, list[dict]] = {
    # ═══════════════ پایهٔ هفتم ═══════════════
    "7": [
        {
            "topic_id": 1, "kind": "tf", "difficulty": "آسان", "qtype": "مفهومی",
            "text": "برای جمع دو کسر، می‌توان صورت‌ها و مخرج‌ها را جداگانه با هم جمع کرد.",
            "options": ["درست", "غلط"], "correct": "غلط",
            "explanation": "کسرها فقط با مخرج مشترک جمع می‌شوند؛ جمع مستقیم مخرج‌ها غلط است.",
            "hint": "یادت باشد مخرج مشترک لازم است.",
            "learning_objective": "درک شرط مخرج مشترک در جمع کسرها",
        },
        {
            "topic_id": 1, "kind": "numeric", "difficulty": "آسان", "qtype": "محاسباتی",
            "text": "حاصل ۱/۲ + ۱/۴ چند است؟ (به شکل کسر یا اعشار بنویس)",
            "options": [], "correct": "3/4",
            "explanation": "با مخرج مشترک ۴: ۲/۴ + ۱/۴ = ۳/۴.",
            "hint": "مخرج مشترک ۲ و ۴ چه عددی است؟",
            "learning_objective": "جمع کسرها با مخرج مشترک",
        },
        {
            "topic_id": 13, "kind": "ordering", "difficulty": "متوسط", "qtype": "استدلالی",
            "text": "گام‌های حل الگوی دنبالهٔ ۲، ۵، ۸، ۱۱ را به ترتیب درست مرتب کن:",
            "options": [], "correct": [
                "اختلاف دو جملهٔ متوالی را حساب می‌کنم (۵−۲=۳)",
                "اختلاف بقیهٔ جمله‌ها را چک می‌کنم تا ثابت بودنش مطمئن شوم",
                "قانون را می‌نویسم: هر جمله = قبلی + ۳",
                "جملهٔ بعدی را می‌سازم: ۱۱+۳=۱۴",
            ],
            "explanation": "اول کشف اختلاف ثابت، بعد تثبیت قانون، در پایان ساختن جملهٔ بعدی.",
            "hint": "قبل از نوشتن قانون، باید مطمئن شوی الگو ثابت است.",
            "learning_objective": "استدلال گام‌به‌گام در الگوهای عددی",
        },
        {
            "topic_id": 6, "kind": "numeric", "difficulty": "آسان", "qtype": "محاسباتی",
            "text": "میانگین عددهای ۴، ۷ و ۱۰ چند است؟",
            "options": [], "correct": "7",
            "explanation": "(۴+۷+۱۰)÷۳ = ۲۱÷۳ = ۷",
            "hint": "اول جمع کن، بعد بر تعداد تقسیم کن.",
            "learning_objective": "محاسبهٔ میانگین داده‌ها",
        },
        {
            "topic_id": 21, "kind": "matching", "difficulty": "متوسط", "qtype": "مفهومی",
            "text": "هر شکل را به فرمول مساحتش وصل کن:",
            "options": [], "correct": [
                ["مربع", "ضلع × ضلع"],
                ["مثلث", "(قاعده × ارتفاع) ÷ ۲"],
                ["مستطیل", "طول × عرض"],
            ],
            "explanation": "فرمول مساحت هر شکل با ویژگی‌های خودش ساخته می‌شود.",
            "hint": "مثلث نصف مستطیل دورش است.",
            "learning_objective": "تطبیق شکل با فرمول مساحت مناسب",
        },
        {
            "topic_id": 6, "kind": "fillblank", "difficulty": "آسان", "qtype": "مفهومی",
            "text": "احتمال همیشه بین ۰ و ......... است. (عدد را بنویس)",
            "options": [], "correct": "1",
            "explanation": "احتمال ۰ یعنی ناممکن و احتمال ۱ یعنی قطعی؛ پس بیشینهٔ احتمال ۱ است.",
            "hint": "بیشترین حالت: وقتی چیزی حتماً اتفاق می‌افتد.",
            "learning_objective": "محدودهٔ مقدار احتمال",
        },
    ],
    # ═══════════════ پایهٔ هشتم ═══════════════
    "8": [
        {
            "topic_id": 4, "kind": "numeric", "difficulty": "آسان", "qtype": "محاسباتی",
            "text": "در مثلث قائم‌الزاویه، دو ضلع قائمه ۳ و ۴ هستند. طول وتر چند است؟",
            "options": [], "correct": "5",
            "explanation": "c² = ۳² + ۴² = ۹ + ۱۶ = ۲۵ → c = ۵",
            "hint": "جذر ۲۵ را حساب کن.",
            "learning_objective": "کاربرد مستقیم قضیهٔ فیثاغورس",
        },
        {
            "topic_id": 4, "kind": "tf", "difficulty": "متوسط", "qtype": "مفهومی",
            "text": "اگر در مثلثی (a و b قائمه‌ها و c وتر) باشد، رابطهٔ b² = c² − a² برقرار است.",
            "options": ["درست", "غلط"], "correct": "درست",
            "explanation": "از a² + b² = c² با انتقال جمله، b² = c² − a² به دست می‌آید.",
            "hint": "از قضیهٔ اصلی یک جمله را جابه‌جا کن.",
            "learning_objective": "تبدیل شکل‌های قضیهٔ فیثاغورس",
        },
        {
            "topic_id": 3, "kind": "fillblank", "difficulty": "متوسط", "qtype": "محاسباتی",
            "text": "اتحاد مربع: (x+۳)² = x² + ......... + ۹ (ضریب جملهٔ وسط را بنویس)",
            "options": [], "correct": "6x",
            "explanation": "(a+b)² = a² + 2ab + b² → جملهٔ وسط ۲×x×۳ = 6x",
            "hint": "جملهٔ وسط برابر ۲ab است؛ a=x و b=۳.",
            "learning_objective": "تشخیص جملهٔ وسط اتحاد مربع دوجمله‌ای",
        },
        {
            "topic_id": 3, "kind": "matching", "difficulty": "متوسط", "qtype": "مفهومی",
            "text": "هر عبارت را به اتحاد/قانون مناسبش وصل کن:",
            "options": [], "correct": [
                ["a² − b²", "(a−b)(a+b)"],
                ["a² + 2ab + b²", "(a+b)²"],
                ["a³ + 3a²b + 3ab² + b³", "(a+b)³"],
            ],
            "explanation": "شکل ظاهری هر عبارت، اتحاد آن را لو می‌دهد.",
            "hint": "تفاضل دو مربع همیشه دو پرانتز متفاوت‌علامت دارد.",
            "learning_objective": "شناسایی اتحادها از روی شکل عبارت",
        },
        {
            "topic_id": 22, "kind": "ordering", "difficulty": "سخت", "qtype": "استدلالی",
            "text": "گام‌های اثبات قضیهٔ فیثاغورس با روش مربع بزرگ را مرتب کن:",
            "options": [], "correct": [
                "چهار مثلث برابر را در مربع به ضلع a+b می‌چینیم",
                "مساحت مربع بزرگ را حساب می‌کنیم: (a+b)²",
                "مساحت را به شکل چهار مثلث + مربع مرکزی می‌نویسیم",
                "اتحاد را باز می‌کنیم و 2ab را از دو طرف حذف می‌کنیم",
            ],
            "explanation": "چیدمان → مساحت کل → مساحت اجزا → ساده‌سازی.",
            "hint": "اول شکل ساخته می‌شود، بعد حساب، آخر ساده‌سازی.",
            "learning_objective": "زنجیرهٔ منطقی اثبات فیثاغورس",
        },
        {
            "topic_id": 22, "kind": "numeric", "difficulty": "متوسط", "qtype": "محاسباتی",
            "text": "مجموع زوایای داخلی یک شش‌ضلعی چند درجه است؟",
            "options": [], "correct": "720",
            "explanation": "(n−۲)×۱۸۰ = (۶−۲)×۱۸۰ = ۷۲۰ درجه.",
            "hint": "n−۲ مثلثِ ۱۸۰ درجه‌ای.",
            "learning_objective": "فرمول مجموع زوایای چندضلعی",
        },
    ],
    # ═══════════════ پایهٔ نهم ═══════════════
    "9": [
        {
            "topic_id": 19, "kind": "numeric", "difficulty": "آسان", "qtype": "محاسباتی",
            "text": "شیب خطی که از دو نقطهٔ (۱، ۲) و (۳، ۸) می‌گذرد چند است؟",
            "options": [], "correct": "3",
            "explanation": "m = (۸−۲)÷(۳−۱) = ۶÷۲ = ۳",
            "hint": "شیب = تغییر y تقسیم بر تغییر x.",
            "learning_objective": "محاسبهٔ شیب از دو نقطه",
        },
        {
            "topic_id": 17, "kind": "tf", "difficulty": "متوسط", "qtype": "مفهومی",
            "text": "دو مثلث با سه زاویهٔ برابر همیشه هم‌نهشت‌اند.",
            "options": ["درست", "غلط"], "correct": "غلط",
            "explanation": "زا‌زا فقط تشابه می‌دهد؛ اضلاع می‌توانند اندازه‌های متفاوت داشته باشند.",
            "hint": "فرق تشابه و هم‌نهشتی چیست؟",
            "learning_objective": "تمایز تشابه و هم‌نهشتی",
        },
        {
            "topic_id": 19, "kind": "fillblank", "difficulty": "متوسط", "qtype": "محاسباتی",
            "text": "خط y = ۲x + ۵ عرض از مبدأ چند دارد؟ فقط عدد بنویس.",
            "options": [], "correct": "5",
            "explanation": "در y = mx + b، عدد b عرض از مبدأ است؛ اینجا b = ۵.",
            "hint": "عدد ثابت کنار x نه — آن یکی.",
            "learning_objective": "خواندن عرض مبدأ از معادلهٔ خط",
        },
        {
            "topic_id": 23, "kind": "ordering", "difficulty": "سخت", "qtype": "استدلالی",
            "text": "گام‌های اثبات قضیهٔ تالس را به ترتیب درست مرتب کن:",
            "options": [], "correct": [
                "از حاده بودن زاویه‌ها (چون DE∥BC) شروع می‌کنیم",
                "زاویهٔ A را مشترک معرفی می‌کنیم",
                "تشابه مثلث ADE و ABC با زا‌زا نتیجه می‌شود",
                "نسبت اضلاع متناظر را می‌نویسیم و به AD/DB = AE/EC می‌رسیم",
            ],
            "explanation": "زوایا → زاویهٔ مشترک → تشابه → نسبت اضلاع.",
            "hint": "قبل از نوشتن نسبت‌ها باید تشابه ثابت شود.",
            "learning_objective": "زنجیرهٔ اثبات قضیهٔ تالس",
        },
        {
            "topic_id": 17, "kind": "numeric", "difficulty": "متوسط", "qtype": "محاسباتی",
            "text": "دو مثلث متشابه با نسبت تشابه ۲ هستند؛ ضلع مثلث بزرگ‌تر متناظر با ضلع ۵ مثلث کوچک چند است؟",
            "options": [], "correct": "10",
            "explanation": "ضلع بزرگ = ۵ × ۲ = ۱۰",
            "hint": "نسبت تشابه را در ضلع کوچک ضرب کن.",
            "learning_objective": "محاسبهٔ ضلع مجهول در تشابه",
        },
        {
            "topic_id": 23, "kind": "matching", "difficulty": "متوسط", "qtype": "مفهومی",
            "text": "هر حالت هم‌نهشتی/تشابه را به شرطش وصل کن:",
            "options": [], "correct": [
                ["ض‌ض‌ض", "سه ضلع برابر"],
                ["ض‌ز‌ض", "دو ضلع و زاویهٔ محصور برابر"],
                ["زا‌زا", "فقط تشابه (نه هم‌نهشتی)"],
            ],
            "explanation": "حالت‌های معتبر هم‌نهشتی: ض‌ض‌ض، ض‌ز‌ض، ز‌ض‌ز؛ زا‌زا فقط تشابه است.",
            "hint": "زاویهٔ محصور بین دو ضلع داده‌شده است.",
            "learning_objective": "حالت‌های هم‌نهشتی و دام زا‌زا",
        },
    ],
}

# ═══════════════════════════════════════════════════════════════════
# راند ۴۰ — سؤال‌های «هندسهٔ تعاملی» (geo_interactive)
# ═══════════════════════════════════════════════════════════════════
# شکل با کد تولید می‌شود (GeoFigure.renderInteractive) — نه تصویر ثابت.
# هر سؤال: Figure / Given / Target / Allowed Actions / Expected Reasoning
# تصحیح: سرورمحور با تلورانس (تلورانس داخل figure JSON — جواب لو نمی‌رود).
_GEO_BANK: dict[str, list[dict]] = {
    # ── پایهٔ هفتم: هندسه و استدلال (زاویه، مثلث) ──
    "7": [
        {
            "topic_id": 21, "kind": "geo_interactive", "difficulty": "متوسط", "qtype": "کشفی",
            "text": "نقطهٔ C را با ماوس/انگشت جابه‌جا کن و اندازهٔ زاویهٔ ACB را زیر نظر بگیر. "
                    "C را طوری قرار بده که زاویهٔ ACB قائمه شود؛ اندازهٔ زاویه در آن حالت چند درجه است؟",
            "options": [], "correct": "90",
            "explanation": "زاویهٔ قائمه دقیقاً ۹۰ درجه است؛ مکان هندسی نقاطی که زاویهٔ ACB قائمه می‌سازد، دایره‌ای با قطر AB است.",
            "hint": "روی شکل، اندازهٔ زاویه به‌صورت زنده نمایش داده می‌شود — تا رسیدن به ۹۰ درجه جابه‌جا کن.",
            "learning_objective": "شناخت زاویهٔ قائمه با دستکاری مستقیم شکل",
            "figure": {
                "viewBox": [0, 0, 340, 240],
                "caption": "مثلث ABC — نقطهٔ C قابل کشیدن است",
                "given": "پاره‌خط AB ثابت است؛ C آزادانه جابه‌جا می‌شود.",
                "target": "زاویهٔ ACB را قائمه کن و اندازه‌اش را بنویس.",
                "allowedActions": ["drag C"],
                "expectedReasoning": "قائمه یعنی ۹۰ درجه — زاویه‌سنج زندهٔ شکل را بخوان.",
                "points": {"A": [40, 195], "B": [300, 195], "C": [200, 60]},
                "elements": [
                    {"t": "polygon", "pts": ["A", "B", "C"], "ids": ["A", "B", "C"], "fill": "soft"},
                    {"t": "segment", "a": "A", "b": "B", "label": "ثابت"},
                ],
                "interactive": {
                    "draggable": ["C"],
                    "constraints": [{"point": "C", "type": "bounds", "x": [60, 300], "y": [40, 180]}],
                    "measures": [{"id": "mACB", "type": "angle", "at": "C", "from": "A", "to": "B", "label": "∠ACB"}],
                },
                "tolerance": 2,
            },
        },
        {
            "topic_id": 21, "kind": "geo_interactive", "difficulty": "متوسط", "qtype": "کشفی",
            "text": "رأس‌های مثلث را چند بار جابه‌جا کن و «مجموع سه زاویهٔ داخلی» را در هر حالت بخوان. "
                    "به چه عددی همیشه می‌رسی؟",
            "options": [], "correct": "180",
            "explanation": "مجموع زوایای داخلی هر مثلث در صفحه ۱۸۰ درجه است — مستقل از شکل و اندازهٔ مثلث.",
            "hint": "چند بار رأس‌ها را خیلی جابه‌جا کن؛ عددی که هیچ‌وقت عوض نمی‌شود پاسخ است.",
            "learning_objective": "کشف ثابت بودن مجموع زوایای مثلث با آزمایش",
            "figure": {
                "viewBox": [0, 0, 340, 240],
                "caption": "مثلث قابل تغییر — هر سه رأس قابل کشیدن",
                "given": "سه رأس A و B و C آزادانه جابه‌جا می‌شوند.",
                "target": "مجموع زوایای داخلی مثلث را در چند حالت اندازه بگیر و ثابتِ آن را بنویس.",
                "allowedActions": ["drag A", "drag B", "drag C"],
                "expectedReasoning": "مجموع زوایای مثلث همیشه ۱۸۰ درجه است.",
                "points": {"A": [50, 195], "B": [290, 195], "C": [170, 55]},
                "elements": [
                    {"t": "polygon", "pts": ["A", "B", "C"], "ids": ["A", "B", "C"], "fill": "soft"},
                ],
                "interactive": {
                    "draggable": ["A", "B", "C"],
                    "constraints": [
                        {"point": "A", "type": "bounds", "x": [40, 300], "y": [40, 210]},
                        {"point": "B", "type": "bounds", "x": [40, 310], "y": [40, 210]},
                        {"point": "C", "type": "bounds", "x": [40, 310], "y": [40, 210]},
                    ],
                    "measures": [{"id": "mSum", "type": "angleSum", "poly": ["A", "B", "C"], "label": "مجموع زوایا"}],
                },
                "tolerance": 3,
            },
        },
    ],
    # ── پایهٔ هشتم: دایره (زاویهٔ محاطی) و فیثاغورس/مساحت ──
    "8": [
        {
            "topic_id": 7, "kind": "geo_interactive", "difficulty": "متوسط", "qtype": "کشفی",
            "text": "پاره‌خط AB قطر دایره است. نقطهٔ C را روی دایره جابه‌جا کن (کشیدن C فقط روی خود دایره ممکن است) "
                    "و اندازهٔ زاویهٔ ACB را در چند نقطه بخوان. این زاویه همیشه چند درجه است؟",
            "options": [], "correct": "90",
            "explanation": "زاویهٔ محاطی رو به قطر همیشه ۹۰ درجه است (قضیهٔ تالس — حالت خاص زاویهٔ محاطی رو به نصف دایره).",
            "hint": "C فقط روی محیط دایره حرکت می‌کند؛ زاویه را در بالای دایره و پایین آن هم امتحان کن.",
            "learning_objective": "کشف ثابت بودن زاویهٔ محاطی رو به قطر",
            "figure": {
                "viewBox": [0, 0, 340, 240],
                "caption": "دایرهٔ O — AB قطر، C روی محیط",
                "given": "AB قطر دایره به مرکز O است؛ C روی محیط جابه‌جا می‌شود.",
                "target": "اندازهٔ ثابت زاویهٔ ACB را پیدا کن.",
                "allowedActions": ["drag C (روی دایره)"],
                "expectedReasoning": "زاویهٔ محاطی رو به قطر ۹۰ درجه است.",
                "points": {"O": [170, 120], "A": [90, 120], "B": [250, 120], "C": [170, 40]},
                "elements": [
                    {"t": "circle", "c": "O", "r": 80},
                    {"t": "segment", "a": "A", "b": "B", "label": "قطر", "dash": True},
                    {"t": "polygon", "pts": ["A", "C", "B"], "ids": ["A", "C", "B"], "fill": "soft"},
                ],
                "interactive": {
                    "draggable": ["C"],
                    "constraints": [{"point": "C", "type": "onCircle", "c": "O", "r": 80}],
                    "measures": [{"id": "mACB", "type": "angle", "at": "C", "from": "A", "to": "B", "label": "∠ACB"}],
                },
                "tolerance": 3,
            },
        },
        {
            "topic_id": 14, "kind": "geo_interactive", "difficulty": "آسان", "qtype": "کشفی",
            "text": "در شکل، هر خانهٔ شبکه ۱ واحد است. رأس B را بکش تا مساحت مستطیل ABCD دقیقاً ۱۲ واحد مربع شود؛ "
                    "آن‌وقت طول AB چند واحد است؟",
            "options": [], "correct": "3",
            "explanation": "مساحت مستطیل = طول × عرض؛ عرض AD برابر ۴ واحد است، پس برای مساحت ۱۲ → طول AB = ۱۲÷۴ = ۳ واحد.",
            "hint": "مساحت زندهٔ شکل را بخوان؛ عرض ثابت ۴ واحد است — مساحت را نصف کن.",
            "learning_objective": "رابطهٔ طول، عرض و مساحت مستطیل با دستکاری",
            "figure": {
                "viewBox": [0, 0, 340, 240],
                "caption": "مستطیل ABCD — B روی ضلع پایین قابل کشیدن (گام‌های ۱ واحد)",
                "given": "عرض مستطیل (AD) ثابت و برابر ۴ واحد است؛ ۱ واحد = ۴۰ پیکسل.",
                "target": "مساحت را روی ۱۲ واحد مربع تنظیم کن و طول AB را بنویس.",
                "allowedActions": ["drag B (افقی، گام ۱ واحد)"],
                "expectedReasoning": "مساحت = طول × عرض → طول = ۱۲ ÷ ۴ = ۳",
                "points": {"A": [60, 190], "B": [180, 190], "C": [180, 30], "D": [60, 30]},
                "elements": [
                    {"t": "grid", "step": 40, "viewBox": [0, 0, 340, 240]},
                    {"t": "polygon", "pts": ["A", "B", "C", "D"], "ids": ["A", "B", "C", "D"], "fill": "soft"},
                ],
                "interactive": {
                    "draggable": ["B"],
                    "constraints": [
                        {"point": "B", "type": "onLine", "a": [60, 190], "b": [300, 190]},
                        {"point": "B", "type": "snapGrid", "step": 40},
                    ],
                    "measures": [
                        {"id": "mArea", "type": "area", "poly": ["A", "B", "C", "D"], "label": "مساحت", "scale": 0.000625},
                    ],
                },
                "tolerance": 0.4,
            },
        },
    ],
    # ── پایهٔ نهم: زاویهٔ محاطی ثابت و شیب/زاویهٔ خط ──
    "9": [
        {
            "topic_id": 23, "kind": "geo_interactive", "difficulty": "سخت", "qtype": "کشفی",
            "text": "A و B دو نقطهٔ ثابت روی دایره‌اند. هر دو نقطهٔ P و Q را جداگانه روی همان کمانِ پایین جابه‌جا کن "
                    "و زاویه‌های APB و AQB را بخوان. اندازهٔ هر دو زاویه همیشه چند درجه است؟",
            "options": [], "correct": "80",
            "explanation": "زاویه‌های محاطی رو به یک کمان برابرند و فقط به کمان روبرو بستگی دارند — نه به محل رأس. کمان AB اینجا ۱۶۰ درجه است، پس هر زاویهٔ محاطی ۸۰ درجه است.",
            "hint": "زاویه به جای رأس روی کمان بستگی ندارد؛ هر چند نقطهٔ مختلف را امتحان کن.",
            "learning_objective": "کشف قضیهٔ «زاویه‌های محاطی رو به یک کمان برابرند»",
            "figure": {
                "viewBox": [0, 0, 340, 240],
                "caption": "دایره — P و Q روی کمان پایین قابل کشیدن‌اند",
                "given": "A و B ثابت؛ P و Q روی کمان بزرگ پایین جابه‌جا می‌شوند.",
                "target": "اندازهٔ ثابت زاویه‌های APB و AQB را پیدا کن.",
                "allowedActions": ["drag P (روی دایره)", "drag Q (روی دایره)"],
                "expectedReasoning": "زاویه‌های محاطی رو به کمان معین برابرند (نصف کمان روبرو).",
                "points": {"O": [170, 120], "A": [91, 106], "B": [249, 106], "P": [210, 189], "Q": [130, 189]},
                "elements": [
                    {"t": "circle", "c": "O", "r": 80},
                    {"t": "segment", "a": "A", "b": "B", "dash": True},
                    {"t": "polygon", "pts": ["A", "P", "B"], "ids": ["A", "P", "B"], "fill": "soft"},
                    {"t": "polygon", "pts": ["A", "Q", "B"], "ids": ["A", "Q", "B"], "fill": "soft"},
                ],
                "interactive": {
                    "draggable": ["P", "Q"],
                    "constraints": [
                        {"point": "P", "type": "onCircle", "c": "O", "r": 80},
                        {"point": "Q", "type": "onCircle", "c": "O", "r": 80},
                    ],
                    "measures": [
                        {"id": "mAPB", "type": "angle", "at": "P", "from": "A", "to": "B", "label": "∠APB"},
                        {"id": "mAQB", "type": "angle", "at": "Q", "from": "A", "to": "B", "label": "∠AQB"},
                    ],
                },
                "tolerance": 3,
            },
        },
        {
            "topic_id": 19, "kind": "geo_interactive", "difficulty": "متوسط", "qtype": "کشفی",
            "text": "خط قرمز از مبدأ می‌گذرد و شیبش ۱ است (y = x). نقطهٔ P را روی خط جابه‌جا کن و زاویهٔ خط با "
                    "محور xها را در چند نقطه بخوان. این زاویه همیشه چند درجه است؟",
            "options": [], "correct": "45",
            "explanation": "شیب ۱ یعنی tan(زاویه) = ۱ → زاویهٔ خط با محور xها ۴۵ درجه است و با جابه‌جا شدن نقطه عوض نمی‌شود.",
            "hint": "زاویه به محل P روی خط بستگی ندارد؛ خط همیشه با زاویهٔ ثابت روی می‌کند.",
            "learning_objective": "ارتباط شیب ثابت خط با زاویهٔ ثابت آن",
            "figure": {
                "viewBox": [0, 0, 340, 240],
                "caption": "خط y = x — نقطهٔ P روی خط قابل کشیدن است",
                "given": "خط از مبدأ با شیب ۱ می‌گذرد؛ P فقط روی همین خط حرکت می‌کند.",
                "target": "زاویهٔ ثابت خط با محور xها را پیدا کن.",
                "allowedActions": ["drag P (روی خط)"],
                "expectedReasoning": "شیب ۱ → زاویهٔ ۴۵ درجه (مستقل از نقطه).",
                "points": {"O": [40, 200], "P": [140, 100]},
                "elements": [
                    {"t": "grid", "step": 40, "viewBox": [0, 0, 340, 240]},
                    {"t": "axes", "origin": [40, 200], "len": 270, "hgt": 170, "unit": 40},
                    {"t": "segment", "a": "O", "b": "P", "stroke": "#ef4444", "w": 2.6},
                    {"t": "segment", "a": [40, 200], "b": [290, 200]},
                ],
                "interactive": {
                    "draggable": ["P"],
                    "constraints": [{"point": "P", "type": "onLine", "a": [40, 200], "b": [290, 0]}],
                    "measures": [
                        {"id": "mAng", "type": "angle", "at": "O", "from": [300, 200], "to": "P", "label": "زاویه با محور x"},
                    ],
                },
                "tolerance": 2,
            },
        },
    ],
}

# راند ۴۰: ادغام بدون حذف — سؤال‌های geo به انتهای فهرست هر پایه اضافه می‌شوند
for _g, _items in _GEO_BANK.items():
    _BANK.setdefault(_g, []).extend(_items)


def seed_question_kinds(conn=None) -> int:
    """درج سؤال‌های چندنوعی در جدول questions — فقط بار اول (idempotent).
    برمی‌گرداند: تعداد ردیف‌های درج‌شده در این اجرا."""
    own_conn = conn is None
    inserted = 0
    try:
        if own_conn:
            from backend.database import get_db
            conn = get_db()
        # آیا قبلاً درج شده؟
        row = conn.execute(
            "SELECT COUNT(*) AS n FROM questions WHERE kind IN "
            "('tf','numeric','fillblank','ordering','matching','geo_interactive') AND kind != ''"
        ).fetchone()
        n = dict(row).get("n", 0) if row else 0
        if n and int(n) >= 10:
            if own_conn:
                conn.close()
            return 0
        from backend.database import is_sqlite
        sqlite = is_sqlite(conn)
        for grade, items in _BANK.items():
            for item in items:
                if not _grade_topic_ok(grade, item["topic_id"]):
                    continue
                options_json = json.dumps(item.get("options") or [], ensure_ascii=False)
                correct = item.get("correct")
                if isinstance(correct, (list, dict)):
                    correct = json.dumps(correct, ensure_ascii=False)
                # راند ۴۰: شکل تعاملی (geo_interactive) در ستون figure ذخیره می‌شود
                figure_json = ""
                if item.get("figure"):
                    figure_json = json.dumps(item["figure"], ensure_ascii=False)
                conn.execute(
                    "INSERT INTO questions (topic_id, number_in_topic, difficulty, text, "
                    "options, correct, explanation, qtype, hint, kind, learning_objective, figure) "
                    "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
                    (item["topic_id"], -1, item.get("difficulty") or "متوسط",
                     item.get("text") or "", options_json, str(correct or ""),
                     item.get("explanation") or "", item.get("qtype") or "محاسباتی",
                     item.get("hint") or "", item.get("kind") or "",
                     item.get("learning_objective") or "", figure_json),
                )
                inserted += 1
        conn.commit()
        if inserted:
            logger.info("question kinds seeded: %s rows", inserted)
    except Exception:
        logger.exception("seed_question_kinds failed")
    finally:
        if own_conn:
            try:
                conn.close()
            except Exception:
                pass
    return inserted


def _grade_topic_ok(grade: str, topic_id: int) -> bool:
    """گیت ضد نشت: سؤال فقط وقتی درج می‌شود که مبحثش سرفصل همان پایه باشد."""
    from backend.grade_policy import TOPIC_GRADES, normalize_grade
    g = normalize_grade(grade)
    allowed = TOPIC_GRADES.get(int(topic_id))
    return bool(g) and g in (allowed or [])
