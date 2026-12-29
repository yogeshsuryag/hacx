# Hacx Design System Audit & Refinement

**Base commit:** `4b45ec1` (`dev` branch, *Merge pull request #38 from yogeshsuryag/sort/profile-and-welcome*)  
**Audit branch:** `design-system-audit`  
**Scope:** Code-level audit and refinement across all 52 CSS files (10,330 lines) and 62 components in `app/` and `components/` (landing, feeds, tabs, explore/search, Find/matches/signals/DMs/warm intros/mutual interest, post detail & comments, compare notes, reader & highlights/narration/quote cards/offline, reading library/bookmarks, notifications, profiles & edit profile, settings, dialogs, bottom sheets, menus, toasts, and empty/loading/error states — desktop and mobile, light and dark).  
**Preserved untouched:** All tab transition, swipe, and navigation logic (`components/tab-pager.tsx`, `hooks/use-nav-drag.ts`, `app/motion.css`, `app/gestures.css`, `app/r21-motion.css`, `app/r22-ui.css`, `app/r23-post-open.css`, `app/r25-nav-slide.css`). Typography and icon sets/sizes were audited only and are proposed below for approval.

---

## 1. Design Token System Introduced (`app/globals.css`)

Collapsed 3 duplicate `:root` blocks in `app/globals.css` into a single authoritative token definition for light and dark themes (preserving `--s1`..`--s6` at `4px..24px` for existing density contracts):

| Category | Tokens | Light Values | Dark Values |
|---|---|---|---|
| **Spacing (4px grid)** | `--s1`..`--s9` | `4, 8, 12, 16, 20, 24, 32, 40, 48px` | Same |
| **Border Radii** | `--r-xs`, `--r-sm`, `--r-md`, `--r-lg`, `--r-sheet`, `--r-pill` | `6px`, `8px`, `12px`, `16px`, `24px`, `9999px` | Same |
| **Control & Touch Sizes** | `--ctrl-xs`, `--ctrl-sm`, `--ctrl-md`, `--ctrl-lg`, `--touch-min` | `28px`, `36px`, `40px`, `48px`, `44px` | Same |
| **Borders & Dividers** | `--border-w`, `--border-subtle`, `--border-default`, `--border-strong`, `--border-accent` | `1px`, `#eff3f4`, `#dce2e6`, `#c4cdd3`, `42% orange` | `1px`, `#202327`, `#2f3336`, `#44494e`, `48% orange` |
| **Surfaces & Semantics** | `--surface-1`, `--surface-2`, `--danger`, `--danger-soft`, `--shadow-sm`, `--shadow-sheet` | `#f7f9f9`, `#eff3f4`, `#cc2943`, `10% danger` | `#0c0e11`, `#16181c`, `#ff6b81`, `14% danger` |

---

## 2. Screen-by-Screen Findings & Fixes (File & Component Citations)

### Global Shell, Sidebar & Right Rail (`app/globals.css`, `app/x-rail.css`, `components/hacx.tsx`)
- **Finding:** Right-rail cards had conflicting surfaces (`.join-card` used filled `--soft` with no border; `.x-whats-happening` used `#0b0d0f` + `#2f3336` and `18px` radius; `.rail-card` used `15px` radius). `.x-show-more.rail-more` used Twitter blue (`#1d9bf0`) instead of Hacx orange. Sidebar nav used off-grid spacing (`padding: 25px 18px 18px 4px`, `margin-top: 38px`, `gap: 19px`, `min-height: 49px`, `border-radius: 30px`).
- **Fix:** Unified all rail cards to `background: var(--surface-1)`, `border: 1px solid var(--border-subtle)`, `border-radius: var(--r-lg)`, and `var(--s4)`/`var(--s5)` padding. Replaced `#1d9bf0` with `var(--orange)`. Normalized sidebar, nav items, and `.post-button` onto `--s*`, `--ctrl-lg`, and `--r-pill`. Reduced global `:focus-visible` `outline-offset` from `4px` to `2px` to prevent clipping inside overflow containers.

### Brand Accent Leaks (`app/x-home.css`, `app/x-hover.css`, `app/x-rail.css`, `app/web-sheet.css`, `app/shortcuts.css`, `app/x-viewer.css`)
- **Finding:** Hardcoded Twitter blue (`#1d9bf0`) leaked across 6 stylesheets (home new-posts pill, hover link/reply accents, rail "Show more", in-app browser active pill & progress bar, keyboard shortcut focus rings, and image viewer focus ring).
- **Fix:** Replaced all `#1d9bf0` occurrences with `var(--orange)` (`#ef622d`) so interactive feedback speaks one unmistakable brand language (*Don't Make Me Think*).

### Feeds, Cards, Detail & Composer (`app/x-card.css`, `app/x-detail.css`, `app/x-composer.css`, `app/post-sheet.css`, `components/stories.tsx`, `components/discussion.tsx`)
- **Finding:** `app/x-detail.css` redeclared redundant `--xd-bg`, `--xd-text`, `--xd-muted`, `--xd-line` hex values; `.x-card-thumb` used `7px` radius while compact cards used `12px` and large cards `16px`; bottom clearance on `.x-detail` (`132px`) was tight behind the floating reply pill + mobile nav island.
- **Fix:** Mapped `--xd-*` to global tokens, increased `.x-detail` bottom clearance to `calc(160px + env(safe-area-inset-bottom))`, and standardized card/thumbnail radii (`--r-lg`, `--r-md`, `--r-sm`) and paddings (`--s2`, `--s3`, `--s4`).

### Explore, Search & Mobile Chrome (`app/x-explore.css`, `app/x-nav.css`, `components/discovery.tsx`)
- **Finding:** `.explore-trend-row`, `.explore-profile-lookup`, and `.mobile-topbar` used subpixel `.5px solid var(--line)` borders that render inconsistently across 1x/2x/3x DPR displays. `.explore-search .search-field` hardcoded `#eff3f4` and `#202327`.
- **Fix:** Standardized all dividers to `1px solid var(--border-subtle)`, mapped search field surfaces to `var(--surface-2)`, and aligned padding/gaps to `--s2`/`--s3`/`--s4`.

### Notifications & Empty States (`app/x-notifications.css`, `app/globals.css`, `components/notifications.tsx`)
- **Finding:** `.x-notifications-empty` was left-aligned with `max-width: 360px` and `padding: var(--s6)`, conflicting with `.empty` on Bookmarks/Library (centered, `max-width: 440px`, `padding: 65px 35px`).
- **Fix:** Unified `.empty` and `.x-notifications-empty` to centered `max-width: 440px` with `padding: var(--s9) var(--s6)`, `--r-pill` primary CTAs, and consistent vertical spacing.

### Reading Library / Bookmarks (`components/reading-library.css`, `components/reading-library.tsx`)
- **Finding:** On narrow mobile viewports (390px), `.library-tabs` abruptly clipped the 4th tab ("Highlights") at the right edge with no visual signifier that the strip scrolls (*Design of Everyday Things*: missing affordance/signifier).
- **Fix:** Added a subtle 28px right-edge linear-gradient `mask-image` fade and trailing `--s6` padding on `@media (max-width: 600px)` so horizontal overflow visibly invites scrolling.

### Settings (`app/globals.css`, `components/settings.tsx`, `components/muted-domains.css`)
- **Finding:** Off-grid spacing (`.settings-section { padding: 26px 24px }`, `.theme-options { gap: 10px; padding: 18px }`, checkmark `top: 9px; right: 9px`), weak border contrast on interactive topic/theme cards, and insufficient bottom clearance (`40px`) under the floating mobile nav island.
- **Fix:** Aligned all settings spacing to the 4px grid (`--s2`..`--s6`), upgraded interactive card borders to `--border-default` with hover `--border-strong` and selected `--border-accent`, and increased mobile bottom clearance to `calc(96px + env(safe-area-inset-bottom))`.

### Bottom Sheets, Dialogs & Modals (`app/globals.css`, `app/post-sheet.css`, `app/x-composer.css`, `app/reader.css`, `components/connection-dialog.css`, `components/warm-intros.css`, `components/reader-highlights.css`)
- **Finding:** Bottom sheets used 4 different top radii across the app: `16px` (`reader.css`, `reader-highlights.css`), `20px` (`post-sheet.css`), `22px` (`globals.css`, `connection-dialog.css`, `warm-intros.css`), and `24px` (`x-composer.css`, `motion.css`). Login inputs had off-grid `13px` padding and `10px` radius.
- **Fix:** Unified every mobile bottom sheet across all surfaces to `border-radius: var(--r-sheet) var(--r-sheet) 0 0` (`24px`), desktop dialogs to `var(--r-lg)` (`16px`) with `--border-default`, and login inputs to `--r-md` (`12px`) with `--touch-min` height and orange focus border transition.

### Find, Matches, Signals, Connections/DMs, Compare Notes & Reader Tools (`components/find*.css`, `components/daily-matches.css`, `components/connection-dialog.css`, `components/inbox-list.css`, `components/warm-intros.css`, `components/mutual-interest.css`, `components/topic-discovery.css`, `components/reader-*.css`, `components/offline-reading.css`, `components/quote-card.css`, `app/notes.css`, `app/start-screen.css`, `app/seo.css`)
- **Finding:** Mixed pill radii (`99px` vs `999px`), off-grid `10px`/`14px` radii and `5px`/`6px`/`10px`/`14px` gaps/paddings, and hardcoded danger hexes (`#cc2943`, `#ff8094`) duplicated across `connection-dialog.css`, `notes.css`, and `offline-reading.css`.
- **Fix:** Normalized radii to `--r-xs`..`--r-pill`, replaced duplicated danger hexes with `var(--danger)`, and snapped common off-grid gaps and paddings onto `--s1`..`--s4`.

---

## 3. Proposals Awaiting Approval (NOT Applied in Code)

### A. Typography Proposals (Preserve Geist Sans & Geist Mono)
1. **Eliminate synthetic fractional font-weights (`450, 550, 620, 650, 720, 740, 750, 760, 770`):**
   - *Where:* `app/globals.css` (`.nav-item`, `.small-note strong`), `components/find.css` (`.find-head h1`, `.find-tabs button`), `components/connection-dialog.css`, `components/daily-matches.css`, `components/topic-discovery.css`.
   - *Why:* `@font-face` in `app/globals.css` only loads static Geist Sans weights `400, 500, 600, 700`. Fractional weights snap differently between CoreText, DirectWrite, and FreeType. Map all weights strictly to `400 | 500 | 600 | 700`.
2. **Consolidate 25+ `font-size` values into a 7-step type scale (`--t-xs`..`--t-2xl`):**
   - *Where:* Across all 52 CSS files (currently includes `7px, 8px, 9px, 10px, 11px, 12px, 13px, 14px, 15px, 16px, 17px, 18px, 19px, 20px, 21px, 23px, 24px, 26px, 27px, 32px, 34px, 35px`).
   - *Why:* `7px`–`10px` labels (`.tiny-label`, `.join-card > small`, `.composer-bottom small`, `.small-note`) fail mobile legibility. Propose a 7-step scale: `12px` (caption/meta), `13px` (secondary), `14px` (UI control), `15px` (body/feed), `17px` (card/bar title), `20px` (section heading), `24px` (screen title), keeping `34px` strictly for the `hacx` wordmark.
3. **Remove monospace (`--font-mono`) from Notifications empty-state body copy:**
   - *Where:* `app/globals.css:90` (`.x-notifications-empty p`).
   - *Why:* `.profile-info .muted` and `.article-byline-text span` use mono for numeric/tabular metadata, whereas `.x-notifications-empty p` is conversational prose ("When there's activity, it'll show up here.") and looks inconsistent next to sans-serif empty states in Bookmarks/Library.

### B. Icon & Avatar Sizing Proposals (Preserve Lucide React)
1. **Standardize Lucide icon sizes from 16+ ad-hoc values down to 4 semantic stops:**
   - *Where:* Currently `12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 30, 32px` across `components/find.tsx`, `components/hacx.tsx`, `components/topic-discovery.tsx`, `components/inbox-list.tsx`, `components/settings.tsx`, `components/notifications.tsx`, `components/discovery.tsx`, `components/reader.tsx`.
   - *Proposal:* `14px` (inline metadata/badges), `18px` (buttons, inputs, action rows), `20px` (top-bar & navigation actions), `24px` (empty-state badges & feature headers).
2. **Unify `strokeWidth` to one consistent value (`1.75` or Lucide default `2.0`):**
   - *Where:* Currently 5 different overrides (`1.65, 1.75, 2.2, 2.25, 2.4`) plus default `2.0`.
   - *Proposal:* Standardize on `1.75` across all outline UI icons (and `2.0` only for active/selected nav icons) so stroke optical weight matches Geist Sans 400–600 cleanly.
3. **Consolidate Avatar sizes from 10 values (`24, 28, 32, 36, 38, 40, 42, 48, 54, 80px`) to 5 stops:**
   - *Where:* `components/compare-notes.tsx`, `components/connection-dialog.tsx`, `components/find.tsx`, `components/inbox-list.tsx`, `components/stories.tsx`, `components/article-bar.tsx`, `components/profile-editor.tsx`, `components/discovery.tsx`.
   - *Proposal:* `24px` (inline/compact), `32px` (topbar/replies), `40px` (feed, notifications, Find, inbox), `48px` (headers/sheets), `80px` (profile hero).

---

## 4. Verification Results

- **Typecheck (`npm run typecheck`):** PASS (0 errors)
- **Unit tests (`npm test`):** PASS (529/529 passed, 0 failed)
- **Playwright E2E (`r4-density`, `r17-tab-pager`, `r31-tab-slide`, `feed-polish`, `r31-start-screen`):** PASS (38/38 passed, 0 failed)
- **Lint (`npm run lint`):** 0 new errors/warnings introduced (CSS-only changes; pre-existing TS/test lint count unchanged).
