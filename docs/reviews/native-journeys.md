# Native-feel navigation continuity review

**Scope:** source review against `EXPECTATIONS.md` (navigation, continuity, motion, device fit, feedback). This is a read-only review; no app code was changed. Findings below are reproducible from the current code paths, but no browser, installed-PWA, physical Android, or iPhone session was run. The unit suite exercises navigation helpers, not these end-to-end journeys.

## Findings

### 1. Scroll and visited-screen continuity are volatile across reloads

**Evidence:** `components/hacx.tsx:94,125,180-204` keeps positions in a component-local ref and explicitly sets browser scroll restoration to `manual`; `components/screen-cache.tsx:13-24` holds visited screens only in React state. `lib/screen-cache.ts:26-54` captures/restores scroll only from that in-memory state. `components/discussion.tsx:31-36,100-107` has a separate saved-read-position fallback for discussions, but not the main feed/profile/search journeys.

**Repro:** Open Home, scroll well down (and load another feed page), open a story or Profile, then reload. The app resets its screen cache and position map; manual browser restoration prevents the browser from restoring scroll. Home starts at its launch state, and a previously visited tab has to be reconstructed. Repeat with Explore after searching/filtering and scrolling: only its URL state survives, not loaded results/position.

**Minimal fix:** Persist a bounded, versioned navigation snapshot (visited screen keys and per-URL scroll/anchor data) in `sessionStorage`, restoring it after the initial screen has rendered; alternatively persist `history.scrollRestoration` behavior and retain explicit app restoration for supported cases. Avoid persisting private data. Keep existing feed/filter URL semantics.

**Verify:** In desktop and installed phone browsers, scroll/load Home, visit Explore and a detail, reload, and verify the same tab data and anchor return without a flash or jump. Also close/reopen a tab to confirm the intended session boundary.

### 2. Rapid navigation can capture the wrong screen under the outgoing URL

**Evidence:** `components/hacx.tsx:125-134` captures the currently displayed DOM under `viewURL(currentView.current)`, then immediately updates `currentView` and schedules restoration in an animation frame. `components/hacx.tsx:186-205` does the same on each `popstate` and skips stale restore callbacks by URL.

**Repro:** Scroll Home, tap Explore then Profile (or rapidly navigate between two story links) before React has committed/painted the first transition. The second navigation captures the still-visible previous DOM but records it under the intermediate URL, so later returning to that intermediate screen can restore the wrong scroll anchor. Rapid Back/Forward likewise dispatches multiple `popstate`s before one paint; stale callbacks are discarded, and capture can associate the visible screen with a different `currentView` than the browser entry being left.

**Minimal fix:** Make navigation a single serialized transition: capture the outgoing screen synchronously before changing the location/current view, associate scroll snapshots with a stable history-entry key, and coalesce popstate updates while retaining the final entry's correct snapshot. Do not infer entry identity from URL alone where repeated URLs are possible.

**Verify:** At a long feed position, trigger several tab/detail navigations and several rapid Back then Forward actions before paint (automated browser test with queued clicks/popstate is suitable). Every destination should settle on its own content and exact anchor; controls should remain responsive.

### 3. Direct deep-link detail “Back” can go Home instead of following browser history

**Evidence:** `components/discussion.tsx:128-132` and `components/discovery.tsx:343-351` call `history.back()` only when `history.state?.hacx` is truthy; otherwise they navigate Home. `components/hacx.tsx:144-153` stamps only initial Home entries, not initial post/profile entries. App-created entries are stamped at `components/hacx.tsx:126`.

**Repro:** Open a direct `/?post=<id>` or `/?user=<name>` link from an existing in-app/website history entry, then use the screen’s “Go back” control. The initial detail entry has no Hacx marker, so the button goes to Home rather than the actual prior page. This is also reachable when a detail is the document’s initial route and history state was not created by Hacx.

**Minimal fix:** Track whether there is a same-origin prior history entry independently of the current entry’s Hacx marker, and use `history.back()` when safe; otherwise use a deterministic in-app fallback. Stamp the initial entry for all valid Hacx routes with `replaceState` without discarding unrelated state.

**Verify:** Open post and profile deep links from Home, another site, and a fresh tab; use both the header control and OS/browser Back. Confirm the header follows in-app history where one exists and falls back safely for a fresh entry.

### 4. Expanding/collapsing a thread is lost after enough detail navigation

