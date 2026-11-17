# Hacx x-alpha — Round 4 (Surya's real Pixel 7 review, Nov 17)
Goal: **HN's simplicity with X's intuitive UI/UX.** Calm, airy, never jammed. When in doubt, remove.
Base: branch `x-alpha` (04e42ab). Merge back into x-alpha with --no-ff only. Never main, never push/deploy.
Reference: /workspace/x-redesign/ui-tour.mp4 (light, newest), smooth.mp4 (dark), docs/x-alpha/SPEC.md (round 1-3 spec).
Evidence of the problems: real-device shot docs/x-alpha/r4/pixel-before.png (Pixel 7, installed PWA, dark). Measured X reference frames: docs/x-alpha/r4/ref-*.jpg (nav collapse/expand, tab switch, push, back, composer, menu sheet).

## Video measurements (Jarvis, ui-tour.mp4 @120fps, frame-by-frame; Nov 17 20:00) — AUTHORITATIVE for motion
Timings are measured from the X Android app; implement these, not the older SPEC guesses.
- **Nav collapse (scroll down)**: full pill -> single active-icon circle in ~120ms. Non-active icons shrink + squeeze toward the active slot while fading; the pill background shrinks from the right toward the active icon. FAB stays at the right and drops to the collapsed baseline. Easing: fast decel.
- **Nav expand (scroll up)**: ~100ms back to the full pill (icons grow out from the active slot), FAB rises ~40ms later over ~150ms.
- **Bottom-tab switch (Home -> Notifications)**: grey indicator pill SLIDES from the old to the new tab in ~150ms (start 10.225s, 70% at +75ms, 91% at +100ms, 100% at +150ms) = strong decel, and STRETCHES mid-flight (width up to ~1.5x, leading edge first), then settles. Active icon swaps outline -> filled. Page content: instant cut.
- **Push (open profile)**: NOT a horizontal slide. Fade-through-zoom, ~200ms total: incoming opacity 0->1 (10% @+10ms, 40% @+40ms, 66% @+60ms, 90% @+120ms) while scaling ~1.08 -> 1.0; outgoing opacity 1->0 and scale 1.0 -> 0.96. Easing ≈ cubic-bezier(.05,.7,.1,1) (Material emphasized-decelerate).
- **Back**: the top page slides RIGHT off-screen (translateX 0 -> 100%, 34% -> 100% in ~100ms after release) revealing the previous page at rest underneath; ≈200ms cubic-bezier(.2,.8,.2,1) for a button back. Swipe-back keeps 1:1 finger tracking.
- **"…" bottom sheet open**: slide up ~210ms, strong decel (31% @+13ms, 74% @+63ms, 88% @+97ms, 96% @+147ms, 100% @+213ms) ≈ cubic-bezier(.05,.7,.1,1); backdrop dim fades in with it.
- **Composer open**: container transform FROM THE FAB: dim starts first (~30ms lead), then a rounded surface grows from the FAB's position to the composer in ~180-200ms (emphasized decel), content fades in over the last ~40%. Close = reverse back into the FAB (~160ms, accelerate).
- **Header hide/show**: tied to scroll (header translates with the scroll delta and snaps), ~200-250ms when snapping.
Motion tokens below are updated to these numbers.

## Global hard rules (all WPs)
- Spacing scale ONLY: 4 / 8 / 12 / 16 / 20 / 24 px (plus 2px for hairline nudges). Add CSS vars in globals.css `:root`:
  `--s1:4px --s2:8px --s3:12px --s4:16px --s5:20px --s6:24px` and use them in touched rules. No 5/6/7/9/10/11/13/14/15px paddings/gaps in touched code.
