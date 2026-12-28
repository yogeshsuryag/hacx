"use client";
import { HacxWordmark } from "@/components/hacx-mark";
import { HacxName } from "@/components/hacx-name";
import dynamic from "next/dynamic";

const ProfileEditor = dynamic(() => import("@/components/profile-editor").then((m) => m.ProfileEditor));
import { ProfileLinks } from "@/components/profile-links";
import { mediaUrl } from "@/lib/profile-media";
import { emptyProfile, websiteLabel, type PublicProfile } from "@/lib/profile";
import { markHacxUser } from "@/lib/hacx-users";
import React, { useState, useEffect, useRef, useCallback } from "react";
import { mergeRetainedItems, refreshRetainedItems, remainingIds } from "@/lib/retained-items";
import { shouldLoadFavorites } from "@/lib/profile-favorites";
import {
  Search,
  Bookmark,
  History,
  ArrowLeft,
  ArrowUpRight,
  MessageCircle,
  Repeat2,
  Plus,
  X,
  Check,
  ChevronRight,
  ChevronDown,
  PenLine,
  CalendarDays,
  MoreHorizontal,
  Share2,
  Settings,
  UserRound,
} from "lucide-react";
import { type Item, plain, topics, topicQuery } from "@/lib/hn";
import {
  HNUser,
  FeedResponse,
  HacxPost,
  api,
  cached,
  prefetchProfile,
  read,
  saveLocal,
  invalidatePublicReads,
} from "@/lib/client";
import { aboutToHtml } from "@/lib/hn-profile-form";
import { JoinedDate, Timestamp } from "@/components/time";
import { useApp } from "@/components/app-context";
import { useTabIndicator } from "@/components/tab-indicator";
import { TabPager } from "@/components/tab-pager";
import { Avatar, Rich, Empty, Loading, Failure, useDismissMenu } from "@/components/common";
import { Story, Comment, SocialPost, MenuPopover, useMenuSheet } from "@/components/stories";
import { TopicDiscovery, TopicFollowToggle } from "@/components/topic-discovery";
import { exploreSearchState, type ExploreSearchState } from "@/lib/navigation";

const libraryTabKeys = ["bookmark", "read"];
const profileTabKeys = ["posts", "replies", "favorites", "hacx"];
const exploreTabs = ["For you", "Trending", "Ask", "Show", ...topics];

function navigateTabs(event: React.KeyboardEvent<HTMLDivElement>) {
  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const index = tabs.indexOf(event.target as HTMLButtonElement);
  if (index < 0) return;
  const destinations: Record<string, number> = {
    ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index - 1 + tabs.length) % tabs.length,
    Home: 0, End: tabs.length - 1,
  };
  const target = tabs[destinations[event.key]];
  if (!target) return;
  event.preventDefault();
  target.focus();
  target.click();
}

