/**
 * سوابق — timeline of quiz results, study sessions, solver & proof usage.
 */
(function () {
    let activeFilter = 'all';

    function faNum(n) {
        return String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[+d]);
    }

    function groupByDate(log) {
        const groups = new Map();
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const yesterday = new Date(today);
        yesterday.setDate(yesterday.getDate() - 1);

        log.forEach(item => {
            const d = typeof parseIsoUtc === 'function' ? parseIsoUtc(item.at) : new Date(item.at);
            if (Number.isNaN(d.getTime())) return;
            const day = new Date(d);
            day.setHours(0, 0, 0, 0);
            let label;
            if (day.getTime() === today.getTime()) label = 'امروز';
            else if (day.getTime() === yesterday.getTime()) label = 'دیروز';
            else {
                // 2.6: central Jalali formatter — «شنبه ۲۱ شهریور ۱۴۰۵»
                label = typeof formatFaDate === 'function'
                    ? formatFaDate(d)
                    : d.toLocaleDateString('fa-IR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
            }
            if (!groups.has(label)) groups.set(label, []);
            groups.get(label).push(item);
        });
        return groups;
    }

    function renderStats(stats) {
        const el = document.getElementById('history-stats');
        if (!el) return;
        el.innerHTML = `
            <div class="history-stat-card history-stat-card--quiz">
                <span class="history-stat-icon">📝</span>
                <div>
                    <span class="history-stat-value">${faNum(stats.quizCount)}</span>
                    <span class="history-stat-label">آزمون ثبت‌شده</span>
                </div>
            </div>
            <div class="history-stat-card history-stat-card--avg">
                <span class="history-stat-icon">📈</span>
                <div>
                    <span class="history-stat-value">${stats.avgPercent != null ? faNum(stats.avgPercent) + '٪' : '—'}</span>
                    <span class="history-stat-label">میانگین نمره</span>
                </div>
            </div>
            <div class="history-stat-card history-stat-card--study">
                <span class="history-stat-icon">📐</span>
                <div>
                    <span class="history-stat-value">${faNum(stats.proofCount)}</span>
                    <span class="history-stat-label">اثبات دیده‌شده</span>
                </div>
            </div>
            <div class="history-stat-card history-stat-card--solver">
                <span class="history-stat-icon">🧠</span>
                <div>
                    <span class="history-stat-value">${faNum(stats.solverCount)}</span>
                    <span class="history-stat-label">استفاده از حل هوشمند</span>
                </div>
            </div>
        `;
    }

    /* راند ۵۳: نمرهٔ هر آزمون از quizHistory (منبع سروری با correct/total/score20)
       خوانده می‌شود — ردیفِ activityLog هیچ‌وقت نمره نداشت و همهٔ آزمون‌ها «۰٪» نشان داده می‌شدند. */
    function quizzesFromHistory(st) {
        const hist = Array.isArray(st && st.quizHistory) ? st.quizHistory : [];
        return hist
            .filter(h => h && Number(h.total) > 0)
            .map(h => {
                const correct = Number(h.correct) || 0;
                const total = Number(h.total) || 0;
                const score20 = h.score20 != null && Number.isFinite(Number(h.score20)) ? Number(h.score20) : (correct / total) * 20;
                const topics = [...new Set((h.details || []).map(d => d && d.topic_title).filter(Boolean))];
                return {
                    at: h.at,
                    percent: Math.max(0, Math.min(100, Math.round(score20 * 5))),
                    correct,
                    total,
                    topics: topics.slice(0, 4).join('، ') + (topics.length > 4 ? '، …' : ''),
                    source: h.mode || '',
                };
            })
            // تازه‌ترین اول: جدول همین‌طور نمایش می‌دهد و نمودار با reverse زمانی می‌کشد
            .reverse();
    }

    function renderQuizScores(quizzes) {
        const el = document.getElementById('history-quiz-scores');
        if (!el) return;

        renderProgressChart(quizzes);

        if (!quizzes.length) {
            el.innerHTML = '';
            return;
        }

        el.innerHTML = `
            <h3 class="history-subtitle">📋 نمرات آزمون‌ها</h3>
            <div class="history-quiz-table-wrap">
                <table class="history-quiz-table">
                    <thead>
                        <tr>
                            <th>تاریخ و ساعت</th>
                            <th>نمره</th>
                            <th>درصد</th>
                            <th>درست / کل</th>
                            <th>مباحث</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${quizzes.map(q => {
                            const score20 = (q.percent / 100 * 20).toFixed(1);
                            const band = q.percent >= 85 ? 'high' : q.percent >= 60 ? 'mid' : 'low';
                            return `
                            <tr class="history-quiz-row history-quiz-row--${band}">
                                <td class="history-quiz-date">${formatActivityDateTime(q.at)}</td>
                                <td><strong class="history-quiz-score">${faNum(score20)}</strong><span class="history-quiz-of">/۲۰</span></td>
                                <td><span class="history-quiz-pct">${faNum(q.percent)}٪</span></td>
                                <td>${faNum(q.correct)} / ${faNum(q.total)}</td>
                                <td class="history-quiz-topics">${q.topics || '—'}</td>
                            </tr>`;
                        }).join('')}
                    </tbody>
                </table>
            </div>
        `;
    }

    /* راند ۳۴: پالت تم‌آگاه برای بوم نمودار — در تم روشن متن تیره، در تیره روشن */
    function chartPalette() {
        const dark = document.documentElement.getAttribute('data-theme') === 'dark';
        return dark ? {
            grid: 'rgba(255,255,255,0.09)',
            axis: 'rgba(255,255,255,0.55)',
            pointLabel: '#e0f2fe',
            pointCore: '#0f172a',
            pointRing: '#7dd3fc',
            avgLine: 'rgba(251, 191, 36, 0.8)',
        } : {
            grid: 'rgba(34, 29, 82, 0.10)',
            axis: 'rgba(34, 29, 82, 0.65)',
            pointLabel: '#123a5c',
            pointCore: '#ffffff',
            pointRing: '#0ea5e9',
            avgLine: 'rgba(180, 83, 9, 0.75)',
        };
    }

    let progressChartResizeBound = false;
    let _lastQuizzes = null;

    function renderProgressChart(quizzes) {
        const wrap = document.getElementById('history-progress-chart');
        const canvas = document.getElementById('history-progress-canvas');
        const legend = document.getElementById('history-progress-legend');
        if (!wrap || !canvas) return;

        if (!quizzes.length) {
            wrap.hidden = true;
            return;
        }

        wrap.hidden = false;
        _lastQuizzes = quizzes;
        const ordered = [...quizzes].reverse();
        const values = ordered.map(q => Math.max(0, Math.min(100, Number(q.percent) || 0)));
        const avg = values.reduce((a, b) => a + b, 0) / values.length;
        const latest = values[values.length - 1];
        const best = Math.max(...values);

        if (legend) {
            legend.innerHTML = `
                <span class="history-progress-legend__item"><i class="history-progress-legend__dot history-progress-legend__dot--line"></i> درصد نمره</span>
                <span class="history-progress-legend__item"><i class="history-progress-legend__dot history-progress-legend__dot--avg"></i> میانگین: ${faNum(Math.round(avg))}٪</span>
                <span class="history-progress-legend__item">آخرین: ${faNum(Math.round(latest))}٪</span>
                <span class="history-progress-legend__item">بهترین: ${faNum(Math.round(best))}٪</span>
            `;
        }

        const draw = () => {
            const pal = chartPalette();
            const dpr = window.devicePixelRatio || 1;
            const rect = canvas.parentElement.getBoundingClientRect();
            const width = Math.max(320, Math.floor(rect.width));
            const height = 260;
            canvas.width = width * dpr;
            canvas.height = height * dpr;
            canvas.style.width = `${width}px`;
            canvas.style.height = `${height}px`;

            const ctx = canvas.getContext('2d');
            if (!ctx) return;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, width, height);

            const pad = { top: 28, right: 24, bottom: 42, left: 44 };
            const plotW = width - pad.left - pad.right;
            const plotH = height - pad.top - pad.bottom;

            ctx.strokeStyle = pal.grid;
            ctx.lineWidth = 1;
            for (let g = 0; g <= 4; g++) {
                const y = pad.top + (plotH * g) / 4;
                ctx.beginPath();
                ctx.moveTo(pad.left, y);
                ctx.lineTo(width - pad.right, y);
                ctx.stroke();
                ctx.fillStyle = pal.axis;
                ctx.font = '12px Vazirmatn, Tahoma, sans-serif';
                ctx.textAlign = 'right';
                ctx.fillText(faNum(100 - g * 25), pad.left - 8, y + 4);
            }

            const points = values.map((v, i) => {
                const x = pad.left + (values.length === 1 ? plotW / 2 : (plotW * i) / (values.length - 1));
                const y = pad.top + plotH - (v / 100) * plotH;
                return { x, y, v, i };
            });

            const avgY = pad.top + plotH - (avg / 100) * plotH;
            ctx.setLineDash([6, 6]);
            ctx.strokeStyle = pal.avgLine;
            ctx.beginPath();
            ctx.moveTo(pad.left, avgY);
            ctx.lineTo(width - pad.right, avgY);
            ctx.stroke();
            ctx.setLineDash([]);

            const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
            grad.addColorStop(0, 'rgba(56, 189, 248, 0.35)');
            grad.addColorStop(1, 'rgba(56, 189, 248, 0.02)');

            ctx.beginPath();
            points.forEach((p, idx) => {
                if (idx === 0) ctx.moveTo(p.x, p.y);
                else ctx.lineTo(p.x, p.y);
            });
            ctx.lineTo(points[points.length - 1].x, pad.top + plotH);
            ctx.lineTo(points[0].x, pad.top + plotH);
            ctx.closePath();
            ctx.fillStyle = grad;
            ctx.fill();

            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 3;
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            ctx.beginPath();
            points.forEach((p, idx) => {
                if (idx === 0) ctx.moveTo(p.x, p.y);
                else ctx.lineTo(p.x, p.y);
            });
            ctx.stroke();

            points.forEach((p, idx) => {
                ctx.beginPath();
                ctx.fillStyle = pal.pointCore;
                ctx.strokeStyle = pal.pointRing;
                ctx.lineWidth = 2;
                ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();

                ctx.fillStyle = pal.axis;
                ctx.font = '11px Vazirmatn, Tahoma, sans-serif';
                ctx.textAlign = 'center';
                ctx.fillText(faNum(idx + 1), p.x, height - 16);

                ctx.fillStyle = pal.pointLabel;
                ctx.font = 'bold 11px Vazirmatn, Tahoma, sans-serif';
                ctx.fillText(`${faNum(Math.round(p.v))}٪`, p.x, p.y - 12);
            });
        };

        draw();
        if (!progressChartResizeBound) {
            progressChartResizeBound = true;
            window.addEventListener('resize', () => {
                const section = document.getElementById('history-section');
                if (section && !section.hidden) draw();
            });
            /* راند ۳۴: تغییر تم → بازکشیدن نمودار با پالت جدید */
            window.addEventListener('themechange', () => {
                if (_lastQuizzes && _lastQuizzes.length) {
                    try { draw(); } catch (_) { /* noop */ }
                }
            });
        }
    }

    function renderTimeline(log) {
        const el = document.getElementById('history-timeline');
        if (!el) return;

        /* بخش جزوات حذف شده — ردیف‌های قدیمی هم نمایش داده نمی‌شوند */
        const visibleLog = log.filter(e => e.type !== 'notes');
        const filtered = activeFilter === 'all'
            ? visibleLog
            : visibleLog.filter(e => e.type === activeFilter);

        if (!filtered.length) {
            const hasAnyActivity = visibleLog.length > 0;
            el.innerHTML = hasAnyActivity
                ? `<div class="history-empty">
                     <span class="history-empty-icon">🗂️</span>
                     <h4 class="history-empty-title">در این دسته فعالیتی نیست</h4>
                     <p>فیلتر را روی «همه» بگذار تا کل سوابق را ببینی، یا از یکی از بخش‌های برنامه شروع کن.</p>
                  </div>`
                : `<div class="history-empty">
                     <span class="history-empty-icon">🌱</span>
                     <h4 class="history-empty-title">هنوز فعالیتی ثبت نشده است</h4>
                     <p>هر گامی که برمی‌داری — درس، تمرین، آزمون یا بازی — این‌جا با زمان و نتیجه‌اش ثبت می‌شود. اولین فعالیتت را شروع کن!</p>
                     <div class="history-empty__ctas">
                         <button type="button" class="history-empty__cta" data-hst-go="learn">🚀 شروع مسیر یادگیری</button>
                         <button type="button" class="history-empty__cta history-empty__cta--ghost" data-hst-go="quiz">📝 یک آزمون بده</button>
                         <button type="button" class="history-empty__cta history-empty__cta--ghost" data-hst-go="games">🎮 بازی کن</button>
                     </div>
                  </div>`;
            el.querySelectorAll('[data-hst-go]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const target = btn.dataset.hstGo;
                    try { if (typeof window.closeProfileModal === 'function') window.closeProfileModal(); } catch (_) { /* noop */ }
                    if (typeof window.navigateToPage === 'function') window.navigateToPage(target);
                });
            });
            return;
        }

        const groups = groupByDate(filtered);
        let html = '';
        groups.forEach((items, label) => {
            html += `<div class="history-day-group">
                <h4 class="history-day-label">${label}</h4>
                <div class="history-day-items">`;
            items.forEach(item => {
                const meta = getActivityTypeMeta(item.type);
                html += `
                    <article class="history-item history-item--${meta.color}">
                        <div class="history-item-icon">${meta.icon}</div>
                        <div class="history-item-body">
                            <div class="history-item-head">
                                <span class="history-item-type">${meta.label}</span>
                                <time class="history-item-time" datetime="${item.at}">${formatActivityDateTime(item.at)}</time>
                            </div>
                            <h5 class="history-item-title">${item.title || '—'}</h5>
                            ${item.detail ? `<p class="history-item-detail">${item.detail}</p>` : ''}
                        </div>
                    </article>`;
            });
            html += '</div></div>';
        });
        el.innerHTML = html;
    }

    function bindFilters() {
        document.querySelectorAll('.history-filter-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                activeFilter = btn.dataset.filter || 'all';
                document.querySelectorAll('.history-filter-btn').forEach(b => {
                    b.classList.toggle('history-filter-btn--active', b === btn);
                });
                renderTimeline(getActivityLog());
            });
        });
    }

    function renderHistoryPanel() {
        const log = typeof getActivityLog === 'function' ? getActivityLog() : [];
        const st = typeof getUserAppState === 'function' ? getUserAppState() : {};
        const materials = st.materials || {};
        const stats = typeof aggregateActivityStats === 'function'
            ? aggregateActivityStats(log, materials)
            : { quizCount: 0, proofCount: 0, solverCount: 0, avgPercent: null };
        const quizzes = quizzesFromHistory(st);
        // شمار و میانگین از quizHistory (دارای نمره)؛ لا فعالیتِ بدون‌نمره ملاک نیست
        if (quizzes.length) {
            stats.quizCount = Math.max(stats.quizCount || 0, quizzes.length);
            stats.avgPercent = Math.round(quizzes.reduce((s, q) => s + q.percent, 0) / quizzes.length);
        }

        renderStats(stats);
        renderQuizScores(quizzes);
        renderTimeline(log);
    }

    function initHistoryPanel() {
        const root = document.getElementById('history-section');
        if (!root) return;
        if (!root.dataset.bound) {
            root.dataset.bound = '1';
            bindFilters();
        }
        activeFilter = 'all';
        document.querySelectorAll('.history-filter-btn').forEach((btn, i) => {
            btn.classList.toggle('history-filter-btn--active', i === 0);
        });
        renderHistoryPanel();
    }

    window.initHistoryPanel = initHistoryPanel;
    window.refreshHistoryPanel = renderHistoryPanel;
})();
