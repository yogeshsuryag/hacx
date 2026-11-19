# Hacx x-alpha — Round 4b: motion audit → worker packages (Nov 19 2026)
- **Commit audited**: `f2ac56c` (x-alpha, round 4 merged). Box snapshot: /workspace/hacx-src-r4b/src. Before frames: /workspace/hacx-qa/x-alpha/r4b/before/ (Chromium 412x915 light+dark, prod build, live HN reads, 0 console errors) and the parallel run's /workspace/hacx-qa/x-alpha/r5/before/.
- **Skills used**: improve-animations (recon → 8-category audit → vet → plans per PLAN-TEMPLATE) and find-animation-opportunities (4-question gate). **Impeccable is NOT used** (Surya, Nov 19 16:11): its critique/score and every design-only item (cell spacing, header "+", link shortening, post-detail styling, pill colour, theming score) were dropped. design-taste-frontend not applied (marketing sites only).
- Merges the parallel audit /workspace/x-redesign/ROUND5-AUDIT.md (its findings 1-7 are all animation findings and are reused; its Impeccable score table is dropped) with this run's extra findings 8-12.
- Measured X motion in docs/x-alpha/ROUND4.md "Video measurements" stays authoritative; AUDIT.md values decide the rest.

## Recon
React 19 + plain CSS, no motion library. Tokens in app/motion.css :root (--ease-out .2,.8,.2,1 / --ease-sheet / --ease-spring .34,1.56,.64,1 / --ease-in / --ease-emph .05,.7,.1,1, --dur-*). Motion lives in motion.css (screens, press, pops, sheets), x-nav.css (nav pill, indicator, FAB), x-home.css (header/tabs/new-posts pill), gestures.css (edge/home swipe, pull-to-refresh), x-composer.css, x-detail.css, x-splash.css; JS: hacx.tsx (chrome state `html[data-chrome]`, gestures), screen-cache.tsx, stories.tsx (PopIcon, CountRoll, MenuPopover), feed.tsx. Personality: X Android — crisp, fast decel, tiny pops on state-on. Frequency: scroll + nav collapse (100s/day, scroll-driven), tab switch / story-action presses / push-back (tens/day), sheets, composer, toasts (occasional), splash (rare).

## Vetted findings (by leverage)
| # | Sev | Category | Location (f2ac56c) | Finding | Fix → package |
|---|---|---|---|---|---|
| 1 | HIGH | Physicality (R4 leftover) | x-nav.css:46-66, 151-155 | Collapse clips the WHOLE nav: side icons are cut by the moving clip edge instead of squeezing into the active slot; `round 24px` on a 58px pill flattens corners; collapsed shape is a 48x58 stadium; clip-path also clips the pill shadow. | Clip only a `::before` surface (expanded `round 29px`, collapsed 48px circle `inset(5px …)`), icons slide+scale .5+fade 90ms unclipped; collapsed nav passes taps except the circle → **r5nav A** |
| 2 | HIGH | Purpose (R4 leftover) | feed.tsx:281-286 | Home feed needs a "Show more stories" tap; no auto-load. | IntersectionObserver sentinel 1200px ahead, one request per page, reset on page 0 → **r5feed** |
| 3 | HIGH | Easing/colour (R4 leftover) | x-nav.css:110-132; hacx.tsx:1202 | Tab switch out of sync: `key={active?"on":"off"}` remounts the fill icon so it appears at full opacity in frame 0 while the indicator is still at the old slot; in dark the active colour #000 lands at t=0 → black icon on #0b0b0b pill (before/chromium-412-dark-07-tab-000.png). Stretch also plays on first load. | Remove the key; colour/fill arrive 50ms in with `ease`; stretch only after a real switch → **r5nav B + amendment E** |
| 4 | MEDIUM | Cohesion/interruptibility | x-detail.css:69-72 vs x-nav.css:180; x-nav.css:193 | x-detail.css (loaded later) replaces the FAB's measured 150ms+40ms follow with the 220ms overshoot spring → FAB bounces on every scroll direction change; hidden states use `scale(0)`. | Split into `translate` (follow) / `scale` (hide/return, never 0: .5) → **r5nav C** |
| 5 | MEDIUM | Accessibility | motion.css:260-264, globals.css:2589-2597 | Reduced motion kills every animation AND transition: sheets, composer, screens snap; colour feedback vanishes (Android "Remove animations" = this). | Movement off, 120ms opacity/colour transitions + 150ms opacity fades for push/sheets/composer → **r5press B** |
| 6 | HIGH | Physicality/frequency | motion.css:80-100 | Press = scale(.92) + 220ms overshoot spring on release, on controls hit tens of times a day; on the ~128px-wide reply/upvote buttons the whole box scales, sliding icon+count sideways. | .95 in 90ms, release 160ms --ease-out, no bounce; story actions press the glyph only (.9) → **r5press A + D** |
| 7 | LOW | Performance | gestures.css:80-85; globals.css:1132-1141 | `pull-spin` runs forever on the invisible `.main-column::before`; `hacx-spin` keeps ticking on the hidden feed spinner (running in every motion sample). | Spin only while pulling/refreshing; paused when idle → **r5feed** |
| 8 | MEDIUM | Performance | hacx.tsx:217-219, 247, 254, 306-317 | Gestures write custom properties on `.main-column` on every pointer/touch move; they inherit, so each frame of a back-swipe, tab-swipe or pull restyles the whole retained feed subtree. | Write transform/opacity directly on the active/previous screen and a real `.pull-indicator` element → **r5ges 1, 3** |
| 9 | MEDIUM | Interruptibility | motion.css:70-73 + hacx.tsx up() | Swipe-back released past threshold: outgoing screen restarts `screen-back-out` from translateX(0) → visible snap back then slide. Also gestures.css:68 `opacity: calc(.7 + px/1000)` is invalid, so the revealed page never fades in. | Continue from the finger (`--back-from`, proportional duration); fix the opacity in JS → **r5ges 2** |
| 10 | MEDIUM | Gesture seam (opportunity) | motion.css:206-228, stories.tsx:31-56 | Phone "…" sheets cannot be dragged down; entry fill `both` would block inline transforms. | Drag with rubber-band up, dismiss on >25% or velocity >0.11px/ms, spring back otherwise → **r5press E** |
| 11 | MEDIUM | Performance | globals.css:2086 | `toast-in` animates `bottom` (layout). | translate(-50%, 8px)→0, 200ms --ease-out → **r5press F** |
| 12 | LOW | Cohesion | motion.css:111-118 | Dead 180ms hand-typed curve on a disabled tab underline. | Delete → **r5press G** |
Respected / not re-litigated (ROUND4 measured): --ease-in exits on sheets/composer/splash; 280ms linear icon-pop; push = fade-through-zoom 200ms; back slide 200ms.

