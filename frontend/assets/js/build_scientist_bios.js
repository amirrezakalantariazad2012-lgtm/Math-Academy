/**
 * One-time helper: node frontend/assets/js/build_scientist_bios.js
 * Parses Desktop text file and writes scientists_bios.js
 */
const fs = require('fs');
const path = require('path');

const srcPath = 'C:/Users/rpz/Desktop/New Text Document (2).txt';
const outPath = path.join(__dirname, 'scientists_bios.js');

const raw = fs.readFileSync(srcPath, 'utf8');

const ID_BY_KEY = [
    ['اقلیدس', 'euclid'],
    ['ابن‌هیثم', 'ibn-haytham'],
    ['ابن هیثم', 'ibn-haytham'],
    ['خوارزمی', 'khwarizmi'],
    ['نیوتن', 'newton'],
    ['لایبنیتس', 'leibniz'],
    ['اویلر', 'euler'],
    ['گاوس', 'gauss'],
    ['ریمان', 'riemann'],
    ['کانتور', 'cantor'],
    ['هیلبرت', 'hilbert'],
    ['تورینگ', 'turing'],
    ['سرینیواسا', 'ramanujan'],
    ['گودل', 'godel'],
    ['میرزاخانی', 'mirzakhani'],
];

function detectId(titleLine) {
    for (const [key, id] of ID_BY_KEY) {
        if (titleLine.includes(key)) return id;
    }
    return null;
}

function cleanSection(text) {
    const lines = text.split(/\r?\n/);
    const out = [];
    let skipTable = false;

    for (let line of lines) {
        line = line.trim();
        if (!line) continue;
        if (line.startsWith('تحقیق جامع')) continue;
        if (line === 'مشخصه\tشرح' || line.startsWith('مشخصه\t')) {
            skipTable = true;
            continue;
        }
        if (skipTable) {
            if (/^\d+\.\s/.test(line) || line.startsWith('روایت') || line.startsWith('الف)') || line.startsWith('ب)') || line.startsWith('ج)') || line.startsWith('د)') || line.startsWith('ه)')) {
                skipTable = false;
            } else if (line.includes('\t') && !line.startsWith('\t')) {
                continue;
            } else if (line.includes('\t')) {
                continue;
            } else {
                skipTable = false;
            }
        }
        if (line.includes('\t') && (line.includes('نام علمی') || line.includes('دوران حیات') || line.includes('حوزه') || line.includes('لقب') || line.includes('اثر') || line.includes('مسئله') || line.includes('نظریات') || line.includes('همکار') || line.includes('محل تحصیل'))) {
            continue;
        }
        if (/^[A-Za-z0-9_^=∮∫▒∑∫▒().,\[\]<>+\-*/\\√ ]+$/.test(line) && !/[آ-ی]/.test(line)) continue;
        if (line.startsWith('[') && line.endsWith(']')) continue;
        if (line.includes('<---')) continue;
        if (line.startsWith('--->')) continue;
        if (/^[\d.]+\/\pi=/.test(line)) continue;
        if (/^1729=/.test(line)) continue;
        if (/^d\(xy\)=/.test(line)) continue;
        if (/^F=G/.test(line)) continue;
        if (/^∮/.test(line)) continue;
        if (/^ζ\(/.test(line)) continue;
        if (/^1\/π=/.test(line)) continue;
        if (/^\\"/.test(line)) continue;
        if (line === 'Dوران حیات') continue;
        out.push(line.replace(/\t+/g, ' — '));
    }

    return out.join('\n\n');
}

const parts = raw.split(/(?=تحقیق جامع)/).filter(Boolean);
const bios = {};
const seen = new Set();

for (const part of parts) {
    const firstLine = part.split(/\r?\n/)[0] || '';
    const id = detectId(firstLine);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    bios[id] = cleanSection(part);
}

const js = `/**
 * زندگی‌نامه‌های کامل — تولید از فایل متنی کاربر
 */
(function () {
    window.SCIENTIST_BIOS = ${JSON.stringify(bios, null, 4)};
})();
`;

fs.writeFileSync(outPath, js, 'utf8');
console.log('Written', Object.keys(bios).length, 'bios to', outPath);
Object.keys(bios).forEach(k => console.log(' -', k, bios[k].length, 'chars'));
