# QA Round 3 — Button-by-button inventory (Stream E)

Date: 2026-12-31. Base: `main` bbd7943, **but the working tree changed under the
audit** (design/lessons/voice/AI streams editing simultaneously: 36 files modified,
+1230/−1556 at last check). The test server was restarted mid-audit after a VM
restart, so the final sweep ran against the then-current working tree, not pure
bbd7943. Re-run `tests/test_r3_button_inventory.py` after the other streams land.

Method: isolated server on 127.0.0.1:8765 (`APP_RUNTIME_MODE=desktop`, temp SQLite),
users `test14337` (desktop), `test14338` (phone), `test14339/40` (flows), grade 8.
Playwright Chromium, phone 390×844 (touch) + desktop 1280×800, RTL fa.
Every visible interactive element (`button, a[href], input, select, textarea,
[role=button], [onclick], summary`) in `#page-content` per section, plus the app
chrome once, was real-clicked (Playwright actionability: visible/stable/hit-test)
after a fresh navigation, and classified by URL/hash/DOM/modal change, console
errors and failed requests. Destructive/external items (logout, delete account,
fullscreen, mailto, camera/upload) were inventoried but not clicked.

Classification caveat: `stale` = the element no longer existed after re-navigation
because an earlier click in the same section changed persisted state (e.g. starting
the quiz replaces the setup screen; opening a proof/game/lab tab persists). Those
sub-states were then verified by targeted flows (below), not counted as broken.
`no-change` includes already-active tabs/filters and chrome whose effect is
outside `#page-content` (drawer, theme, sound) — each was spot-verified.

## Counts

| viewport | elements | worked* | disabled (locked) | no-change | click-failed | stale (state changed) | skipped |
|---|---|---|---|---|---|---|---|
| phone 390×844 | 485 | 114 | 125 | 31 | 9 | 203 | 3 |
| desktop 1280×800 | 528 | 139 | 125 | 39 | 7 | 212 | 6 |

\* navigated / DOM-changed / modal-opened / input-accepted on the click itself.
Zero horizontal scroll in every section on both viewports, before and after
clicks. Zero failed requests in the sweep except one `400 /api/review/start`
(see P2-4). One CSP `unsafe-eval` pageerror (phone; from test-harness string
evaluation, the app itself contains no `eval(`/`new Function` — CSP is doing
its job; note Playwright tests need `bypass_csp=True`).

### Per section (phone / desktop element counts; worked = as above)

| section | phone n | phone worked | desktop n | desktop worked | notes |
|---|---|---|---|---|---|
| home (+chrome) | 21 | 7 | 41 | 20 | chrome counted here; see P1-2, P2-3 |
| learn | 124 | 4 | 124 | 4 | 104 disabled = locked lesson nodes (by design); 13 stale = unit banners/placement after first interaction |
| review | 3 | 2 | 3 | 2 | empty state correct for new user; 3 tabs work |
| tasks | 0 | – | 0 | – | empty state, no controls (correct, but no CTA button — P3) |
| myplanner | 12 | 8 | 12 | 8 | add-task flow verified end-to-end |
| quiz | 89 | 3 | 89 | 3 | 21 disabled; 64 stale after quiz starts; start/answer/next/exit-dialog verified |
| proofs | 74 | 4 | 96 | 16 | theorem card → studio (4 modes) verified |
| prediction | 13 | 5 | 13 | 5 | 8 no-change = range/checkbox inputs (work, no text change) |
| challenges | 6 | 1 | 6 | 1 | duel create + league/leaderboard render; empty state correct |
| solver | 13 | 3 | 13 | 3 | `2x+4=10` → Socratic flow verified when not exam-locked (P1-3) |
| mathlab | 33 | 6 | 33 | 6 | tabs/chips/keypad present; tab state persists (stale) |
| games | 19 | 1 | 19 | 1 | filter + open game (قطار مرتب‌سازی) verified |
| game (chat) | 3 | 1 | 4 | 1 | see P2-5 (phone overlap), P1-3 (403 empty state) |
| others | 2 | 1 | 2 | 1 | scientists/about cards |
| help | 71 | 68 | 71 | 68 | accordions + expand/collapse-all verified (1→30 open) |
| about | 2 | 0 | 2 | 0 | 2 mailto links (skipped, correct hrefs) |
| teacherpanel | 0 | – | 0 | – | student gate message correct; admin sees full panel |
| adminpanel | 0 | – | 0 | – | student gate correct; admin: 16 content buttons, health panel renders |
| profile | 0† | – | 0† | – | †sweep nav via `#user-info` click raced content load; verified manually: profile renders, see P2-1 |

Auth pages (both viewports, no h-scroll): login 5 elements, register 10.
Wrong-password, empty-login, Persian-username and weak-password messages are
correct and specific; Enter submits; guest login works; Sampad toggle label
click works; onboarding (8 steps, appears ~5 s after first login) skip persists
across reload/navigation.

## Findings, prioritised for the coordinator

### P1 — fix first

1. **Worksheet overlay traps the app.** `[data-page=worksheet]` opens
   `.ws-overlay` (full-screen). It survives `navigateToPage('quiz')` and
   Escape; only `.ws-close` (✕) dismisses it, and while open it intercepts
   every pointer event in the app. Hash also stays `#/home` (no route).
   Repro: desktop → کاربرگ چاپی → click any sidebar item / press Escape →
   overlay still covers everything. Fix: close overlays on navigation +
   Escape handler + focus trap. (xfail test codified.)
