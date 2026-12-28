"use client";
import { CatchUpFeed } from "@/components/catch-up";
import { normalizeMutedDomain, useMutedDomains } from "@/lib/muted-domains";
import { Activity, useState, useEffect, useRef, useLayoutEffect, useCallback, useMemo, useSyncExternalStore, Fragment } from "react";
import {
  Search,
  UserRound,
  ArrowUpRight,
  SlidersHorizontal,
  ArrowUp,
  Hash,
  EyeOff,
  Plus,
  Check,
  X,
} from "lucide-react";
import { type Item, category, plain, topics, topicQuery } from "@/lib/hn";
import type { FeedName } from "@/lib/navigation";
import { HOME_TABS_KEY, readHomeTabs, writeHomeTabs } from "@/lib/preferences";
import { HOME_TAB_LABELS, OPTIONAL_HOME_TABS, labelForHomeTab, parseHomeTabs, toggleHomeTab } from "@/lib/home-tabs";
import { dismissTabsHint, readTabsHint, TABS_HINT_DONE } from "@/lib/tabs-hint";
import { FeedResponse, HacxPost, read } from "@/lib/client";
import { loadHomeFeed, type HomeFeedPage } from "@/lib/feed-source";
import { FeedSort } from "@/components/feed-sort";
import { FORYOU_CHANGED, isHiddenForYou } from "@/lib/foryou/client";
import { mergeRetainedItems, refreshRetainedItems } from "@/lib/retained-items";
import { useApp } from "@/components/app-context";
import { TopicPicker } from "@/components/topic-picker";
import { useTabIndicator } from "@/components/tab-indicator";
import { TAB_PAGE_MS } from "@/components/tab-pager";
import { Avatar, Empty, Loading, Failure } from "@/components/common";
import { Story, Comment, SocialPost, MenuPopover, useMenuSheet, savedLookup } from "@/components/stories";

// Activity suspends a hidden feed's effects, so a For you change made on another
// screen must be remembered until the feed is revealed again.
let forYouRevision = 0;
if (typeof window !== "undefined") {
  window.addEventListener(FORYOU_CHANGED, () => { forYouRevision += 1; });
}

const HOME_TABS_CHANGED = "hacx-home-tabs-changed";
const SERVER_HOME_TABS = parseHomeTabs(null);
let cachedHomeTabsRaw: string | null | undefined;
let cachedHomeTabs: FeedName[] = SERVER_HOME_TABS;

function subscribeHomeTabs(onStoreChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === HOME_TABS_KEY) onStoreChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(HOME_TABS_CHANGED, onStoreChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(HOME_TABS_CHANGED, onStoreChange);
  };
}

function getHomeTabsSnapshot(): FeedName[] {
  try {
    const raw = localStorage.getItem(HOME_TABS_KEY);
    if (raw === cachedHomeTabsRaw) return cachedHomeTabs;
    cachedHomeTabsRaw = raw;
    cachedHomeTabs = readHomeTabs();
    // readHomeTabs migrates the legacy default in place; keep cache key aligned.
    cachedHomeTabsRaw = localStorage.getItem(HOME_TABS_KEY);
    return cachedHomeTabs;
  } catch {
    return cachedHomeTabs;
  }
}

function getServerHomeTabsSnapshot(): FeedName[] {
  return SERVER_HOME_TABS;
}

const TOPIC_PICKER_DISMISSED_KEY = "hacx-topic-picker-dismissed";

function subscribeTopicPickerDismissed(onStoreChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === TOPIC_PICKER_DISMISSED_KEY) onStoreChange();
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}

function getTopicPickerDismissedSnapshot(): boolean {
  try { return localStorage.getItem(TOPIC_PICKER_DISMISSED_KEY) === "1"; } catch { return true; }
}

function getServerTopicPickerDismissedSnapshot(): boolean {
  return true;
}

type FeedOrder = "default" | "top";

const SORTABLE_FEEDS = new Set(["show", "ask", "job"]);
const FEED_SORT_KEY_PREFIX = "hacx-feed-sort-";
const FEED_SORT_CHANGED = "hacx-feed-sort-changed";
const feedOrderFallback = new Map<string, FeedOrder>();

function isSortableFeed(feed: string): boolean {
  return SORTABLE_FEEDS.has(feed);
}

function feedSortKey(feed: string): string {
  return `${FEED_SORT_KEY_PREFIX}${feed}`;
}

function readFeedOrder(feed: string): FeedOrder {
  if (!isSortableFeed(feed)) return "default";
  try {
    const raw = localStorage.getItem(feedSortKey(feed));
    if (raw === "top" || raw === "default") return raw;
    if (raw !== null) return "default";
  } catch {
    // Fall back to the in-memory choice when storage is unavailable.
  }
  return feedOrderFallback.get(feed) ?? "default";
}

function writeFeedOrder(feed: string, order: FeedOrder): void {
  if (!isSortableFeed(feed)) return;
  try {
    localStorage.setItem(feedSortKey(feed), order);
    feedOrderFallback.delete(feed);
  } catch {
    feedOrderFallback.set(feed, order);
  }
  dispatchEvent(new CustomEvent(FEED_SORT_CHANGED, { detail: { feed } }));
}

function subscribeFeedOrder(feed: string, onStoreChange: () => void) {
  if (!isSortableFeed(feed)) return () => {};
  const key = feedSortKey(feed);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null) {
      feedOrderFallback.clear();
      onStoreChange();
    } else if (event.key === key) {
      feedOrderFallback.delete(feed);
      onStoreChange();
    }
  };
  const onCustom = (event: Event) => {
    const detail = (event as CustomEvent<{ feed?: string }>).detail;
    if (!detail?.feed || detail.feed === feed) onStoreChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(FEED_SORT_CHANGED, onCustom);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(FEED_SORT_CHANGED, onCustom);
  };
}

