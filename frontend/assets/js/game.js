/**
 * بازی ریاضی — Math Dash (۶۰ ثانیه، جمع و تفریق و ضرب)
 */
(function () {
    let timerId = null;
    let timeLeft = 60;
    let score = 0;
    let streak = 0;
    let currentAnswer = null;
    let playing = false;

    function faNum(n) {
        return String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[+d]);
    }

    function randInt(a, b) {
        return Math.floor(Math.random() * (b - a + 1)) + a;
    }

    function newQuestion() {
        const ops = ['+', '-', '×'];
        const op = ops[randInt(0, 2)];
        let a, b, ans, text;
        if (op === '+') {
            a = randInt(2, 50);
            b = randInt(2, 50);
            ans = a + b;
            text = `${a} + ${b}`;
        } else if (op === '-') {
            a = randInt(10, 60);
            b = randInt(1, a);
            ans = a - b;
            text = `${a} − ${b}`;
        } else {
            a = randInt(2, 12);
            b = randInt(2, 12);
            ans = a * b;
            text = `${a} × ${b}`;
        }
        currentAnswer = ans;
        const qEl = document.getElementById('game-question');
        if (qEl) qEl.textContent = text;
        const inp = document.getElementById('game-answer');
        if (inp) {
            inp.value = '';
            inp.focus();
        }
    }

    function updateHud() {
        const s = document.getElementById('game-score');
        const t = document.getElementById('game-timer');
        const st = document.getElementById('game-streak');
        if (s) s.textContent = faNum(score);
        if (t) t.textContent = faNum(timeLeft);
        if (st) st.textContent = faNum(streak);
    }

    function endGame() {
        playing = false;
        if (timerId) clearInterval(timerId);
        timerId = null;

        const best = getBestScore();
        if (score > best && typeof patchUserState === 'function') {
            patchUserState({ gameBestScore: score });
        }

        const overlay = document.getElementById('game-over');
        const final = document.getElementById('game-final-score');
        const bestEl = document.getElementById('game-best-score');
        if (overlay) overlay.hidden = false;
        if (final) final.textContent = faNum(score);
        if (bestEl) bestEl.textContent = faNum(Math.max(score, best));

        if (typeof logActivity === 'function' && score > 0) {
            logActivity({
                type: 'game',
                title: `بازی ریاضی — ${score} امتیاز`,
                detail: `رکورد: ${Math.max(score, best)} · زنجیره: ${streak}`,
                meta: { score, streak },
            });
        }
    }

    function getBestScore() {
        const st = typeof getUserAppState === 'function' ? getUserAppState() : {};
        return st.gameBestScore || 0;
    }

    function tick() {
        timeLeft -= 1;
        updateHud();
        if (timeLeft <= 0) endGame();
    }

    function startGame() {
        score = 0;
        streak = 0;
        timeLeft = 60;
        playing = true;
        const overlay = document.getElementById('game-over');
        if (overlay) overlay.hidden = true;
        updateHud();
        newQuestion();
        if (timerId) clearInterval(timerId);
        timerId = setInterval(tick, 1000);
    }

    function checkAnswer() {
        if (!playing) return;
        const inp = document.getElementById('game-answer');
        const val = parseInt(inp?.value, 10);
        const fb = document.getElementById('game-feedback');
        if (Number.isNaN(val)) return;

        if (val === currentAnswer) {
            score += 10 + Math.min(streak, 5) * 2;
            streak += 1;
            if (fb) {
                fb.textContent = '✔ درست!';
                fb.className = 'game-feedback game-feedback--ok';
            }
        } else {
            streak = 0;
            if (fb) {
                fb.textContent = `✘ پاسخ: ${faNum(currentAnswer)}`;
                fb.className = 'game-feedback game-feedback--bad';
            }
        }
        updateHud();
        setTimeout(newQuestion, 400);
    }

    function initGamePanel() {
        const root = document.getElementById('game-section');
        if (!root || root.dataset.bound) return;
        root.dataset.bound = '1';

        document.getElementById('game-start-btn')?.addEventListener('click', startGame);
        document.getElementById('game-submit-answer')?.addEventListener('click', checkAnswer);
        document.getElementById('game-answer')?.addEventListener('keydown', e => {
            if (e.key === 'Enter') checkAnswer();
        });
        document.getElementById('game-restart-btn')?.addEventListener('click', startGame);

        const bestEl = document.getElementById('game-record');
        if (bestEl) bestEl.textContent = faNum(getBestScore());
    }

    window.initGamePanel = initGamePanel;
})();
