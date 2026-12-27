"use client";
import { captureScroll, restoreScroll, type ScrollPosition } from "@/lib/screen-cache";
import { installExitGhosts } from "@/lib/exit-ghost";
import { bindTouchGesture, type GesturePoint } from "@/lib/touch-gesture";
import { edgeSwipeProgress, finishPullRefresh, homeSwipeTarget, isRootScreen, movePullRefresh, pagerDecision, pullVisuals, rubberBand, startPullRefresh, shouldAbandonEdgeSwipe, shouldNavigateBack, swipeVelocity, type PullRefresh, type Swipe, type SwipeSample } from "@/lib/gestures";
import { backPolicy, createBackClickTracker, createBackPopGuard, createPopstateCoalescer, hacxEntry, isRepeatBackClick, readNavigationSnapshot, resolveBackTarget, stampEntry, stateForPop, writeNavigationSnapshot } from "@/lib/history";
import { forceNextScreenDirection } from "@/lib/screen-motion";
import { navIslandIndex } from "@/lib/motion";
import { FEED_PATH, START_SEEN_KEY, exploreSearchState, findState, homeFeed, profileDestination, rememberHomeFeed, rememberStartSeen, rememberedHomeFeed, type FeedName } from "@/lib/navigation";
import { postIdFromLocation } from "@/lib/hn-forms";
import { normalizePreferences } from "@/lib/preferences";
import { capturePushRevision, reconcilePushIdentity, suspendDevicePush, cleanupSuspendedPush, backgroundPushActive, deliverForegroundReplies } from "@/lib/push-client";
import { useState, useEffect, useLayoutEffect, useRef, useCallback, type CSSProperties } from "react";
import dynamic from "next/dynamic";
import {
  Home,
  Search,
  Bell,
  Bookmark,
  UserRound,
  UsersRound,
  MoreHorizontal,
  Plus,
  X,
  Check,
  WifiOff,
  Settings,
  Info,
  LogOut,
  MessageSquare,
  PenLine,
} from "lucide-react";
import { type Item, plain, safeUrl } from "@/lib/hn";
import {
  Saved,
  ItemUpdate,
  Preferences,
  View,
  Composer,
  defaults,
  api,
  read,
  stored,
  saveLocal,
  viewFromURL,
  viewURL,
  queueSync,
  flushSyncQueue,
  syncAccount,
  invalidatePublicReads,
  updateSavedItem,
  savedSearchEntry,
} from "@/lib/client";
import { AppContext, Context } from "@/components/app-context";
import { Avatar, Dialog, Loading, useDismissMenu } from "@/components/common";
import { HomeFeed, RightRail } from "@/components/feed";
import {
  Explore,
  Profile,
  SignedOutProfile,
  Library,
} from "@/components/discovery";
import { Notifications } from "@/components/notifications";
import { Find } from "@/components/find";
import { useConnections } from "@/hooks/use-connections";
import { loadNotificationPage } from "@/lib/notifications-client";
import { Exchange } from "@/components/compare-notes";
import { ScreenCache } from "@/components/screen-cache";
import { measureTab } from "@/components/tab-indicator";
import { useNavDrag } from "@/hooks/use-nav-drag";
import { Discussion } from "@/components/discussion";
import type { WebSheetState } from "@/components/web-sheet";
import { createVoteOrdering } from "@/lib/vote-operation";
import { isTypingTarget, hasShortcutModifier, resolveKey, shortcutTargetSelector } from "@/lib/shortcuts";
import { Install } from "@/components/install";
import { HacxWordmark, HacxX } from "@/components/hacx-mark";
import { Toast } from "@/components/toast";
import { SideDrawer } from "@/components/side-drawer";
import { bootAnalytics, track } from "@/lib/analytics";

const Reader = dynamic(() => import("@/components/reader").then((m) => m.Reader), {
  loading: () => <Loading label="Loading article" />,
});
const WebSheet = dynamic(() => import("@/components/web-sheet").then((m) => m.WebSheet));
const PreferencesScreen = dynamic(() => import("@/components/settings").then((m) => m.PreferencesScreen), {
  loading: () => <Loading label="Loading settings" />,
});
const About = dynamic(() => import("@/components/settings").then((m) => m.About), {
  loading: () => <Loading label="Loading page" />,
});
const Login = dynamic(() => import("@/components/dialogs").then((m) => m.Login));
const Compose = dynamic(() => import("@/components/dialogs").then((m) => m.Compose));
const FeedbackDialog = dynamic(() => import("@/components/feedback-dialog").then((m) => m.FeedbackDialog));
const ShortcutsDialog = dynamic(() => import("@/components/shortcuts-dialog").then((m) => m.ShortcutsDialog));

const SECONDARY_CHUNKS = [
  () => import("@/components/dialogs"),
  () => import("@/components/settings"),
  () => import("@/components/profile-editor"),
  () => import("@/components/shortcuts-dialog"),
  () => import("@/components/feedback-dialog"),
];

function warmScreen(screen: string) {
  if (screen === "reader") void import("@/components/reader");
  else if (screen === "settings" || screen === "about") void import("@/components/settings");
}

if (typeof window !== "undefined") {
  const params = new URLSearchParams(window.location.search);
  const initialViewParam = params.get("view");
  if (initialViewParam === "reader" || params.has("article")) void import("@/components/reader");
  else if (initialViewParam === "settings" || initialViewParam === "about") void import("@/components/settings");
}

// ROUND4 chrome thresholds: collapse only below a settled scroll position, after
// 12px of downward travel; expand on 8px upward or as soon as we reach the top.
function nextChromeState(hidden: boolean, previousY: number, y: number) {
  if (y < 56) return false;
  if (!hidden && y - previousY >= 12) return true;
  if (hidden && previousY - y >= 8) return false;
  return hidden;
}

// The open Post sheet (browser or article expand-to-post) scrolls inside
// .post-sheet-thread, not the window. Normal post/home views still use window.
function chromeScroller() {
  return document.querySelector<HTMLElement>('.post-sheet[data-peek="open"] .post-sheet-thread');
}
function chromeScrollY() {
  return chromeScroller()?.scrollTop ?? window.scrollY;
}

