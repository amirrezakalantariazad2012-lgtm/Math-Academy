/**
 * Activity log — quiz, notes, solver, proofs (persisted in user_app_state.activityLog).
 */
(function () {
    const MAX_LOG = 400;
    const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

    function faNum(n) {
        return String(n).replace(/\d/g, d => FA_DIGITS[+d]);
    }

    function pad2(n) {
        return String(n).padStart(2, '0');
    }

    function nowIso() {
        return new Date().toISOString();
    }

    function uid() {
        return `act_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    }

    function getActivityLog() {
        const st = typeof getUserAppState === 'function' ? getUserAppState() : {};
        return Array.isArray(st.activityLog) ? st.activityLog : [];
    }

    function logActivity(entry) {
        if (!entry || !entry.type) return null;
        if (typeof isGuestUser === 'function' && isGuestUser()) return null;

        const item = {
            id: uid(),
            at: entry.at || nowIso(),
            type: entry.type,
            title: entry.title || '',
            detail: entry.detail || '',
            meta: entry.meta || {},
        };

        const prev = getActivityLog();
        const next = [item, ...prev].slice(0, MAX_LOG);
        if (typeof patchUserState === 'function') {
            patchUserState({ activityLog: next });
        }
        awardXpForActivity(item);
        return item;
    }

    function computeXpForActivity(entry) {
        const meta = entry.meta || {};
        if (meta.noXp) return 0;
        switch (entry.type) {
            case 'quiz':
                return Math.min(12, Math.max(2, Math.round((meta.percent || 50) * 0.12)));
            case 'notes':
                return Math.min(6, Math.max(1, Math.floor((meta.seconds || 60) / 120)));
            case 'solver':
                return 2;
            case 'proof':
                return 3;
            case 'prediction':
                return 2;
            case 'learn':
                return Math.min(30, Math.max(4, Math.round((meta.percent || 60) * 0.25)));
            case 'game':
                return Math.min(5, Math.max(2, Math.round((meta.score || 2) * 0.5)));
            default:
                return 1;
        }
    }

    async function awardXpForActivity(entry) {
        if (typeof isGuestUser === 'function' && isGuestUser()) return;
        const user = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
        if (!user?.id) return;
        const amount = computeXpForActivity(entry);
        if (amount <= 0) return;
        try {
            const res = await fetch('/api/user/award-xp', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    user_id: user.id,
                    amount,
                    reason: entry.title,
                    activity_type: entry.type,
                    activity_id: entry.id,
                    activity_meta: entry.meta || {},
                }),
            });
            const data = await res.json();
            if (data.success && data.awarded > 0) {
                const updated = { ...user, xp: data.xp };
                if (typeof setCurrentUser === 'function') setCurrentUser(updated);
                if (typeof refreshUserSidebarUI === 'function') refreshUserSidebarUI();
            }
        } catch (e) {
            console.warn('XP award failed', e);
        }
    }

    function formatDateTimeFa(iso) {
        // 2.6: central Jalali formatter (locale_utils.js) — «شنبه ۲۱ شهریور ۱۴۰۵، ۲۳:۴۵»
        if (typeof formatFaDateTime === 'function') return formatFaDateTime(iso, { withSeconds: true });
        if (!iso) return '—';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return '—';
        return `${d.toLocaleDateString('fa-IR')} — ${faNum(d.toLocaleTimeString('fa-IR', { hour12: false }))}`;
    }

    function formatTimeFa(iso) {
        if (!iso) return '—';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return '—';
        const t = d.toLocaleTimeString('fa-IR', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false,
        });
        return faNum(t);
    }

    function formatDurationSec(sec) {
        const s = Math.max(0, Math.floor(sec || 0));
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        const r = s % 60;
        if (h) return `${faNum(h)} ساعت و ${faNum(m)} دقیقه`;
        if (m) return `${faNum(m)} دقیقه و ${faNum(r)} ثانیه`;
        return `${faNum(r)} ثانیه`;
    }

    const TYPE_META = {
        quiz: { icon: '📝', label: 'آزمون', color: 'quiz' },
        smart: { icon: '🤖', label: 'تمرین هوشمند', color: 'solver' },
        learn: { icon: '🚀', label: 'مسیر یادگیری', color: 'proof' },
        solver: { icon: '🧠', label: 'حل هوشمند', color: 'solver' },
        proof: { icon: '📐', label: 'اثبات', color: 'proof' },
        prediction: { icon: '🎯', label: 'گزارش تسلط', color: 'solver' },
        game: { icon: '💬', label: 'چت بات', color: 'proof' },
    };

    function getTypeMeta(type) {
        return TYPE_META[type] || { icon: '📌', label: type, color: 'default' };
    }

    function aggregateStats(log, materials) {
        const quizzes = log.filter(e => e.type === 'quiz');
        const notesSessions = log.filter(e => e.type === 'notes');
        const solverUses = log.filter(e => e.type === 'solver');
        const proofs = log.filter(e => e.type === 'proof');

        let totalStudySec = 0;
        Object.values(materials || {}).forEach(ch => {
            totalStudySec += ch?.totalReadingSec || 0;
        });
        notesSessions.forEach(e => {
            totalStudySec += e.meta?.seconds || 0;
        });

        const avgPercent = quizzes.length
            ? Math.round(quizzes.reduce((s, e) => s + (e.meta?.percent || 0), 0) / quizzes.length)
            : null;

        return {
            quizCount: quizzes.length,
            avgPercent,
            studySec: totalStudySec,
            solverCount: solverUses.length,
            proofCount: proofs.length,
            totalEvents: log.length,
        };
    }

    window.logActivity = logActivity;
    window.getActivityLog = getActivityLog;
    window.formatActivityDateTime = formatDateTimeFa;
    window.formatActivityTime = formatTimeFa;
    window.formatActivityDuration = formatDurationSec;
    window.getActivityTypeMeta = getTypeMeta;
    window.aggregateActivityStats = aggregateStats;
})();