2. **Live-parrot FAB is buried under content.** `.pv-fab` («طوطی زنده»,
   122×48) has `z-index:auto`; `elementFromPoint` at its centre hits
   `.aie-brief-item` (phone, rect 254,712) / `.menu-group-title` (desktop,
   1136,730), so real clicks fail on both viewports — the voice entry point
   is effectively dead wherever content overlaps it. Fix: explicit high
   z-index below modals. (xfail test codified.)
3. **Exam lock leaks silently across sections.** Starting a quiz and leaving
   via navigation (without خروج) leaves the user exam-locked: solver, chat,
   review and AI briefing return `403 exam_locked`, but the UI shows
   misleading empties — solver answers «این سؤال هنوز در بانک ما نیست» for
   `2x+4=10`, chat shows «گفتگویی با این عنوان پیدا نشد». Fix: surface the
   lock («در طول آزمون…») in those sections, or unlock/confirm on leaving
   the quiz section. Repro: start quiz → navigate to solver → solve anything.

### P2

4. **Review start 400 + dead-feeling buttons.** `.learn-review-btn`
   («مرور هوشمند») fires `POST /api/review/start` → 400 for a user with
   nothing due, with no visible feedback; same no-feedback pattern:
   `.learn-freeze-btn` (۰ freeze), `🔄 تحلیل مجدد` (`.aie-act-btn--ghost`),
   `.challenge-lb-refresh`. Fix: toast/empty-state message, disable when N/A.
5. **Chat phone overlap.** `.chat-hero-new` («＋ شروع گفتگوی جدید») is
   intercepted by `.chat-sidebar`/`#chat-conv-list` on 390px — not clickable
   in the initial phone layout.
6. **Profile state wrong.** `#/profile` renders but
   `body[data-active-page]` stays `home` (nav highlight/analytics wrong).
   (xfail test codified.)
7. **Hidden parrot panel is focusable/clickable in DOM.** When closed,
   `.parrot-chat` is opacity-0/pointer-events-none yet its 6 controls
   (`#parrot-chat-live/full/close/input/mic/send`) remain in tab order;
   also `#mobile-nav-backdrop` (390×844, `aria-hidden=true`) is a focusable
   button. Fix: `visibility:hidden`/`inert` when closed.
8. **Touch targets < 36px** (WCAG 44px): parrot controls 35×35 phone /
   28×28 desktop, `.quiz-stepper-reset` 61×32, `.quiz-type-chip` h=35,
   `.mlt-func-dot` 26×26, `.pt-filter-btn` h=35, prediction range inputs
   h=34 phone / 24 desktop, radio/checkbox 13×13 (label click area unclear).
   (xfail test codified for home.)
9. **Slow/laggy transitions.** Login → `#/home` ≈ 5 s; section lazy-load
   sometimes > 1–2 s (learn intermittently inventoried with 5–6 elements
   instead of 124; bottom-nav taps appear dead for ~1 s). Add skeleton/
   pressed state; preload learn/quiz bundles.
10. **Keyboard/a11y gaps.** Home chapter cards are clickable `div/span`
    (`.card-emoji/.card-title`, cursor:pointer) with no role/tabindex;
    placeholder-only inputs without labels in myplanner (`#pt-ai-goal`,
    `#pt-m-title/min/est`), prediction (`#pred-*`), challenges
    (`#duel-title-inp`, `#duel-grade-sel`), solver (`#smartAskText`), chat
    search; login inputs have aria-labels but no visible `<label>` and no
    show-password toggle. Closed phone drawer links remain focusable
    off-screen (x=449).
11. **Quiz setup dead tab.** `.quiz-tab` «سوالات من» click produced no
    visible change for a user with no custom questions (needs empty state).

### P3

12. Tasks empty state has no CTA (text suggests learn/proofs but no button).
13. `#user-info` height collapses to 22px inside the closed phone drawer
    (145px desktop) — check drawer layout when open.
14. Games filter «همهٔ بازی‌ها» toggles `is-on` but list length unchanged
    for grade 8 (all 16 already shown?) — verify counts/labels.
15. `data-active-page`/hash lag: menu clicks for learn/proofs/worksheet
    showed no hash change within 700 ms (see P2-9).

## Verified working (spot list)

Sidebar + bottom-nav navigation (all sections), theme toggle + gallery,
sound toggle, global search (فیثاغورس → proofs/quiz results), notifications
bell, drawer open/close, onboarding skip, lesson node → `duo-player`,
placement CTA present, quiz start/option-select (auto-advance)/next/exit
confirm dialog, solver Socratic hints, planner add-task + pomodoro buttons,
proof theorem → studio, mathlab tabs/chips, games filter + play, help
accordions + expand-all, challenges league/leaderboard, prediction form,
admin + teacher panels as admin, student gates, guest login, register
validation, zero h-scroll everywhere, no duplicate ids, no img without alt.

## Automated tests

`tests/test_r3_button_inventory.py` — 23 tests: auth messages/Enter/register,
every-section render + no-h-scroll + no-pageerror (×2 viewports), student
gates, sidebar/bottom-nav, theme, search, help expand-all, solver, quiz
flow, planner, worksheet open/close, onboarding persistence; plus 5 xfail
for P1-1, P1-2 (×2), P2-6, P2-8.