- Animate transform/opacity only (one documented exception: nav background clip-path, item 2). Passive listeners, rAF-batched scroll, no layout reads in scroll handlers beyond scrollY.
- Every animation has a `@media (prefers-reduced-motion: reduce)` path (instant / opacity only).
- Motion tokens (new, in app/motion.css `:root`, used by everyone):
  - `--ease-out: cubic-bezier(.2,.8,.2,1)`  (general enter/exit)
  - `--ease-sheet: cubic-bezier(.32,.72,0,1)` (sheets, push nav; iOS/X-like decel spring)
  - `--ease-spring: cubic-bezier(.34,1.56,.64,1)` (small overshoot: FAB return, press release, pop settle)
  - `--ease-in: cubic-bezier(.4,0,1,1)` (dismiss/close)
  - `--ease-emph: cubic-bezier(.05,.7,.1,1)` (measured X decel: sheets, push, tab indicator)
  - `--dur-press:90ms --dur-release:220ms --dur-pop:200ms --dur-tab:150ms --dur-chrome:120ms --dur-chrome-in:100ms --dur-sheet-in:210ms --dur-sheet-out:180ms --dur-push:200ms --dur-back:200ms --dur-fab:150ms`
- Unit tests, `npm run typecheck`, `npm run build`, Chromium e2e must stay green; add tests per item below.

