# Hacx Design System Audit & Refinement

**Base commit:** `4b45ec1` (`dev` branch, *Merge pull request #38 from yogeshsuryag/sort/profile-and-welcome*)  
**Audit branch:** `design-system-audit`  
**Scope:** Code-level audit and two-pass refinement across all 52 CSS files (10,330 lines) and 62 components in `app/` and `components/` (landing, feeds, tabs, explore/search, Find/matches/signals/DMs/warm intros/mutual interest, post detail & comments, compare notes, reader & highlights/narration/quote cards/offline, reading library/bookmarks, notifications, profiles & edit profile, settings, dialogs, bottom sheets, menus, toasts, and empty/loading/error/sign-in states — desktop and mobile, light and dark).  
**Preserved untouched:** All tab transition, swipe, and navigation logic (`components/tab-pager.tsx`, `hooks/use-nav-drag.ts`, `app/motion.css`, `app/gestures.css`, `app/r21-motion.css`, `app/r22-ui.css`, `app/r23-post-open.css`, `app/r25-nav-slide.css`), plus the `hacx` wordmark.

---

## 1. Design Token System (`app/globals.css`)

Collapsed 3 duplicate `:root` blocks in `app/globals.css` into a single authoritative token definition for light and dark themes (preserving `--s1`..`--s6` at `4px..24px` for existing density contracts):

| Category | Tokens | Light Values | Dark Values |
|---|---|---|---|
| **Spacing (4px grid)** | `--s1`..`--s9` | `4, 8, 12, 16, 20, 24, 32, 40, 48px` | Same |
| **Type Scale (7-step)** | `--t-xs`, `--t-sm`, `--t-md`, `--t-base`, `--t-lg`, `--t-xl`, `--t-2xl` | `12, 13, 14, 15, 17, 20, 24px` | Same |
| **Border Radii** | `--r-xs`, `--r-sm`, `--r-md`, `--r-lg`, `--r-sheet`, `--r-pill` | `6px`, `8px`, `12px`, `16px`, `24px`, `9999px` | Same |
| **Control & Touch Sizes** | `--ctrl-xs`, `--ctrl-sm`, `--ctrl-md`, `--ctrl-lg`, `--touch-min` | `28px`, `36px`, `40px`, `48px`, `44px` | Same |
| **Borders & Dividers** | `--border-w`, `--border-subtle`, `--border-default`, `--border-strong`, `--border-accent` | `1px`, `#eff3f4`, `#dce2e6`, `#c4cdd3`, `42% orange` | `1px`, `#202327`, `#2f3336`, `#44494e`, `48% orange` |
| **Surfaces & Semantics** | `--surface-1`, `--surface-2`, `--danger`, `--danger-soft`, `--shadow-sm`, `--shadow-sheet` | `#f7f9f9`, `#eff3f4`, `#cc2943`, `10% danger` | `#0c0e11`, `#16181c`, `#ff6b81`, `14% danger` |

---

## 2. Typography & Icon Standardization (Applied in Pass 2)

### Typography
- **Snapped all 34 synthetic fractional `font-weight` declarations across 12 CSS files** (`450, 550, 620, 650, 720, 740, 750, 760, 770`) to Geist Sans's actual loaded static weights (`400, 500, 600, 700`) in `app/globals.css`, `components/find.css`, `components/connection-dialog.css`, `components/daily-matches.css`, `components/topic-discovery.css`, `components/find-editor.css`, `components/find-signals.css`, `components/inbox-list.css`, `components/warm-intros.css`, `components/mutual-interest.css`, `app/notes.css`, and `app/x-home.css`.
- **Applied the 7-step type scale (`--t-xs`..`--t-2xl`)** across UI headings, controls, toasts, banners, and sub-12px labels (`.tiny-label`, `.join-card > small`, `.small-note`, `.composer-bottom small`, `.trend-index`, `.toast`, `.offline-banner`, `.nav-item`, `.login-content h2`).
  - *Judgment notes:* `kbd` shortcut badges stay `11px` so compact keycaps fit inside search fields without wrapping; `--reader-size` (`17px`/`19px`) and `.x-card-excerpt` (`16px`) remain preserved for user reading comfort and existing E2E contracts; the `hacx` wordmark stays `34px`.
- **Switched `.x-notifications-empty p` from `--font-mono` to `--font-sans`** (`app/globals.css`) so prose empty states match Bookmarks and Signed-out Profile.

### Icons & Avatars (36 TSX files in `components/`)
- **Standardized 157 Lucide icon `size` props** from 16+ ad-hoc sizes (`12–32px`) to 4 semantic stops: `14px` (inline metadata/badges), `18px` (buttons/inputs/action rows), `20px` (top-bar & navigation actions), `24px` (empty-state badges & feature headers). Updated `.empty-icon svg` in `app/globals.css` from `40px` to `24px`.
- **Unified 6 `strokeWidth` overrides** (`1.65, 2.2, 2.25, 2.4`) to `1.75` (default outline) and `2` (active/selected).
- **Consolidated 8 Avatar `size` props** from 10 ad-hoc sizes (`24–80px`) to 5 stops: `24, 32, 40, 48, 80px`.

---

## 3. Layout, Placement & Centering Fixes (File & Component Citations)

### Unified Vertically & Horizontally Centered Empty / Sign-In / Error States
- **Files:** `app/globals.css`, `app/x-notifications.css`, `app/x-profile.css`, `components/reading-library.css`, `components/notifications.tsx`, `components/common.tsx`, `components/discovery.tsx`.
- **Changes:**
  - Gave `.empty`, `.x-notifications-empty`, `.signed-out-profile-body`, `.inbox-empty`, `.offline-empty`, and `.library-panel .rh-empty` one shared flex-centered layout (`max-width: 380px`, `gap: var(--s3)`, `min-width: 200px` pill CTAs, centered vertically in the available content area between top header/tabs and the floating mobile bottom nav).
  - Removed conflicting overrides in `app/x-notifications.css` and `components/reading-library.css`, added a matching `.empty-icon` `Bell` badge to `components/notifications.tsx`, and aligned `.guest-avatar.signed-out-profile-avatar` with `.empty-icon` (`56×56`, `--r-lg`, orange icon).
  - Kept inline empty states (`.discussion-empty`) compact so they don't push comment sections down.
  - Added mobile `overflow-x: clip` guard on `.main-column` and `.screen-motion` to prevent horizontal overflow at 360px & 390px.

### Screen-by-Screen Consistency Fixes
- **Right Rail & Brand Accents (`app/x-rail.css`, `app/x-home.css`, `app/x-hover.css`, `app/web-sheet.css`, `app/shortcuts.css`, `app/x-viewer.css`):** Unified all desktop rail cards (`Sign in`, `What's happening`, `Topics`) to `--surface-1`, `1px solid var(--border-subtle)`, and `--r-lg` (`16px`); replaced all hardcoded Twitter blue (`#1d9bf0`) leaks with `var(--orange)`.
- **Explore, Search & Mobile Chrome (`app/x-explore.css`, `app/x-nav.css`):** Replaced subpixel `.5px` dividers with `1px solid var(--border-subtle)` and mapped hardcoded search field colors to `var(--surface-2)`.
- **Reading Library / Bookmarks (`components/reading-library.css`):** Added a 28px right-edge `mask-image` fade and trailing padding on `.library-tabs` at `<= 600px` so clipped horizontal tabs have a clear scroll affordance.
- **Settings (`app/globals.css`, `components/muted-domains.css`):** Aligned spacing to the 4px grid, strengthened interactive topic/theme card borders (`--border-default` / `--border-strong` / `--border-accent`), and increased mobile bottom clearance (`calc(96px + env(safe-area-inset-bottom))`).
- **Bottom Sheets, Dialogs & Detail (`app/globals.css`, `app/post-sheet.css`, `app/x-composer.css`, `app/reader.css`, `app/x-detail.css`, `components/connection-dialog.css`, `components/warm-intros.css`, `components/reader-highlights.css`):** Unified all bottom sheets to `var(--r-sheet)` (`24px`), desktop dialogs to `var(--r-lg)`, replaced redundant `--xd-*` tokens, and increased `.x-detail` bottom clearance to `160px + safe-area`.
- **Find, Matches, Signals, DMs, Compare Notes & Reader Tools (`components/find*.css`, `daily-matches.css`, `connection-dialog.css`, `inbox-list.css`, `warm-intros.css`, `mutual-interest.css`, `topic-discovery.css`, `reader-*.css`, `offline-reading.css`, `quote-card.css`, `app/notes.css`, `app/start-screen.css`, `app/seo.css`):** Normalized pill/box radii, danger colors (`var(--danger)`), and off-grid spacing.

---

## 4. Playwright Measurements & Verification

### Horizontal Overflow Check (360×800 & 390×844 across all 11 screens)
- **Result:** `0` horizontal overflows across `landing`, `feed`, `explore`, `find`, `post`, `reader`, `bookmarks`, `notifications`, `profile-signedout`, `profile`, and `settings`.

### Empty & Sign-In Centering Bounding-Box Measurements
- **Mobile (390×844):**
  - Bookmarks (`.empty`): `dx = 0px`, `dy = +12px` (`contentY=427`, `availCenterY=415`)
  - Signed-out Profile (`.signed-out-profile-body`): `dx = 0px`, `dy = -5px` (`contentY=410`, `availCenterY=415`)
  - Notifications (`.x-notifications-empty`): `dx = 0px`, `dy = -35px` (`contentY=350`, `availCenterY=385`)
- **Desktop (1440×900):**
  - Notifications (`.x-notifications-empty`): `dx = 0px`, `dy = +3px` (`contentY=453`)
  - Signed-out Profile (`.signed-out-profile-body`): `dx = 0px`, `dy = -7px` (`contentY=443`)
  - Bookmarks (`.empty`): `dx = 0px`, `dy = +56px` (`contentY=506`, below sticky header + tabs + search)

### Automated Test Suites
- **Typecheck (`npm run typecheck`):** PASS (0 errors)
- **Unit tests (`npm test`):** PASS (529/529 passed, 0 failed)
- **Playwright E2E (`r4-density`, `r17-tab-pager`, `r31-tab-slide`, `feed-polish`, `r31-start-screen`):** PASS (38/38 passed, 0 failed)
- **Lint (`npm run lint`):** 0 new errors/warnings introduced (identical baseline count to `4b45ec1`).

---

## 5. Pass 3: Feed -> Post Detail -> Article Alignment & Enforced Spacing Lint Rule

### Shared Layout Geometry (`--page-gutter: var(--s4)`, `--header-h: 52px / 53px`)
- **Files:** `app/globals.css`, `app/x-detail.css`, `app/reader.css`, `app/x-explore.css`, `components/offline-reading.css`, `components/find.css`.
- **Measured BEFORE vs AFTER (Playwright bounding boxes):**
  - **Mobile (`390×844`):**
    - Horizontal gutters: Feed `16px/16px`, Post Detail `16px/16px`, Article/Reader `20px/20px` -> **all three locked to `16px/16px`** (content width `358px` on both Post Detail and Article).
    - Header heights: Post Detail `73px` (box-sizing bug), Article `52px` -> **both locked to `52px`** (`--header-h`).
    - Action row height: Post Detail `54px` -> **`46px`** (`44px` inner matching Feed + 2×1px hairline border).
  - **Desktop (`1440×900`):**
    - Horizontal gutters: Feed `16px/16px`, Post Detail `16px/16px`, Article/Reader `28px/28px` -> **all three locked to `16px/16px`** (inner `x=17`, width `566px`).
    - Header heights: Feed `53px`, Post Detail `63px`, Article `56px` -> **all three locked to `53px`**.
- **Additional screen fixes:**
  - Centered **Library Offline tab** (`.offline-empty` in `components/offline-reading.css`) and **Find Inbox** (`.find-blank` in `components/find.css`) onto the shared centered empty-state system.
  - Fixed the **blurry top-left avatar** on mobile Explore & Bookmarks (`app/x-explore.css`) by shifting `.explore-search` to `left: 56px` and removing redundant `backdrop-filter` on `.mobile-topbar` when `.explore-search` is active.

### Enforced Padding & Spacing Lint Rule (`scripts/lint-spacing.mjs`)
- **How it works:** Scans all `.css` and `.tsx` files under `app/` and `components/` for hardcoded `px` values in CSS `margin*`, `padding*`, `gap`, `row-gap`, `column-gap`, `inset*` and TSX inline `style={{ ... }}` spacing or Tailwind arbitrary `px` spacing classes (`p-[13px]`, `gap-[6px]`, etc.).
- **Allowed values:** Spacing tokens (`var(--s1)`..`var(--s9)`, `var(--page-gutter)`, `var(--header-h)`), `0`, `auto`, `%`, `em/rem`, `env(...)`, and narrow documented exceptions (`/* spacing-ok: <reason> */` in CSS, `// spacing-ok: <reason>` in TSX; undocumented exceptions are rejected).
- **Wired into:** `npm run lint:spacing`, `npm run lint`, `.github/workflows/deploy-dev.yml`, and `.github/workflows/deploy.yml`.
- **Unit tests:** `tests/lint-spacing.test.ts` (4 tests covering valid tokens, rejected px, documented vs undocumented exceptions, and TSX inline/Tailwind checks).
- **Migration:** Migrated **1,078 hardcoded px values across 45 CSS files** onto tokens (with 74 documented chrome/optical exceptions); `npm run lint:spacing` passes with **0 violations across 127 files**.

## Pass 4 — Visible Glyph-Edge Alignment, Unified Headers, Full-Width Action Rows & Strict rem/em Lint

Measured visible SVG and text glyph edges (not only container boxes) across mobile (`390×844`) and desktop (`1440×900`) for Feed, Post Detail, Article/Reader, Explore, Notifications, Bookmarks/Offline, Find/Inbox, Profile, and Settings:

- **Unified `--header-h` (`52px`) & `16px` Header Icon Alignment:** Unified `.mobile-topbar`, `.page-header`, `.article-toprow`, `.find-head`, and sticky tab offsets (`.home-feed-tabs`, `.explore-tabs`, `.library-tabs`, `.find-tabs`) to `--header-h` (`52px` mobile, `53px` desktop with 1px hairline). Aligned all left/right header icons (Back arrow, mobile avatar trigger, `Aa`, Settings/Filter gear) so their visible glyph edges sit flush on the `16px` `--page-gutter` while preserving `44×44` tap targets (`app/globals.css`, `app/x-nav.css`, `app/x-home.css`, `app/x-explore.css`, `app/x-desktop.css`, `app/reader.css`, `components/find.css`, `components/topic-discovery.css`).
- **Unified Action Rows & `...` Menu Alignment:** Moved Feed `.story-actions` to full column width (removing desktop `max-width: 425px` and mobile `17px` icon override) so Feed, Post Detail, and Article's docked bar share identical `18×18` icons, `44px` row height, spacing rhythm, `16px` left Reply glyph edge, and `16px` right Share & `...` menu glyph edges (`components/stories.tsx`, `components/article-bar.tsx`, `app/x-cell.css`, `app/x-detail.css`, `app/reader.css`, `app/globals.css`).
- **Post Detail Vertical Rhythm:** Eliminated extra vertical air from `.x-card.x-card-source` `44px` min-height + grid row-gap (`margin: calc(-1 * var(--s2)) 0`) and zeroed `.story-title`/`.detail-timestamp` extra margins so Avatar/Meta → Title → Link → Timestamp → Action Row sit on a consistent `--s3` (`12px`) grid rhythm (`app/x-detail.css`).
- **Restored Offline Header Row & Unified Empty States:** Added `padding-top: calc(var(--header-h) + env(safe-area-inset-top))` to `.reading-library` on mobile so `.offline-queue-head` (`Offline 0 / 20 · 0 KB`) is no longer covered by sticky `.library-tabs`. Upgraded Offline and Find Inbox empty states to the shared `.empty-icon` (`56×56`, `--r-lg`, orange `24px` icon) + heading + orange `.primary` CTA style (`components/offline-reading.tsx`, `components/find.tsx`, `components/find.css`, `app/x-explore.css`, `app/globals.css`).
- **Other Screens Gutter Alignment:** Aligned desktop `.settings-section` (`24px` → `16px`), mobile `.profile-info` (`20px` → `16px`), and Explore trend `...` menu icons to the shared `16px` `--page-gutter`.
- **Stricter Spacing Lint (`rem`/`em` Rejection):** Extended `scripts/lint-spacing.mjs` and `tests/lint-spacing.test.ts` to reject hardcoded `rem` and `em` spacing values in CSS, TSX inline styles, and Tailwind arbitrary classes (replacing `app/seo.css` `1.2em` with `var(--s5)` and documenting proportional `--reader-size` prose rules in `app/reader.css` and inline `.hacx-tick` in `app/x-profile.css`).
