/**
 * sound.js — موتور صوتی برنامه — راند ۲۸
 * ═══════════════════════════════════════════════════════════════════
 * «افکت صدا خیلی خفن‌تر و متنوع‌تر» — یک موتور مشترک WebAudio برای
 * همهٔ صفحات: پوش ADSR، فیلتر، پن استریو، نویزِ رنگی و ۱۸ چیپ صوتی.
 *
 * API:  SoundFX.play('correct')   |   SoundFX.correct()
 *       SoundFX.combo(n)          |   SoundFX.mute(true|false)
 *       SoundFX.muted()           |   SoundFX.setVolume(0..1)
 * هر خطا/نبودن AudioContext → بی‌صدا (هیچ‌وقت نمی‌شکند).
 */
(function () {
    'use strict';

    let ctx = null;
    let master = null;
    let muted = false;
    try { muted = localStorage.getItem('sfx_muted') === '1'; } catch (_) { muted = false; }
    let volume = 0.8;
    try { const v = parseFloat(localStorage.getItem('sfx_volume')); if (!isNaN(v) && v >= 0 && v <= 1) volume = v; } catch (_) { }

    /* راند ۴۰: محدودکنندهٔ هم‌زمانی — حداکثر ۶ صدا؛ ضد اسپم/ضد نویز */
    const MAX_VOICES = 6;
    let voices = 0;
    function voiceBegin() { if (voices >= MAX_VOICES) return false; voices++; return true; }
    function voiceEnd(durSec) {
        voices = Math.max(0, voices - 1);
        void durSec;
    }

    function _emitPref() {
        try { window.dispatchEvent(new CustomEvent('sfx:pref', { detail: { muted, volume } })); } catch (_) { }
    }

    function ac() {
        if (!ctx) {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) return null;
            try {
                ctx = new AC();
                master = ctx.createGain();
                master.gain.value = muted ? 0 : volume;
                /* راند ۲۸: یک فیلتر ملایم روی کل خروجی — صدای «گَرد» و حرفه‌ای */
                const comp = ctx.createDynamicsCompressor ? ctx.createDynamicsCompressor() : null;
                if (comp) { master.connect(comp); comp.connect(ctx.destination); }
                else master.connect(ctx.destination);
            } catch (_) { return null; }
        }
        if (ctx && ctx.state === 'suspended') { try { ctx.resume(); } catch (_) { } }
        return ctx;
    }
    document.addEventListener('pointerdown', function once() { ac(); }, { once: true, capture: true });

    function setMute(m) {
        muted = !!m;
        try { localStorage.setItem('sfx_muted', muted ? '1' : '0'); } catch (_) { }
        if (master) master.gain.value = muted ? 0 : volume;
        _emitPref();
    }

    /* ── هسته: نُت با پوش ADSR + فیلتر + پن ── */
    function note(freq, opts) {
        const c = ac();
        if (!c || muted) return;
        if (!voiceBegin()) return; /* محدودکنندهٔ polyphony */
        opts = opts || {};
        const dur = opts.dur || 0.12;
        const when = c.currentTime + (opts.delay || 0);
        const type = opts.type || 'sine';
        const peak = (opts.gain || 0.06) * (opts.vel != null ? opts.vel : 1);
        const attack = opts.attack != null ? opts.attack : 0.008;
        const decay = opts.decay != null ? opts.decay : 0.06;
        const sustain = opts.sustain != null ? opts.sustain : 0.25;
        const release = opts.release != null ? opts.release : dur;
        const slideTo = opts.slideTo || 0;
        const pan = opts.pan || 0;
        const filt = opts.filter || 0;

        try {
            const o = c.createOscillator();
            o.type = type;
            o.frequency.setValueAtTime(freq, when);
            if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), when + dur);

            const g = c.createGain();
            g.gain.setValueAtTime(0.0001, when);
            g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), when + attack);
            g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * sustain), when + attack + decay);
            g.gain.exponentialRampToValueAtTime(0.0001, when + attack + decay + release);

            let node = o;
            if (filt) {
                const f = c.createBiquadFilter();
                f.type = 'lowpass';
                f.frequency.setValueAtTime(filt, when);
                o.connect(f); node = f;
            }
            node.connect(g);
            if (pan && c.createStereoPanner) {
                const p = c.createStereoPanner();
                p.pan.value = Math.max(-1, Math.min(1, pan));
                g.connect(p); p.connect(master);
            } else {
                g.connect(master);
            }
            o.start(when);
            o.stop(when + attack + decay + release + 0.05);
            o.onended = () => voiceEnd(0);
        } catch (_) { voiceEnd(0); }
    }

    function hiss(opts) {
        /* نویز رنگی با فیلتر — برای whoosh/boom/آپلاس */
        const c = ac();
        if (!c || muted) return;
        if (!voiceBegin()) return;
        opts = opts || {};
        const dur = opts.dur || 0.25;
        const when = c.currentTime + (opts.delay || 0);
        try {
            const len = Math.max(1, Math.floor(c.sampleRate * dur));
            const buf = c.createBuffer(1, len, c.sampleRate);
            const data = buf.getChannelData(0);
            for (let i = 0; i < len; i++) {
                const t = i / len;
                data[i] = (Math.random() * 2 - 1) * (1 - t) * (opts.decayPow != null ? Math.pow(1 - t, opts.decayPow) : 1);
            }
            const src = c.createBufferSource();
            src.buffer = buf;
            const f = c.createBiquadFilter();
            f.type = opts.fType || 'bandpass';
            f.frequency.setValueAtTime(opts.freq || 900, when);
            if (opts.freqTo) f.frequency.exponentialRampToValueAtTime(Math.max(60, opts.freqTo), when + dur);
            f.Q.value = opts.q || 0.9;
            const g = c.createGain();
            g.gain.setValueAtTime(opts.gain || 0.05, when);
            g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
            src.connect(f); f.connect(g); g.connect(master);
            src.start(when);
            src.onended = () => voiceEnd(0);
        } catch (_) { voiceEnd(0); }
    }

    const PENTA = [523.25, 587.33, 659.25, 783.99, 880.00, 1046.5]; /* پنتاتونیک — هیچ ترکیبی ناخوش نباشد */

    const chips = {
        click() { note(620, { type: 'triangle', dur: 0.06, gain: 0.04, slideTo: 860 }); },
        pop() { note(430, { type: 'sine', dur: 0.09, gain: 0.06, slideTo: 980 }); },
        step() { note(340, { type: 'sine', dur: 0.05, gain: 0.03 }); note(510, { type: 'sine', dur: 0.05, gain: 0.025, delay: 0.05 }); },
        reveal() { note(520, { type: 'triangle', dur: 0.08, gain: 0.04, slideTo: 780 }); hiss({ freq: 1400, freqTo: 500, dur: 0.16, gain: 0.02 }); },
        correct() {
            note(659.25, { type: 'triangle', dur: 0.1, gain: 0.055 });
            note(880, { type: 'triangle', dur: 0.12, gain: 0.055, delay: 0.08 });
            note(1318.5, { type: 'sine', dur: 0.18, gain: 0.04, delay: 0.16 });
            sparkle(0.2, 2);
        },
        perfect() {
            [784, 988, 1175, 1568].forEach((f, i) => note(f, { type: 'triangle', dur: 0.12, gain: 0.05, delay: i * 0.07 }));
            sparkle(0.25, 4);
        },
        wrong() {
            note(210, { type: 'sawtooth', dur: 0.16, gain: 0.04, slideTo: 130, filter: 900 });
            hiss({ freq: 260, dur: 0.14, gain: 0.025, fType: 'lowpass' });
        },
        combo(n) {
            const k = Math.min(6, Math.max(2, n | 0));
            const base = 440 * Math.pow(1.122, k); /* هر کمبو نیم‌پرده بالاتر */
            note(base, { type: 'square', dur: 0.07, gain: 0.035, filter: 2600 });
            note(base * 1.5, { type: 'square', dur: 0.09, gain: 0.03, delay: 0.06, filter: 2600 });
        },
        levelup() {
            [523, 659, 784, 1046, 1318, 1568].forEach((f, i) => note(f, { type: 'triangle', dur: 0.14, gain: 0.05, delay: i * 0.09 }));
            sparkle(0.5, 6);
            hiss({ freq: 600, freqTo: 3000, dur: 0.5, gain: 0.02 });
        },
        unlock() {
            note(392, { type: 'sine', dur: 0.14, gain: 0.05 });
            note(587, { type: 'sine', dur: 0.16, gain: 0.05, delay: 0.1 });
            note(880, { type: 'sine', dur: 0.3, gain: 0.05, delay: 0.2 });
            hiss({ freq: 2000, freqTo: 400, dur: 0.3, gain: 0.015, delay: 0.2 });
        },
        whoosh() { hiss({ freq: 300, freqTo: 2400, dur: 0.32, gain: 0.035, fType: 'bandpass', q: 0.7 }); },
        sparkle(delay, times) {
            const c = ac();
            if (!c || muted) return;
            const n = times || 3;
            for (let i = 0; i < n; i++) {
                const f = PENTA[(Math.random() * PENTA.length) | 0] * 2;
                note(f, { type: 'sine', dur: 0.09, gain: 0.02, delay: (delay || 0) + i * 0.06, pan: (Math.random() * 1.6 - 0.8) });
            }
        },
        coin() {
            note(988, { type: 'square', dur: 0.06, gain: 0.03, filter: 3200 });
            note(1319, { type: 'square', dur: 0.14, gain: 0.03, delay: 0.06, filter: 3200 });
        },
        streak() {
            [440, 554, 659].forEach((f, i) => note(f, { type: 'triangle', dur: 0.09, gain: 0.04, delay: i * 0.07, pan: i % 2 ? 0.5 : -0.5 }));
        },
        win() {
            [523, 659, 784, 1046].forEach((f, i) => note(f, { type: 'triangle', dur: 0.16, gain: 0.055, delay: i * 0.11 }));
            note(1318, { type: 'sine', dur: 0.5, gain: 0.05, delay: 0.44 });
            sparkle(0.55, 5);
        },
        lose() {
            [392, 330, 262].forEach((f, i) => note(f, { type: 'triangle', dur: 0.2, gain: 0.04, delay: i * 0.15, filter: 1200 }));
            note(196, { type: 'sine', dur: 0.45, gain: 0.035, delay: 0.45 });
        },
        boom() {
            hiss({ freq: 180, dur: 0.4, gain: 0.07, fType: 'lowpass', decayPow: 1.4 });
            note(90, { type: 'sawtooth', dur: 0.3, gain: 0.05, slideTo: 45 });
        },
        achievement() {
            /* راند ۴۰: مدال/دستاورد — فانفار کوتاه و ظریف */
            [523, 659, 784].forEach((f, i) => note(f, { type: 'triangle', dur: 0.12, gain: 0.045, delay: i * 0.08 }));
            note(1046, { type: 'triangle', dur: 0.35, gain: 0.05, delay: 0.24 });
            sparkle(0.3, 3);
        },
    };

    const SoundFX = {
        play(name, arg) { try { (chips[name] || chips.pop())(arg); } catch (_) { } },
        muted() { return muted; },
        mute(m) { setMute(m); },
        toggle() { setMute(!muted); return muted; },
        setVolume(v) {
            volume = Math.max(0, Math.min(1, v));
            try { localStorage.setItem('sfx_volume', String(volume)); } catch (_) { }
            if (master && !muted) master.gain.value = volume;
            _emitPref();
        },
        volume() { return volume; },
        unlockAudio() { ac(); },
        /* راند ۴۰: سوییچ سراسری صدا برای همهٔ ماژول‌ها */
        onPref(fn) { if (typeof fn === 'function') window.addEventListener('sfx:pref', (e) => fn(e.detail)); },
    };
    Object.keys(chips).forEach(k => { SoundFX[k] = (arg) => SoundFX.play(k, arg); });

    window.SoundFX = SoundFX;
})();