export default function Hacx({
  initialView = { screen: "home" },
  initialItems = [],
  initialItem,
  initialFeed = "foryou",
}: {
  initialView?: View;
  initialItems?: Item[];
  initialItem?: Item;
  initialFeed?: FeedName;
}) {
  const [view, setView] = useState<View>(initialView),
    [feed, setFeed] = useState<FeedName>(initialFeed),
    [publication, setPublication] = useState(0),
    [publicationParent, setPublicationParent] = useState<number>(),
    [itemUpdates, setItemUpdates] = useState<Record<number, ItemUpdate>>({}),
    [user, setUser] = useState<{ id: string } | null>(null),
    [saved, setSaved] = useState<Saved[]>([]),
    [prefs, setPrefs] = useState<Preferences>(defaults),
    [login, setLogin] = useState(false),
    [notes, setNotes] = useState<{ story: number; title: string; owner?: string; opener: HTMLElement }>(),
    [feedbackOpen, setFeedbackOpen] = useState(false),
    [shortcuts, setShortcuts] = useState(false),
    [composer, setComposer] = useState<Composer | null>(null),
    [toast, setToast] = useState<{ message: string; id: number; action?: { label: string; undo: () => void } } | null>(null),
    [online, setOnline] = useState(true),
    [menu, setMenu] = useState(false),
    [moreOpen, setMoreOpen] = useState(false),
    [drawerOpen, setDrawerOpen] = useState(false),
    [installEvent, setInstallEvent] = useState<
      (Event & { prompt: () => Promise<void> }) | null
    >(null),
    [installHelp, setInstallHelp] = useState(false),
    [ready, setReady] = useState(false),
    [votes, setVotes] = useState<
      Record<number, { liked: boolean; score?: number }>
    >({}),
    [webSheet, setWebSheet] = useState<WebSheetState | null>(null);
  const webSheetRef = useRef<WebSheetState | null>(null),
    // A sheet close pops only its own history entry; the pending popstate must
    // not restore or re-apply the underlying screen.
    webSheetClosing = useRef(false),
    positions = useRef<Record<string, ScrollPosition>>({}),
    currentEntry = useRef<ReturnType<typeof hacxEntry>>(undefined),
    currentView = useRef(view),
    lastSearch = useRef(initialView.q || ""),
    lastExploreState = useRef(exploreSearchState(initialView)),
    lastFindState = useRef(findState(initialView.screen === "find" ? initialView : {})),
    lastHomeFeed = useRef(initialFeed),
    main = useRef<HTMLElement>(null),
    accountMenuRef = useRef<HTMLDivElement>(null),
    moreMenuRef = useRef<HTMLDivElement>(null),
    drawerTrigger = useRef<HTMLButtonElement>(null),
    drawerOpenRef = useRef(drawerOpen),
    savedRef = useRef(saved),
    currentUser = useRef(user),
    sessionEpoch = useRef(0),
    voteOrdering = useRef(createVoteOrdering()),
    chromeHidden = useRef(false),
    // Pending rAF for the passive scroll handler: at most one scrollY read and
    // one chrome update per frame, no work inside the scroll event itself.
    chromeFrame = useRef(0),
    // Baseline for the scroll-chrome tracker, shared by the passive scroll
    // listener and the screen-change layout effect so a restored scroll jump
    // cannot read like a fresh downward scroll.
    previousY = useRef(0),
    // Maps a pushed history entry's key to the view/entry it replaced. Lets the
    // in-app back controls restore the destination immediately instead of
    // waiting for the browser's asynchronous popstate (unreliable in WebKit).
    backTargets = useRef<Record<string, { view: View; entry: ReturnType<typeof hacxEntry> }>>({}),
    // Popstates for destinations we already applied synchronously in goBack.
    // WebKit can deliver these late (even after the next Go back), so they are
    // consumed by key instead of by a single slot or a timeout.
    ignoredPops = useRef(createBackPopGuard()),
    // MouseEvent.detail of the click currently being dispatched. The tracker
    // expires it in a macrotask (setTimeout 0) after the whole click dispatch, so
    // only a real double click on the back control is suppressed; keyboard, swipe,
    // and programmatic backs read 0. A microtask (queueMicrotask) would run
    // between listener callbacks, before React's delegated onClick.
    backClick = useRef(createBackClickTracker((fn) => { setTimeout(fn, 0); })),
    focusExplore = useRef(0),
    // A Home pager settle (commit or spring-back) outlives the pointerup
    // handler. Keep its end handler here so a new pointerdown can jump it to
    // the finished state instead of stacking two animations on the same panes.
    homePagerSettle = useRef<{ finish: () => void } | null>(null);
  savedRef.current = saved;
  currentUser.current = user;
  drawerOpenRef.current = drawerOpen;
  webSheetRef.current = webSheet;
  const [findTools, setFindTools] = useState<HTMLDivElement | null>(null);
  const inbox = useConnections(user?.id, view.screen === "find");
  useDismissMenu(menu, () => setMenu(false), accountMenuRef);
  useDismissMenu(moreOpen, () => setMoreOpen(false), moreMenuRef);
  // The mobile topbar is unmounted on detail screens and remounted on Back as a
  // fresh element, so both chrome pieces are toggled by selector. The bottom nav
  // and FAB are fixed chrome and never hide: only the header translates away.
  const applyChrome = useCallback((hidden: boolean, keepTopbar = false) => {
    chromeHidden.current = hidden;
    // r23: a topbar about to unmount under an opening post keeps its look; it
    // is held beneath the post as it was (lib/exit-ghost.ts).
    for (const selector of keepTopbar ? [".app-shell"] : [".app-shell", ".mobile-topbar:not(.topbar-ghost)"]) {
      document.querySelector(selector)?.classList.toggle("chrome-hidden", hidden);
    }
    // One source of truth, mirrored onto the shell (header) and the root (the
    // fixed nav/FAB live outside .app-shell).
    document.querySelector(".app-shell")?.setAttribute("data-chrome", hidden ? "hidden" : "expanded");
    document.documentElement.dataset.chrome = hidden ? "hidden" : "expanded";
  }, []);
  const expandChrome = useCallback(() => {
    previousY.current = chromeScrollY();
    applyChrome(false);
  }, [applyChrome]);
  // r31: an opened Post sheet is a Post at rest, so its islands show in full.
  useEffect(() => {
    addEventListener("hacx-expand-chrome", expandChrome);
    return () => removeEventListener("hacx-expand-chrome", expandChrome);
  }, [expandChrome]);
  useEffect(() => {
    // The gesture visuals are written directly on the moved screens. Custom
    // properties on .main-column would inherit into the whole retained feed and
    // invalidate its style every frame.
    type PaneTarget = { x: number; w: number };
    type HomePager = {
      tabs: HTMLElement[];
      current: number;
      target: number | null;
      currentPane: HTMLElement | null;
      neighbour: HTMLElement | null;
      saved: number;
      targetSaved: number;
      yTarget: number;
      from: PaneTarget | null;
      to: PaneTarget | null;
    };
    type GestureSwipe = Swipe & {
      /** A back swipe on a pushed screen: starts anywhere, not just the edge (t151u). */
      back?: boolean;
      active?: HTMLElement | null;
      previous?: HTMLElement | null;
      pages?: HTMLElement | null;
      width?: number;
      samples?: SwipeSample[];
      pager?: HomePager;
    };
    let swipe: GestureSwipe | null = null;
    let pull: PullRefresh | null = null;
    // The pull target is resolved once per gesture too; a per-frame querySelector
    // is unnecessary while the same Home screen is under the finger.
    let pullActive: HTMLElement | null | undefined;
    let refreshing = false;
    previousY.current = chromeScrollY();
    let chromeSource: "sheet" | "window" = chromeScroller() ? "sheet" : "window";
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const finePointer = matchMedia("(pointer: fine)");
    const moveChrome = () => {
      // Scroll fires far more often than the screen refreshes. Coalesce it into
      // one frame: every read (including the single scrollY read) and the chrome
      // update run in the rAF callback, never in the passive listener itself.
      if (chromeFrame.current) return;
      chromeFrame.current = requestAnimationFrame(() => {
        chromeFrame.current = 0;
        const viewport = window.visualViewport;
        const editing = document.activeElement instanceof HTMLElement && document.activeElement.matches("input,textarea,select,[contenteditable=true]");
        const keyboardOpen = (!!viewport && window.innerHeight - viewport.height > 120) || (matchMedia("(pointer: coarse)").matches && editing);
        const keepVisible = !!document.querySelector("dialog[open]") || keyboardOpen;
        if (keepVisible) chromeHidden.current = false;
        const scroller = chromeScroller();
        const y = scroller ? scroller.scrollTop : window.scrollY;
        const source = scroller ? "sheet" : "window";
        if (source !== chromeSource) {
          chromeSource = source;
          previousY.current = y;
        }
        if (!keepVisible) chromeHidden.current = nextChromeState(chromeHidden.current, previousY.current, y);
        applyChrome(chromeHidden.current && !keepVisible);
        previousY.current = y;
      });
    };
    // Single source of truth for the swiping visual state. Every terminal path
    // (release, cancel, progress back to zero, capture loss, screen change) runs
    // this so the active/previous screens never keep the transform/animation:none
    // overrides after the gesture is over.
    // Release the underline's inline finger-follow styles so the CSS transition
    // carries it from the finger position to the tab the strip now marks selected.
    const clearHomeIndicator = (screen: HTMLElement | null) => {
      const indicator = screen?.querySelector<HTMLElement>(".home-feed-tabs .tab-indicator");
      indicator?.style.removeProperty("transition");
      indicator?.style.removeProperty("transform");
      indicator?.style.removeProperty("width");
    };
    const clearPagerVisuals = (pages: HTMLElement | null) => {
      if (!pages) return;
      for (const pane of pages.querySelectorAll<HTMLElement>(".home-feed-pane")) {
        pane.style.removeProperty("transform");
        pane.style.removeProperty("transition");
        pane.style.removeProperty("opacity");
      }
      delete pages.dataset.paging;
    };
    const resetSwipeVisuals = () => {
      const column = main.current;
      if (!column) return;
      column.classList.remove("edge-swiping", "home-swiping");
      const active = swipe?.active;
      const previous = swipe?.previous;
      active?.style.removeProperty("transform");
      active?.style.removeProperty("opacity");
      previous?.style.removeProperty("transform");
      previous?.style.removeProperty("opacity");
      const pages = swipe?.pages ?? active?.querySelector<HTMLElement>(".home-feed-pages") ?? null;
      clearPagerVisuals(pages);
      clearHomeIndicator(active ?? null);
    };
    const clearSwipe = () => {
      // Reset while the cached nodes are still reachable; after a back the
      // screen cache re-renders and data-active moves to the previous screen.
      resetSwipeVisuals();
      swipe = null;
    };
    const settleHomeIndicator = (screen: HTMLElement | null, target: PaneTarget | null, duration: number) => {
      const indicator = screen?.querySelector<HTMLElement>(".home-feed-tabs .tab-indicator");
      if (!indicator) return;
      indicator.style.transition = `transform ${duration}ms var(--ease-out), width ${duration}ms var(--ease-out)`;
      if (target) {
        indicator.style.transform = `translateX(${target.x}px)`;
        indicator.style.width = `${target.w}px`;
      } else {
        indicator.style.removeProperty("transform");
        indicator.style.removeProperty("width");
      }
    };
    // A fresh pointerdown jumps any in-flight settle to its end state. The end
    // handler is idempotent: it runs once either from transitionend, its timeout,
    // or here, and always clears its own timer and settle registration.
    const finishHomeSettle = () => {
      const settle = homePagerSettle.current;
      if (!settle) return;
      homePagerSettle.current = null;
      settle.finish();
    };
    // Read the live Home tab strip on the active screen: the selected index is
    // what a sideways swipe moves relative to, including with 3+ opt-in tabs.
    const homeTabs = () => {
      const tabs = [...(main.current?.querySelectorAll<HTMLElement>('.screen-motion[data-active="true"] .home-feed-tabs [role="tab"]') ?? [])];
      return { tabs, current: tabs.findIndex(tab => tab.getAttribute("aria-selected") === "true") };
    };
    const clearBackFrom = (screen: HTMLElement) => {
      screen.style.removeProperty("--back-from");
      screen.style.removeProperty("animation-duration");
    };
    // On a committed back swipe the revealed screen only becomes data-active
    // after the back click re-renders ScreenCache. Keep its parallax offset
    // until then, and let it glide to rest over the same time as the outgoing
    // post instead of being stripped to identity in a single frame.
    const settleRevealedScreen = (screen: HTMLElement, duration: number) => {
      const finish = () => {
        screen.style.removeProperty("transform");
        screen.style.removeProperty("opacity");
      };
      let frames = 0;
      const waitForActive = () => {
        if (screen.dataset.active === "true") {
          screen.style.transitionDuration = `${duration}ms`;
          finish();
          setTimeout(() => {
            // A rapid second swipe may have installed a new duration already.
            if (screen.style.transitionDuration === `${duration}ms`) screen.style.removeProperty("transition-duration");
          }, duration + 50);
          return;
        }
        if (++frames >= 40) {
          // No activation observed; fall back to the old immediate reset.
          finish();
          return;
        }
        requestAnimationFrame(waitForActive);
      };
      requestAnimationFrame(waitForActive);
    };
    const swipeScreens = () => {
      if (!swipe) return null;
      if (swipe.active === undefined) {
        const column = main.current;
        swipe.active = column?.querySelector<HTMLElement>('.screen-motion[data-active="true"]') ?? null;
        swipe.previous = column?.querySelector<HTMLElement>('.screen-motion[data-previous="true"]') ?? null;
      }
      return swipe;
    };
    // Pull-to-refresh: the top bar stays put while the tabs and feed follow
    // the finger with resistance. The wordmark's Geist x stays grey while
    // pulling, then loops `\` then `/` in orange while the refresh runs.
    const pullMark = () => document.querySelector<HTMLElement>(".mobile-topbar .hacx-mark");
    const resetPullVisuals = () => {
      const mark = pullMark();
      mark?.style.removeProperty("transform");
      mark?.style.removeProperty("--slash");
      mark?.style.removeProperty("--backslash");
      const active = pullActive ?? main.current?.querySelector<HTMLElement>('.screen-motion[data-active="true"]');
      // A horizontal Home swipe may own the active screen's transform.
      if (active?.style.transform.startsWith("translateY(")) active.style.removeProperty("transform");
    };
    const setPullVisuals = (content: number, progress: number) => {
      const mark = pullMark();
      if (mark) {
        mark.style.transform = `translateY(${(progress * 8).toFixed(2)}px)`;
      }
      if (pullActive === undefined) pullActive = main.current?.querySelector<HTMLElement>('.screen-motion[data-active="true"]') ?? null;
      if (pullActive) pullActive.style.transform = `translateY(${content}px)`;
    };
    const clearPull = () => {
      pull = null;
      main.current?.classList.remove("pulling");
      if (!refreshing) {
        resetPullVisuals();
        pullActive = undefined;
      }
    };
    const excludedEdgeTarget = (target: EventTarget | null) => {
      if (!(target instanceof Element)) return true;
      if (target.closest("input,textarea,select,[contenteditable=true],pre,code")) return true;
      // A tab pager past its first tab pages back first (X profile tabs), from
      // anywhere on the screen; only from its first tab is a right swipe a
      // back swipe. The bottom nav and the FAB keep their own touches.
      if (main.current?.querySelector('.screen-motion[data-active="true"] .tab-pager:not([data-at-start="true"])')) return true;
      if (target.closest(".mobile-nav, .mobile-compose")) return true;
      for (let element: Element | null = target; element && element !== main.current; element = element.parentElement) {
        const style = getComputedStyle(element);
        if (/(auto|scroll)/.test(style.overflowX) && element.scrollWidth > element.clientWidth) return true;
      }
      return false;
    };
    const down = (event: GesturePoint) => {
      // A fresh touch owns the screen now: jump any in-flight Home pager settle
      // to its end state so two gestures never stack on the same panes.
      finishHomeSettle();
      // Overlays own their gestures: the drawer, the in-app browser, menu
      // sheets, dialogs (composer) and the media viewer never page the screen
      // underneath.
      if (drawerOpenRef.current || (event.target instanceof Element && event.target.closest(".side-drawer-layer, .web-sheet-layer, .menu-sheet, .menu-sheet-backdrop, dialog, .x-viewer")) || finePointer.matches) return;
      // t151u: back swipes start anywhere on a pushed screen (X). A 20px edge
      // zone sits inside Android's system back-gesture area, so on a real
      // phone the OS took the swipe and Hacx never saw it.
      const pushed = !isRootScreen(view.screen);
      if ((pushed || view.screen === "home") && !excludedEdgeTarget(event.target)) {
        // A release can cut the outgoing animation short; do not let a stale
        // start offset survive into the next drag.
        for (const screen of main.current?.querySelectorAll<HTMLElement>(".screen-motion") ?? []) {
          clearBackFrom(screen);
          screen.style.removeProperty("transition-duration");
        }
        swipe = { back: pushed, start: { x: event.clientX, y: event.clientY, time: event.timeStamp }, current: { x: event.clientX, y: event.clientY, time: event.timeStamp }, samples: [{ x: event.clientX, t: event.timeStamp }] };
      }
    };
    const move = (event: GesturePoint) => {
      if (!swipe) return;
      swipe.current = { x: event.clientX, y: event.clientY, time: event.timeStamp };
      if (swipe.samples) {
        swipe.samples.push({ x: event.clientX, t: event.timeStamp });
        if (swipe.samples.length > 16) swipe.samples.shift();
      }
      if (swipe.back) {
        if (shouldAbandonEdgeSwipe(swipe)) {
          clearSwipe();
          return;
        }
        const progress = edgeSwipeProgress(swipe, innerWidth, reduced.matches);
        if (progress) {
          const column = main.current;
          const screens = swipeScreens();
          if (column && !column.classList.contains("edge-swiping")) column.classList.add("edge-swiping");
          if (screens?.active) screens.active.style.transform = `translateX(${progress}px)`;
          if (screens?.previous) {
            screens.previous.style.transform = `translateX(calc(-30% + ${progress * 0.3}px))`;
            screens.previous.style.opacity = String(Math.min(1, 0.7 + progress / innerWidth * 0.3));
          }
        } else {
          // Dragged back to the start (or beyond): no swipe progress to show.
          resetSwipeVisuals();
        }
      } else if (view.screen === "home" && Math.abs(swipe.current.x - swipe.start.x) > 10 && Math.abs(swipe.current.x - swipe.start.x) > Math.abs(swipe.current.y - swipe.start.y)) {
        const column = main.current;
        const screens = swipeScreens();
        const screen = screens?.active ?? null;
        const dx = swipe.current.x - swipe.start.x;
        if (column && !column.classList.contains("home-swiping")) column.classList.add("home-swiping");
        if (!swipe.pages && screen) {
          const pages = screen.querySelector<HTMLElement>(".home-feed-pages");
          if (!pages) return;
          // One width read per gesture; frames only write transforms.
          swipe.pages = pages;
          swipe.width = pages.getBoundingClientRect().width;
        }
        const pages = swipe.pages;
        const width = swipe.width ?? 0;
        if (!pages || !width) return;
        if (!swipe.pager) {
          const { tabs, current } = homeTabs();
          if (current < 0 || !tabs[current]) return;
          const target = homeSwipeTarget(current, tabs.length, dx);
          const wantedFeed = target === null ? null : tabs[target]?.dataset.feed ?? null;
          const currentPane = pages.querySelector<HTMLElement>('.home-feed-pane[data-pane="current"]');
          const neighbour = wantedFeed
            ? [...pages.querySelectorAll<HTMLElement>('.home-feed-pane[data-pane="next"], .home-feed-pane[data-pane="prev"]')]
                .find((pane) => pane.dataset.feed === wantedFeed) ?? null
            : null;
          const strip = screen?.querySelector<HTMLElement>(".home-feed-tabs");
          swipe.pager = {
            tabs, current, target, currentPane, neighbour,
            saved: Number(currentPane?.dataset.scrollY ?? 0),
            targetSaved: Number(neighbour?.dataset.scrollY ?? 0),
            yTarget: window.scrollY - Number(neighbour?.dataset.scrollY ?? 0),
            from: strip ? measureTab(strip, tabs[current]) : null,
            to: target !== null && strip ? measureTab(strip, tabs[target]) : null,
          };
          // Reveal only the pane being paged in; the opposite neighbour stays
          // hidden so it cannot show through beside the moving current pane.
          if (neighbour && !reduced.matches) pages.dataset.paging = neighbour.dataset.pane === "prev" ? "prev" : "next";
        }
        const pager = swipe.pager;
        if (!reduced.matches) {
          if (pager.neighbour && pager.target !== null) {
            // Left: current dx, neighbour dx + w. Right: current dx,
            // neighbour dx - w. Both track the finger 1:1.
            const x = dx + (dx < 0 ? width : -width);
            pager.currentPane?.style.setProperty("transform", `translate3d(${dx}px, 0, 0)`);
            pager.neighbour.style.setProperty("transform", `translate3d(${x}px, ${pager.yTarget}px, 0)`);
          } else {
            // At the first/last tab there is no destination: resist the finger.
            pager.currentPane?.style.setProperty("transform", `translate3d(${rubberBand(dx)}px, 0, 0)`);
          }
        }
        // The underline still follows the finger between the two tab labels.
        if (pager.from && pager.to) {
          const strip = screen?.querySelector<HTMLElement>(".home-feed-tabs");
          const indicator = strip?.querySelector<HTMLElement>(".tab-indicator");
          if (strip && indicator) {
            const a = pager.from, b = pager.to;
            const p = Math.min(1, Math.abs(dx) / innerWidth);
            indicator.style.transition = "none";
            indicator.style.transform = `translateX(${a.x + (b.x - a.x) * p}px)`;
            indicator.style.width = `${a.w + (b.w - a.w) * p}px`;
          }
        }
      } else if (Math.abs(swipe.current.x - swipe.start.x) > Math.abs(swipe.current.y - swipe.start.y)) clearSwipe();
    };
    const up = (event: GesturePoint) => {
      if (!swipe) return;
      swipe.current = { x: event.clientX, y: event.clientY, time: event.timeStamp };
      swipe.samples?.push({ x: event.clientX, t: event.timeStamp });
      const startX = swipe.start.x;
      try {
        if (!isRootScreen(view.screen) && swipe.back && shouldNavigateBack(swipe, innerWidth, swipeVelocity(swipe.samples ?? [], event.timeStamp))) {
          const progress = edgeSwipeProgress(swipe, innerWidth, reduced.matches);
          const screens = swipeScreens();
          const active = screens?.active;
          const previous = screens?.previous;
          const settleMs = Math.round(200 * (1 - progress / innerWidth)) + 80;
          if (active) {
            // Continue the back slide from where the finger let go instead of
            // snapping to translateX(0) first; the remaining distance takes
            // proportionally less time. The revealed screen uses the same value.
            active.style.setProperty("--back-from", `${progress}px`);
            // r23: a finger-driven Back keeps its horizontal settle; only a
            // button/browser Back plays the post close fade.
            active.dataset.swipeBack = "true";
            active.style.animationDuration = `${settleMs}ms`;
            active.style.removeProperty("transform");
            const clearWhenDone = (animation: AnimationEvent) => {
              if (animation.target !== active || animation.animationName !== "screen-back-out-from") return;
              clearBackFrom(active);
              active.removeEventListener("animationend", clearWhenDone);
            };
            active.addEventListener("animationend", clearWhenDone);
          }
          // clearSwipe() must not strip the revealed screen's parallax offset;
          // settleRevealedScreen hands it to the CSS transition instead.
          if (swipe) swipe.previous = null;
          // The finger already parked the revealed screen; it must not also
          // play the button-back parallax (r22 .screen-motion pop rule).
          // ScreenCache clears the mark on the next navigation, so removing it
          // never restarts the animation on a screen at rest.
          if (previous) previous.dataset.swipeSettle = "true";
          const back = main.current?.querySelector<HTMLButtonElement>("button[data-back]");
          if (back) back.click();
          else history.back();
          if (previous) settleRevealedScreen(previous, settleMs);
        } else if (view.screen === "home" && Math.abs(swipe.current.x - startX) > 10 && Math.abs(swipe.current.x - swipe.start.x) > Math.abs(swipe.current.y - swipe.start.y)) {
          const dx = swipe.current.x - startX;
          const pager = swipe.pager;
          const pages = swipe.pages;
          const screen = swipe.active ?? null;
          const width = swipe.width ?? innerWidth;
          const targetTab = pager?.target === null || pager?.target === undefined ? null : pager.tabs[pager.target] ?? null;
          const velocity = swipeVelocity(swipe.samples ?? [], event.timeStamp);
          // Reduced motion switches tab without a pane animation, so it needs
          // no mounted neighbour; the slide/spring paths do.
          const hasTarget = !!targetTab && (reduced.matches || !!pager?.neighbour);
          const decision = pagerDecision(dx, width, velocity, hasTarget);
          // X: past the first tab, a right swipe opens the side drawer instead
          // of rubber-banding into nothing.
          if (!targetTab && pager?.current === 0 && dx > 0 && (dx > width * 0.25 || velocity > 0.3)) {
            pager.currentPane?.style.removeProperty("transform");
            clearPagerVisuals(pages ?? null);
            clearHomeIndicator(screen);
            setDrawerOpen(true);
            return;
          }
          // The neighbour pane mounts shortly after Home opens. Before then
          // there is nothing to slide, so a committed drag switches tabs through
          // the tap path, which slides the new pane in over the retained current
          // one. Clear the dragged pane's inline transform so it springs back.
          if (!reduced.matches && targetTab && !pager?.neighbour && pagerDecision(dx, width, velocity, true).commit) {
            pager?.currentPane?.style.removeProperty("transform");
            clearHomeIndicator(screen);
            targetTab.click();
            return;
          }
          if (reduced.matches) {
            // Reduced motion: the drag moved no panes, so there is nothing to
            // settle. Past the distance threshold, switch with a plain fade.
            if (decision.commit) {
              if (pages) pages.dataset.pagerCommit = "1";
              targetTab?.click();
            }
            clearPagerVisuals(pages ?? null);
            clearHomeIndicator(screen);
            return;
          }
          if (!pager || !pages || !pager.currentPane) return;
          const currentPane = pager.currentPane;
          const neighbour = pager.neighbour;
          let timer = 0;
          let finished = false;
          const clearSettle = () => {
            clearTimeout(timer);
            neighbour?.removeEventListener("transitionend", onTransitionEnd);
            homePagerSettle.current = null;
          };
          const onTransitionEnd = (event: TransitionEvent) => {
            if (event.target !== neighbour || event.propertyName !== "transform") return;
            finish();
          };
          const finish = () => {
            if (finished) return;
            finished = true;
            clearSettle();
            if (decision.commit) {
              // The neighbour has reached the current tab's origin: hand over
              // to HomeFeed, which restores this tab's scroll before paint.
              pages.dataset.pagerCommit = "1";
              targetTab?.click();
              clearHomeIndicator(screen);
            } else {
              clearPagerVisuals(pages);
              clearHomeIndicator(screen);
            }
          };
          settleHomeIndicator(screen, decision.commit ? pager.to ?? pager.from : pager.from ?? pager.to, decision.duration);
          currentPane.style.setProperty("transition", `transform ${decision.duration}ms var(--ease-out)`);
          if (neighbour) neighbour.style.setProperty("transition", `transform ${decision.duration}ms var(--ease-out)`);
          // Flush the dragged (or rubber-banded) positions before writing the
          // end state so the transition starts exactly where the finger left it.
          void pages.offsetWidth;
          currentPane.style.setProperty("transform", `translate3d(${decision.commit ? decision.dir * width : 0}px, 0, 0)`);
          if (neighbour) {
            neighbour.style.setProperty("transform", `translate3d(${decision.commit ? 0 : -decision.dir * width}px, ${pager.yTarget}px, 0)`);
            neighbour.addEventListener("transitionend", onTransitionEnd);
          }
          timer = window.setTimeout(finish, decision.duration + 50);
          homePagerSettle.current = { finish };
          // clearSwipe() in finally must not strip the settle visuals: the
          // finish handler owns both panes and the underline from here on.
          swipe.active = null;
          swipe.pages = null;
        }
      } finally {
        // Below the threshold, removing the swiping visuals lets the active
        // screen spring back via the CSS transform transition. Past the
        // threshold the back click already changes screens; either way the
        // inline progress variables and class must not outlive the gesture.
        clearSwipe();
      }
    };
    // A vertical pull keeps receiving touch events after the browser cancels the
    // pointer for scroll takeover; touchcancel is what resets the pull.
    const cancel = () => clearSwipe();
    const suppressSwipeClick = (event: MouseEvent) => {
      if (event.detail > 0 && !swipe && main.current?.classList.contains("suppress-edge-click")) {
        main.current.classList.remove("suppress-edge-click");
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const clickAfterEdgeSwipe = (event: GesturePoint) => {
      if (swipe?.back && swipe.current.x - swipe.start.x > 10 && Math.abs(swipe.current.y - swipe.start.y) <= swipe.current.x - swipe.start.x) main.current?.classList.add("suppress-edge-click");
    };
    const touchStart = (event: TouchEvent) => {
      if (refreshing || drawerOpenRef.current || (event.target instanceof Element && event.target.closest(".side-drawer-layer")) || view.screen !== "home" || event.touches.length !== 1) return;
      const touch = event.touches[0];
      const started = startPullRefresh(touch.clientX, touch.clientY, window.scrollY <= 2);
      if (started) {
        pull = started;
        pullActive = undefined;
      }
    };
    const touchMove = (event: TouchEvent) => {
      if (!pull || event.touches.length !== 1) return;
      const touch = event.touches[0];
      const moved = movePullRefresh(pull, touch.clientX, touch.clientY, window.scrollY <= 2);
      if (!moved) {
        clearPull();
        return;
      }
      pull = moved;
      const visuals = pullVisuals(pull.distance);
      main.current?.classList.add("pulling");
      setPullVisuals(visuals.content, visuals.progress);
    };
    const touchEnd = () => {
      if (finishPullRefresh(pull)) {
        refreshing = true;
        clearPull();
        main.current?.classList.add("pull-refreshing");
        pullMark()?.classList.add("is-refreshing");
        // Release: the logo settles back and pulses, the feed snaps home.
        resetPullVisuals();
        dispatchEvent(new CustomEvent("hacx-refresh-feed", { detail: { feed } }));
      } else {
        clearPull();
      }
    };
    const touchCancel = () => {
      // A canceled touch can end an edge/home swipe without a pointerup.
      clearSwipe();
      clearPull();
    };
    const refreshComplete = (event: Event) => {
      if ((event as CustomEvent<{ feed?: string }>).detail?.feed !== feed) return;
      refreshing = false;
      main.current?.classList.remove("pull-refreshing");
      pullMark()?.classList.remove("is-refreshing");
      clearPull();
    };
    const refreshChrome = () => moveChrome();
    // A sheet opening (customize tabs today, others later) keeps the chrome
    // visible without touching the scroll tracker directly.
    addEventListener("hacx-chrome-expand", expandChrome);
    document.addEventListener("scroll", moveChrome, { passive: true, capture: true });
    addEventListener("resize", refreshChrome, { passive: true });
    window.visualViewport?.addEventListener("resize", refreshChrome, { passive: true });
    document.addEventListener("focusin", refreshChrome);
    document.addEventListener("focusout", refreshChrome);
    document.addEventListener("touchstart", touchStart, { passive: true });
    document.addEventListener("touchmove", touchMove, { passive: true });
    document.addEventListener("touchend", touchEnd, { passive: true });
    document.addEventListener("touchcancel", touchCancel, { passive: true });
    addEventListener("hacx-feed-refreshed", refreshComplete);
    // t154u: Touch Events, not Pointer Events (lib/touch-gesture.ts): Android
    // Chrome cancels a touch pointer as soon as it claims the gesture, which
    // killed the Home pager and back swipe mid-drag on real phones.
    const unbindTouch = bindTouchGesture(window, {
      down,
      move,
      up: point => { clickAfterEdgeSwipe(point); up(point); },
      cancel,
    });
    addEventListener("click", suppressSwipeClick, { capture: true });
    moveChrome();
    return () => {
      if (chromeFrame.current) cancelAnimationFrame(chromeFrame.current);
      chromeFrame.current = 0;
      removeEventListener("hacx-chrome-expand", expandChrome);
      document.removeEventListener("scroll", moveChrome, true);
      removeEventListener("resize", refreshChrome);
      window.visualViewport?.removeEventListener("resize", refreshChrome);
      document.removeEventListener("focusin", refreshChrome);
      document.removeEventListener("focusout", refreshChrome);
      document.removeEventListener("touchstart", touchStart);
      document.removeEventListener("touchmove", touchMove);
      document.removeEventListener("touchend", touchEnd);
      document.removeEventListener("touchcancel", touchCancel);
      removeEventListener("hacx-feed-refreshed", refreshComplete);
      unbindTouch();
      removeEventListener("click", suppressSwipeClick, true);
      clearSwipe();
    };
  }, [view.screen, feed, applyChrome, expandChrome]);
  const openComposer = useCallback(() => { void import("@/components/dialogs"); setComposer({}); }, []);
  const notice = useCallback((s: string, action?: { label: string; undo: () => void }) => setToast({ message: s, action, id: Date.now() + Math.random() }), []);
  // A capture-phase listener runs before React's delegated onClick, so the
  // tracker holds the detail of the click that actually invokes goBack. The
  // marker expires in a macrotask (setTimeout 0) after the whole click dispatch,
  // not a microtask between listener callbacks: a double click elsewhere cannot
  // poison a back triggered later without a click.
  useEffect(() => {
    const captureClick = (event: MouseEvent) => backClick.current.record(event.detail);
    addEventListener("click", captureClick, true);
    return () => removeEventListener("click", captureClick, true);
  }, []);
  const nav = useCallback((v: View, options?: { focus?: boolean; replace?: boolean; motion?: "none" }) => {
    // A fresh in-app navigation makes any outstanding optimistic-back pops
    // stale; their popstates must no longer be swallowed.
    warmScreen(v.screen);
    ignoredPops.current.clear();
    if (options?.motion === "none") forceNextScreenDirection("none");
    applyChrome(false, v.screen === "post");
    previousY.current = window.scrollY;
    if (v.screen === "home") {
      const selected = v.feed || lastHomeFeed.current;
      v = { ...v, feed: selected };
      lastHomeFeed.current = selected;
      setFeed(selected);
      rememberHomeFeed(selected);
    }
    if (v.screen === "explore") {
      const state = exploreSearchState({ ...lastExploreState.current, ...v, q: v.q === undefined ? lastSearch.current : v.q });
      v = { ...v, ...state };
      lastSearch.current = state.q;
      lastExploreState.current = state;
    }
    if (v.screen === "find") {
      const remembered = lastFindState.current;
      const state = findState({
        q: v.q === undefined ? remembered.q : v.q,
        tab: v.tab === undefined && v.q === undefined ? remembered.tab : v.tab,
      });
      v = { ...v, ...state };
      if (!state.tab) delete v.tab;
      lastFindState.current = state;
    }
    if (currentEntry.current) {
      const pos = captureScroll(main.current);
      // Entry key is used by pop/back; view URL is used when the same tab is
      // opened again from the navigation island (a new history entry).
      positions.current[currentEntry.current.key] = pos;
      if (currentView.current) positions.current[viewURL(currentView.current)] = pos;
      writeNavigationSnapshot(sessionStorage, positions.current);
    }
    const index = (currentEntry.current?.index || 0) + (options?.replace ? 0 : 1);
    const state = stampEntry(history.state, index);
    if (options?.replace) history.replaceState(state, "", viewURL(v));
    else history.pushState(state, "", viewURL(v));
    const nextEntry = hacxEntry(state);
    if (nextEntry && currentEntry.current) {
      // A replace inherits the old entry's back target; a push points back at
      // the view we are leaving. Bound the map so long sessions stay small.
      backTargets.current[nextEntry.key] = options?.replace
        ? (backTargets.current[currentEntry.current.key] || { view: currentView.current, entry: currentEntry.current })
        : { view: currentView.current, entry: currentEntry.current };
      const keys = Object.keys(backTargets.current);
      if (keys.length > 40) delete backTargets.current[keys[0]];
    }
    currentEntry.current = nextEntry;
    currentView.current = v;
    setView(v);
    setMenu(false);
    requestAnimationFrame(() => {
      if (viewURL(currentView.current) !== viewURL(v)) return;
      restoreScroll(main.current, positions.current[viewURL(v)]);
      previousY.current = window.scrollY;
      if (options?.focus !== false) main.current?.focus({ preventScroll: true });
    });
  }, [applyChrome]);
  // Shared view application for browser pops and in-app back navigation, so
  // both restore feed/search state and the active screen identically.
  const restoreView = useCallback((source: View) => {
    warmScreen(source.screen);
    const v = { ...source };
    if (v.screen === "home") {
      v.feed = v.feed || lastHomeFeed.current;
      lastHomeFeed.current = v.feed;
      setFeed(v.feed);
      rememberHomeFeed(v.feed);
    }
    if (v.screen === "explore") {
      const state = exploreSearchState(v);
      Object.assign(v, state);
      lastSearch.current = state.q;
      lastExploreState.current = state;
    }
    if (v.screen === "find") {
      const state = findState(v);
      delete v.tab;
      Object.assign(v, state);
      lastFindState.current = state;
    }
    currentView.current = v;
    setView(v);
    requestAnimationFrame(() => {
      restoreScroll(main.current, positions.current[currentEntry.current?.key || ""]);
      previousY.current = window.scrollY;
      main.current?.focus({ preventScroll: true });
    });
  }, []);
  // Every route change — in-app nav, Go back, browser Back/Forward, swipe-back —
  // ends in a setView. Show the full chrome again (the topbar remounts on the
  // tab screens) and rebaseline the tracker before the restore scroll fires, so
  // returning to a retained position does not immediately collapse the header.
  // Screen-specific chrome (X): Home's nav slides off on scroll, a post's nav
  // collapses beside the reply bar. CSS keys off :root[data-screen].
  useLayoutEffect(() => {
    document.documentElement.dataset.screen = view.screen;
  }, [view.screen]);
  const analyticsScreen = useRef(false);
  useEffect(() => {
    bootAnalytics();
  }, []);
  useEffect(() => {
    if (!analyticsScreen.current) {
      analyticsScreen.current = true;
      return;
    }
    if (view.screen === "post") track("post_open");
    else if (view.screen === "reader") track("article_open");
    else if (
      view.screen === "home" ||
      view.screen === "explore" ||
      view.screen === "find" ||
      view.screen === "notifications" ||
      view.screen === "bookmarks" ||
      view.screen === "profile"
    )
      track("tab_switch");
  }, [view.screen, view.screen === "post" || view.screen === "reader" ? view.id : 0]);
  useLayoutEffect(() => {
    applyChrome(false);
    previousY.current = window.scrollY;
  }, [viewURL(view), applyChrome]);
  async function sync(u: { id: string }, importGuest = false) {
    const epoch = sessionEpoch.current;
    const remote = await syncAccount(u.id, importGuest);
    if (sessionEpoch.current !== epoch || currentUser.current?.id !== u.id) return;
    setSaved(remote.saved);
    if (Object.keys(remote.preferences).length)
      setPrefs(previous => ({ ...normalizePreferences(remote.preferences), notifications: previous.notifications }));
  }
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const wantsLogin = params.get("login") === "1";
    let initial = viewFromURL();
    positions.current = readNavigationSnapshot(sessionStorage).entries;
    let entry = hacxEntry(history.state);
    if (!entry) {
      const state = stampEntry(history.state, 0);
      history.replaceState(state, "", location.href);
      entry = hacxEntry(state);
    }
    currentEntry.current = entry;
    if (initial.screen === "home") {
      const selected = initial.feed || rememberedHomeFeed() || initialFeed;
      initial = { ...initial, feed: selected };
      lastHomeFeed.current = selected;
      setFeed(selected);
      rememberHomeFeed(selected);
      history.replaceState(stampEntry(history.state, entry?.index || 0, entry?.key), "", viewURL(initial));
    } else if (wantsLogin) {
      history.replaceState(stampEntry(history.state, entry?.index || 0, entry?.key), "", viewURL(initial));
    }
    if (initial.screen === "find") lastFindState.current = findState(initial);
    setView(initial);
    currentView.current = initial;
    requestAnimationFrame(() => restoreScroll(main.current, positions.current[currentEntry.current?.key || ""]));
    setPrefs(normalizePreferences(stored("hacx-preferences", defaults)));
    const previous = stored<{ id: string } | null>("hacx-identity", null);
    if (previous) {
      setUser(previous);
      setSaved(stored(`hacx-library-${previous.id}`, []));
    } else setSaved(stored("hacx-library-guest", []));
    saveLocal(START_SEEN_KEY, true);
    rememberStartSeen();
    document.documentElement.dataset.hydrated = "1";
    if (wantsLogin && !previous) {
      void import("@/components/dialogs");
      setLogin(true);
    }
    setOnline(navigator.onLine);
    setReady(true);
    const epoch = sessionEpoch.current;
    void (async () => {
        const pushRevision = await capturePushRevision();
        const d = await api<{ user: { id: string } | null }>("/api/account");
        if (sessionEpoch.current !== epoch) return;
        await reconcilePushIdentity(d.user?.id || null, pushRevision);
        if (sessionEpoch.current !== epoch) return;
        currentUser.current = d.user;
        setUser(d.user);
        saveLocal("hacx-identity", d.user);
        if (previous?.id !== d.user?.id) {
          if (previous) {
            setNotes(undefined);
            // Find's inbox is account-private: never resume a previous
            // account's remembered Find tab or query.
            lastFindState.current = findState();
          }
          // Change libraries in the same render as the owner. Otherwise the
          // persistence effect can write a stale account's data into Guest.
          setSaved(stored(`hacx-library-${d.user?.id || "guest"}`, []));
        }
        if (d.user) await sync(d.user);
      })()
      .catch(() => {});
    const previousRestoration = history.scrollRestoration;
    history.scrollRestoration = "manual";
    const applyPop = (event: PopStateEvent) => {
      if (location.pathname !== FEED_PATH) return;
      const state = stateForPop(event.state);
      if (state !== event.state) history.replaceState(state, "", location.href);
      currentEntry.current = hacxEntry(state);
      restoreView(viewFromURL());
    };
    const pop = createPopstateCoalescer(
      () => {
        if (currentEntry.current) {
          positions.current[currentEntry.current.key] = captureScroll(main.current);
          writeNavigationSnapshot(sessionStorage, positions.current);
        }
      }, requestAnimationFrame, applyPop,
    );
    const handlePop = (event: PopStateEvent) => {
      if (location.pathname !== FEED_PATH) return;
      event.stopImmediatePropagation();
      // A pop while the in-app browser is open is its own history entry closing
      // (OS/Back button or our close control). Keep the underlying view intact.
      if (webSheetRef.current || webSheetClosing.current) {
        webSheetClosing.current = false;
        if (webSheetRef.current) setWebSheet(null);
        // Resync the history entry to the destination (usually Home) without
        // touching the underlying view or its scroll position.
        const state = stateForPop(event.state);
        if (state !== event.state) history.replaceState(state, "", location.href);
        currentEntry.current = hacxEntry(state);
        return;
      }
      // An in-app back already applied this destination synchronously. Consume
      // its popstate by key whenever WebKit delivers it (possibly long after,
      // and after a second back) so a late pop cannot re-apply an older view.
      // Every other traversal — including Forward — follows the normal path.
      if (ignoredPops.current.consumePop(hacxEntry(event.state)?.key)) return;
      pop(event);
    };
    const on = () => setOnline(true),
      off = () => setOnline(false),
      install = (e: Event) => {
        e.preventDefault();
        setInstallEvent(e as Event & { prompt: () => Promise<void> });
      };
    addEventListener("popstate", handlePop as EventListener, true);
    addEventListener("online", on);
    addEventListener("offline", off);
    addEventListener("beforeinstallprompt", install);
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production")
      void navigator.serviceWorker.register("/sw.js", { type: "module", updateViaCache: "none" }).catch(() => {});
    return () => {
      history.scrollRestoration = previousRestoration;
      removeEventListener("popstate", handlePop as EventListener, true);
      removeEventListener("online", on);
      removeEventListener("offline", off);
      removeEventListener("beforeinstallprompt", install);
    };
  }, []);
  // In-app back controls prefer the retained destination so WebKit/Safari does
  // not leave the URL back but the detail screen still rendered: the view is
  // applied synchronously, history.back() runs for native forward, and that
  // destination's popstate is consumed whenever it arrives. The source entry is
  // the app's own currentEntry, not the browser's history.state — WebKit keeps
  // history.state stale until a late popstate, which would otherwise make a
  // second deliberate back resolve the entry we just left and look like a no-op.
  // A real double click (MouseEvent.detail > 1) alone is suppressed; separate
  // Go backs, keyboard activation, swipes, and programmatic calls all proceed.
  const goBack = useCallback((fallback?: View) => {
    if (isRepeatBackClick(backClick.current.consume())) return;

    const entry = currentEntry.current ?? hacxEntry(history.state);
    const target = resolveBackTarget(entry, backTargets.current);
    if (!target) {
      // No retained destination (e.g. after a reload on a deep entry): let the
      // browser's pop restore the view, or replace a first entry with Home.
      backPolicy({ hacx: entry }, () => history.back(), () => nav(fallback || { screen: "home" }, { replace: true }));
      return;
    }
    if (currentEntry.current) {
      positions.current[currentEntry.current.key] = captureScroll(main.current);
      writeNavigationSnapshot(sessionStorage, positions.current);
    }
    ignoredPops.current.arm(target.entry?.key ?? null);
    history.back();
    currentEntry.current = target.entry;
    restoreView(target.view);
  }, [nav, restoreView]);
  // The browser sheet is an overlay, not a screen. Its push adds a history
  // entry with a marker so Android/OS Back closes only the sheet; the pop is
  // consumed before it can change the underlying view or scroll position.
  const openWeb = useCallback((item: Item, opener?: HTMLElement | null) => {
    if (!safeUrl(item.url)) return;
    void import("@/components/web-sheet");
    webSheetClosing.current = false;
    // Register the overlay as a real history entry so a later replace (swipe
    // up to the post) keeps Home as the back target, and Android back still
    // closes only the sheet when the post is not opened.
    const index = (currentEntry.current?.index || 0) + 1;
    const state = { ...stampEntry(history.state, index), hacxWebSheet: item.id };
    history.pushState(state, "", location.href);
    const nextEntry = hacxEntry(state);
    if (nextEntry && currentEntry.current) {
      backTargets.current[nextEntry.key] = { view: currentView.current, entry: currentEntry.current };
    }
    currentEntry.current = nextEntry;
    setWebSheet({ id: item.id, item, opener });
  }, []);
  const closeWeb = useCallback(() => {
    if (!webSheetRef.current || webSheetClosing.current) return;
    webSheetClosing.current = true;
    history.back();
    setWebSheet(null);
  }, []);
  useEffect(() => {
    if (!ready) return;
    saveLocal("hacx-preferences", prefs);
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const theme = prefs.theme === "system" ? (mq.matches ? "dark" : "light") : prefs.theme;
      document.documentElement.dataset.theme = theme;
      document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach(meta => {
        // Paint every meta with the resolved theme, ignoring its media query.
        // A forced theme must win on all of them or the browser can paint a
        // status/nav bar of the opposite scheme over the app.
        meta.content = theme === "dark" ? "#000000" : "#ffffff";
      });
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [prefs, ready]);
  useEffect(() => {
    if (ready) saveLocal(`hacx-library-${user?.id || "guest"}`, saved);
  }, [saved, user, ready]);
  useEffect(() => {
    const pushChanged = (event: Event) => {
      if ((event as CustomEvent<{ foregroundOff?: boolean }>).detail?.foregroundOff)
        setPrefs(previous => ({ ...previous, notifications: false }));
    };
    addEventListener("hacx-push-change", pushChanged);
    return () => removeEventListener("hacx-push-change", pushChanged);
  }, []);
  useEffect(() => {
    let request = 0, disposed = false;
    const refreshIdentity = async () => {
      const id = ++request, epoch = sessionEpoch.current;
      try {
        const revision = await capturePushRevision();
        const result = await api<{ user: { id: string } | null }>("/api/account", undefined, true);
        if (disposed || request !== id || sessionEpoch.current !== epoch) return;
        await reconcilePushIdentity(result.user?.id || null, revision);
        if (disposed || request !== id || sessionEpoch.current !== epoch || result.user?.id === currentUser.current?.id) return;
        sessionEpoch.current++;
        currentUser.current = result.user;
        lastFindState.current = findState();
        setUser(result.user); saveLocal("hacx-identity", result.user);
        setVotes({}); setItemUpdates({}); setComposer(null); setNotes(undefined);
        setPrefs(previous => ({ ...previous, notifications: false }));
        setSaved(stored(`hacx-library-${result.user?.id || "guest"}`, []));
        if (result.user) await sync(result.user);
      } catch { /* Retain the current account view while offline; account mutations still verify ownership. */ }
    };
    const storage = (event: StorageEvent) => { if (event.key === "hacx-identity") void refreshIdentity(); };
    const focus = () => { void refreshIdentity(); };
    addEventListener("storage", storage); addEventListener("focus", focus);
    return () => { disposed = true; removeEventListener("storage", storage); removeEventListener("focus", focus); };
  }, []);
  useEffect(() => {
    let pending: string | null = null, expiresAt = 0;
    function key(e: KeyboardEvent) {
      if (isTypingTarget(e.target) || document.querySelector("dialog[open]")) return;
      if (hasShortcutModifier(e)) return;
      const resolved = resolveKey(e.key, pending, Date.now(), expiresAt);
      pending = resolved.pending; expiresAt = resolved.expiresAt;
      if (pending) return;
      const action = resolved.action;
      if (action === "?") { e.preventDefault(); void import("@/components/shortcuts-dialog"); setShortcuts(true); return; }
      if (action === "j" || action === "k") {
        const screen = document.querySelector<HTMLElement>('[data-screen]:not([hidden])');
        const items = [...(screen?.querySelectorAll<HTMLElement>("[data-item-id]") || [])];
        const current = items.indexOf(document.activeElement as HTMLElement);
        const next = Math.max(0, Math.min(items.length - 1, current + (action === "j" ? 1 : -1)));
        if (items[next]) { items[next].tabIndex = 0; items[next].focus({preventScroll:true}); items[next].scrollIntoView({block:"nearest",behavior:"instant"}); }
        return;
      }
      if (["Enter","o","l","r","m","s"].includes(action || "")) {
        const active = document.activeElement as HTMLElement;
        const item = active?.closest<HTMLElement>("[data-item-id]");
        if (action === "Enter" && active !== item && active?.matches("button, a, input, textarea, select, [role='button']")) return;
        const selector = shortcutTargetSelector(action || "");
        const target = selector && item?.querySelector<HTMLElement>(selector);
        if (target) { target.click(); return; }
      }
      if (action === "/") {
        e.preventDefault();
        // Let Explore focus its own input once the screen is active. A timed
        // DOM query races nav()'s main.focus() and can target a retained, inert
        // Explore instance; WebKit drops focus() inside an inert/hidden subtree.
        focusExplore.current++;
        nav({ screen: "explore" }, { focus: false });
      }
      if (action === "n") {
        e.preventDefault();
        if (user) setComposer({});
        else setLogin(true);
      }
      if (action === "h" || action === "home") nav({ screen: "home" });
      if (action === "b" || action === "bookmarks") nav({ screen: "bookmarks" });
      if (action === "explore") nav({ screen: "explore" });
      if (action === "notifications") nav({ screen: "notifications" });
      if (action === "profile") nav(profileDestination(user));
    }
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [nav, user]);
  useEffect(() => {
    const openNotification = (event: MessageEvent) => {
      if (event.data?.type !== "hacx-navigate") return;
      try {
        const url = new URL(event.data.url, location.origin);
        if (url.origin === location.origin) {
          nav(viewFromURL(url.search));
          event.ports[0]?.postMessage("navigated");
        }
      } catch { /* Ignore an invalid notification destination. */ }
    };
    navigator.serviceWorker?.addEventListener("message", openNotification);
    return () => navigator.serviceWorker?.removeEventListener("message", openNotification);
  }, [nav]);
  useEffect(() => {
    if (!user || !prefs.notifications || !("Notification" in window) ||
        Notification.permission !== "granted") return;
    const owner = user.id, controller = new AbortController(), epoch = sessionEpoch.current;
    const key = `hacx-reply-alerts-${owner}`;
    const journal = stored<{ through: number; seen: [number, number][]; background?: boolean } | null>(key, null);
    const now = Math.floor(Date.now() / 1000);
    // Closed-app delivery is separate; a fresh visit establishes a recent baseline.
    const recent = journal && Number.isSafeInteger(journal.through) &&
      journal.through > now - 600 && journal.through <= now;
    let through = recent ? journal.through : now;
    let baseline = !recent || journal?.background === true;
    const seen = new Map<number, number>(Array.isArray(journal?.seen)
      ? journal.seen.filter(entry => Array.isArray(entry) && entry.length === 2 &&
        entry.every(Number.isSafeInteger)) : []);
    let timer: ReturnType<typeof setTimeout>;
    const pauseForPush = () => {
      baseline = true; through = Math.floor(Date.now() / 1000);
      saveLocal(key, { through, seen: [], background: true });
      if (!controller.signal.aborted) timer = setTimeout(() => void check(), 120000);
    };
    const check = async () => {
      try {
        if (await backgroundPushActive(owner)) { pauseForPush(); return; }
        const fresh: Item[] = [];
        let before;
        const after = Math.max(0, through - 300);
        let snapshot = through;
        do {
          const page = await loadNotificationPage(owner, {
            after, before, fresh: true, signal: controller.signal,
          });
          snapshot = page.through;
          for (const item of page.items) {
            if (!seen.has(item.id)) fresh.push(item);
          }
          before = page.next;
        } while (before);
        if (controller.signal.aborted || currentUser.current?.id !== owner || sessionEpoch.current !== epoch) return;
        if (fresh.length && !baseline) {
          const outcome = await deliverForegroundReplies(owner, fresh, async visible => {
            const registration = await navigator.serviceWorker?.getRegistration();
            if (controller.signal.aborted || currentUser.current?.id !== owner || sessionEpoch.current !== epoch || Notification.permission !== "granted") return false;
            const item = visible[0];
            const title = visible.length === 1 ? `${item.by} replied on Hacker News` : `${visible.length} new replies on Hacker News`;
            const url = visible.length === 1 ? viewURL({ screen: "post", id: item.id }) : viewURL({ screen: "notifications" });
            const options = { body: plain(item.text).slice(0, 180), icon: "/icons/icon-192.png", tag: `hacx-replies-${owner}`, data: { url, owner, hacx: true } };
            if (registration) await registration.showNotification(title, options);
            else {
              const notification = new Notification(title, options);
              notification.onclick = () => { window.focus(); nav(visible.length === 1 ? { screen: "post", id: item.id } : { screen: "notifications" }); notification.close(); };
            }
            return true;
          });
          if (outcome === "background") { pauseForPush(); return; }
          if (outcome === "stale") throw new Error("Notification context changed.");
        }
        for (const item of fresh) seen.set(item.id, item.time);
        through = snapshot;
        baseline = false;
        for (const [id, time] of seen) if (time < through - 600) seen.delete(id);
        saveLocal(key, { through, seen: [...seen] });
      } catch { /* Keep the watermark so transient failures are retried. */ }
      if (!controller.signal.aborted) timer = setTimeout(() => void check(), 120000);
    };
    void check();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [user?.id, prefs.notifications, nav]);
  useEffect(() => {
    if (!user) return;
    const reconnect = () => {
      void sync(user).catch(() => {});
    };
    addEventListener("online", reconnect);
    return () => removeEventListener("online", reconnect);
  }, [user]);
  const persist = useCallback(
    (entry: Saved, remove = false) => {
      setSaved((prev) => {
        const next = prev.filter(
          (s) => s.kind !== entry.kind || s.target !== entry.target,
        );
        if (!remove) next.unshift(entry);
        return next.slice(0, 2000);
      });
      if (user) {
        queueSync(user.id, {
          kind: entry.kind,
          target: entry.target,
          data: entry.data,
          remove,
        });
        void flushSyncQueue(user.id).catch(() => {
          if (entry.kind !== "read")
            notice(
              "Saved on this device. Sync will resume when you reconnect.",
            );
        });
      }
    },
    [user, notice],
  );
  const markRead = useCallback(
    (i: Item, scroll?: number) =>
      persist({
        kind: "read",
        target: String(i.id),
        data: {
          ...i,
          scroll:
            scroll ??
            (
              savedRef.current.find(
                (s) => s.kind === "read" && s.target === String(i.id),
              )?.data as { scroll?: number } | undefined
            )?.scroll ??
            0,
        },
        created: Date.now(),
      }),
    [persist],
  );
  function bookmark(i: Item) {
    const target = String(i.id);
    const isBookmark = (entry: Saved) => entry.kind === "bookmark" && entry.target === target;
    const existing = savedRef.current.find(isBookmark);
    if (!existing) {
      track("bookmark");
      persist({ kind: "bookmark", target, data: i, created: Date.now() });
      void read(`/api/hn?action=item&id=${i.id}`).catch(() => {});
      return;
    }
    persist(existing, true);
    const epoch = sessionEpoch.current;
    notice("Bookmark removed", {
      label: "Undo",
      undo: () => {
        if (currentUser.current?.id !== user?.id || sessionEpoch.current !== epoch) return;
        if (!savedRef.current.some(isBookmark)) persist(existing);
      },
    });
  }
  function follow(name: string) {
    const remove = saved.some((s) => s.kind === "follow" && s.target === name);
    persist(
      { kind: "follow", target: name, data: { name }, created: Date.now() },
      remove,
    );
    notice(remove ? `Unfollowed ${name}` : `Following ${name}`);
  }
  function saveSearch(query: string) {
    const entry = savedSearchEntry(query);
    if (!entry) return;
    persist(entry);
    notice("Search saved");
  }
  function removeSearch(target: string) {
    const entry = savedRef.current.find(
      (s) => s.kind === "search" && s.target === target,
    );
    if (!entry) return;
    persist(entry, true);
    notice("Search removed");
  }
  async function vote(i: Item, undo = false) {
    if (!user) {
      setLogin(true);
      return false;
    }
    if (!online) {
      notice("Connect to the internet to vote");
      return false;
    }
    const session = { owner: user.id, epoch: sessionEpoch.current };
    // Optimistic: flip the vote now; confirm or revert when HN answers.
    const previousVote = votes[i.id];
    const baseScore = previousVote?.score ?? i.score;
    setVotes((prev) => ({
      ...prev,
      [i.id]: { liked: !undo, score: typeof baseScore === "number" ? Math.max(0, baseScore + (undo ? -1 : 1)) : baseScore },
    }));
    return voteOrdering.current.runWrite({
      session,
      isCurrent: (expected) => sessionEpoch.current === expected.epoch && currentUser.current?.id === expected.owner,
      run: () => api<{ voted: boolean; score?: number }>(
        "/api/account",
        { action: undo ? "unvote" : "vote", id: i.id, owner: session.owner },
      ),
      item: i.id,
      onSuccess: (result) => {
        setVotes((prev) => ({ ...prev, [i.id]: { liked: result.voted, score: result.score ?? prev[i.id]?.score } }));
      },
      onFailure: (error) => {
        setVotes((prev) => {
          const next = { ...prev };
          if (previousVote) next[i.id] = previousVote;
          else delete next[i.id];
          return next;
        });
        notice((error as Error).message || "Couldn’t update your vote");
      },
    });
  }
  const loadVotes = useCallback(
    (id: number) => {
      if (!user || !navigator.onLine) return;
      const session = { owner: user.id, epoch: sessionEpoch.current };
      void voteOrdering.current.runRead({
        session,
        isCurrent: (expected) => sessionEpoch.current === expected.epoch && currentUser.current?.id === expected.owner,
        run: () => api<{ votes: Record<number, { liked: boolean; score?: number }> }>(
          `/api/account?item=${id}&owner=${encodeURIComponent(session.owner)}`,
        ),
        onSuccess: (d) => setVotes((prev) => ({ ...prev, ...d.votes })),
      });
    },
    [user],
  );
  function compose(item?: Item, quote = false) {
    void import("@/components/dialogs");
    if (!user) {
      setLogin(true);
      return;
    }
    setComposer({ item, quote });
  }
  function update(p: Partial<Preferences>) {
    const next = { ...prefs, ...p };
    setPrefs(next);
    if (user && Object.keys(p).some(key => key !== "notifications")) {
      const { notifications: _localAlerts, ...preferences } = next;
      queueSync(user.id, {
        action: "preferences",
        preferences,
      });
      void flushSyncQueue(user.id).catch(() =>
        notice("Preferences saved here. Sync will resume when you reconnect."),
      );
    }
  }
  async function install() {
    try {
      const { openPwaInstall } = await import("@/lib/pwa-install");
      await openPwaInstall(installEvent);
      setInstallEvent(null);
    } catch {
      if (installEvent) {
        await installEvent.prompt();
        setInstallEvent(null);
      } else setInstallHelp(true);
    }
  }
  async function logout() {
    const owner = user?.id;
    if (!owner) return;
    sessionEpoch.current++;
    setPrefs(previous => ({ ...previous, notifications: false }));
    const pushRevision = await suspendDevicePush(owner).catch(() => undefined);
    try {
      await api("/api/account", { action: "logout", owner });
      void cleanupSuspendedPush(owner, pushRevision).then(() => reconcilePushIdentity(null, pushRevision)).catch(() => {});
      currentUser.current = null;
      lastFindState.current = findState();
      setUser(null);
      setNotes(undefined);
      saveLocal("hacx-identity", null);
      setVotes({});
      setItemUpdates({});
      setSaved(stored("hacx-library-guest", []));
      setMenu(false);
      nav({ screen: "home" });
      notice("Signed out");
    } catch (e) {
      notice((e as Error).message);
    }
  }
  function published(location?: string, parent?: number) {
    setPublicationParent(parent);
    setPublication((n) => n + 1);
    const id = postIdFromLocation(location);
    if (
      id &&
      !(currentView.current.screen === "post" && currentView.current.id === id)
    )
      nav({ screen: "post", id });
  }
  function updated(item: Item, owner: string) {
    if (currentUser.current?.id !== owner) return false;
    const revision = invalidatePublicReads(item.id);
    setItemUpdates(previous => ({ ...previous, [item.id]: { item, revision } }));
    const previous = savedRef.current;
    updateSavedItem(previous, item).forEach((entry, index) => {
      if (entry !== previous[index]) persist(entry);
    });
    return true;
  }
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  useEffect(() => {
    // Stagger idle pre-warming after initial render settles so background chunk
    // fetches never contend with hydration or early gestures.
    let cancelled = false;
    let timer = 0;
    let idleId = 0;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const next = (index: number) => {
      if (cancelled || index >= SECONDARY_CHUNKS.length) return;
      const run = () => {
        if (cancelled) return;
        void SECONDARY_CHUNKS[index]().catch(() => {}).finally(() => {
          if (!cancelled) timer = window.setTimeout(() => next(index + 1), 150);
        });
      };
      if (win.requestIdleCallback) idleId = win.requestIdleCallback(run, { timeout: 2000 });
      else run();
    };
    timer = window.setTimeout(() => next(0), 3500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (idleId && win.cancelIdleCallback) win.cancelIdleCallback(idleId);
    };
  }, []);
  // r21: popovers and dialogs animate out instead of vanishing.
  useEffect(() => installExitGhosts(), []);
  const openFeedback = useCallback(() => {
    void import("@/components/feedback-dialog");
    setMoreOpen(false);
    setFeedbackOpen(true);
  }, []);
  const ctx: AppContext = {
    publication,
    publicationParent,
    itemUpdates,
    updated,
    published,
    user,
    saved,
    prefs,
    update,
    votes,
    loadVotes,
    nav,
    goBack,
    openWeb,
    openFeedback,
    openNotes: ready ? (story, title, opener) => setNotes({ story, title, opener, owner: user?.id }) : undefined,
    notice,
    login: () => { void import("@/components/dialogs"); setLogin(true); },
    bookmark,
    follow,
    togglePerson(name: string) {
      if (!user) return setLogin(true);
      const list = saved.filter(entry => entry.kind === "person");
      const existing = list.find(entry => entry.target === name);
      if (!existing && list.length >= 100) return notice("Remove someone first. You can save up to 100 people.");
      persist(existing ?? { kind: "person", target: name, data: {}, created: Date.now() }, !!existing);
    },
    saveSearch,
    removeSearch,
    vote,
    compose,
    markRead,
  };
  const links = [
    { id: "home", label: "Home", icon: Home },
    { id: "explore", label: "Explore", icon: Search },
    { id: "find", label: "Find", icon: UsersRound },
    { id: "notifications", label: "Notifications", icon: Bell },
    { id: "bookmarks", label: "Bookmarks", icon: Bookmark },
    { id: "profile", label: "Profile", icon: UserRound },
  ];
  const unread = inbox.unread;
  const activeIndex = Math.max(0, links.findIndex(({ id }) => id === view.screen));
  // One navigation path for a tap and for a committed drag. A collapsed pill is
  // still a single icon: the first tap only expands it.
  const selectTab = useCallback((id: string) => {
    if (document.documentElement.dataset.chrome === "hidden") {
      expandChrome();
      return;
    }
    const destination = id === "profile" ? profileDestination(user) : { screen: id };
    // The island floats over an open Post sheet (Browser or Article). A tab tap
    // there must leave the sheet and still slide like a normal tab switch.
    const tabIndex = links.findIndex(link => link.id === id);
    if (webSheetRef.current) {
      if (view.screen === id && id !== "profile") { closeWeb(); return; }
      webSheetClosing.current = false;
      setWebSheet(null);
      if (navIslandIndex(view.screen) === -1) forceNextScreenDirection(tabIndex >= activeIndex ? "nav-next" : "nav-prev");
      nav(destination, { replace: true });
      return;
    }
    if (view.screen === "reader" && document.querySelector('.screen-motion[data-active="true"] .post-sheet[data-peek="open"]')) {
      forceNextScreenDirection(tabIndex >= activeIndex ? "nav-next" : "nav-prev");
      nav(destination);
      return;
    }
    // Tapping Profile while viewing someone else must go to your own profile,
    // not merely scroll the other person's profile to the top.
    const onOwnProfile = id === "profile" && view.screen === "profile" &&
      (user ? view.name === user.id : !view.name);
    if (view.screen === id && (id !== "profile" || onOwnProfile)) {
      const atTop = window.scrollY <= 2;
      window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      if (atTop && (id === "home" || id === "notifications")) dispatchEvent(new CustomEvent("hacx-refresh-feed", { detail: { feed } }));
    } else nav(destination);
  }, [activeIndex, closeWeb, expandChrome, feed, nav, user, view.name, view.screen]);
  const navDrag = useNavDrag({ ids: links.map(({ id }) => id), activeIndex, onSelect: selectTab });
  const previousNavIndex = useRef(activeIndex);
  const navDir = activeIndex >= previousNavIndex.current ? "next" : "prev";
  const navMoved = useRef(false);
  if (activeIndex !== previousNavIndex.current) navMoved.current = true;
  previousNavIndex.current = activeIndex;
  return (
    <Context.Provider value={ctx}>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <div className={`app-shell ${prefs.compact ? "compact" : ""}`}>
        <aside className="sidebar">
          <button
            className="brand"
            onClick={() => nav({ screen: "home" })}
            aria-label="Hacx home"
          >
            <HacxWordmark className="brand-wordmark" cap={22} />
            <HacxX className="brand-x" />
          </button>
          <nav aria-label="Main navigation" ref={moreMenuRef}>
            {links.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                aria-label={id === "find" && unread ? "Find, unread" : label}
                aria-current={view.screen === id ? "page" : undefined}
                className={`nav-item ${view.screen === id ? "active" : ""}`}
                onClick={() => nav(id === "profile" ? profileDestination(user) : { screen: id })}
              >
                <Icon
                  size={25}
                  fill={
                    view.screen === id && id === "home"
                      ? "currentColor"
                      : "none"
                  }
                  strokeWidth={view.screen === id ? 2.3 : 1.8}
                />
                <span>{label}</span>
                {id === "find" && unread && <i className="nav-unread" aria-hidden="true" />}
              </button>
            ))}
            <button
              aria-label="More"
              aria-haspopup="menu"
              aria-expanded={moreOpen}
              className={`nav-item ${view.screen === "settings" || view.screen === "about" ? "active" : ""}`}
              onPointerDown={() => { void import("@/components/settings"); }}
              onClick={() => setMoreOpen(!moreOpen)}
            >
              <MoreHorizontal size={25} />
              <span>More</span>
            </button>
            {moreOpen && <div className="popover more-menu" role="menu">
              <button role="menuitem" onPointerDown={() => { void import("@/components/settings"); }} onClick={() => { setMoreOpen(false); nav({ screen: "settings" }); }}><Settings size={16} />Settings</button>
              <button role="menuitem" onPointerDown={() => { void import("@/components/settings"); }} onClick={() => { setMoreOpen(false); nav({ screen: "about" }); }}><Info size={16} />About</button>
              <button role="menuitem" onPointerDown={() => { void import("@/components/feedback-dialog"); }} onClick={openFeedback}><MessageSquare size={16} />Feedback</button>
            </div>}
          </nav>
          <button
            className="post-button"
            aria-label="Create post"
            onPointerDown={() => { void import("@/components/dialogs"); }}
            onClick={() => compose()}
          >
            <span>Post</span>
            <PenLine size={22} />
          </button>
          <div className="sidebar-foot">
            <div className="account-wrap" ref={accountMenuRef}>
              <button
                className="account-button"
                aria-label={
                  user
                    ? `Account menu for ${user.id}`
                    : "Sign in with Hacker News"
                }
                aria-haspopup={user ? "menu" : undefined}
                aria-expanded={user ? menu : undefined}
                onPointerDown={() => { if (user) void import("@/components/settings"); else void import("@/components/dialogs"); }}
                onClick={() => (user ? setMenu(!menu) : setLogin(true))}
              >
                <Avatar name={user?.id || "you"} size={38} />
                <span>
                  <strong>{user?.id || "Sign in"}</strong>
                  {user && <small>@{user.id}</small>}
                </span>
                <MoreHorizontal size={19} />
              </button>
              {menu && (
                <div className="popover account-menu" role="menu">
                  <button role="menuitem" onClick={() => { setMenu(false); nav({ screen: "settings" }); }}>
                    <Settings size={16} />
                    Settings
                  </button>
                  <button role="menuitem" onClick={() => { setMenu(false); void logout(); }}>
                    <LogOut size={16} />
                    Sign out @{user?.id}
                  </button>
                </div>
              )}
            </div>
          </div>
        </aside>
        <main id="main" tabIndex={-1} ref={main} className="main-column">
          {!online && (
            <div className="offline-banner">
              <WifiOff size={15} />
              Offline
            </div>
          )}
          <ScreenCache key={user?.id || "guest"} view={view}>
            {(screen, active, underlay) =>
              screen.screen === "home" ? (
                <HomeFeed
                  feed={feed}
                  setFeed={(next) => nav({ screen: "home", feed: homeFeed(next) }, { focus: false })}
                  initialItems={initialItems}
                  initialFeed={initialFeed}
                  active={active}
                  underlay={underlay}
                />
              ) : screen.screen === "post" ? (
                <Discussion
                  id={screen.id!}
                  active={active}
                  initialItem={initialItem?.id === screen.id ? initialItem : undefined}
                />
              ) : screen.screen === "reader" ? (
                <Reader id={screen.id!} active={active} />
              ) : screen.screen === "explore" ? (
                <Explore initialQuery={screen.q || ""} initialTab={screen.tab} initialType={screen.type} initialSort={screen.sort} initialPeriod={screen.period} active={active} focusToken={focusExplore.current} />
              ) : screen.screen === "find" ? (
                <Find active={active} initialQuery={screen.q || ""} initialTab={screen.tab} inbox={inbox} tools={findTools} />
              ) : screen.screen === "profile" ? (
                screen.name || user ? (
                  <Profile name={screen.name || user!.id} active={active} />
                ) : (
                  <SignedOutProfile />
                )
              ) : screen.screen === "bookmarks" ? (
                <Library />
              ) : screen.screen === "notifications" ? (
                <Notifications active={active} />
              ) : screen.screen === "settings" ? (
                <PreferencesScreen update={update} install={() => void install()} active={active} />
              ) : (
                <About />
              )
            }
          </ScreenCache>
        </main>
        <RightRail onLogin={() => setLogin(true)} />
      </div>
      {["home", "explore", "find", "notifications", "bookmarks"].includes(view.screen) && <div className={`mobile-topbar ${view.screen === "home" ? "mobile-topbar-home" : ""}`}>
        <button ref={drawerTrigger} className="mobile-avatar-trigger" aria-label="Open navigation menu" onClick={() => setDrawerOpen(true)}>
          {user ? <Avatar name={user.id} size={32} /> : <span className="guest-avatar"><UserRound size={19} /></span>}
        </button>
        <strong>{view.screen === "home" ? <HacxWordmark cap={24} loader title="hacx" /> : ({ explore: "Search", find: "Find", notifications: "Notifications", bookmarks: "Bookmarks" }[view.screen])}</strong>
        {view.screen === "find" ? <div id="find-mobile-tools" ref={setFindTools} /> : view.screen === "notifications" ? <button className="mobile-notification-settings" aria-label="Notification settings" onPointerDown={() => { void import("@/components/settings"); }} onClick={() => nav({ screen: "settings" })}><Settings size={21} /></button> : <span className="mobile-topbar-spacer" />}
      </div>}
      <nav
        ref={navDrag.ref}
        onPointerDown={navDrag.onPointerDown}
        onPointerMove={navDrag.onPointerMove}
        onPointerUp={navDrag.onPointerUp}
        onPointerCancel={navDrag.onPointerCancel}
        className="mobile-nav"
        aria-label="Mobile navigation"
        data-nav-dir={navMoved.current ? navDir : undefined}
        style={{ "--nav-i": activeIndex, "--nav-count": links.length } as CSSProperties}
      >
        <span className="nav-indicator" aria-hidden="true">
          <span className="nav-indicator-fill" key={activeIndex} />
        </span>
        {links.map(({ id, label, icon: Icon }, index) => {
          const current = view.screen === id;
          // Post/settings/about/reader park the pill on Home (activeIndex 0).
          // Use is-parked for the filled Home look so .active — and nav-icon-pop —
          // only attach on a real tab.
          const parked = index === activeIndex && !current;
          return (
            <button
              key={id}
              style={{ "--nav-me": index } as CSSProperties}
              aria-label={id === "explore" ? "Search" : id === "find" && unread ? "Find, unread" : label}
              aria-current={current ? "page" : undefined}
              className={current ? "active" : parked ? "is-parked" : ""}
              onClick={() => selectTab(id)}
              onFocus={() => {
                if (document.documentElement.dataset.chrome === "hidden") expandChrome();
              }}
            >
              <span className="nav-ico-outline" aria-hidden="true"><Icon size={26} fill="none" strokeWidth={1.75} /></span>
              <span className="nav-ico-fill" aria-hidden="true"><Icon size={26} fill="currentColor" strokeWidth={2.25} /></span>
              {id === "find" && unread && <i className="nav-unread" aria-hidden="true" />}
            </button>
          );
        })}
      </nav>
      <SideDrawer open={drawerOpen} user={user} prefs={prefs} close={closeDrawer} nav={nav} login={() => setLogin(true)} logout={() => void logout()} feedback={openFeedback} update={update} returnFocus={drawerTrigger} />
      <button
        className={`mobile-compose ${view.screen !== "home" ? "fab-hidden" : ""} ${view.screen === "post" ? "detail-hidden" : ""}`}
        aria-label="Create post"
        onPointerDown={() => { void import("@/components/dialogs"); }}
        onClick={() => { expandChrome(); compose(); }}
      >
        <Plus size={22} />
      </button>
      <Toast key={toast?.id} message={toast?.message || ""} id={toast?.id} action={toast?.action} dismiss={() => setToast(null)} />
      {login && (
        <Login
          close={() => setLogin(false)}
          onLogin={async (u) => {
            sessionEpoch.current++;
            const changedOwner = currentUser.current?.id !== u.id;
            currentUser.current = u;
            if (changedOwner) {
              lastFindState.current = findState();
              setVotes({});
            }
            setItemUpdates({});
            setUser(u);
            setSaved(stored(`hacx-library-${u.id}`, []));
            try {
              saveLocal("hacx-identity", u);
              await sync(u, true);
            } catch {
              notice(
                "Signed in. Library sync will retry when you reopen Hacx.",
              );
            }
            notice(`Welcome, ${u.id}`);
          }}
        />
      )}
      <Exchange key={user ? `user:${user.id}` : "guest"} owner={user?.id}
        selection={notes?.owner && notes.owner !== user?.id ? undefined : notes}
        close={() => {
          setNotes(undefined);
          requestAnimationFrame(() => {
            if (!document.querySelector("dialog[open]")) notes?.opener.focus({ preventScroll: true });
          });
        }} />
      {shortcuts && <ShortcutsDialog close={() => setShortcuts(false)} />}
      {feedbackOpen && <FeedbackDialog close={() => setFeedbackOpen(false)} />}
      <Install onCompose={openComposer} hasDraft={!!composer} username={user?.id || "guest"} />
      {composer && (
        <Compose key={`${user?.id || "guest"}:${composer.item?.id || "post"}:${composer.quote ? "quote" : "hn"}`} config={composer} close={() => setComposer(null)} />
      )}{" "}
      {webSheet && <WebSheet state={webSheet} close={closeWeb} />}
      {installHelp && (
        <Dialog close={() => setInstallHelp(false)} label="Install hacx">
          <div className="install-help">
            <div className="brand">
              <HacxWordmark cap={28} />
            </div>
            <h2>Install hacx</h2>
            <p>
              <strong>iPhone / iPad</strong>
              <br />
              Open Hacx in Safari. Tap Share, then “Add to Home Screen” and
              “Add.”
            </p>
            <p>
              <strong>Android</strong>
              <br />
              Open the browser menu and choose “Install app” or “Add to Home
              screen.”
            </p>
            <p>
              <strong>Desktop</strong>
              <br />
              Look for the install icon in the address bar of Chrome or Edge. If
              already installed, open Hacx from your apps.
            </p>
            <button className="primary" onClick={() => setInstallHelp(false)}>
              Got it
            </button>
          </div>
        </Dialog>
      )}
    </Context.Provider>
  );
}