function getServerFeedOrderSnapshot(): FeedOrder {
  return "default";
}

function countNew(fresh: HomeFeedPage, current: { data: Item[]; social: HacxPost[] }) {
  const freshItems = fresh.items.filter(item => !current.data.some(old => old.id === item.id));
  const freshPosts = (fresh.posts || []).filter(item => !current.social.some(old => old.id === item.id));
  const authors = [...new Set([
    ...freshItems.map(item => item.by).filter((by): by is string => !!by),
    ...freshPosts.map(post => post.username).filter((name): name is string => !!name),
  ])];
  return { count: freshItems.length + freshPosts.length, authors: authors.slice(0, 3) };
}

let tabsHintState = false;
const tabsHintListeners = new Set<() => void>();

function getTabsHintSnapshot(): boolean {
  return tabsHintState;
}

function getServerTabsHintSnapshot(): boolean {
  return false;
}

function subscribeTabsHint(onStoreChange: () => void) {
  const first = tabsHintListeners.size === 0;
  tabsHintListeners.add(onStoreChange);
  const onDone = () => {
    tabsHintState = false;
    onStoreChange();
  };
  addEventListener(TABS_HINT_DONE, onDone);
  if (first) {
    const next = readTabsHint(readHomeTabs());
    if (next !== tabsHintState) {
      tabsHintState = next;
      onStoreChange();
    }
  }
  return () => {
    tabsHintListeners.delete(onStoreChange);
    removeEventListener(TABS_HINT_DONE, onDone);
  };
}