## 1. Spacing & density (WP r4den)
Files: app/x-cell.css, components/stories.tsx (feed cell), components/feed.tsx (cell/list markup only — NOT the tabs), app/globals.css (tokens + cell-related rules), components/common.tsx (Avatar).
- Feed cell: padding 12px 16px; grid `40px 1fr`, column gap 12px. Avatar 40px.
- Row 1 (name · age · "…"): 15px/20px, name 700, meta muted 400; gap 4px; "…" is an 32px hit target, icon 18px, muted, aligned to the top row, not pushing layout.
- Title/body: margin-top 2px, 15px/20px, weight 400 (title may be 500), max 3 lines unclamped OK.
- Domain: ONE muted line, 13px/16px, margin-top 4px, `cs.cmu.edu` + small ↗ (12px). REMOVE the bordered link-card box for text-only links and REMOVE the duplicate "From cs.cmu.edu" line. Keep a real preview card only when there is an image (source-preview with og:image), radius 16px, margin-top 12px.
- Action row: margin-top 12px, height 32px, icons 18px, muted, counts 13px muted with 4px gap; distribute as X (space-between, max-width 425px). Actions: reply, upvote, bookmark, share (4). Move repost/quote OUT of the row into the "…" sheet (it has no on-state; it's noise). No hover backgrounds on mobile.
- Remove noisy secondary chrome in cells: badges/pills like points/rank chips, "Read in Hacx" in rows, extra dividers. Divider: single 1px hairline `var(--line)` at 0.6 alpha between cells, full width.
- Post detail, profile header, notifications rows, search rows: same scale (16px side padding, 12px vertical, 12px avatar gap). Section headers 20px/24px 800, padding 16px.
- Acceptance: at 412x915 no two text blocks closer than 2px or touching; every padding in touched rules in the scale; screenshot of Home shows >= 3.5 cells per screen with zero overlap (today ~3 with clutter); new unit/e2e assertion: computed padding of `.x-cell` (or actual cell class) = 12px 16px and avatar box 40x40.

## 3. Infinite-scroll spinner (WP r4den)
- Find the root cause on x-alpha first (likely: an x-alpha rule overrides `transform`/`animation` on `.loading-spinner` — e.g. a press-scale/`contain`/reduced-motion `animation-duration` override, a duplicate `@keyframes spin`, or the spinner being an inline element / re-mounted every IntersectionObserver tick so it restarts). Write the cause in the commit message.
- X spinner: 24px circle, `border: 2.5px solid color-mix(in srgb, var(--accent, #1d9bf0) 25%, transparent); border-top-color: var(--accent, #1d9bf0);` (Hacx orange is fine as accent), `border-radius:50%`, `animation: hacx-spin 0.75s linear infinite`, `will-change: transform`, keyframes name unique (`hacx-spin`, from rotate(0) to rotate(360deg)). Centered in a 56px tall row, no text label in the feed loader. Stays mounted while loading (no restart flicker). Reduced motion: keep spinning but slower (1.5s) — spinners are functional, not decorative.
- Acceptance: e2e asserts `getAnimations()` on the feed-bottom spinner returns a running animation with `iterations === Infinity` and computed transform changes between two rAFs.

## 5. Avatars (WP r4den)
- Replace letter circles with deterministic generated "3D orb" avatars: inline SVG, no network, cheap (no filters/blur; gradients only).
  - Seed = FNV-1a hash of username. Derive hue h (0-359), hue2 = h + 30..70, a highlight position (cx 30-40%, cy 25-35%).
  - Layers: base radialGradient (light tone at highlight -> base hsl(h 70% 55%) -> dark hsl(hue2 65% 30%) at edge) giving a glossy sphere; a soft specular ellipse (white 0.55 -> 0 opacity); a subtle bottom-rim reflected light (hue2, 0.35 opacity); optional 1 of 4 seeded "blob" shapes for variety. Gradient ids must be unique per instance (use React useId) to avoid id collisions in lists.
  - No letters. aria-hidden on the SVG, accessible name stays on the button.
  - Light and dark: add 1px inner ring `rgba(0,0,0,.06)` light / `rgba(255,255,255,.08)` dark.
- Keep Avatar's public API ({name,size,onClick}); all call sites pick it up. Memoize (React.memo) — no per-render hashing cost in long lists.
- If after screenshots the feed looks busy: keep avatars only on the feed cell and profile, not in notification/search rows. Judge on screenshots; document decision.
- Acceptance: unit test: same name -> identical SVG markup; different names -> different hue; no `<text>` element; e2e: feed cell avatar contains `svg` and no text content.

## 2. Bottom nav collapse on scroll (WP r4chr)
Files: app/x-nav.css, app/x-home.css, components/hacx.tsx (scroll/chrome handler only), whatever component renders the bottom nav + FAB.
Observed in ui-tour.mp4 (frames 1.0s vs 9.6s): while scrolling DOWN the floating pill **collapses into a single ~48px circle containing only the active tab icon, pinned at the pill's left edge**, translucent, and the FAB slides down to the same baseline (right). On scroll UP it **expands back** to the full 5-icon pill in ~150-200ms (width grows from the left, icons fade in), and the FAB rises back above it. Header hides/shows in sync.
- State: one shared `chrome` state (`expanded|collapsed`) already driving the header (`chrome-hidden`); drive nav + FAB from the SAME rAF-batched handler — one source of truth, set as a data attribute on `.app-shell` (e.g. `data-chrome="hidden"`).
- Threshold: collapse after >= 12px cumulative downward scroll past y > 56; expand on >= 8px upward scroll, at top (y < 56), on tab change, on route push/back, and when the composer/sheet opens.
- Implementation (transform/opacity): pill background is its own absolutely-positioned layer; collapse via `clip-path: inset(0 calc(100% - 48px) 0 0 round 24px)` on that layer (documented exception — small fixed element, cheap paint) OR scaleX with a counter-scaled radius cap; non-active icons `opacity:0`, pointer-events none (transform per below); active icon stays put. FAB `transform: translateY(<pill height gap>)`. Durations per Video measurements: collapse var(--dur-chrome) 120ms var(--ease-emph); expand var(--dur-chrome-in) 100ms; FAB follows with 40ms delay over var(--dur-fab) 150ms. Icons collapse toward the ACTIVE slot (translateX toward it + scale(.6) + opacity 0), not just fade.
- Tapping the collapsed circle expands the nav (does not navigate). Keyboard focus on any nav icon expands it.
- Dark mode keeps the opaque #0b0b0b pill with white active circle; light keeps the blur. Active indicator in light: subtle grey circle (rgba(0,0,0,.06)) behind the active icon, as in the tour.
- Header hide must fully hide the tab strip too (no sliver), translateY(-100%) of the combined header block.
- Acceptance: e2e (Chromium, 412x915): scroll down 600px stepped -> nav has collapsed state, only active icon visible (others opacity 0), FAB translated; scroll up 100px -> expanded; header and nav state equal at all steps; no layout shift (feed scrollHeight unchanged); reduced-motion -> instant.

## 4. Lighter header with 2 default tabs (WP r4chr)
Files: components/feed.tsx (tabs), app/x-home.css, lib/preferences.ts (persist).
- Header: 52px row (avatar 32px left, Hacx wordmark center at 20px height, nothing on the right) + 44px tab row. Remove other header buttons/badges. Hairline below the tab row only.
- Default tabs: **"For you"** (current For you/Top ranking) and **"Latest"** (New). If "For you" and "Top" are the same feed, drop the separate Top.
- Opt-in feeds: Best, Ask, Show, Jobs, Following (and Top if distinct). A small 32px "+" pill after the tabs opens a bottom sheet "Customize your tabs" with toggles (checkbox rows, 48px each) and drag-free up/down ordering optional (not required). Persist in localStorage `hacx-home-tabs` (array of feed ids), validated on read (unknown ids dropped, For you always first and not removable, max 6).
- Deep links `?feed=ask` to a hidden feed still work (show it as a temporary tab until navigating away; do not persist).
- Tab pills: 32px tall, padding 0 16px, gap 8px, 15px 700 active (solid pill) / 500 muted inactive. Indicator change var(--dur-tab) 150ms opacity/background crossfade (no slide) — matches SPEC "no sliding indicator". Remove the chevron unless it opens something.
- Keyboard shortcuts that select tabs by index (hacx.tsx L~241 `.home-feed-tabs [role=tab]`) must still work against the visible tabs.
- Acceptance: unit tests for the tab-prefs parser; e2e: fresh storage shows exactly 2 tabs + "+"; enabling Ask via the sheet adds it and survives reload; `?feed=jobs` deep link works without persisting.

## 6. Install prompt (WP r4pwa)
Files: components/install.tsx, app/pwa.css (+ mount point already in hacx.tsx — do not otherwise edit hacx.tsx).
- Capture `beforeinstallprompt` (preventDefault, stash event) as early as possible (module-level listener in install.tsx registered on import, so an early event isn't missed before React mounts).
- Show a calm card above the bottom nav (not over content at load): Hacx icon 40px, "Install Hacx" 15px 700, "Faster, full screen, works offline" 13px muted, a solid pill "Install" and a × dismiss. Radius 16px, padding 12px 16px, slides up 320ms var(--ease-sheet) after the 2nd page view OR 20s of use, never during the splash.
- Install -> `prompt()`, await `userChoice`; on accepted or `appinstalled` hide forever. Dismiss -> `hacx-install-dismissed-at` in localStorage; don't show again for 14 days.
- Hide when `display-mode: standalone|fullscreen|minimal-ui` or `navigator.standalone`. Also add a permanent "Install app" row in Settings (only when the event is available).
- iOS Safari: keep the existing "Add to Home Screen from Share" hint, restyled as the same card.
- Acceptance: unit/e2e with a synthetic `beforeinstallprompt` event: card appears, Install calls prompt(), dismiss persists across reload, standalone media emulation hides it.

## 7. PWA icons (WP r4pwa)
Current bug (verified on box): icon-512.png == maskable-512.png (same bytes), with TRANSPARENT rounded corners and the "h↗" glyph reaching x≈432/512 — outside the maskable safe zone (centre circle r=40%). Android masks it -> arrow cropped, transparent corners -> white plate.
- Source of truth: one SVG `public/icons/hacx-mark.svg` (the same h↗ mark as favicon.svg, white on #ef622d). Generate PNGs with a script committed at scripts/gen-icons.mjs using a dependency ALREADY in node_modules (check `sharp`/`@resvg/resvg-js`/playwright screenshot); if none, use Playwright (already a devDep) to render the SVG — no new system packages, no new npm deps unless already present.
- Outputs: icon-192.png, icon-512.png (purpose "any": full-bleed square orange, NO transparency, glyph within centre 80%), maskable-192.png + maskable-512.png (purpose "maskable": full-bleed #ef622d, glyph scaled into the centre 60% box), apple-touch-icon.png 180 (opaque, full-bleed, glyph 70%), favicon-32.png + favicon.svg. Monochrome icon optional (purpose "monochrome", white glyph on transparent).
- manifest icons: separate entries for any and maskable (never "any maskable" combined). shortcuts icons use 192 any.
- Bump the SW cache version / icon query so installed clients refetch.
- Acceptance: test (tests/pwa.test.ts) reads PNGs: dimensions right, corner pixel alpha 255 and orange, maskable glyph bbox within the 60-64% centre (compute white-pixel bbox), manifest purposes valid. Web check: render maskable-512 through a circle mask and a squircle mask (scripted) — full h↗ visible, no white plate (opaque corners).

## 8. Android system nav bar inside the PWA (WP r4pwa)
- Investigate and pick the most native result; document in docs/x-alpha/ROUND4-navbar.md with the limits.
- Expected answer: gesture-nav Pixels always show the gesture handle; Chrome WebAPK draws the nav bar with `theme_color`/`background_color` (Chrome M1xx+ themes it; bug 40759522 fixed in recent versions — Pixel has Chrome 157). Options:
  a) `display: "standalone"` + `theme_color`/`background_color` matched to the in-app background per theme (#000 dark / #fff light) + edge-to-edge (`viewport-fit=cover` already) + `env(safe-area-inset-bottom)` padding on the floating nav so content isn't under the handle -> bar blends in (most native; how X itself looks).
  b) `display_override: ["fullscreen", "standalone"]` hides status+nav bars (immersive) but also hides the status bar/clock, and swipe-in shows them transiently — not how X behaves. Optionally offer it as a Settings toggle "Immersive mode" only if cheap.
  - Note: display_override `window-controls-overlay` first is desktop-only and harmless; keep.
- Implement (a) fully: manifest `background_color`/`theme_color` = #000000 (Hacx PWA is dark-first on device; matches splash black bg) unless device check shows Chrome 157 follows the runtime `<meta name=theme-color>` (hacx.tsx sets #000/#fff per resolved theme) — no device testing this round (Surya: web checks only) — document expected Chrome behaviour and keep the runtime meta in sync. Bottom chrome uses `bottom: calc(16px + env(safe-area-inset-bottom))`; html/body background equals theme-color in both themes (no strip of a different colour behind the gesture bar).
- Acceptance: written note (expected behaviour + limits, no device run); manifest test asserts display/display_override/theme_color/background_color.

## 9. Micro-animations (WP r4mot)
Files: app/motion.css, lib/motion.ts, app/x-composer.css (sheet), app/gestures.css / push-transition rules. Do NOT edit x-cell.css layout, x-nav.css, feed tabs, or install.tsx.
- Press (buttons, action icons, FAB, tab pills): `:active` -> `transform: scale(.92)` in var(--dur-press) 90ms var(--ease-out); release -> back to 1 in var(--dur-release) 220ms var(--ease-spring). Only on elements with class `.pressable` or the specific selectors (no global `button, a` rule — the old global override caused jank; remove it if still present). Nav icons: no press scale (SPEC).
- Like/upvote/bookmark pop (on-state only, not on un-toggle): keyframes over 280ms: 0% scale(1) -> 15% scale(.85) -> 45% scale(1.22) -> 70% scale(.96) -> 100% scale(1), timing linear (shape is in keyframes); colour switches at 15%. Add a faint 6-dot burst (6 small circles, opacity 1->0, translate outward 10px, 300ms) for upvote/like only, pure CSS pseudo/spans, transform/opacity. Un-toggle: 120ms opacity/scale(.9->1) only.
- Count change: old number slides up/out (translateY(-50%), opacity 0) and new slides in from below, 200ms var(--ease-out) — only when count changes from a user action.
- Sheets ("…" menus, tab customize, install, any bottom sheet): open translateY(100%)->0 var(--dur-sheet-in) 210ms var(--ease-emph); backdrop opacity 0->0.4 same duration; close translateY(0->100%) 180ms var(--ease-in), backdrop fade 160ms.
- Composer: container transform from the FAB (measured): backdrop dim starts immediately; the composer surface animates from `transform: translate(<fab centre offset>) scale(.12)` + opacity .6 to identity in 200ms var(--ease-emph) with transform-origin at the FAB centre (compute the FAB rect ONCE on open, set CSS vars); content opacity 0->1 from 60% to 100%; FAB itself fades/scales out in the first 80ms. Close: reverse into the FAB 160ms var(--ease-in), then FAB springs back (var(--ease-spring) 220ms). Keep current composer layout (img1); only the motion changes. Drag-to-dismiss handle (if present) follows finger 1:1 and releases with the same curves. Sheet content must not re-layout during the animation (no height animation).
- Push nav (measured, replaces the old right-slide): incoming `opacity 0->1` + `scale(1.08)->1`, outgoing `opacity 1->0` + `scale(1)->(.96)`, both var(--dur-push) 200ms var(--ease-emph); outgoing hidden (visibility) only after its animation ends (keep the retained-screen/absolute-position fixes from wkback3). Back (button/keyboard/history): top page translateX(0->100%) var(--dur-back) 200ms cubic-bezier(.2,.8,.2,1) over the previous page shown at rest (opacity 1, no scale). Swipe-back unchanged (1:1, release uses the same back curve). Tab switch: instant cut.
- FAB: return from scale 0 with var(--ease-spring) 260ms; hide 160ms var(--ease-in). Fix the known gap: FAB returning from post detail must play the spring (x-detail display:none retained screen caused it).
- Header/nav chrome timing tokens are consumed by r4chr (don't edit their selectors).
- prefers-reduced-motion: all of the above become instant or 120ms opacity; pops disabled.
- Acceptance: unit tests for lib/motion.ts helpers; e2e: clicking upvote -> running pop animation 280ms; sheet open animation 210ms and push 200ms via getAnimations(); composer opens from the FAB rect (initial transform origin within 8px of FAB centre); reduced-motion emulation -> no transform animations.

## 10. Bottom nav active tab + switch feedback (WP r4chr; Surya Nov 17 18:47 — overrides SPEC "indicator switches instantly, no press scale on nav icons")
Files: app/x-nav.css, the bottom-nav component (icons), lib/motion.ts tokens only via CSS vars.
- Active tab unmistakable: FILLED/bold icon variant for active, OUTLINE (stroke 1.75) for inactive. Render both variants stacked in the same 26px box per tab (`.nav-ico-outline`, `.nav-ico-fill`) so the switch is an opacity/scale crossfade, not a DOM swap. Lucide has no filled set: fill variant = same path with `fill="currentColor"` + stroke 2.25 (home, search, bell, bookmark, user all fill cleanly); verify each looks solid.
- Colour: active full contrast (light #0f1419, dark #fff / black-on-white-circle), inactive muted (light #536471, dark #71767b).
- Indicator: one shared indicator element (48px circle) behind the active icon. Dark: existing white circle (icon black) — make sure it is clearly visible (opacity 1, not translucent). Light: equivalent circle rgba(15,20,25,.08) (≈#ebeef0 on white) with the icon #0f1419.
- Switch transition (measured): indicator SLIDES between tabs with `transform: translateX(<index * slot>)` var(--dur-tab) 150ms var(--ease-emph), plus a stretch: a separate keyframe on the indicator's inner element scaleX 1 -> 1.45 (at 35%) -> 1 over the same 150ms, transform-origin on the leading side (position computed from index via CSS var `--nav-i`, no layout reads per frame). Icon: outline opacity 1->0 and fill opacity 0->1 over 120ms, with a pop on the new active icon: keyframes scale 1 -> 1.12 (40%) -> 1 over var(--dur-pop) 200ms var(--ease-spring). Previous icon returns to outline without pop.
- Collapsed state (item 2): the indicator + active filled icon is exactly the collapsed circle.
- prefers-reduced-motion: indicator jumps, no pop, 80ms opacity crossfade only.
- Acceptance: e2e: active tab has `aria-current="page"`, its fill variant opacity 1 and outline 0, inactive opposite; indicator transform X matches tab index after switching; getAnimations() on the new active icon includes the 200ms pop; reduced-motion -> no transform animation. QA: before (04e42ab) vs after screenshots of the nav, light+dark, plus a mid-switch frame.

## Merge order
(r4den: 1,3,5 · r4chr: 2,4,10 · r4mot: 9 · r4pwa: 6,7,8,11)
r4den, r4chr, r4mot, r4pwa (r4pwa is file-independent; can go any time). Conflicts expected only in globals.css (tokens) — union-resolve.

## QA (Jarvis) — web only (Surya Nov 17 18:46: no Pixel/adb/emulator)
Against a PRODUCTION build (npm run build + npm start / preview, offline fixture), box browsers:
- Engines: Chromium + WebKit (box Playwright). Viewports: 412x915, 390x844 (mobile, hasTouch, DPR 2.625/3) and 1280x800 desktop. Light + dark.
- Evidence per item: (1) spacing audit script: every visible element's bounding box inside viewport width (no horizontal overflow, scrollWidth == clientWidth), no overlapping text boxes between siblings in cells, cell computed padding 12/16, avatar 40x40; (2) mid-scroll screenshots: down (collapsed nav + hidden header), up (expanded) + attribute state; (3) spinner getAnimations() running, iterations Infinity, transform differs across frames; (4) fresh storage = 2 tabs, add Ask -> reload persists; (5) avatars: request log shows zero avatar/image requests, svg present, no text; (6) synthetic beforeinstallprompt -> card, Install calls prompt(), dismiss persists across reload, display-mode standalone emulation hides; (7) manifest fetch + PNG validation (sizes, purpose, opaque corners, maskable glyph in safe zone); (8) manifest display/display_override/theme/background + meta theme-color per theme, safe-area padding; (9) CSS audit: all transitions/animations' properties limited to transform/opacity (+ documented nav clip-path), reduced-motion emulation -> no transform animations.
- Console errors (excluding known hydration timestamp warning) = 0 across all pages.
- Chromium perf trace of feed scroll (CDP Tracing / PerformanceObserver longtask + rAF frame deltas): report long tasks >50ms and dropped frames during a 3s stepped scroll at 4x CPU throttle.
- Shots -> /workspace/hacx-qa/x-alpha/r4/ + contact-light.png / contact-dark.png.

## Item 11 — Proper splash screen (Surya, Nov 17 19:24 IST)
Proper Hacx-branded launch splash for the installed PWA (never the X logo).
- Android native PWA splash: manifest `background_color` (match app bg per theme) + a correct 512px Hacx icon so Chrome's generated splash looks right (no white plate; ties to item 7).
- In-app splash: centered Hacx logo on the theme bg, then a quick X-style scale-up + fade-out hand-off to the feed once first content is ready; capped ~1s, standalone only, no flash/double-splash after the system splash, respects reduced-motion.
- Acceptance: web QA screenshots/frames of standalone-mode launch in Chromium (light + dark); no layout shift after hand-off. Owner: WP r4pwa. Files: the existing splash component from xmed (grep `splash` in components/ and app/*.css), install.tsx, manifest. Spec: system splash = manifest background_color #000000 + 512 any icon (item 7). In-app splash: same black bg so the hand-off from Chrome's splash is seamless (no colour flash; in light theme cross-fade bg to white during the exit), centred Hacx mark 96px; exit = mark scale 1 -> 1.6 + opacity 1 -> 0 over 280ms var(--ease-in), bg fade 200ms (X-style zoom-out, splash.mp4); show only when display-mode standalone/fullscreen AND first load of the session; hard cap 1000ms from navigation start; reduced motion -> 150ms fade. Keep the existing stroke-draw only if it fits inside the cap (draw 400ms max). e2e: emulate standalone via `matchMedia` stub/init script, sample frames; splash removed from DOM after hand-off; CLS 0.