function exploreTabSlug(tab: string) {
  return tab.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function exploreTabFromSlug(slug?: string) {
  return exploreTabs.find((tab) => exploreTabSlug(tab) === slug) || "For you";
}

function exploreTabQuery(tab: string) {
  if (tab === "Ask") return "Ask HN";
  if (tab === "Show") return "Show HN";
  return topicQuery[tab] || "";
}

function exploreTabContext(tab: string) {
  return tab === "Ask" || tab === "Show" ? `Trending in ${exploreTabQuery(tab)}` : `Trending in ${tab}`;
}

/** The handle when an Explore query is one @name in the HN user endpoint's form. */
function exploreProfileHandle(query: string) {
  return /^@([\w-]{1,32})$/.exec(query.trim())?.[1] ?? "";
}

function pointsVelocity(item: Item) {
  const ageHours = Math.max(1, (Date.now() / 1000 - item.time) / 3600);
  return (item.score || 0) / ageHours;
}

function TrendRow({ item, context, bookmarked, menu, onOpen, onBookmark, onToggleMenu, onClose }: {
  item: Item;
  context?: string;
  bookmarked: boolean;
  menu: boolean;
  onOpen: () => void;
  onBookmark: () => void;
  onToggleMenu: () => void;
  onClose: () => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  useDismissMenu(menu, onClose, menuRef);
  return (
    <div className="explore-trend-row">
      <button className="explore-trend-hit" onClick={onOpen}>
        {context ? <div className="explore-trend-context">{context}</div> : null}
        <div className="explore-trend-title">{plain(item.title || "Discussion")}</div>
        <div className="explore-trend-meta">{(item.score || 0).toLocaleString()} points · {(item.descendants || item.kids?.length || 0).toLocaleString()} comments</div>
      </button>
      <div className="explore-trend-menu" ref={menuRef}>
        <button className="icon-button" aria-label="Trend options" aria-haspopup="menu" aria-expanded={menu} onClick={onToggleMenu}><MoreHorizontal size={19} /></button>
        {menu && (
          <div className="popover" role="menu">
            <button role="menuitem" onClick={onOpen}>Open post</button>
            <button role="menuitem" onClick={onBookmark}>{bookmarked ? "Remove bookmark" : "Bookmark"}</button>
            <a role="menuitem" href={`https://news.ycombinator.com/item?id=${item.id}`} target="_blank" rel="noopener noreferrer" onClick={onToggleMenu}>View on Hacker News</a>
          </div>
        )}
      </div>
    </div>
  );
}

function SavedSearchRow({ target, menu, onOpen, onToggleMenu, onRemove, onClose }: {
  target: string;
  menu: boolean;
  onOpen: () => void;
  onToggleMenu: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  useDismissMenu(menu, onClose, menuRef);
  return (
    <div className={`saved-search-row${menu ? " menu-open" : ""}`}>
      <button className="saved-search-hit" onClick={onOpen}>
        <Search size={18} />
        <span>{target}</span>
        <ChevronRight size={17} />
      </button>
      <div className="saved-search-menu" ref={menuRef}>
        <button className="icon-button" aria-label="Search options" aria-haspopup="menu" aria-expanded={menu} onClick={onToggleMenu}><MoreHorizontal size={19} /></button>
        {menu && (
          <div className="popover" role="menu">
            <button role="menuitem" onClick={onOpen}>Open search</button>
            <button role="menuitem" onClick={onRemove}>Remove search</button>
          </div>
        )}
      </div>
    </div>
  );
}

type ExploreListStatus = { loading: boolean; count: number; total: number | null };

/**
 * One Explore list (a topic tab, or one result order of a search). Each pager
 * panel owns its own request, items and paging, so neighbours are ready to
 * slide in beside the current one. A query change keeps the previous results
 * on screen until the new ones arrive.
 */
function ExploreList({ q, trending, type, sort, period, browse, tab, active, current, onStatus, onEmptyAction, children }: {
  q: string;
  trending: boolean;
  type: ExploreSearchState["type"];
  sort: ExploreSearchState["sort"];
  period: ExploreSearchState["period"];
  /** Topic browsing (trend rows) rather than a search (story cards). */
  browse: boolean;
  tab: string;
  active: boolean;
  /** Mark this list as the selected one (.explore-results, aria-busy). */
  current: boolean;
  onStatus?: (status: ExploreListStatus) => void;
  onEmptyAction: () => void;
  children?: React.ReactNode;
}) {
  const { nav, saved, bookmark } = useApp();
  const [items, setItems] = useState<Item[]>([]),
    [page, setPage] = useState(0),
    [pages, setPages] = useState(0),
    [total, setTotal] = useState(0),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [attempt, setAttempt] = useState(0),
    [trendMenu, setTrendMenu] = useState<number | null>(null);
  const closeTrendMenu = useCallback(() => setTrendMenu(null), []);
  const queryKey = `${trending}|${q}|${type}|${sort}|${period}`;
  const [lastKey, setLastKey] = useState(queryKey);
  if (lastKey !== queryKey) {
    setLastKey(queryKey);
    setPage(0);
    setTrendMenu(null);
  }
  useEffect(() => {
    let live = true;
    setLoading(true);
    setError("");
    void read<FeedResponse>(
      trending
        ? "/api/hn?feed=best"
        : `/api/hn?action=search&q=${encodeURIComponent(q)}&type=${type}&sort=${sort}&period=${period}&page=${page}`,
    )
      .then((d) => {
        if (!live) return;
        const list = trending
          ? [...d.items].sort((a, b) => pointsVelocity(b) - pointsVelocity(a) || b.id - a.id)
          : d.items;
        setItems((prev) => (page === 0 ? list : [...prev, ...list]));
        setPages(trending ? 0 : d.pages || 0);
        setTotal(trending ? list.length : d.total || 0);
      })
      .catch((e) => {
        if (!live) return;
        // Previous results can bridge a pending query, but don't attribute them
        // to a failed one. A pagination failure keeps the pages already read.
        if (page === 0) {
          setItems([]);
          setPages(0);
        }
        setError(e.message);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [q, trending, type, sort, period, page, attempt]);
  useEffect(() => {
    if (active) onStatus?.({ loading, count: items.length, total: error && page === 0 ? null : total });
  }, [active, loading, items.length, total, error, page, onStatus]);
  const search = Boolean(q) && !browse;
  return (
    <>
      {children}
      <div className={current ? "explore-results explore-results-list" : "explore-results-list"} aria-busy={loading}>
        {error && <Failure title="Search didn’t finish" retryLabel="Retry search" message={error} retry={() => setAttempt((value) => value + 1)} />}
        {browse && !q && (tab === "For you" || tab === "Trending") && items.length > 0 && (
          <h2 className="explore-section-title">Trending on Hacker News</h2>
        )}
        {items.map((i) =>
          i.type === "comment" ? (
            <div className="search-comment" key={i.id}>
              <button onClick={() => nav({ screen: "post", id: i.id })}>
                {plain(i.title || "Discussion")}
              </button>
              <Comment item={i} />
            </div>
          ) : !browse ? (
            <Story key={i.id} item={i} />
          ) : (
            <TrendRow
              key={i.id}
              item={i}
              context={tab === "For you" || tab === "Trending" ? undefined : exploreTabContext(tab)}
              bookmarked={saved.some((s) => s.kind === "bookmark" && s.target === String(i.id))}
              menu={trendMenu === i.id}
              onOpen={() => { setTrendMenu(null); nav({ screen: "post", id: i.id }); }}
              onBookmark={() => { bookmark(i); setTrendMenu(null); }}
              onToggleMenu={() => setTrendMenu((current) => current === i.id ? null : i.id)}
              onClose={closeTrendMenu}
            />
          ),
        )}
        {loading && <Loading label={page ? "Loading more search results" : "Searching Hacker News"} inline={Boolean(items.length)} />}
        {!loading && !error && !items.length && <Empty title={search || (browse && q) ? "No matching stories or comments" : "Explore Hacker News"} action={!q ? <button className="outline" onClick={onEmptyAction}>Search Hacker News</button> : undefined} />}
        {!loading && !error && page + 1 < pages && (
          <button className="load-more" onClick={() => setPage((x) => x + 1)}>
            More results
            <ChevronDown size={16} />
          </button>
        )}
      </div>
    </>
  );
}

const exploreResultTabs = [{ label: "Top", value: "relevance" }, { label: "Latest", value: "new" }] as const;

export function Explore({ initialQuery = "", initialTab, initialType, initialSort, initialPeriod, active = true, focusToken = 0 }: { initialQuery?: string; initialTab?: string; initialType?: ExploreSearchState["type"]; initialSort?: ExploreSearchState["sort"]; initialPeriod?: ExploreSearchState["period"]; active?: boolean; focusToken?: number }) {
  const { nav, saved, saveSearch, removeSearch, prefs, update } = useApp();
  const searchInput = useRef<HTMLInputElement>(null), filterTrigger = useRef<HTMLButtonElement>(null), filterClose = useRef<HTMLButtonElement>(null), hadFiltersOpen = useRef(false);
  const topicTabs = useRef<HTMLDivElement>(null), resultTabs = useRef<HTMLDivElement>(null);
  const previousQuery = useRef(initialQuery);
  const lastFocusToken = useRef(0);
  const [query, setQuery] = useState(initialQuery),
    [search, setSearch] = useState(initialQuery),
    [type, setType] = useState<ExploreSearchState["type"]>(initialType || "story"),
    [sort, setSort] = useState<ExploreSearchState["sort"]>(initialSort || "relevance"),
    [period, setPeriod] = useState<ExploreSearchState["period"]>(initialPeriod || "all"),
    [status, setStatus] = useState<ExploreListStatus>({ loading: true, count: 0, total: 0 }),
    [focused, setFocused] = useState(false),
    [filtersOpen, setFiltersOpen] = useState(false),
    [exploreTab, setExploreTab] = useState(() => exploreTabFromSlug(initialTab)),
    [savedSearchMenu, setSavedSearchMenu] = useState<string | null>(null);
  const closeSavedSearchMenu = useCallback(() => setSavedSearchMenu(null), []);
  const sheet = useMenuSheet(filtersOpen, setFiltersOpen);
  useEffect(() => {
    const state = exploreSearchState({ q: initialQuery, type: initialType, sort: initialSort, period: initialPeriod });
    if (previousQuery.current !== state.q) setQuery(state.q);
    previousQuery.current = state.q;
    setSearch(state.q);
    setType(state.type);
    setSort(state.sort);
    setPeriod(state.period);
    setExploreTab(exploreTabFromSlug(initialTab));
  }, [initialQuery, initialTab, initialType, initialSort, initialPeriod]);
  // The "/" shortcut focuses Explore's own input, but only once this screen is
  // active. ScreenCache keeps inactive screens inert/hidden, and WebKit drops
  // focus() inside such a subtree. Waiting for the active render (then a frame)
  // avoids both that and nav()'s main.focus() stealing focus.
  useEffect(() => {
    if (!active || focusToken === lastFocusToken.current) return;
    lastFocusToken.current = focusToken;
    const frame = requestAnimationFrame(() => searchInput.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [active, focusToken]);
  function updateSearchState(next: ExploreSearchState, preserveDraft = false, tab = exploreTab) {
    const state = exploreSearchState(next);
    if (!preserveDraft) setQuery(state.q);
    setSearch(state.q);
    setType(state.type);
    setSort(state.sort);
    setPeriod(state.period);
    setExploreTab(tab);
    setSavedSearchMenu(null);
    nav({ screen: "explore", tab: exploreTabSlug(tab), ...state }, { focus: false });
  }
  useEffect(() => {
    if (filtersOpen) {
      hadFiltersOpen.current = true;
      filterClose.current?.focus();
    } else if (hadFiltersOpen.current) {
      hadFiltersOpen.current = false;
      filterTrigger.current?.focus();
    }
  }, [filtersOpen]);
  const topicSearch = Boolean(search && !["For you", "Trending"].includes(exploreTab));
  const browsing = !search || topicSearch;
  // Follow the handle being typed, not only a submitted query, so the direct
  // profile row is discoverable before Enter runs a normal search.
  const profileHandle = exploreProfileHandle(query);
  // Only one of these strips is mounted at a time; passing null while it is
  // away also remeasures when the other strip replaces it.
  useTabIndicator(topicTabs, browsing ? exploreTab : null, { reveal: true, fitKey: exploreTabs.join(",") });
  useTabIndicator(resultTabs, !browsing ? sort : null);
  const selectTopic = (tab: string) => {
    const q = tab === "For you" || tab === "Trending" ? "" : exploreTabQuery(tab);
    updateSearchState({ q, type, sort, period }, false, tab);
  };
  const toggleTopicFollow = useCallback((topic: string) => {
    update({
      interests: prefs.interests.includes(topic)
        ? prefs.interests.filter((i) => i !== topic)
        : [...prefs.interests, topic],
    });
  }, [prefs.interests, update]);
  const selectOrder = (value: ExploreSearchState["sort"]) => updateSearchState({ q: search, type, sort: value, period }, true);
  const focusSearch = () => searchInput.current?.focus();
  const savedSearches = saved.filter((s) => s.kind === "search");
  const topicPanel = (tab: string, isActive: boolean) => (
    <ExploreList
      q={tab === "For you" || tab === "Trending" ? "" : exploreTabQuery(tab)}
      trending={tab === "Trending"}
      type={type}
      sort={sort}
      period={period}
      browse
      tab={tab}
      active={isActive && active}
      current={isActive}
      onStatus={setStatus}
      onEmptyAction={focusSearch}
    >
      {topics.includes(tab) && (
        <TopicFollowToggle
          topic={tab}
          followed={prefs.interests.includes(tab)}
          onToggle={toggleTopicFollow}
        />
      )}
      {/* Saved searches live on For you only, so exactly one panel owns them. */}
      {tab === "For you" && savedSearches.length > 0 && (
        <section className="saved-searches" aria-labelledby="saved-searches-heading">
          <h2 id="saved-searches-heading" className="saved-searches-heading">Saved searches</h2>
          {savedSearches.map((s) => (
            <SavedSearchRow
              key={s.target}
              target={s.target}
              menu={savedSearchMenu === s.target}
              onOpen={() => updateSearchState({ q: s.target, type, sort, period }, false, "For you")}
              onToggleMenu={() => setSavedSearchMenu(current => current === s.target ? null : s.target)}
              onRemove={() => { removeSearch(s.target); setSavedSearchMenu(null); }}
              onClose={closeSavedSearchMenu}
            />
          ))}
        </section>
      )}
    </ExploreList>
  );
  const orderPanel = (value: ExploreSearchState["sort"], isActive: boolean) => (
    <ExploreList
      q={search}
      trending={false}
      type={type}
      sort={value}
      period={period}
      browse={false}
      tab={exploreTab}
      active={isActive && active}
      current={isActive}
      onStatus={setStatus}
      onEmptyAction={focusSearch}
    />
  );
  function submit(e: React.FormEvent) {
    e.preventDefault();
    updateSearchState({ q: query.trim(), type, sort, period }, false, "For you");
  }
  const strip = (ref: React.RefObject<HTMLDivElement | null>, extra: string, label: string, buttons: React.ReactNode) => (
    <div ref={ref} className={`feed-tabs explore-tabs${extra}`} role="tablist" aria-label={label} onKeyDown={navigateTabs}>
      {buttons}
      <span className="tab-indicator" aria-hidden="true" />
    </div>
  );
  return (
    <>
      <div className="explore-screen">
      <header className="explore-search" onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget) || event.relatedTarget === filterTrigger.current) {
          setFocused(false);
        }
      }}>
        <form className="search-field" role="search" onSubmit={submit}>
          <Search size={18} />
          <input
            ref={searchInput}
            type="search"
            enterKeyHint="search"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-label="Search Hacker News"
            placeholder="Search hacx"
            value={query}
            onFocus={() => setFocused(true)}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              className="icon-button"
              aria-label="Clear search"
              onClick={() => {
                updateSearchState({ q: "", type, sort, period }, false, "For you");
                searchInput.current?.focus({ preventScroll: true });
              }}
            >
              <X size={17} />
            </button>
          )}
        </form>
        {focused && (
          <button className="explore-cancel" type="button" onMouseDown={event => event.preventDefault()} onClick={event => {
            searchInput.current?.blur();
            setFocused(false);
            if (event.detail === 0) requestAnimationFrame(() => filterTrigger.current?.focus({ preventScroll: true }));
          }}>Cancel</button>
        )}
        <button ref={filterTrigger} className="explore-filter-button" type="button" aria-label="Search filters" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(true)}><Settings size={20} /></button>
      </header>
      {profileHandle && (
        <div className="explore-profile-lookup">
          <button
            type="button"
            className="explore-profile-hit"
            aria-label={`Go to @${profileHandle} on Hacker News`}
            onPointerDown={() => prefetchProfile(profileHandle)}
            onClick={() => nav({ screen: "profile", name: profileHandle })}
          >
            <UserRound size={18} aria-hidden="true" />
            <span className="explore-profile-label">Go to <strong>@{profileHandle}</strong></span>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </div>
      )}
      {browsing
        ? (
          <div className="explore-topics-bar">
            {strip(topicTabs, "", "Explore topics", exploreTabs.map(tab => <button key={tab} role="tab" tabIndex={exploreTab === tab ? 0 : -1} aria-selected={exploreTab === tab} className={exploreTab === tab ? "active" : ""} onClick={() => selectTopic(tab)}><span className="tab-label">{tab}</span></button>))}
            <TopicDiscovery
              activeTab={exploreTab}
              followed={prefs.interests}
              active={active}
              onSelectTopic={selectTopic}
              onToggleFollow={toggleTopicFollow}
            />
          </div>
        )
        : strip(resultTabs, " explore-result-tabs", "Search result order", exploreResultTabs.map(tab => <button key={tab.label} role="tab" tabIndex={sort === tab.value ? 0 : -1} aria-selected={sort === tab.value} className={sort === tab.value ? "active" : ""} onClick={() => selectOrder(tab.value)}><span className="tab-label">{tab.label}</span></button>))}
      {filtersOpen && <MenuPopover close={sheet.close} closing={sheet.closing} role="dialog" modal label="Search filters" className="explore-filter-sheet">
        <div className="explore-sheet-heading"><strong>Search filters</strong><button ref={filterClose} className="icon-button" type="button" aria-label="Close filters" onClick={sheet.close}><X size={20} /></button></div>
        <div className="search-controls">
        <div className="segmented">
          {["story", "comment"].map((t) => (
            <button
              className={type === t ? "active" : ""}
              key={t}
              onClick={() => updateSearchState({ q: search, type: t as ExploreSearchState["type"], sort, period }, true)}
            >
              {t === "story" ? "Stories" : "Comments"}
            </button>
          ))}
        </div>
        <select
          aria-label="Search ordering"
          value={sort}
          onChange={(e) => updateSearchState({ q: search, type, sort: e.target.value as ExploreSearchState["sort"], period }, true)}
        >
          <option value="relevance">Most relevant</option>
          <option value="new">Most recent</option>
        </select>
        <select
          aria-label="Search period"
          value={period}
          onChange={(e) => updateSearchState({ q: search, type, sort, period: e.target.value as ExploreSearchState["period"] }, true)}
        >
          <option value="all">All time</option>
          <option value="day">24 hours</option>
          <option value="week">This week</option>
          <option value="year">This year</option>
        </select>
        </div>
      </MenuPopover>}
      <div className={`section-label${!browsing ? " has-query" : ""}`}>
        <span>
          {!browsing
            ? status.loading
              ? status.count ? `Showing previous results while searching for “${search}”…` : `Searching the archive for “${search}”…`
              : status.total === null ? "" : `${status.total.toLocaleString()} results for “${search}”`
            : ""}
        </span>
        {!browsing && (
          <button onClick={() => saveSearch(search)}>
            <Plus size={14} />
            Save search
          </button>
        )}
      </div>
      {browsing
        ? <TabPager key="topics" tabs={exploreTabs} current={exploreTab} onSelect={selectTopic} stripRef={topicTabs} render={topicPanel} className="explore-pager" />
        : <TabPager key="orders" tabs={exploreResultTabs.map(tab => tab.value)} current={sort} onSelect={selectOrder} stripRef={resultTabs} render={orderPanel} className="explore-pager" />}
      </div>
    </>
  );
}

type ProfilePayload = { user: HNUser; items: Item[]; more?: boolean };
const profileRequest = (who: string) => `/api/hn?action=user&name=${encodeURIComponent(who)}`;

function ProfileFindLink({ name, active }: { name: string; active: boolean }) {
  const { nav, user } = useApp();
  const [listed, setListed] = useState<string>();
  useEffect(() => {
    if (!active) return;
    let current = true;
    void api<{ profile: { username: string } | null }>("/api/find?user=" + encodeURIComponent(name), undefined, true)
      .then(({ profile }) => { if (current) setListed(profile?.username); })
      .catch(() => { if (current) setListed(undefined); });
    return () => { current = false; };
  }, [active, name]);
  if (listed !== name) return null;
  return <button className="find-profile-link" onClick={() => nav({ screen: "find", q: "@" + name, tab: "people" })}>
    {user?.id === name ? "My Find profile" : "Open to introductions"}<ChevronRight size={16} />
  </button>;
}

export function Profile({ name, active = true }: { name: string; active?: boolean }) {
  const { user, nav, goBack, saved, follow, notice, publication } = useApp();
  const [data, setData] = useState<ProfilePayload | null>(() => cached<ProfilePayload>(profileRequest(name)) ?? null),
    [error, setError] = useState(""),
    [tab, setTab] = useState("posts"),
    [attempt, setAttempt] = useState(0),
    [social, setSocial] = useState<HacxPost[]>([]),
    [favorites, setFavorites] = useState<Item[]>([]),
    [favoritesMore, setFavoritesMore] = useState(false),
    [favoritesError, setFavoritesError] = useState(""),
    [favoritesPage, setFavoritesPage] = useState(0),
    [favoritesLoaded, setFavoritesLoaded] = useState(false),
    [favoritesAttempt, setFavoritesAttempt] = useState(0),
    [requested, setRequested] = useState<number[]>(() => (cached<ProfilePayload>(profileRequest(name))?.user.submitted || []).slice(0, 24)),
    [pendingItems, setPendingItems] = useState<Item[]>([]),
    [pendingSocial, setPendingSocial] = useState<HacxPost[]>([]),
    [loadingMore, setLoadingMore] = useState(false),
    [profileScrolled, setProfileScrolled] = useState(false),
    [profileMenu, setProfileMenu] = useState(false),
    [custom, setCustom] = useState<PublicProfile | null>(null),
    [editing, setEditing] = useState(false);
  const profileTabs = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useDismissMenu(active && profileMenu, () => setProfileMenu(false), menuRef);
  async function shareProfile() {
    setProfileMenu(false);
    try {
      if (navigator.share) await navigator.share({ title: name, url: location.href });
      else {
        await navigator.clipboard.writeText(location.href);
        notice("Profile link copied");
      }
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) notice("Couldn’t share the profile. Copy the address from your browser.");
    }
  }
  // The activity strip mounts with the posts, after the optimistic shell, so
  // its first render is not the one the layout effect saw. Re-measure then.
  useTabIndicator(profileTabs, tab, { reveal: true, fitKey: data ? "ready" : "loading" });
  const loaded = useRef({ data, social });
  const lastPublication = useRef(publication);
  loaded.current = { data, social };
  useEffect(() => {
    let active = true;
    const url = profileRequest(name);
    const hit = attempt === 0 ? cached<ProfilePayload>(url) : undefined;
    if (hit) {
      setData(hit);
      setRequested((hit.user.submitted || []).slice(0, 24));
      setError("");
    } else if (attempt === 0) {
      setData(null);
      setRequested([]);
      setPendingItems([]);
      setPendingSocial([]);
      setError("");
    } else setError("");
    void read<ProfilePayload>(url, attempt > 0)
      .then((d) => {
        if (active) {
          setData(d);
          setRequested((d.user.submitted || []).slice(0, 24));
          setError("");
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [name, attempt]);
  useEffect(() => {
    let active = true;
    setFavorites([]); setFavoritesPage(0); setFavoritesMore(false); setFavoritesError(""); setFavoritesLoaded(false);
    return () => { active = false; };
  }, [name, attempt]);
  useEffect(() => {
    // Load as soon as Favorites is the current tab or its neighbour, so its
    // panel is ready to slide in beside the current one.
    const nearFavorites = Math.abs(profileTabKeys.indexOf(tab) - profileTabKeys.indexOf("favorites")) <= 1;
    if (!shouldLoadFavorites(nearFavorites ? "favorites" : tab, favoritesLoaded)) return;
    let active = true;
    void api<{ items: Item[]; more?: boolean }>(`/api/account/actions?action=favorites&name=${encodeURIComponent(name)}&page=0`)
      .then(result => { if (active) { setFavorites(result.items); setFavoritesMore(Boolean(result.more)); setFavoritesLoaded(true); } })
      .catch(e => { if (active) setFavoritesError((e as Error).message); });
    return () => { active = false; };
  }, [name, attempt, tab, favoritesLoaded, favoritesAttempt]);
  useEffect(() => {
    let active = true;
    void api<{ posts: HacxPost[] }>(
      `/api/social?profile=${encodeURIComponent(name)}`,
    )
      .then((d) => { if (active) setSocial(d.posts); })
      .catch(() => {});
    return () => { active = false; };
  }, [name, attempt]);
  useEffect(() => {
    if (lastPublication.current === publication) return;
    lastPublication.current = publication;
    if (user?.id !== name) return;
    let active = true;
    void Promise.all([
      read<{ user: HNUser; items: Item[] }>(`/api/hn?action=user&name=${encodeURIComponent(name)}`, true),
      api<{ posts: HacxPost[] }>(`/api/social?profile=${encodeURIComponent(name)}`),
    ]).then(([fresh, quotes]) => {
      if (!active) return;
      const current = loaded.current;
      setPendingItems(previous => mergeRetainedItems(previous, fresh.items.filter(item => !current.data?.items.some(old => old.id === item.id))));
      setPendingSocial(previous => mergeRetainedItems(previous, quotes.posts.filter(item => !current.social.some(old => old.id === item.id))));
      setRequested(previous => [...new Set([...previous, ...(fresh.user.submitted || []).slice(0, 24)])]);
      setData(previous => previous ? { ...previous, user: fresh.user, items: refreshRetainedItems(previous.items, fresh.items) } : { ...fresh });
      setSocial(previous => refreshRetainedItems(previous, quotes.posts));
    }).catch(() => {});
    return () => { active = false; };
  }, [publication, name, user?.id]);
  useEffect(() => {
    // ScreenCache keeps profile screens mounted while inactive, so never poll
    // every frame here: that would burn CPU/battery on retained screens forever.
    // Re-read scrollY in a single, coalesced rAF after mount, after this screen
    // becomes active, and after each scroll event instead. WebKit can dispatch
    // `scroll` late (or only `scrollend`) for a programmatic scrollTo; reading
    // scrollY inside rAF keeps the visible/interactive states in sync in every
    // engine without a perpetual loop. `name` in the deps resets the state for a
    // different profile, matching the other per-profile effects.
    if (!active) return;
    let frame = 0;
    let scrolled: boolean | undefined;
    const check = () => {
      const next = window.scrollY > 170;
      if (next === scrolled) return;
      scrolled = next;
      setProfileScrolled(next);
    };
    const recheck = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        check();
      });
    };
    recheck();
    addEventListener("scroll", recheck, { passive: true });
    addEventListener("scrollend", recheck);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      removeEventListener("scroll", recheck);
      removeEventListener("scrollend", recheck);
    };
  }, [name, active]);
  const following = saved.some((s) => s.kind === "follow" && s.target === name),
    own = user?.id === name;
  useEffect(() => {
    let active = true;
    setCustom(null);
    void api<{ profile: PublicProfile }>(`/api/profile?user=${encodeURIComponent(name)}`, undefined, own)
      .then((d) => { if (active) { setCustom(d.profile); if (d.profile.is_hacx) markHacxUser(name, d.profile.avatar_v); } })
      .catch(() => {});
    return () => { active = false; };
  }, [name, own]);
  const showHn = data ? data.items.filter((i) => i.type !== "comment" && /^show hn\b/i.test(i.title || "")).slice(0, 3) : [];
  const remaining = remainingIds(data?.user.submitted, requested);
  const newCount = tab === "hacx" ? pendingSocial.length : pendingItems.filter(item => tab === "replies" ? item.type === "comment" : item.type !== "comment").length;
  return (
    <>
      {editing && <ProfileEditor username={name} initial={custom ?? emptyProfile} close={() => setEditing(false)} saved={(next, about) => { setCustom(next); if (about !== undefined) { invalidatePublicReads(); setData((d) => d && { ...d, user: { ...d.user, about: aboutToHtml(about) } }); } }} />}
      <header className={`x-profile-collapse${profileScrolled ? " is-visible" : ""}`} aria-hidden={!profileScrolled}>
        <button className="icon-button" data-back aria-label="Go back" tabIndex={profileScrolled ? 0 : -1} onClick={() => goBack()}>
          <ArrowLeft size={21} />
        </button>
        <div><strong>{name}</strong>{data && <span>{(data.user.submitted || []).length.toLocaleString()} submissions</span>}</div>
      </header>
      <section className="x-profile" aria-label={`${name}'s profile`} aria-busy={!data || undefined}>
        <div className="x-profile-banner">
          {custom?.banner_v ? <img className="x-profile-banner-img" src={mediaUrl(name, "banner", custom.banner_v)} alt="" /> : <HacxWordmark className="x-profile-mark" cap={64} title="hacx" />}
          <button className="x-profile-round x-profile-back" data-back aria-label="Go back" onClick={() => goBack()}><ArrowLeft size={20} /></button>
          <div className="x-profile-tools">
            <button className="x-profile-round" aria-label="Search Hacker News" onClick={() => nav({ screen: "explore" })}><Search size={19} /></button>
            <div className="x-profile-menu-wrap" ref={menuRef} onBlur={event => {
              if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setProfileMenu(false);
            }}>
              <button className="x-profile-round" aria-label="More profile options" aria-expanded={profileMenu} onClick={() => setProfileMenu(value => !value)}><MoreHorizontal size={21} /></button>
              {profileMenu && <div className="x-profile-menu">
                <a href={`https://news.ycombinator.com/user?id=${encodeURIComponent(name)}`} target="_blank" rel="noopener noreferrer" onClick={() => setProfileMenu(false)}>View on Hacker News <ArrowUpRight size={16} /></a>
                <button onClick={shareProfile}>Share profile <Share2 size={16} /></button>
              </div>}
            </div>
          </div>
        </div>
        <div className="profile-info">
          <div className="profile-top">
            {custom?.avatar_v ? <span className="avatar" style={{ width: 80, height: 80 }}><img className="avatar-photo" src={mediaUrl(name, "avatar", custom.avatar_v)} alt="" /></span> : <Avatar name={name} size={80} />}
            {own ? <button className="outline" onPointerDown={() => { void import("@/components/profile-editor"); }} onClick={() => setEditing(true)}>Edit profile</button> : <button className={following ? "outline" : "primary"} onClick={() => follow(name)}>{following ? <><Check size={16} />Following</> : "Follow"}</button>}
          </div>
          <h2>{custom?.display_name || name}</h2>
          <p className="muted profile-handle">
            <span className="profile-handle-text"><HacxName username={name}>@{name}</HacxName></span>
            {data && <span>· <strong>{data.user.karma.toLocaleString()}</strong> karma</span>}
            {data && data.user.created * 1000 >= Date.UTC(2007, 0, 1) && data.user.created * 1000 <= Date.now() && <span>· Joined <JoinedDate time={data.user.created} /></span>}
          </p>
          {data?.user.about && <div className="x-profile-bio"><Rich html={data.user.about} /></div>}
          {custom && <ProfileLinks profile={custom} />}
          {data && <ProfileFindLink name={name} active={active} />}
        </div>
      </section>
      {error && !data ? (
        <Failure message={error} retry={() => setAttempt((x) => x + 1)} />
      ) : !data ? (
        <Loading label={`Loading posts by ${name}`} />
      ) : (
        <>
          <div ref={profileTabs} className="feed-tabs profile-tabs" role="tablist" aria-label={`${name}'s activity`} onKeyDown={navigateTabs}>
            {profileTabKeys.map((t) => (
              <button
                className={tab === t ? "active" : ""}
                id={`profile-tab-${t}`}
                role="tab"
                aria-selected={tab === t}
                tabIndex={tab === t ? 0 : -1}
                key={t}
                onClick={() => setTab(t)}
              >
                <span className="tab-label">{t === "posts"
                  ? "Posts"
                  : t === "replies"
                    ? "Replies"
                    : t === "favorites" ? "Favorites" : "Reposts & quotes"}</span>
              </button>
            ))}
          <span className="tab-indicator" aria-hidden="true" />
          </div>
          <TabPager
            tabs={profileTabKeys}
            current={tab}
            onSelect={setTab}
            stripRef={profileTabs}
            panelClassName="profile-tabpanel"
            panelProps={(t) => ({ role: "tabpanel", "aria-labelledby": `profile-tab-${t}` })}
            render={(tab, isActive) => <>
          {tab === "posts" && showHn.length > 0 && <div className="profile-showhn"><strong>Show HN</strong>{showHn.map((i) => <button key={i.id} onClick={() => nav({ screen: "post", id: i.id })}>{plain(i.title || "")}</button>)}</div>}
          {isActive && newCount > 0 && <button className="new-posts" onClick={() => {
            setData(previous => previous ? { ...previous, items: mergeRetainedItems(pendingItems, previous.items) } : previous);
            setSocial(previous => mergeRetainedItems(pendingSocial, previous));
            setPendingItems([]); setPendingSocial([]);
            window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
          }}>{newCount} new {newCount === 1 ? "post" : "posts"}</button>}
          {tab === "favorites" && favoritesError ? <Failure message={favoritesError} retry={() => { setFavoritesError(""); setFavoritesLoaded(false); setFavoritesAttempt(value => value + 1); }} /> : tab === "favorites" ? favorites.map(item => <Story key={item.id} item={item} />) : tab === "hacx"
            ? social.map((p) => (
                <SocialPost
                  key={p.id}
                  post={p}
                  remove={() =>
                    setSocial((prev) => prev.filter((i) => i.id !== p.id))
                  }
                />
              ))
            : data.items
                .filter((i) =>
                  tab === "replies"
                    ? i.type === "comment"
                    : i.type !== "comment",
                )
                .map((i) =>
                  i.type === "comment" ? (
                    <div className="profile-comment" key={i.id}>
                      <Comment item={i} />
                    </div>
                  ) : (
                    <Story key={i.id} item={i} />
                  ),
                )}
          {tab === "hacx" && !social.length && (
            <Empty icon={Repeat2} title="No reposts or quotes" />
          )}
          {tab === "favorites" && !favoritesError && !favorites.length && <Empty icon={Bookmark} title="No favorites" />}
          {tab !== "hacx" && tab !== "favorites" &&
            !data.items.some((i) =>
              tab === "replies" ? i.type === "comment" : i.type !== "comment",
            ) && <Empty icon={PenLine} title="No posts yet" />}
          {tab === "favorites" && favoritesMore && (
            <button className="load-more" disabled={loadingMore} onClick={async () => {
              setLoadingMore(true);
              try {
                const page = favoritesPage + 1;
                const next = await api<{ items: Item[]; more?: boolean }>(`/api/account/actions?action=favorites&name=${encodeURIComponent(name)}&page=${page}`);
                setFavorites(previous => mergeRetainedItems(previous, next.items)); setFavoritesPage(page); setFavoritesMore(Boolean(next.more));
              } catch (e) { notice((e as Error).message); }
              setLoadingMore(false);
            }}>{loadingMore ? "Loading…" : "More favorites"}<ChevronDown size={16} /></button>
          )}
          {tab !== "hacx" && tab !== "favorites" && remaining.length > 0 && (
            <button
              className="load-more"
              disabled={loadingMore}
              onClick={async () => {
                setLoadingMore(true);
                try {
                  const ids = remaining.slice(0, 24);
                  const next = await read<{ items: Item[] }>(`/api/hn?action=children&ids=${ids.join(",")}`);
                  setData((d) =>
                    d
                      ? {
                          ...d,
                          items: mergeRetainedItems(d.items, next.items.filter(item => !item.deleted)),
                        }
                      : d,
                  );
                  setRequested(previous => [...new Set([...previous, ...ids])]);
                } catch (e) {
                  notice((e as Error).message);
                }
                setLoadingMore(false);
              }}
            >
              {loadingMore ? "Loading…" : "More activity"}
              <ChevronDown size={16} />
            </button>
          )}
          </>}
          />
        </>
      )}
    </>
  );
}