export function HomeFeed({
  feed,
  setFeed,
  initialItems = [],
  initialFeed = "foryou",
  active,
  underlay = false,
}: {
  feed: string;
  setFeed: (feed: string) => void;
  initialItems?: Item[];
  initialFeed?: string;
  active: boolean;
  /** Home sits beneath a post (opening, open, or closing it): keep the page visible. */
  underlay?: boolean;
}) {
  const { nav } = useApp();
  // The persisted list is the permanent strip. A ?feed= deep link adds a
  // temporary tab that disappears as soon as the person switches away.
  // Start from the same three tabs on server and client; localStorage is read
  // after hydration so a persisted strip cannot cause a hydration mismatch.
  const homeTabs = useSyncExternalStore(
    subscribeHomeTabs,
    getHomeTabsSnapshot,
    getServerHomeTabsSnapshot,
  );
  // Only visited feeds are mounted: the strip can show several tabs without
  // paying for several live feed effect trees, and there is one active tablist.
  // The immediate neighbours mount shortly after Home becomes active so they can
  // sit beside the current pane during a swipe; the first paint renders one feed.
  const [mounted, setMounted] = useState<string[]>([feed]);
  if (!mounted.includes(feed)) setMounted([...mounted, feed]);
  const [outgoing, setOutgoing] = useState<string | null>(null);
  const [neighboursReady, setNeighboursReady] = useState(false);
  // Keyboard tab moves need focus re-applied after the Activity swap, once the
  // destination feed's tablist is the visible (non-inert) one. A token keeps
  // focus off click/back-forward driven feed changes, which manage their own.
  const [focusToken, setFocusToken] = useState(0);
  const pagesRef = useRef<HTMLDivElement>(null);
  const previousFeed = useRef(feed);
  const scrollByTab = useRef(new Map<string, number>());
  const paneAnims = useRef<Animation[]>([]);
  useEffect(() => {
    if (!active || neighboursReady) return;
    const timer = setTimeout(() => setNeighboursReady(true), 800);
    return () => clearTimeout(timer);
  }, [active, neighboursReady]);
  const tabs = useMemo(
    () => (homeTabs.includes(feed as FeedName) ? homeTabs : [...homeTabs, feed as FeedName]),
    [homeTabs, feed],
  );
  const index = tabs.indexOf(feed as FeedName);
  const neighbours = neighboursReady
    ? [tabs[index - 1], tabs[index + 1]].filter((tab): tab is FeedName => !!tab)
    : [];
  const visible = [...new Set([feed, ...mounted, ...neighbours, ...(outgoing ? [outgoing] : [])])]
    .filter((tab) => tab === feed || tab === outgoing || tabs.some((id) => id === tab));
  const visibleKey = visible.join(",");
  useLayoutEffect(() => {
    const el = pagesRef.current;
    if (!el) return;
    for (const pane of el.querySelectorAll<HTMLElement>(".home-feed-pane")) {
      const key = pane.dataset.feed;
      if (key) pane.dataset.scrollY = String(scrollByTab.current.get(key) ?? 0);
    }
  }, [visibleKey]);
  // A committed swipe hands the page over in hacx.tsx; a tap (or any other feed
  // change) slides the new pane in over the retained outgoing one. Both paths
  // restore this tab's reading position before paint.
  useLayoutEffect(() => {
    const el = pagesRef.current;
    if (!el) return;
    const panes = [...el.querySelectorAll<HTMLElement>(".home-feed-pane")];
    const mirrorScroll = () => {
      for (const pane of panes) {
        const key = pane.dataset.feed;
        if (key) pane.dataset.scrollY = String(scrollByTab.current.get(key) ?? 0);
      }
    };
    mirrorScroll();
    if (previousFeed.current === feed) return;
    const oldFeed = previousFeed.current;
    previousFeed.current = feed;
    scrollByTab.current.set(oldFeed, window.scrollY);
    const target = scrollByTab.current.get(feed) ?? 0;
    window.scrollTo({ top: target, behavior: "instant" });
    // A Home navigation also schedules a generic scroll restore in a rAF.
    // Re-assert this tab's position in a later rAF, still before paint.
    const raf = requestAnimationFrame(() => {
      window.scrollTo({ top: scrollByTab.current.get(feed) ?? target, behavior: "instant" });
      mirrorScroll();
    });
    const committed = el.dataset.pagerCommit === "1";
    for (const pane of panes) {
      pane.style.removeProperty("transform");
      pane.style.removeProperty("transition");
      pane.style.removeProperty("opacity");
    }
    delete el.dataset.paging;
    if (committed) delete el.dataset.pagerCommit;
    mirrorScroll();

    paneAnims.current.forEach((animation) => animation.cancel());
    paneAnims.current = [];
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const incoming = el.querySelector<HTMLElement>('.home-feed-pane[data-pane="current"]');
    const outgoingPane = el.querySelector<HTMLElement>('.home-feed-pane[data-pane="outgoing"]');
    const options: KeyframeAnimationOptions = {
      duration: reduced ? 120 : TAB_PAGE_MS,
      easing: "cubic-bezier(.23,1,.32,1)",
    };
    if (incoming && (reduced || !committed)) {
      const dir = tabs.indexOf(feed as FeedName) > tabs.indexOf(oldFeed as FeedName) ? 1 : -1;
      const frames: Keyframe[] = reduced
        ? [{ opacity: 0 }, { opacity: 1 }]
        : [{ transform: `translateX(${dir * 100}%)` }, { transform: "none" }];
      paneAnims.current.push(incoming.animate(frames, options));
      if (outgoingPane && !reduced) {
        const yOut = target - (scrollByTab.current.get(oldFeed) ?? target);
        // The window is already scrolled to the incoming tab, so keep the
        // outgoing pane at the same screen offset for every frame; otherwise
        // it drifts vertically while sliding away when the two tabs differ.
        paneAnims.current.push(outgoingPane.animate([
          { transform: `translate(0px, ${yOut}px)` },
          { transform: `translate(${-dir * 100}%, ${yOut}px)` },
        ], options));
      }
    }
    let remaining = paneAnims.current.length;
    const clearOutgoing = () => setOutgoing((previous) => previous === oldFeed ? null : previous);
    if (remaining === 0) clearOutgoing();
    else for (const animation of paneAnims.current) {
      animation.addEventListener("finish", () => {
        if (--remaining) return;
        // Hide the old pane in the frame its slide ends instead of letting it
        // flash at rest under the new one until React re-renders.
        outgoingPane?.style.setProperty("visibility", "hidden");
        clearOutgoing();
      });
    }
    return () => {
      cancelAnimationFrame(raf);
      paneAnims.current.forEach((animation) => animation.cancel());
      paneAnims.current = [];
    };
  }, [feed, tabs]);
  // A pane that has finished sliding out loses its inline hide once it is
  // parked again, so the CSS paging rules own its visibility.
  useLayoutEffect(() => {
    for (const pane of pagesRef.current?.querySelectorAll<HTMLElement>('.home-feed-pane:not([data-pane="outgoing"])') ?? []) {
      pane.style.removeProperty("visibility");
    }
  }, [outgoing, feed]);
  const selectFeed = (next: string, fromKeyboard = false) => {
    if (fromKeyboard) setFocusToken((token) => token + 1);
    // A committed swipe already slid both panes to their end positions; a
    // reduced-motion switch only fades the incoming pane. Neither keeps an
    // outgoing pane around for a second animation.
    if (next !== feed && pagesRef.current?.dataset.pagerCommit !== "1" && pagesRef.current?.dataset.paging === undefined && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setOutgoing(feed);
    }
    setFeed(next);
  };
  const changeTabs = (next: FeedName[]) => {
    const normalized = parseHomeTabs(next);
    cachedHomeTabs = normalized;
    writeHomeTabs(normalized);
    try { cachedHomeTabsRaw = localStorage.getItem(HOME_TABS_KEY); } catch { cachedHomeTabsRaw = undefined; }
    dispatchEvent(new Event(HOME_TABS_CHANGED));
    setMounted((previous) => previous.filter((tab) => tab === feed || normalized.some((id) => id === tab)));
  };
  return <>
    <header className="page-header">
      <p className="page-title" role="heading" aria-level={2}>Home</p>
      <button
        className="icon-button"
        aria-label="Feed preferences"
        onPointerDown={() => { void import("@/components/settings"); }}
        onClick={() => nav({ screen: "settings" })}
      >
        <SlidersHorizontal size={19} />
      </button>
    </header>
    <HomeFeedTabs feed={feed} setFeed={selectFeed} active={active} focusToken={focusToken} tabs={tabs} onTabsChange={changeTabs} />
    <div className="home-feed-pages" ref={pagesRef}>
      {visible.map((tab) => {
        const pane = tab === feed ? "current"
          : tab === outgoing ? "outgoing"
          : tab === tabs[index - 1] ? "prev"
          : tab === tabs[index + 1] ? "next"
          : null;
        const inactive = !active || pane !== "current";
        // r23: the current pane stays rendered while Home is the underlay of
        // a post (open/back, swipe-back); hiding it would leave an empty page
        // beneath the moving post.
        return (
          <Activity key={tab} mode={pane && (active || (underlay && pane === "current")) ? "visible" : "hidden"}>
            <div
              className="home-feed-pane"
              data-feed={tab}
              {...(pane ? { "data-pane": pane } : {})}
              inert={inactive}
              aria-hidden={inactive ? true : undefined}
            >
              <Feed
                feed={tab}
                active={active && pane === "current"}
                initialItems={tab === initialFeed ? initialItems : []}
              />
            </div>
          </Activity>
        );
      })}
    </div>
  </>;
}

