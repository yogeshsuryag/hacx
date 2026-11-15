# X-fidelity audit

**Scope:** read-only comparison of the Hacx screens/components in this worktree with X’s current web/mobile interaction patterns, while retaining Hacx branding and HN semantics (notably, “like” is an HN upvote). This is a code-inspection audit, not a live visual/device comparison. X’s layout varies by platform, account, and rollout. X reference points checked against its public Help Center material for the For you/Following timeline, posting, and mobile use; references: [timeline](https://help.x.com/en/using-x/x-timeline), [posting](https://help.x.com/en/using-x/how-to-post), [mobile X](https://help.x.com/en/using-x/x-ios-app). Recheck the live product before implementation.

## Ranked work packages

### 1. Mobile navigation lacks a first-class way to reach Settings and More
**Evidence:** `components/hacx.tsx` renders a five-destination mobile bar (Home, Explore, Notifications, Bookmarks, Profile), while Settings/About exist only in desktop More/right-rail/footer routes. The mobile bar also shows icons without visible labels. X mobile’s primary destinations are consistently identifiable and secondary destinations remain available through its navigation/menu surface.
**Files:** `components/hacx.tsx`, `app/globals.css`.
**Acceptance:** On narrow and installed-PWA layouts, all primary destinations have clear accessible names and selected state; Settings and secondary destinations are reachable without a desktop viewport; the bar respects safe areas and does not cover focused content or dialogs.

### 2. Home feed taxonomy is substantially denser and less X-like than the two-feed model
**Evidence:** `components/feed.tsx` exposes eight horizontal tabs (For you, Following, Top, Latest, Best, Ask HN, Show HN, Jobs). X’s familiar Home split is For you/Following; HN-specific discovery categories are useful but compete for the same primary tab row and can become difficult to scan on phones.
**Files:** `components/feed.tsx`, `components/hacx.tsx`, `app/globals.css`, `lib/navigation.ts` (only if changing canonical feed routes).
**Acceptance:** Home’s primary switcher presents the intended For you/Following choice; HN rankings/categories stay discoverable through an explicit secondary control without losing direct links, selection state, feed scroll, or back/forward behavior.

### 3. Detail view does not provide a persistent, visible reply composer inline
**Evidence:** `components/discussion.tsx` renders a “Join the conversation / Reply” prompt before the replies, but it opens a modal. X’s post detail is conversation-first with an inline reply affordance/composer; the HN post context and thread are a key Hacx journey.
**Files:** `components/discussion.tsx`, `components/dialogs.tsx`, `app/globals.css`.
**Acceptance:** Reply entry is visually attached to the post/thread and can be started without losing context; on-screen keyboard and viewport resizing do not hide the field/actions; original HN publication safeguards, draft persistence, and accurate error/status handling remain unchanged.

### 4. Profile has no native-feeling cover/avatar action hierarchy and its tabs are unlike X’s profile structure
**Evidence:** `components/discovery.tsx` shows a decorative generated cover, avatar, Follow/Edit preferences, and HN-oriented tabs; the own-profile action is “Edit preferences,” not profile editing (which HN does not expose here). Profile presentation lacks a strong, compact identity/metadata/action header comparable to X. Avoid suggesting unsupported profile editing.
**Files:** `components/discovery.tsx`, `app/globals.css`.
**Acceptance:** Profile header prioritizes real HN username/about/karma and follow state, adapts without awkward cover whitespace on phone, and tabs have a clear selected state and horizontal-scroll behavior. No fictitious HN edit capability is introduced.

### 5. Feed post rows’ action bar omits HN points and lacks the visual balance/interaction affordances of X
**Evidence:** `components/stories.tsx` exposes replies, Hacx repost/quote, upvote, bookmark, and share. This preserves HN semantics, but the upvote is a heart, point counts are shown only beside it, and action spacing/icon targets need parity with familiar timeline action bars. `app/globals.css` defines the row styling; verify compact mode too.
**Files:** `components/stories.tsx`, `app/globals.css`.
**Acceptance:** Actions align consistently across story and comment rows, remain distinguishable by accessible names (Upvote, never imply HN “like” semantics), show confirmed score only, and meet 44px phone targets; compact and regular feed preserve readable author/time/title hierarchy.

### 6. Desktop shell is wider and more promotional than X’s restrained three-column shell
**Evidence:** `app/globals.css` sets a 250px sidebar, 620px content, and 340px right rail, with a large 43px wordmark, “Install Hacx” promotion, topics, and an account area. These elements can squeeze the reading column at common laptop widths and create a more branded/marketing-heavy feel than the reference. `RightRail` in `components/feed.tsx` also labels top HN stories “Trending.”
**Files:** `app/globals.css`, `components/feed.tsx`, `components/hacx.tsx`.
**Acceptance:** At common desktop widths the central timeline remains comfortably readable and visually dominant; rail content is concise, uses accurate HN labels (not implying an X-wide trend metric), and branding does not crowd navigation. Verify intermediate breakpoints as well as wide desktop.

### 7. Explore/search looks like a filter dashboard rather than a focused X-style discovery surface
**Evidence:** `components/discovery.tsx` places a full topic-pill list, Stories/Comments segmentation, two selects, result count, Save search, and saved-query pills above results. This is capable but control-heavy, especially on mobile; X Explore foregrounds search and discovery rather than a stack of archive controls.
**Files:** `components/discovery.tsx`, `app/globals.css`.
**Acceptance:** Search is the unmistakable primary control; type/sort/period filters are compact and phone-usable (without accidental horizontal overflow); query, filters, focus, and results survive navigation/back as specified. Retain archive-search capability and accessible labels.

### 8. Notification screen is a single-purpose reply inbox, not a broader notifications surface
**Evidence:** `components/notifications.tsx` only presents verified replies to the owner’s HN conversations, plus refresh/progress. This is a justified product-scope difference (HN has no equivalent social notification stream here), but there is no distinction/summary for reply types, unread state, or explanation when no replies exist beyond “No replies.” Don’t invent likes/follows that HN does not provide.
**Files:** `components/notifications.tsx`, `components/hacx.tsx`, `app/globals.css`.
**Acceptance:** The screen clearly communicates verified HN replies and their conversation destination, has useful loading/empty/error/retry states, and never fabricates notification categories or read receipts. Validate owner isolation and pagination.

### 9. Composer is a centered generic dialog rather than a mobile-native sheet
**Evidence:** `components/dialogs.tsx` uses the shared `Dialog` for sign-in and composing; CSS gives it a generic animation/surface. X’s mobile post composer is a focused sheet-like flow with close/cancel and a prominent Post action. Hacx has additional safety requirements for uncertain HN publication attempts.
**Files:** `components/dialogs.tsx`, `components/common.tsx`, `app/globals.css`.
**Acceptance:** On phones, composer uses a safe-area-aware sheet layout with controls reachable above the keyboard; desktop remains a focused dialog; dismissal preserves drafts and unresolved attempt state; status-check/duplicate-risk safeguards and upstream truth remain intact; reduced-motion is honored.

### 10. Menus and account controls are uneven between desktop and touch
**Evidence:** Story/comment overflow menus in `components/stories.tsx` and account menu in `components/hacx.tsx` use popovers, while mobile relies on the same patterns. Verify menu positioning, touch target sizes, keyboard escape/focus return, and dismissal. The More navigation entry routes directly to Settings rather than opening a genuine secondary menu.
**Files:** `components/stories.tsx`, `components/hacx.tsx`, `components/common.tsx`, `app/globals.css`.
**Acceptance:** Menus anchor within the viewport, expose proper expanded/menu semantics, work by keyboard and touch, dismiss on outside/Escape, and return focus. “More” exposes actual secondary destinations without breaking the settings route.

### 11. Feedback toast has no undo/action path for reversible actions
**Evidence:** `components/hacx.tsx` renders a five-second status toast, but bookmark/follow actions in `components/hacx.tsx` and `components/feed.tsx` report success without Undo. X-like interfaces commonly offer immediate undo for reversible local actions. Do not offer undo for an HN vote unless it accurately invokes a real unvote.
**Files:** `components/hacx.tsx`, `components/feed.tsx`, `components/stories.tsx`, `app/globals.css`.
**Acceptance:** Reversible Hacx bookmark/follow actions can be undone from feedback with correct state and sync behavior; announcement remains accessible and non-blocking; upstream writes are only described as successful after confirmation.

### 12. Loading, empty, and failure states are generic across distinct screens
**Evidence:** Shared `Loading`, `Empty`, and `Failure` are reused throughout feed, Explore, profiles, discussion, and notifications (`components/common.tsx`). This gives consistency but can lack screen-specific context and inline stale-content treatment; for example Explore clears first-page results on each search (`components/discovery.tsx`).
**Files:** `components/common.tsx`, `components/feed.tsx`, `components/discovery.tsx`, `components/discussion.tsx`, `components/notifications.tsx`, `app/globals.css`.
**Acceptance:** Each screen’s loading state preserves usable retained content where possible, names the operation, provides actionable retry/error text, and offers an appropriate empty-state next action. Test offline/cache and rapid query/navigation changes; no blank-shell flash.

### 13. Sign-in dialog carries more instructional copy than needed and needs mobile keyboard review
**Evidence:** `components/dialogs.tsx` includes a long privacy paragraph and several secondary links in a compact dialog. Account truth and password-handling reassurance matter, but the copy competes with the direct username/password task; on mobile, keyboard/safe-area fit is unverified.
**Files:** `components/dialogs.tsx`, `components/common.tsx`, `app/globals.css`.
**Acceptance:** Sign-in remains explicit that credentials are sent to HN and not stored by Hacx, while reducing nonessential copy; labels/autofill/errors remain accessible, password clears after success, and keyboard/scroll/focus behavior works on a phone.

### 14. Keyboard shortcuts are only a small undocumented subset
**Evidence:** `components/hacx.tsx` implements `/` search, `n` compose, `h` home, and `b` bookmarks; there is no `?` help or timeline item navigation/action shortcut set. X web documents a shortcut reference. Keyboard use is already a project expectation.
**Files:** `components/hacx.tsx`, `components/common.tsx`, `app/globals.css`.
**Acceptance:** A discoverable shortcut overlay documents implemented shortcuts; shortcuts do not fire in text inputs, dialogs, or conflicting browser contexts; focus/selection is visible and shortcuts work with retained screens. Add post-level shortcuts only with tested, unambiguous focus behavior.

### 15. HN-specific right-rail labels and follow suggestions need careful fidelity framing
**Evidence:** `components/feed.tsx` has “What’s happening,” ranked top stories, topic pills, and a sign-in card; it has no “Who to follow” equivalent. HN semantics make fabricated people recommendations inappropriate, but the rail currently calls top stories “Trending” and presents an ordinal ranking.
**Files:** `components/feed.tsx`, `app/globals.css`.
**Acceptance:** Rail remains a concise discovery aid with transparent ranking/source labels; any follow suggestions come from real HN/Hacx activity with an explicit basis, or are omitted. Ensure rail collapses cleanly at tablet/mobile widths and never duplicates the main feed excessively.

## Coverage notes

Reviewed shell/nav, Home tabs and rows, discussion header/reply, profile, Explore, notifications, right rail, composer and sign-in, toast, menus, settings, and keyboard handling by reading source. Settings are functional preference controls (`components/settings.tsx`) rather than a broad account-settings hierarchy; audit found no specific structural blocker beyond navigation/consistency above. Navigation caching and URL/back restoration are substantially developed in `components/hacx.tsx` and `components/screen-cache.tsx`, but smoothness and continuity cannot be established by source inspection alone. No browser screenshots, live signed-in X comparison, physical iPhone/Android/PWA checks, or HN account actions were performed. Treat this as a prioritized work backlog, not a claim that each visual difference was experimentally measured.