## Missed opportunities (find-animation-opportunities gate)
| # | Location | Today | Purpose | Frequency | Suggested motion | Verdict |
|---|---|---|---|---|---|---|
| 1 | "…" sheets | tap-only dismiss | Spatial consistency / gesture | Occasional | follow finger 1:1, fling dismiss v>0.11px/ms, 200ms --ease-out spring-back, exit 180ms from current position | **Built** (r5press E) |
| 2 | Swipe-back release | snaps to 0 then slides | Preventing a jarring change | Tens/day | continue from release point, duration 80+200·(1−p)ms | **Built** (r5ges 2) |
| 3 | Appended feed page | 30 cells appear at once below the spinner | Preventing a jarring change | Tens/day | new cells opacity 0→1 150ms ease-out, no transform, no stagger | Deferred — judge after infinite scroll ships |
Rejected: tab-switch page content (X cuts instantly — measured); keyboard shortcuts / j-k focus (keyboard, 100+/day); feed cell entrance on every load (data being read, tens/day); count roll on every refresh (only on real change, already right); desktop rail hover (functional list).
**Verdict**: the token system is already right; the felt problems are concrete bugs (#1 clip, #3 remount/colour hand-off, #4 FAB override, #6 heavy bouncy press, #9 swipe-back snap) plus the missing infinite scroll and a reduced-motion kill switch. Highest leverage: #1 + #3 (the nav is on screen all the time).

## Work packages (non-overlapping regions)
| WP | Findings | Files (exclusive regions) | Ports |
|---|---|---|---|
| r5feed | 2, 7 | feed.tsx (list/effects), globals.css (feed spinner block), gestures.css 80-85, x-home.css (append), r4-density.spec.ts | 4372/5372 |
| r5nav | 1, 3, 4 | x-nav.css, x-detail.css FAB block, x-composer.css FAB rule, hacx.tsx nav block only, r4-chrome / r4-motion FAB / x-alpha-motion FAB assertions, new r5-nav.spec.ts | 4371/5371 |
| r5press | 5, 6, 10, 11, 12 | motion.css, stories.tsx MenuPopover/useMenuSheet, globals.css toast rules, r4-motion press/reduced tests, new r5-press.spec.ts | 4373/5373 |
| r5ges | 8, 9 | hacx.tsx gesture effect + one `.pull-indicator` JSX line, gestures.css 23-78, side-drawer.tsx, new r5-gestures.spec.ts | 4374/5374 |
Merge order: r5feed → r5nav → r5press → r5ges (hacx.tsx: nav block vs gesture effect; gestures.css: 80-85 vs 23-78; r4-motion.spec.ts: different tests).
Workers: opencode `opencode/deepseek-v4.1-flash-free#max` (Surya Nov 19; variants available: high, max — max is highest). Full briefs = /workspace/r4b/briefs/_r4b.md + /workspace/x-redesign/r5-briefs/<wp>.md + /workspace/r4b/briefs/amend-<wp>.md (r5ges: /workspace/r4b/briefs/r5ges.md); laptop copies Hacx-pi/prompts/<wp>.md.