**Evidence:** `components/screen-cache.tsx:13-24` retains mounted screen components, while `lib/screen-cache.ts:16-20` evicts all but the four most recent post/profile details. Thread expansion and loaded children are component state in `components/stories.tsx:212-217,274-283`; discussion data/requested replies are local state in `components/discussion.tsx:38-48`.

**Repro:** Open a discussion, collapse a comment and/or load its children, then visit more than four distinct posts/profiles. Return to the first discussion via browser history. Its component has been evicted and remounts, so expansion and locally loaded conversation context reset (and may need to reload).

**Minimal fix:** Preserve small per-discussion UI state (collapsed IDs, requested/loaded child IDs and sort) in a bounded cache keyed by discussion ID when evicting the component, then hydrate it on return. Preserve content only as public data and let fresh reads reconcile it.

**Verify:** Collapse a nested reply and load additional replies, navigate through more than four distinct details, then Back to the original thread. Check collapsed state, loaded context, no duplicate comments, and that fresh content still updates correctly.

### 5. Phone OS Back and app header Back can disagree on fresh routes

**Evidence:** `components/hacx.tsx:182-205` handles `popstate` for browser/OS history, but header Back in `components/discussion.tsx:128-132` and profile `components/discovery.tsx:343-351` applies the marker-based fallback above. Navigation entries are pushed for every internal transition (`components/hacx.tsx:126`). There is no separate app-level back-stack policy for the installed phone shell.

**Repro:** Launch an installed PWA directly on a post/profile, then use the on-screen header Back and Android system Back (or iOS browser navigation where available). Header Back may route Home based on missing state, while OS Back exits/navigates the browser history. On a history entry without a prior same-origin screen, behavior depends on browser/PWA implementation; source inspection alone cannot confirm the physical-device result.

**Minimal fix:** Define a shared back policy for detail header and `popstate`: return to the prior in-app screen if available, otherwise use the documented Home fallback (and avoid trapping the user or unexpectedly exiting). Use the same history-entry metadata and test installed mode on both platforms.

**Verify:** Physical Android and iPhone: launch from Home and from a deep link, navigate Home → post → profile, then test header Back, OS/browser Back, and Forward. Record installed versus browser behavior separately.

## History-state stamping check

`history.pushState({ hacx: true }, ...)` at `components/hacx.tsx:126` overwrites the complete state object on every internal transition; the initial Home `replaceState` at line 152 preserves existing state by spreading it. The marker itself is a boolean, not an entry identifier or stack relationship. Reload generally retains the current session-history entry state in browsers, but direct post/profile entries are not stamped here, and the in-memory scroll/screen cache is always lost on reload. Therefore stamping can mislead header Back after reload/deep-link entry, and cannot pair snapshots with repeated URLs or distinguish entries during rapid Back/Forward. The capture/popstate race in finding 2 is plausible directly from the ordering; it has not been measured in a browser run.

**Minimal fix:** Use namespaced, versioned state merged with existing state for every initialized route, assign each pushed entry a unique key plus parent/position metadata, and key continuity snapshots by that entry key. Add browser tests for reload, repeated same-URL entries, and rapid traversal.

## Other acceptance checks

- **Search/deep links:** Explore query and filters round-trip through canonical URLs (`lib/navigation.ts`); the screen itself is retained as one tab and updates props (`components/screen-cache.tsx:16-24`). Search results/pages are component state, so the reload limitation in finding 1 applies. Unit tests cover URL round-trips, not browser Back restoring search UI/result pages.
- **Drafts:** Composer drafts are saved locally by user/target (`components/dialogs.tsx:129-151,164-165`) and the repo tests draft separation/restoration. No clear draft-loss defect was found by inspection. A browser-level close/reopen and account-switch check remains appropriate.
- **Motion:** The screen transition is a 200ms opacity animation (`app/globals.css:1921-1923,1953-1960`). This is modest but offers no directional continuity; rapid transitions can retrigger/flicker while the cache changes. Confirm the reduced-motion override (`app/globals.css:2424` onward) in a browser; this review did not execute it.
- **Feedback/device fit:** Navigation focuses `main` after most transitions (`components/hacx.tsx:133,205`), with Explore opting out to retain search focus. This is promising desktop keyboard behavior, but no touch-target, safe-area, keyboard, screen-reader, or physical phone behavior was measured.

## Checks run

- `npm test` — **passed**, 187 tests, 0 failures.
- No build/typecheck/browser/device checks run; this task changed documentation only, and end-to-end behavior above is source-derived rather than claimed as observed.