/** X-style "own profile" while signed out: never someone else's profile. */
export function SignedOutProfile() {
  const { login } = useApp();
  return (
    <section className="signed-out-profile" aria-label="Profile">
      <header className="page-header">
        <h1>Profile</h1>
      </header>
      <div className="signed-out-profile-body">
        <span className="guest-avatar signed-out-profile-avatar" aria-hidden="true"><UserRound size={36} /></span>
        <h2>You’re not signed in</h2>
        <p>Sign in with Hacker News to see your posts, replies and favorites.</p>
        <button className="primary" onPointerDown={() => { void import("@/components/dialogs"); }} onClick={login}>Sign in</button>
      </div>
    </section>
  );
}

export function Library() {
  const { saved, nav } = useApp();
  const [tab, setTab] = useState("bookmark"),
    [filter, setFilter] = useState("");
  const libraryTabs = useRef<HTMLDivElement>(null);
  useTabIndicator(libraryTabs, tab);
  const search = useRef<HTMLInputElement>(null);
  const query = filter.trim().toLowerCase();
  const clear = () => {
    setFilter("");
    search.current?.focus({ preventScroll: true });
  };
  const itemsFor = (kind: string) => saved
    .filter(s => s.kind === kind)
    .map(s => s.data as Item)
    .filter(item => item?.id && (!query ||
      [plain(item.title), plain(item.text), item.by, item.url].some(value => value?.toLowerCase().includes(query))));
  return (
    <>
      <header className="page-header">
        <div>
          <h1>Your library</h1>
        </div>
      </header>
      <div ref={libraryTabs} className="feed-tabs" role="tablist" aria-label="Library" onKeyDown={navigateTabs}>
        <button
          role="tab"
          aria-selected={tab === "bookmark"}
          tabIndex={tab === "bookmark" ? 0 : -1}
          className={tab === "bookmark" ? "active" : ""}
          onClick={() => setTab("bookmark")}
        >
          <span className="tab-label">Bookmarks</span>
        </button>
        <button
          role="tab"
          aria-selected={tab === "read"}
          tabIndex={tab === "read" ? 0 : -1}
          className={tab === "read" ? "active" : ""}
          onClick={() => setTab("read")}
        >
          <span className="tab-label">Reading history</span>
        </button>
        <span className="tab-indicator" aria-hidden="true" />
      </div>
      <div className="explore-search">
        <div className="search-field">
          <Search size={18} />
          <input
            type="search"
            enterKeyHint="done"
            ref={search}
            aria-label="Search your library"
            placeholder={tab === "bookmark" ? "Search bookmarks" : "Search reading history"}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={event => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape" && filter) { event.preventDefault(); clear(); }
            }}
          />
          {filter && <button type="button" aria-label="Clear library search" className="library-clear" onClick={clear}>
            <X size={17} aria-hidden />
          </button>}
        </div>
      </div>
      <TabPager
        tabs={libraryTabKeys}
        current={tab}
        onSelect={setTab}
        stripRef={libraryTabs}
        render={(kind) => {
          const items = itemsFor(kind);
          return items.length ? (
            items.map((i) => <Story key={i.id} item={i} />)
          ) : (
            <Empty
              icon={query ? Search : kind === "bookmark" ? Bookmark : History}
              title={query ? "No matches" : kind === "bookmark" ? "No bookmarks yet" : "No reading history"}
              action={query ? <button className="outline" onClick={clear}>Clear search</button> :
                <button className="primary" onClick={() => nav({ screen: "home" })}>
                  Discover stories
                </button>
              }
            />
          );
        }}
      />
    </>
  );
}
