/**
 * ساعت عقربه‌ای سایدبار
 */
(function initAnalogClock() {
    const canvas = document.getElementById('clock');
    const dateEl = document.getElementById('date');
    if (!canvas) {
        /* ساعت آنالوگ از سایدبار حذف شد (۲۳۹px جا می‌گرفت و منو را در صفحهٔ
           چت فشرده می‌کرد)؛ فقط تاریخ شمسی جمع‌وجور می‌ماند. */
        if (!dateEl) return;
        const paintDate = () => {
            const now = new Date();
            dateEl.textContent = (typeof formatFaDateTime === 'function')
                ? formatFaDateTime(now, {})
                : now.toLocaleDateString('fa-IR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
        };
        paintDate();
        setInterval(paintDate, 60 * 1000);
        return;
    }

    const ctx = canvas.getContext('2d');
    const SIZE = 180;
    const EN_HOURS = ['12', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'];

    function setupCanvas() {
        const dpr = window.devicePixelRatio || 1;
        canvas.width = SIZE * dpr;
        canvas.height = SIZE * dpr;
        canvas.style.width = `${SIZE}px`;
        canvas.style.height = `${SIZE}px`;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function accentColor() {
        return getComputedStyle(document.documentElement).getPropertyValue('--palette-15').trim() || '#7EC0EE';
    }

    function drawHand(angle, length, width, color = '#fff') {
        ctx.save();
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.lineWidth = width;
        ctx.lineCap = 'round';
        ctx.strokeStyle = color;
        ctx.moveTo(0, 8);
        ctx.lineTo(0, -length);
        ctx.stroke();
        ctx.restore();
    }

    function drawClock() {
        const r = SIZE / 2;
        ctx.clearRect(0, 0, SIZE, SIZE);
        ctx.save();
        ctx.translate(r, r);

        // صفحه
        ctx.beginPath();
        ctx.arc(0, 0, r - 6, 0, Math.PI * 2);
        const grad = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r);
        grad.addColorStop(0, 'rgba(255,255,255,0.22)');
        grad.addColorStop(1, 'rgba(255,255,255,0.08)');
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.55)';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        // تیک‌های دقیقه
        for (let i = 0; i < 60; i++) {
            const a = (i * Math.PI) / 30;
            const major = i % 5 === 0;
            ctx.save();
            ctx.rotate(a);
            ctx.beginPath();
            ctx.moveTo(0, -(r - (major ? 18 : 10)));
            ctx.lineTo(0, -(r - 6));
            ctx.strokeStyle = major ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.35)';
            ctx.lineWidth = major ? 2 : 1;
            ctx.stroke();
            ctx.restore();
        }

        // اعداد
        ctx.fillStyle = '#fff';
        ctx.font = '600 16px Vazirmatn, Tahoma, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (let i = 0; i < 12; i++) {
            const a = (i * Math.PI) / 6;
            const x = Math.sin(a) * (r - 28);
            const y = -Math.cos(a) * (r - 28);
            ctx.fillText(EN_HOURS[i], x, y);
        }

        const now = new Date();
        const ms = now.getMilliseconds();
        const sec = now.getSeconds() + ms / 1000;
        const min = now.getMinutes() + sec / 60;
        const hr = (now.getHours() % 12) + min / 60;

        const secAngle = (sec * Math.PI) / 30;
        const minAngle = (min * Math.PI) / 30;
        const hrAngle = (hr * Math.PI) / 6;

        drawHand(hrAngle, r * 0.48, 5, '#fff');
        drawHand(minAngle, r * 0.66, 3.5, 'rgba(255,255,255,0.92)');
        drawHand(secAngle, r * 0.74, 1.5, accentColor());

        // مرکز
        ctx.beginPath();
        ctx.arc(0, 0, 5, 0, Math.PI * 2);
        ctx.fillStyle = accentColor();
        ctx.fill();
        ctx.beginPath();
        ctx.arc(0, 0, 2, 0, Math.PI * 2);
        ctx.fillStyle = '#fff';
        ctx.fill();

        ctx.restore();

        if (dateEl) {
            // 2.6: central Jalali formatter — «شنبه ۲۱ شهریور ۱۴۰۵، ۲۳:۴۵»
            if (typeof formatFaDateTime === 'function') {
                dateEl.textContent = formatFaDateTime(now, { withSeconds: true });
            } else {
                const datePart = now.toLocaleDateString('fa-IR', {
                    weekday: 'long',
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric',
                });
                const timePart = now.toLocaleTimeString('fa-IR', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                });
                dateEl.textContent = `${datePart} — ${timePart}`;
            }
        }
    }

    setupCanvas();
    drawClock();
    setInterval(drawClock, 1000);
    window.addEventListener('themechange', drawClock);
    window.addEventListener('resize', () => {
        setupCanvas();
        drawClock();
    });
})();
