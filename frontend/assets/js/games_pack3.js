/**
 * راند ۲۴ — بستهٔ ویژهٔ سمپاد 🏅
 * دو بازی انحصاری برای دانش‌آموزان سمپاد، بر پایهٔ مکانیک‌های محبوب جهانی:
 *  ۱۱) «۲۰۴۸ ادغام» — مکانیک ادغام (نسل بازی ۲۰۴۸) با عددهای توان/مضرب
 *  ۱۲) «کن‌کن سمپاد» — پازل شبکه‌ای KenKen (منطق + چهار عمل اصلی)
 * این بازی‌ها فقط برای دانش‌آموز سمپاد در هاب دیده می‌شوند (sampadOnly).
 */
(function () {
    'use strict';
    function K() { return window.GamesHub._internal; }

    /* ═══════════════ ۱۱) ۲۰۴۸ ادغام — مکانیک ادغام جهانی ═══════════════ */
    window.GamesHub.register({
        id: 'sampad-merge',
        emoji: '🧬',
        title: '۲۰۴۸ ادغام',
        tag: '🏅 سمپاد · استراتژی',
        hue: '#f59e0b',
        sampadOnly: true,
        grades: [7, 8, 9],
        desc: 'کاشی‌های هم‌ارزش را ادغام کن! با کلیدهای جهت‌دار (یا کشیدن انگشت) کاشی‌ها را بریز و به کاشی طلایی برس.',
        art: '🧬🔠',
        mount(box) {
            const I = K();
            const st = I.makeState({ time: -1, lives: 1 });
            const N = 4;
            let grid = [];
            let score = 0;
            let busy = false;

            box.innerHTML = I.stageTemplate('merge', `
                <div class="mg-wrap">
                    <div class="mg-hint">⬆️⬇️⬅️➡️ کاشی‌های برابر را ادغام کن — هدف: کاشی <b>۵۱۲</b> 🏆</div>
                    <div class="mg-grid" id="mg-grid"></div>
                    <div class="mg-msg" id="mg-msg">با کلیدهای جهت‌دار یا کشیدن انگشت بازی کن</div>
                </div>
                <div class="gg-note">هر ادغام = امتیاز · کاشی طلایی = پیروزی بزرگ</div>
            `, '');
            I.bindMuteBtn();
            I.updateHud(st);
            const gridEl = box.querySelector('#mg-grid');
            const msgEl = box.querySelector('#mg-msg');

            function emptyGrid() { return Array.from({ length: N }, () => Array(N).fill(0)); }
            function addTile() {
                const empty = [];
                for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (!grid[r][c]) empty.push([r, c]);
                if (!empty.length) return;
                const [r, c] = empty[Math.floor(Math.random() * empty.length)];
                grid[r][c] = Math.random() < 0.85 ? 2 : 4;
            }
            function reset() {
                grid = emptyGrid();
                score = 0;
                st.score = 0;
                st.level = 2;
                addTile(); addTile();
                I.updateHud(st);
                paint();
                msgEl.textContent = 'شروع! کاشی‌های برابر را ادغام کن';
            }
            function tileClass(v) {
                if (!v) return 'mg-tile';
                if (v >= 512) return 'mg-tile mg-tile--gold';
                if (v >= 128) return 'mg-tile mg-tile--hot';
                if (v >= 32) return 'mg-tile mg-tile--mid';
                return 'mg-tile';
            }
            function paint() {
                gridEl.innerHTML = grid.flat().map((v) =>
                    `<div class="${tileClass(v)}${v ? ' is-pop' : ''}">${v ? I.faNum(v) : ''}</div>`).join('');
                /* امتیاز و سطح (بزرگ‌ترین کاشی) در HUD */
                let mx = 0;
                grid.flat().forEach((v) => { if (v > mx) mx = v; });
                st.level = mx;
                I.updateHud(st);
            }
            function rowsToCols(g) { return g[0].map((_, c) => g.map((row) => row[c])); }

            function slideRow(row) {
                /* به سمت چپ — خروجی: [row جدید، امتیازِ ادغام، حرکت بود؟] */
                const vals = row.filter((v) => v);
                const out = [];
                let gained = 0;
                for (let i = 0; i < vals.length; i++) {
                    if (i + 1 < vals.length && vals[i] === vals[i + 1]) {
                        const merged = vals[i] * 2;
                        out.push(merged);
                        gained += merged;
                        i++;
                    } else out.push(vals[i]);
                }
                while (out.length < N) out.push(0);
                const moved = out.some((v, i) => v !== row[i]);
                return [out, gained, moved];
            }

            function move(dir) {
                if (busy || !st.running) return;
                /* dir: 0=چپ 1=بالا 2=راست 3=پایین */
                let g = grid.map((r) => r.slice());
                if (dir === 1 || dir === 3) g = rowsToCols(g);
                if (dir === 2 || dir === 3) g = g.map((r) => r.slice().reverse());
                let movedAny = false;
                let gained = 0;
                const out = g.map((row) => {
                    const [nr, gn, mv] = slideRow(row);
                    gained += gn;
                    if (mv) movedAny = true;
                    return nr;
                });
                if (!movedAny) return;
                let fixed = out;
                if (dir === 2 || dir === 3) fixed = fixed.map((r) => r.slice().reverse());
                if (dir === 1 || dir === 3) fixed = rowsToCols(fixed);
                grid = fixed;
                score += gained;
                st.score = score;
                if (gained > 0) {
                    I.sfx.pop();
                    I.burst(box.querySelector('.gg-stage'), 50, 55, { count: 6, dist: 40 });
                    I.floater(box.querySelector('.gg-stage'), 50, 45, `+${I.faNum(gained)}`, false);
                } else I.sfx.step();
                addTile();
                paint();

                if (grid.flat().some((v) => v >= 512)) {
                    st.running = false;
                    I.stopTimer(st);
                    I.sfx.win();
                    I.confetti(box.querySelector('.gg-stage'));
                    msgEl.innerHTML = '🏆 <b>کاشی طلایی ۵۱۲!</b> فوق‌العاده بود!';
                    I.later(st, () => I.gameOver({ id: 'sampad-merge', title: '۲۰۴۸ ادغام' }, st, box, { detail: '· فتح کاشی طلایی' }), 900);
                    return;
                }
                /* باخت: هیچ حرکتی ممکن نباشد */
                const canMove = (() => {
                    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
                        if (!grid[r][c]) return true;
                        if (c + 1 < N && grid[r][c] === grid[r][c + 1]) return true;
                        if (r + 1 < N && grid[r][c] === grid[r + 1][c]) return true;
                    }
                    return false;
                })();
                if (!canMove) {
                    st.running = false;
                    I.stopTimer(st);
                    I.sfx.lose();
                    msgEl.textContent = 'بدون حرکت! 😵';
                    I.later(st, () => I.gameOver({ id: 'sampad-merge', title: '۲۰۴۸ ادغام' }, st, box, { detail: `· بزرگ‌ترین کاشی ${I.faNum(st.level)}` }), 700);
                }
            }

            function onKey(e) {
                const map = { ArrowLeft: 0, ArrowUp: 1, ArrowRight: 2, ArrowDown: 3 };
                if (map[e.key] === undefined) return;
                e.preventDefault();
                move(map[e.key]);
            }
            document.addEventListener('keydown', onKey);

            /* سوایپ لمسی */
            let tx = 0, ty = 0;
            const stageEl = box.querySelector('.gg-stage');
            function ts(e) { const t = e.touches ? e.touches[0] : e; tx = t.clientX; ty = t.clientY; }
            function te(e) {
                const t = e.changedTouches ? e.changedTouches[0] : e;
                const dx = t.clientX - tx, dy = t.clientY - ty;
                if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
                if (Math.abs(dx) > Math.abs(dy)) move(dx > 0 ? 2 : 0);
                else move(dy > 0 ? 3 : 1);
            }
            stageEl.addEventListener('touchstart', ts, { passive: true });
            stageEl.addEventListener('touchend', te, { passive: true });
            stageEl.addEventListener('mousedown', ts);
            stageEl.addEventListener('mouseup', te);

            st.onOver = () => {};
            I.startTimer(st); /* بی‌زمان (time: -1): فقط st.running روشن می‌شود */
            reset();

            return () => {
                document.removeEventListener('keydown', onKey);
                I.stopTimer(st);
                st.running = false;
            };
        },
    });

    /* ═══════════════ ۱۲) کن‌کن سمپاد — پازل KenKen ═══════════════ */
    window.GamesHub.register({
        id: 'sampad-kenken',
        emoji: '🧮',
        title: 'کن‌کن سمپاد',
        tag: '🏅 سمپاد · منطق',
        hue: '#22c55e',
        sampadOnly: true,
        grades: [7, 8, 9],
        desc: 'پازل محبوب کن‌کن: در هر سطر و ستون عدد تکراری نباشد و معادلهٔ هر قفس برقرار شود — چهار عمل اصلی در خدمت منطق!',
        art: '🧮⊞',
        mount(box) {
            const I = K();
            const st = I.makeState({ time: 300, lives: 3 });
            const N = 4;
            let solution = [];
            let cages = [];
            let cageOf = [];
            let values = [];
            const awarded = new Set(); /* «ردیف,ستون:مقدار»هایی که برایشان امتیاز داده شده (هر خانه برای هر مقدار حداکثر یک‌بار) */

            /* قیدهای پازل — بر پایهٔ خودِ قیدها بررسی می‌شود، نه مقایسه با جدولِ ذخیره‌شده:
               هر جدولی که ۱) همهٔ خانه‌ها را پر کند، ۲) در هر سطر و ستون عددی تکرار نشود و
               ۳) هدف هر قفس را برقرار کند، حل درست است (پازل می‌تواند بیش از یک حل داشته باشد). */
            function cageOk(cg) {
                const vs = cg.members.map(([r, c]) => values[r][c]);
                if (vs.some((v) => !v)) return false;
                if (cg.members.length === 1) return vs[0] === cg.target;
                if (cg.op === '+') return vs.reduce((a, b) => a + b, 0) === cg.target;
                if (cg.op === '×') return vs.reduce((a, b) => a * b, 1) === cg.target;
                if (cg.op === '−') return vs.length === 2 && Math.abs(vs[0] - vs[1]) === cg.target;
                return false;
            }
            function hasConflict(r, c) {
                const v = values[r][c];
                if (!v) return false;
                for (let i = 0; i < N; i++) {
                    if (i !== c && values[r][i] === v) return true;
                    if (i !== r && values[i][c] === v) return true;
                }
                return false;
            }
            function isSolved() {
                for (let r = 0; r < N; r++) {
                    if (new Set(values[r]).size !== N || values[r].some((v) => !v)) return false;
                    if (new Set(values.map((row) => row[r])).size !== N) return false;
                }
                return cages.every(cageOk);
            }

            box.innerHTML = I.stageTemplate('kenken', `
                <div class="kk-wrap">
                    <div class="kk-hint" id="kk-hint">روی خانه بزن تا عدد عوض شود — سطر/ستون بدون تکرار + معادلهٔ قفس‌ها</div>
                    <div class="kk-board" id="kk-board"></div>
                    <div class="kk-msg" id="kk-msg"></div>
                </div>
                <div class="gg-note">قفس با رنگ جدا شده — عدد کوچک بالا-چپ، علامت عمل کنارش</div>
            `, '');
            I.bindMuteBtn();
            I.updateHud(st);
            const boardEl = box.querySelector('#kk-board');
            const msgEl = box.querySelector('#kk-msg');

            function makeSolution() {
                const base = Array.from({ length: N }, (_, r) => Array.from({ length: N }, (_, c) => ((r + c) % N) + 1));
                /* جابه‌جایی سطرها و ستون‌ها */
                const swapRows = (g) => {
                    const [a, b] = [Math.floor(Math.random() * N), Math.floor(Math.random() * N)];
                    [g[a], g[b]] = [g[b], g[a]];
                    return g;
                };
                for (let i = 0; i < 4; i++) swapRows(base);
                let t = rowsToCols(base);
                for (let i = 0; i < 4; i++) swapRows(t);
                return rowsToCols(t);
            }
            function rowsToCols(g) { return g[0].map((_, c) => g.map((row) => row[c])); }

            function makeCages() {
                /* قفس‌سازی: قدم‌زدن تصادفی ۱ تا ۳ خانه */
                const cageId = Array.from({ length: N }, () => Array(N).fill(-1));
                const cells = [];
                for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) cells.push([r, c]);
                /* ترتیب تصادفی */
                for (let i = cells.length - 1; i > 0; i--) {
                    const j = Math.floor(Math.random() * (i + 1));
                    [cells[i], cells[j]] = [cells[j], cells[i]];
                }
                const cagesList = [];
                let id = 0;
                for (const [r, c] of cells) {
                    if (cageId[r][c] !== -1) continue;
                    cageId[r][c] = id;
                    const members = [[r, c]];
                    const size = Math.random() < 0.35 ? 1 : Math.random() < 0.7 ? 2 : 3;
                    let guard = 0;
                    while (members.length < size && guard++ < 12) {
                        const [cr, cc] = members[Math.floor(Math.random() * members.length)];
                        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]].sort(() => Math.random() - 0.5);
                        let added = false;
                        for (const [dr, dc] of dirs) {
                            const nr = cr + dr, nc = cc + dc;
                            if (nr >= 0 && nr < N && nc >= 0 && nc < N && cageId[nr][nc] === -1) {
                                cageId[nr][nc] = id;
                                members.push([nr, nc]);
                                added = true;
                                break;
                            }
                        }
                        if (!added) break;
                    }
                    /* علامت و هدف */
                    const vals = members.map(([mr, mc]) => solution[mr][mc]);
                    let op = '+', target = 0;
                    if (members.length === 1) { op = ''; target = vals[0]; }
                    else if (members.length === 2) {
                        const choices = vals[0] !== vals[1]
                            ? [['+', vals[0] + vals[1]], ['−', Math.abs(vals[0] - vals[1])], ['×', vals[0] * vals[1]]]
                            : [['+', vals[0] + vals[1]], ['×', vals[0] * vals[1]]];
                        const pickd = choices[Math.floor(Math.random() * choices.length)];
                        op = pickd[0]; target = pickd[1];
                    } else {
                        const sum = vals.reduce((a, b) => a + b, 0);
                        const prod = vals.reduce((a, b) => a * b, 1);
                        [op, target] = Math.random() < 0.6 ? ['+', sum] : ['×', prod];
                    }
                    cagesList.push({ id, members: members.slice(), op, target });
                    id++;
                }
                return { cagesList, cageId };
            }

            function cageProgress(cg) {
                const vs = cg.members.map(([r, c]) => values[r][c]).filter((v) => v);
                if (!vs.length) return '';
                if (cg.op === '+') return String(vs.reduce((a, b) => a + b, 0));
                if (cg.op === '×') return String(vs.reduce((a, b) => a * b, 1));
                if (cg.op === '−') return vs.length === 2 ? String(Math.abs(vs[0] - vs[1])) : '';
                return '';
            }

            function paint() {
                const cageMeta = new Map(cages.map((cg) => [cg.id, cg]));
                boardEl.innerHTML = '';
                for (let r = 0; r < N; r++) {
                    for (let c = 0; c < N; c++) {
                        const cid = cageOf[r][c];
                        const cg = cageMeta.get(cid);
                        const isHead = cg.members[0][0] === r && cg.members[0][1] === c;
                        const v = values[r][c];
                        const conflict = v && (
                            values[r].filter((x, cc) => x === v && cc !== c).length ||
                            values.map((row) => row[c]).filter((x, rr) => x === v && rr !== r).length
                        );
                        const cell = document.createElement('button');
                        cell.type = 'button';
                        /* is-correct حذف شد: بازی دیگر «مطابق جدول ذخیره‌شده» را نشان نمی‌دهد؛ فقط تعارض سطر/ستون برجسته می‌شود */
                        const cageDone = cg.members.every(([mr, mc]) => values[mr][mc]) && cageOk(cg);
                        cell.className = `kk-cell kk-cage-${cid % 6}${conflict ? ' is-conflict' : ''}${cageDone ? ' is-cage-ok' : ''}`;
                        cell.dataset.r = r; cell.dataset.c = c;
                        cell.innerHTML = `
                            ${isHead ? `<span class="kk-cage__label">${I.faNum(cg.target)}${cg.op}</span>` : ''}
                            <span class="kk-cell__val">${v ? I.faNum(v) : ''}</span>
                            ${cg.members.length > 1 && cageProgress(cg) ? `<span class="kk-cell__prog">${I.faNum(cageProgress(cg))}</span>` : ''}`;
                        boardEl.appendChild(cell);
                    }
                }
                /* امتیاز دیگر اینجا بازنویسی نمی‌شود (قبلاً st.score = تعداد خانه‌های «مطابق جدول» بود و امتیاز hub را پاک می‌کرد).
                   سطح = تعداد خانه‌های پرشده */
                st.level = values.flat().filter(Boolean).length;
                I.updateHud(st);
            }

            function place(r, c, v) {
                if (!st.running) return;
                values[r][c] = v;
                I.sfx.click();
                if (!v) { paint(); return; }
                if (hasConflict(r, c)) {
                    /* تکراری در سطر/ستون: امتیازی نیست و زنجیره (کمبو) می‌شکند؛ جان کم نمی‌شود چون آزمون‌وخطا بخشی از حل پازل است */
                    st.combo = 1;
                    I.shake(boardEl, 1);
                    paint();
                    return;
                }
                const key = `${r},${c}:${v}`;
                if (!awarded.has(key)) {
                    awarded.add(key);
                    /* هر خانهٔ بدون‌تعارض: ۱۰×کمبو + ۲ امتیاز */
                    I.onAnswer(st, true, boardEl, { x: ((c + 0.5) / N) * 100, y: ((r + 0.5) / N) * 100, bonus: 2 });
                }
                paint();
                if (isSolved()) win();
            }
            function win() {
                st.running = false;
                I.stopTimer(st);
                /* جایزهٔ حل کامل: ۴۰ امتیاز + زمانِ باقی‌مانده */
                I.onAnswer(st, true, boardEl, { x: 50, y: 50, bonus: 40 + Math.max(0, st.timeLeft) });
                I.sfx.win();
                I.confetti(box.querySelector('.gg-stage'));
                msgEl.innerHTML = '🎉 <b>کن‌کن حل شد!</b> همهٔ سطرها، ستون‌ها و قفس‌ها درست‌اند — منطقت درخشید!';
                I.later(st, () => I.gameOver({ id: 'sampad-kenken', title: 'کن‌کن سمپاد' }, st, box, { detail: '· حل کامل پازل' }), 900);
            }

            boardEl.addEventListener('click', (e) => {
                const cell = e.target.closest('.kk-cell');
                if (!cell || !st.running) return;
                const r = +cell.dataset.r, c = +cell.dataset.c;
                place(r, c, (values[r][c] + 1) % (N + 1)); /* ۰ → ۱ → ۲ → ۳ → ۴ → ۰ (پاک‌کردن) */
            });

            function newPuzzle() {
                solution = makeSolution();
                const { cagesList, cageId } = makeCages();
                cages = cagesList;
                cageOf = cageId;
                values = Array.from({ length: N }, () => Array(N).fill(0));
                awarded.clear();
                paint();
                msgEl.textContent = 'پازل نو آماده‌ست — بزن بریم!';
            }

            st.onOver = () => {
                /* زمان تمام شد: یکی از جواب‌های درست نشان داده می‌شود */
                values = solution.map((r) => r.slice());
                paint();
                msgEl.textContent = 'زمان تمام شد — این یکی از جواب‌های درست پازل بود!';
                I.gameOver({ id: 'sampad-kenken', title: 'کن‌کن سمپاد' }, st, box, { detail: '· پازل نیمه‌کاره' });
            };
            /* قلابِ آزمون (برای games_check): مقادیر و قیدها را بی‌واسطه در اختیار می‌گذارد */
            const GK = (window.GamesCheck = window.GamesCheck || {});
            GK.kenken = {
                set: place,
                values: () => values.map((row) => row.slice()),
                cages: () => cages.map((cg) => ({ op: cg.op, target: cg.target, members: cg.members.map((m) => m.slice()) })),
                storedSolution: () => solution.map((row) => row.slice()),
                isSolved,
                hasConflict,
            };
            newPuzzle();
            I.startTimer(st);

            return () => {
                I.stopTimer(st);
                st.running = false;
            };
        },
    });
})();