function canReuseFeed(last: { key: string; time: number } | null, key: string) {
  return last?.key === key && (Date.now() - last.time < 60_000 || !navigator.onLine);
}

function Feed({
  feed,
  active,
  initialItems = [],
}: {
  feed: string;
  active: boolean;
  initialItems?: Item[];
}) {
  const { prefs, saved, nav, user, publication, notice } = useApp();
  const sortable = isSortableFeed(feed);
  const subscribeOrder = useCallback(
    (onStoreChange: () => void) => subscribeFeedOrder(feed, onStoreChange),
    [feed],
  );
  const getOrderSnapshot = useCallback(() => readFeedOrder(feed), [feed]);
  const storedOrder = useSyncExternalStore(
    subscribeOrder,
    getOrderSnapshot,
    getServerFeedOrderSnapshot,
  );
  const order: FeedOrder = sortable ? storedOrder : "default";
  const mutes = useMutedDomains(user?.id);
  const muteSource = (url: string) => {
    const name = normalizeMutedDomain(url);
    if (!mutes.mute(url)) return notice("Couldn’t mute this site. Try again.");
    notice(`Muted ${name} in For You`, { label: "Undo", undo: () => mutes.unmute(name) });
  };
  const [data, setData] = useState<Item[]>(initialItems),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [page, setPage] = useState(0),
    [more, setMore] = useState(true),
    [refresh, setRefresh] = useState(0),
    [retry, setRetry] = useState(0),
    [settledOrder, setSettledOrder] = useState<FeedOrder>("default"),
    [lastOrder, setLastOrder] = useState<FeedOrder>(order),
    [newCount, setNewCount] = useState(0),
    [newAuthors, setNewAuthors] = useState<string[]>([]),
    [social, setSocial] = useState<HacxPost[]>([]),
    [reasons, setReasons] = useState<Record<number, string>>({}),
    // Once a chip in the card is tapped, the card stays until Done (so the
    // selection is visible); on the next load followed topics hide it.
    [topicPickerSession, setTopicPickerSession] = useState(false),
    // Topics picked in the inline card re-rank the NEXT load (more pages, pull
    // to refresh, coming back to Home), never the posts already on screen: the
    // load key keeps the interests from before the first tap.
    [frozenInterests, setFrozenInterests] = useState<string | null>(null),
    [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    if (!active && frozenInterests !== null) setFrozenInterests(null);
  }
  const currentPage = lastOrder === order ? page : 0;
  const currentRefresh = lastOrder === order ? refresh : 0;
  const currentRetry = lastOrder === order ? retry : 0;
  if (lastOrder !== order) {
    setLastOrder(order);
    setPage(0);
    setRefresh(0);
    setRetry(0);
    setNewCount(0);
    setNewAuthors([]);
    setError("");
    setLoading(true);
  }
  // Read after hydration so a dismissed prompt cannot mismatch the server HTML.
  const topicPickerDismissed = useSyncExternalStore(
    subscribeTopicPickerDismissed,
    getTopicPickerDismissedSnapshot,
    getServerTopicPickerDismissedSnapshot,
  );
  // Posts dropped by "Not interested", with their slot, so Undo puts the post
  // back exactly where it was instead of re-ranking the whole feed.
  const removedForYou = useRef(new Map<number, { item: Item; index: number }>());
  const lastForYouRevision = useRef(forYouRevision);
  const savedIndex = savedLookup(saved);
  const followed = user && !savedIndex.followedSet.has(user.id)
    ? [...savedIndex.followed, user.id]
    : savedIndex.followed;
  const interestsKey = JSON.stringify(prefs.interests);
  const effectiveInterestsKey = frozenInterests ?? interestsKey;
  const followedKey = JSON.stringify(followed);
  const stableInterests = useMemo<string[]>(() => JSON.parse(interestsKey), [interestsKey]);
  const lastPublication = useRef(publication),
    content = useRef({ data, social }),
    interestsRef = useRef(stableInterests),
    lastLoad = useRef<{ key: string; time: number } | null>(null);
  const sentinel = useRef<HTMLDivElement>(null),
    requestedPage = useRef(-1),
    loadInFlight = useRef(false),
    requestSeq = useRef(0),
    lastOrderRef = useRef<FeedOrder>(order),
    pendingRefresh = useRef(false);
  const shouldLoad = order !== "top" || active;
  useLayoutEffect(() => {
    content.current = { data, social };
    interestsRef.current = stableInterests;
  }, [data, social, stableInterests]);
  useLayoutEffect(() => {
    if (lastOrderRef.current === order) return;
    lastOrderRef.current = order;
    requestedPage.current = -1;
  }, [order]);
  const changeOrder = useCallback((next: FeedOrder) => {
    if (!sortable || next === order) return;
    requestedPage.current = -1;
    setPage(0);
    setRefresh(0);
    setRetry(0);
    setNewCount(0);
    setNewAuthors([]);
    setError("");
    setLoading(true);
    writeFeedOrder(feed, next);
  }, [sortable, order, feed]);
  useEffect(() => {
    if (!shouldLoad) return;
    const key = JSON.stringify([feed, currentPage, currentRefresh, currentRetry, effectiveInterestsKey, followedKey, order]);
    const last = lastLoad.current;
    // Activity replays effects on reveal. Default revalidates after 60s when online;
    // Top keeps its snapshot pagination stable until the user explicitly refreshes.
    const reuse = order === "top" ? last?.key === key : canReuseFeed(last, key);
    if (reuse) {
      setLoading(false);
      setError("");
      setSettledOrder(order);
      if (pendingRefresh.current && currentPage === 0) {
        pendingRefresh.current = false;
        dispatchEvent(new CustomEvent("hacx-feed-refreshed", { detail: { feed } }));
      }
      return;
    }
    const revalidating = last?.key === key;
    const forceFresh = revalidating || ((currentRefresh > 0 || currentRetry > 0) && (order !== "top" || currentPage === 0));
    const seq = ++requestSeq.current;
    let live = true;
    const current = () => live && requestSeq.current === seq;
    loadInFlight.current = true;
    setLoading(!revalidating);
    setError("");
    void loadHomeFeed(feed, revalidating ? 0 : currentPage, interestsRef.current, JSON.parse(followedKey), forceFresh, order)
      .then((d) => {
        if (!current()) return;
        lastLoad.current = { key, time: Date.now() };
        if (revalidating) {
          setSocial(prev => refreshRetainedItems(prev, d.posts || []));
          setData(prev => refreshRetainedItems(prev, d.items));
          const next = countNew(d, content.current);
          setNewCount(next.count);
          setNewAuthors(next.authors);
        } else {
          setSocial(prev => currentPage === 0 ? d.posts || [] : mergeRetainedItems(prev, d.posts || []));
          setData(prev => currentPage === 0 ? d.items : mergeRetainedItems(prev, d.items));
          setMore(Boolean(d.more));
        }
        setSettledOrder(order);
        if (feed === "foryou") {
          const nextReasons = d.reasons || {};
          setReasons(prev => currentPage === 0 && !revalidating ? { ...nextReasons } : { ...prev, ...nextReasons });
        }
      })
      .catch((e) => {
        if (current()) setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (!current()) return;
        loadInFlight.current = false;
        setLoading(false);
        if (pendingRefresh.current && currentPage === 0) {
          pendingRefresh.current = false;
          dispatchEvent(new CustomEvent("hacx-feed-refreshed", { detail: { feed } }));
        }
      });
    return () => {
      live = false;
      if (requestSeq.current === seq) loadInFlight.current = false;
    };
  }, [feed, currentPage, currentRefresh, currentRetry, effectiveInterestsKey, followedKey, order, shouldLoad]);
  // For you changes (not interested / show more / undo) are local and
  // immediate, but only for the post they target: hidden posts drop out (the
  // card has already collapsed itself), an undone post returns to its slot, and
  // the new weights shape the next load rather than reshuffling what is being read.
  useEffect(() => {
    if (feed !== "foryou") return;
    const changed = () => {
      lastForYouRevision.current = forYouRevision;
      setData(prev => {
        const removed = removedForYou.current;
        const next = prev.filter((item, index) => {
          if (!isHiddenForYou(item.id)) return true;
          removed.set(item.id, { item, index });
          return false;
        });
        for (const [id, entry] of [...removed].sort((a, b) => a[1].index - b[1].index)) {
          if (isHiddenForYou(id)) continue;
          removed.delete(id);
          if (!next.some(item => item.id === id)) next.splice(Math.min(entry.index, next.length), 0, entry.item);
        }
        return next;
      });
    };
    window.addEventListener(FORYOU_CHANGED, changed);
    return () => window.removeEventListener(FORYOU_CHANGED, changed);
  }, [feed]);
  // Reconcile changes that happened while this pane was hidden (e.g. a reset
  // from Settings): the module listener counted them even without our effect.
  useEffect(() => {
    if (feed !== "foryou" || !active || lastForYouRevision.current === forYouRevision) return;
    lastForYouRevision.current = forYouRevision;
    setData(prev => prev.filter(i => !isHiddenForYou(i.id)));
    setRefresh(x => x + 1);
  }, [active, feed]);
  // X-style infinite scroll: when the sentinel is within 1200px of the viewport
  // bottom, request the next page exactly once per page.
  useEffect(() => {
    const el = sentinel.current;
    if (!active || !el || loading || error || !more || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      if (loadInFlight.current || requestedPage.current === page) return;
      loadInFlight.current = true;
      requestedPage.current = page;
      setPage(page + 1);
    }, { rootMargin: "0px 0px 1200px 0px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, [active, loading, error, more, page, data.length, social.length]);
  useEffect(() => {
    if (!active || order === "top") return;
    let mounted = true;
    const check = () => {
      if (!navigator.onLine) return;
      void loadHomeFeed(feed, 0, stableInterests, JSON.parse(followedKey), true, "default").then(fresh => {
        if (!mounted) return;
        lastPublication.current = publication;
        const next = countNew(fresh, content.current);
        setNewCount(next.count);
        setNewAuthors(next.authors);
        setData(previous => refreshRetainedItems(previous, fresh.items));
        setSocial(previous => refreshRetainedItems(previous, fresh.posts || []));
      }).catch(() => {});
    };
    if (lastPublication.current !== publication) check();
    const timer = setInterval(check, 120000);
    return () => { mounted = false; clearInterval(timer); };
  }, [active, order, publication, feed, stableInterests, followedKey]);
  const refreshNewPosts = () => {
    pendingRefresh.current = true;
    requestedPage.current = -1;
    setPage(0);
    setRefresh((x) => x + 1);
    setError("");
    setNewCount(0);
    setNewAuthors([]);
    window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  const retryLoad = () => {
    setError("");
    setRetry((x) => x + 1);
  };
  useEffect(() => {
    const refresh = (event: Event) => {
      if ((event as CustomEvent<{ feed?: string }>).detail?.feed === feed) refreshNewPosts();
    };
    addEventListener("hacx-refresh-feed", refresh);
    return () => removeEventListener("hacx-refresh-feed", refresh);
  }, [feed]);
  const items = data.filter((i) => {
    const id = String(i.id);
    return (feed !== "foryou" || !mutes.hidden(i.url)) && !savedIndex.hidden.has(id) && (!prefs.hideRead || !savedIndex.read.has(id));
  });
  const allMuted = feed === "foryou" && data.length > 0 && data.every(i => mutes.hidden(i.url));
  const hasRows = items.length > 0 || social.length > 0;
  const switchingOrder = sortable && order !== settledOrder && loading && !error;
  const sortError = sortable && !!error && order !== settledOrder && hasRows;
  const sortLabel = order === "top" ? "Loading Top order" : "Loading HN order";
  return (
    <>
      {newCount > 0 && (
        <button
          className="new-posts home-new-posts"
          onClick={refreshNewPosts}
        >
          <ArrowUp size={15} aria-hidden="true" />
          {newAuthors.length > 0 && <span className="home-new-posts-avatars" aria-hidden="true">{newAuthors.map(name => <Avatar key={name} name={name} size={20} />)}</span>}
          <span>{newCount} new {newCount === 1 ? "story" : "stories"}</span>
        </button>
      )}
      {sortable && <FeedSort feed={feed} order={order} onChange={changeOrder} />}
      {switchingOrder && hasRows ? (
        <div className="loading-inline" role="status" aria-live="polite">
          <span className="hacx-feed-spinner" aria-hidden="true" />
          <span className="loading-inline-label">{sortLabel}</span>
        </div>
      ) : switchingOrder ? (
        <span className="sr-only" role="status" aria-live="polite">{sortLabel}</span>
      ) : null}
      {sortError && (
        <Failure title="Couldn’t refresh this feed" retryLabel="Retry feed" message={error} retry={retryLoad} />
      )}
      <>
          {feed === "foryou" && <>
            <TabsHint />
            <CatchUpFeed key={user?.id ?? "guest"} items={items} active={active} owner={user?.id} />
          </>}
          {feed === "following" &&
            social.map((p) => (
              <SocialPost
                key={p.id}
                post={p}
                remove={() =>
                  setSocial((prev) => prev.filter((i) => i.id !== p.id))
                }
              />
            ))}
          {items.map((i, index) => (
            <Fragment key={i.id}>
              {i.type === "comment" ? (
                <Comment item={i} />
              ) : (
                <Story
                  item={i}
                  reason={feed === "foryou" ? reasons[i.id] : undefined}
                  trackDwell={feed === "foryou"}
                  muteSource={feed === "foryou" ? muteSource : undefined}
                />
              )}
              {/* X-style inline module after the fifth post: it appears after
                  hydration (localStorage), so placing it below the fold keeps
                  the first screen free of layout shift. */}
              {index === Math.min(4, items.length - 1) && feed === "foryou" && !topicPickerDismissed &&
                (topicPickerSession || prefs.interests.length === 0) && <TopicPicker
                  variant="card"
                  onPick={() => {
                    setTopicPickerSession(true);
                    setFrozenInterests(current => current ?? interestsKey);
                  }}
                />}
            </Fragment>
          ))}
          {error && !sortError && <Failure title="Couldn’t refresh this feed" retryLabel="Retry feed" message={error} retry={retryLoad} />}
          {loading && !(items.length || social.length) && (
            <Loading label={feed === "following" ? "Loading followed stories" : "Loading Hacker News stories"} />
          )}
          {(items.length > 0 || social.length > 0) && more && (
            <div ref={sentinel} className="feed-sentinel" aria-hidden="true" />
          )}
          {(items.length > 0 || social.length > 0) && more && (
            <Loading
              label={feed === "following" ? "Loading followed stories" : "Loading Hacker News stories"}
              inline
              feed
              loading={loading}
            />
          )}
          {!loading && !error && !items.length && !social.length && (
            <Empty
              icon={feed === "following" ? UserRound : EyeOff}
              title={allMuted ? "All sites on this page are muted" : feed === "following" ? "No stories from people you follow" : "No stories in this feed"}
              action={allMuted ? (
                <button className="primary" onClick={() => nav({ screen: "settings" })}>Manage muted sites</button>
              ) : <button
                  className="primary"
                  onClick={() => nav({ screen: "explore" })}
                >
                  Explore Hacker News
                </button>
              }
            />
          )}
      </>
    </>
  );
}

function HomeFeedTabs({ feed, setFeed, active, focusToken, tabs, onTabsChange }: {
  feed: string;
  setFeed: (v: string, fromKeyboard?: boolean) => void;
  active: boolean;
  focusToken: number;
  tabs: FeedName[];
  onTabsChange: (tabs: FeedName[]) => void;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const customizeRef = useRef<HTMLButtonElement>(null);
  const tabRefs = useRef(new Map<string, HTMLAnchorElement>());
  const lastFocusToken = useRef(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const sheet = useMenuSheet(sheetOpen, setSheetOpen);
  const hadSheetOpen = useRef(false);
  const pointerClosedRef = useRef(false);
  const sheetClose = sheet.close;
  const closeSheet = useCallback((source?: unknown) => {
    if (
      source === true ||
      (typeof source === "object" && source !== null && "detail" in source && (source as { detail: number }).detail > 0)
    ) {
      pointerClosedRef.current = true;
    }
    sheetClose(source);
  }, [sheetClose]);
  const closeSheetRef = useRef(closeSheet);
  useEffect(() => {
    closeSheetRef.current = closeSheet;
  }, [closeSheet]);
  // Opening the customize sheet retires the one-time tabs hint (shown in the For you list).
  const closeHint = () => {
    dismissTabsHint();
    dispatchEvent(new Event(TABS_HINT_DONE));
  };
  // A temporary deep-linked feed must never reach the persisted list.
  const sheetTabs = tabs.filter((tab) => tab === "foryou" || tab === "new" || OPTIONAL_HOME_TABS.includes(tab));
  const openSheet = () => {
    closeHint();
    if (sheetOpen) { closeSheet(true); return; }
    // A sheet is chrome-visible: expand the collapsed nav before it opens.
    dispatchEvent(new Event("hacx-chrome-expand"));
    pointerClosedRef.current = false;
    setSheetOpen(true);
  };
  useEffect(() => {
    const open = () => customizeRef.current?.click();
    addEventListener("hacx-open-tabs-sheet", open);
    return () => removeEventListener("hacx-open-tabs-sheet", open);
  }, []);
  // Count the session on every Home visit, even when the For you pane (which
  // shows the hint) is not mounted.
  useEffect(() => { readTabsHint(readHomeTabs()); }, []);
  useEffect(() => {
    if (!sheetOpen) {
      if (!hadSheetOpen.current) return;
      hadSheetOpen.current = false;
      const frame = requestAnimationFrame(() => {
        // Chrome honours focusVisible:false; other engines ignore the member.
        customizeRef.current?.focus({ preventScroll: true, focusVisible: !pointerClosedRef.current } as FocusOptions);
        pointerClosedRef.current = false;
      });
      return () => cancelAnimationFrame(frame);
    }
    hadSheetOpen.current = true;
    const frame = requestAnimationFrame(() => document.querySelector<HTMLInputElement>(".home-tab-option input:not(:disabled)")?.focus({ preventScroll: true }));
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") closeSheetRef.current(); };
    document.addEventListener("keydown", onKey);
    return () => { cancelAnimationFrame(frame); document.removeEventListener("keydown", onKey); };
  }, [sheetOpen]);
  // Focus the selected tab only for keyboard moves, and only from the instance
  // whose Activity is now visible. Waiting for the active render (then a frame)
  // keeps WebKit from dropping focus() into an inert/hidden outgoing tablist,
  // and avoids racing nav()'s post-commit focus like the old DOM query did.
  useEffect(() => {
    if (!active || focusToken === lastFocusToken.current) return;
    lastFocusToken.current = focusToken;
    const frame = requestAnimationFrame(() => tabRefs.current.get(feed)?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [active, focusToken, feed]);
  // Keep the selected tab in view. One offset read on feed change, and no layout
  // reads during scroll or animation; the underline follows it via the hook.
  useLayoutEffect(() => {
    const stripNode = strip.current;
    const selected = tabRefs.current.get(feed);
    if (!stripNode || !selected) return;
    const start = selected.offsetLeft;
    const end = start + selected.offsetWidth;
    const visibleStart = stripNode.scrollLeft;
    const visibleEnd = visibleStart + stripNode.clientWidth;
    if (start < visibleStart || end > visibleEnd) {
      stripNode.scrollTo({
        left: start < visibleStart ? start - 16 : end - stripNode.clientWidth + 16,
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
    }
  }, [feed]);
  useTabIndicator(strip, feed, { fitKey: tabs.join(",") });
  return <>
    <div
      ref={strip}
      className="feed-tabs home-feed-tabs"
      role="tablist"
      aria-label="Home feed"
      onKeyDown={(event) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const nodes = [...event.currentTarget.querySelectorAll<HTMLAnchorElement>('[role="tab"]')];
        const current = nodes.indexOf(document.activeElement as HTMLAnchorElement);
        const next = event.key === "Home" ? 0 : event.key === "End" ? nodes.length - 1
          : (Math.max(0, current) + (event.key === "ArrowRight" ? 1 : -1) + nodes.length) % nodes.length;
        const key = nodes[next].getAttribute("data-feed");
        if (!key) return;
        // Update selection and ask the newly-active tablist to focus its selected
        // tab after the commit. Selection and focus are driven by the same change.
        setFeed(key, true);
      }}
    >
      {/* "Latest" keeps the legacy "New" accessible name for role/name callers. */}
      {tabs.map((key) => <a
        ref={node => { if (node) tabRefs.current.set(key, node); else tabRefs.current.delete(key); }}
        role="tab"
        data-feed={key}
        aria-label={key === "new" ? "New" : undefined}
        href={`/feed?feed=${key}`}
        tabIndex={feed === key ? 0 : -1}
        aria-selected={feed === key}
        className={feed === key ? "active" : ""}
        key={key}
        onClick={event => { event.preventDefault(); setFeed(key); }}
      ><span className="tab-label">{labelForHomeTab(key)}</span></a>)}
      <button
        ref={customizeRef}
        className="home-tabs-customize"
        aria-label="Customize your tabs"
        aria-haspopup="dialog"
        aria-expanded={sheetOpen}
        onClick={openSheet}
      ><Plus size={18} aria-hidden="true" /></button>
      <span className="tab-indicator" aria-hidden="true" />
    </div>
    {sheetOpen && <MenuPopover close={closeSheet} closing={sheet.closing} role="dialog" label="Customize your tabs" className="home-tabs-sheet">
      <h2 className="home-tabs-sheet-title">Customize your tabs</h2>
      {(["foryou", "new", ...OPTIONAL_HOME_TABS] as FeedName[]).map((id) => (
        <label className="home-tab-option" key={id} data-locked={id === "foryou" || undefined}>
          <input
            type="checkbox"
            checked={tabs.includes(id)}
            disabled={id === "foryou"}
            onChange={() => onTabsChange(toggleHomeTab(sheetTabs, id))}
          />
          <span>{HOME_TAB_LABELS[id]}</span>
          {tabs.includes(id) && <Check size={18} aria-hidden="true" />}
        </label>
      ))}
      <button className="home-tabs-sheet-done" onClick={closeSheet}>Done</button>
    </MenuPopover>}
  </>;
}

export function RightRail({ onLogin }: { onLogin: () => void }) {
  const { nav, user, prefs, openFeedback } = useApp();
  const railRef = useRef<HTMLElement>(null);
  const [q, setQ] = useState(""),
    [trending, setTrending] = useState<Item[] | null>(null),
    [attempt, setAttempt] = useState(0),
    [shouldLoad, setShouldLoad] = useState(false);
  // Skip trending fetches while the rail is hidden (display: none below 1000px).
  useEffect(() => {
    if (shouldLoad) return;
    const node = railRef.current;
    if (!node || typeof ResizeObserver === "undefined") {
      setShouldLoad(true);
      return;
    }
    if (node.getBoundingClientRect().width > 0) {
      setShouldLoad(true);
      return;
    }
    const observer = new ResizeObserver((entries) => {
      if (entries.some((entry) => entry.contentRect.width > 0)) {
        setShouldLoad(true);
        observer.disconnect();
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [shouldLoad]);
  useEffect(() => {
    if (!shouldLoad) return;
    let live = true;
    void read<FeedResponse>("/api/hn?feed=top", attempt > 0)
      .then(({ items }) => { if (live) setTrending(items.slice(0, 4)); })
      .catch(() => { if (live) setTrending([]); });
    return () => { live = false; };
  }, [shouldLoad, attempt]);
  return (
    <aside ref={railRef} className="right-rail">
      <form
        className="rail-search search-field"
        onSubmit={(e) => {
          e.preventDefault();
          nav({ screen: "explore", q });
        }}
      >
        <Search size={19} />
        <input
          type="search"
          enterKeyHint="search"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-label="Search hacx"
          placeholder="Search hacx"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <kbd>/</kbd>
      </form>
      {!user && (
        <section className="rail-card x-rail-card join-card">
          <h2>Sign in</h2>
          <button className="primary" onClick={onLogin}>
            Sign in with Hacker News
            <ArrowUpRight size={16} />
          </button>
        </section>
      )}
      <section className="rail-card x-rail-card trends x-whats-happening">
        <div className="rail-card-heading">
          <h2>What&apos;s happening</h2>
        </div>
        {trending === null ? (
          <p className="rail-loading" role="status">Loading…</p>
        ) : trending.length ? (
          trending.map((i) => (
            <button
              key={i.id}
              className="trend x-trend-row"
              onClick={() => nav({ screen: "post", id: i.id })}
            >
              <span className="x-trend-copy">
                <small>{category(i)}</small>
                <strong>{plain(i.title)}</strong>
              </span>
            </button>
          ))
        ) : (
          <div className="rail-loading" role="status">
            Stories unavailable
            <button className="outline" onClick={() => { setTrending(null); setAttempt(n => n + 1); }}>Retry</button>
          </div>
        )}
        <button
          className="rail-more x-show-more"
          onClick={() => nav({ screen: "explore" })}
        >
          Show more
        </button>
      </section>
      <section className="rail-card x-rail-card topic-card">
        <div className="rail-card-heading">
          <h2>Topics</h2>
          <Hash size={18} />
        </div>
        <div className="topic-pills">
          {topics.slice(0, 6).map((t) => (
            <button
              className={prefs.interests.includes(t) ? "selected" : ""}
              key={t}
              onClick={() => nav({ screen: "explore", q: topicQuery[t] })}
            >
              {t}
              <ArrowUpRight size={12} />
            </button>
          ))}
        </div>
      </section>
      <footer className="rail-footer">
        <button onClick={() => nav({ screen: "about" })}>About</button>
        <a href="/guidelines">Community guidelines</a>
        <a href="/faq">FAQ</a>
        <button onClick={() => nav({ screen: "settings" })}>Preferences</button>
        <button onPointerDown={() => { void import("@/components/feedback-dialog"); }} onClick={openFeedback}>Feedback</button>
        <span>© {new Date().getFullYear()} Hacx</span>
      </footer>
    </aside>
  );
}

/* One-time, in-flow hint row at the top of the For you list: points at the
   existing customize sheet for the optional Ask / Show / Jobs tabs. Read via
   useSyncExternalStore so server HTML matches hydration before client storage. */
function TabsHint() {
  const open = useSyncExternalStore(
    subscribeTabsHint,
    getTabsHintSnapshot,
    getServerTabsHintSnapshot,
  );
  // The strip's "+" glows while the hint is on screen (CSS on html[data-tabs-hint]).
  useLayoutEffect(() => {
    if (!open) return;
    const plus = document.querySelector(".home-tabs-customize");
    plus?.classList.add("is-hint-glow");
    return () => { plus?.classList.remove("is-hint-glow"); };
  }, [open]);
  if (!open) return null;
  const retire = () => {
    dismissTabsHint();
    dispatchEvent(new Event(TABS_HINT_DONE));
  };
  return (
    <div className="home-tabs-hint" role="status">
      <button className="home-tabs-hint-add" onClick={() => { retire(); dispatchEvent(new Event("hacx-open-tabs-sheet")); }}>Add Show HN, Ask HN or Jobs tabs here</button>
      <button className="home-tabs-hint-close" aria-label="Dismiss tabs hint" onClick={retire}><X size={16} aria-hidden="true" /></button>
    </div>
  );
}
