"use client";
import { HacxWordmark } from "@/components/hacx-mark";
import { HacxName } from "@/components/hacx-name";
import { ProfileEditor } from "@/components/profile-editor";
import { emptyProfile, PROFILE_TAG_LABELS, websiteLabel, type PublicProfile } from "@/lib/profile";
import { markHacxUser } from "@/lib/hacx-users";
import React, { useState, useEffect, useRef } from "react";
import { mergeRetainedItems, refreshRetainedItems, remainingIds } from "@/lib/retained-items";
import { shouldLoadFavorites } from "@/lib/profile-favorites";
import {
  Search,
  Bookmark,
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
  Mail,
  Phone,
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
  read,
  saveLocal,
} from "@/lib/client";
import { JoinedDate, Timestamp } from "@/components/time";
import { useApp } from "@/components/app-context";
import { useTabIndicator } from "@/components/tab-indicator";
import { TabPager } from "@/components/tab-pager";
import { Avatar, Rich, Empty, Loading, Failure } from "@/components/common";
import { Story, Comment, SocialPost, MenuPopover, useMenuSheet } from "@/components/stories";
import { exploreSearchState, type ExploreSearchState } from "@/lib/navigation";

const libraryTabKeys = ["bookmark", "read"];
const profileTabKeys = ["posts", "replies", "favorites", "hacx"];
const exploreTabs = ["For you", "Trending", "Ask", "Show", ...topics];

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

function pointsVelocity(item: Item) {
  const ageHours = Math.max(1, (Date.now() / 1000 - item.time) / 3600);
  return (item.score || 0) / ageHours;
}

function TrendRow({ item, context, bookmarked, menu, onOpen, onBookmark, onToggleMenu }: {
  item: Item;
  context?: string;
  bookmarked: boolean;
  menu: boolean;
  onOpen: () => void;
  onBookmark: () => void;
  onToggleMenu: () => void;
}) {
  return (
    <div className="explore-trend-row">
      <button className="explore-trend-hit" onClick={onOpen}>
        {context ? <div className="explore-trend-context">{context}</div> : null}
        <div className="explore-trend-title">{plain(item.title || "Discussion")}</div>
        <div className="explore-trend-meta">{(item.score || 0).toLocaleString()} points · {(item.descendants || item.kids?.length || 0).toLocaleString()} comments</div>
      </button>
      <div className="explore-trend-menu">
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

function SavedSearchRow({ target, menu, onOpen, onToggleMenu, onRemove }: {
  target: string;
  menu: boolean;
  onOpen: () => void;
  onToggleMenu: () => void;
  onRemove: () => void;
}) {
  return (
    <div className={`saved-search-row${menu ? " menu-open" : ""}`}>
      <button className="saved-search-hit" onClick={onOpen}>
        <Search size={18} />
        <span>{target}</span>
        <ChevronRight size={17} />
      </button>
      <div className="saved-search-menu">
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

type ExploreListStatus = { loading: boolean; count: number; total: number };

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
        if (live) setError(e.message);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [q, trending, type, sort, period, page, attempt]);
  useEffect(() => {
    if (active) onStatus?.({ loading, count: items.length, total });
  }, [active, loading, items.length, total, onStatus]);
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
              onOpen={() => nav({ screen: "post", id: i.id })}
              onBookmark={() => { bookmark(i); setTrendMenu(null); }}
              onToggleMenu={() => setTrendMenu((current) => current === i.id ? null : i.id)}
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
  // Only one of these strips is mounted at a time; passing null while it is
  // away also remeasures when the other strip replaces it.
  useTabIndicator(topicTabs, browsing ? exploreTab : null, { reveal: true, fitKey: exploreTabs.join(",") });
  useTabIndicator(resultTabs, !browsing ? sort : null);
  const selectTopic = (tab: string) => {
    const q = tab === "For you" || tab === "Trending" ? "" : exploreTabQuery(tab);
    updateSearchState({ q, type, sort, period }, false, tab);
  };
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
        <div className="topic-pills explore-topic-follow">
          <button
            aria-pressed={prefs.interests.includes(tab)}
            className={prefs.interests.includes(tab) ? "selected" : ""}
            onClick={() => update({
              interests: prefs.interests.includes(tab)
                ? prefs.interests.filter((i) => i !== tab)
                : [...prefs.interests, tab],
            })}
          >
            {prefs.interests.includes(tab) ? "Following" : "Follow"} {tab}
          </button>
        </div>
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
    <div ref={ref} className={`feed-tabs explore-tabs${extra}`} role="tablist" aria-label={label} onKeyDown={event => {
      const tabs = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
      const index = tabs.indexOf(event.target as HTMLButtonElement);
      const next = event.key === "ArrowRight" ? (index + 1) % tabs.length : event.key === "ArrowLeft" ? (index - 1 + tabs.length) % tabs.length : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : -1;
      if (next >= 0) { event.preventDefault(); tabs[next].focus(); tabs[next].click(); }
    }}>
      {buttons}
      <span className="tab-indicator" aria-hidden="true" />
    </div>
  );
  return (
    <>
      <div className="explore-screen">
      <header className="explore-search">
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
            onBlur={() => setFocused(false)}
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
        {focused && <button className="explore-cancel" type="button" onMouseDown={event => event.preventDefault()} onClick={() => { searchInput.current?.blur(); setFocused(false); }}>Cancel</button>}
        <button ref={filterTrigger} className="explore-filter-button" type="button" aria-label="Search filters" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(true)}><Settings size={20} /></button>
      </header>
      {browsing
        ? strip(topicTabs, "", "Explore topics", exploreTabs.map(tab => <button key={tab} role="tab" tabIndex={exploreTab === tab ? 0 : -1} aria-selected={exploreTab === tab} className={exploreTab === tab ? "active" : ""} onClick={() => selectTopic(tab)}><span className="tab-label">{tab}</span></button>))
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
              : `${status.total.toLocaleString()} results for “${search}”`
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

export function Profile({ name, active = true }: { name: string; active?: boolean }) {
  const { user, nav, goBack, saved, follow, notice, publication } = useApp();
  const [data, setData] = useState<{
      user: HNUser;
      items: Item[];
      more?: boolean;
    } | null>(null),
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
    [requested, setRequested] = useState<number[]>([]),
    [pendingItems, setPendingItems] = useState<Item[]>([]),
    [pendingSocial, setPendingSocial] = useState<HacxPost[]>([]),
    [loadingMore, setLoadingMore] = useState(false),
    [profileScrolled, setProfileScrolled] = useState(false),
    [profileMenu, setProfileMenu] = useState(false),
    [custom, setCustom] = useState<PublicProfile | null>(null),
    [editing, setEditing] = useState(false);
  const profileTabs = useRef<HTMLDivElement>(null);
  // The strip mounts only after the profile request resolves, so its first
  // render is not the one the layout effect saw. Re-measure when it appears.
  useTabIndicator(profileTabs, tab, { reveal: true, fitKey: data ? "ready" : "loading" });
  const loaded = useRef({ data, social });
  const lastPublication = useRef(publication);
  loaded.current = { data, social };
  useEffect(() => {
    let active = true;
    setData(null);
    setRequested([]);
    setPendingItems([]);
    setPendingSocial([]);
    setError("");
    void read<{ user: HNUser; items: Item[]; more?: boolean }>(
      `/api/hn?action=user&name=${encodeURIComponent(name)}`,
      attempt > 0,
    )
      .then((d) => {
        if (active) {
          setData(d);
          setRequested((d.user.submitted || []).slice(0, 24));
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
      .then((d) => { if (active) { setCustom(d.profile); if (d.profile.is_hacx) markHacxUser(name); } })
      .catch(() => {});
    return () => { active = false; };
  }, [name, own]);
  const showHn = data ? data.items.filter((i) => i.type !== "comment" && /^show hn\b/i.test(i.title || "")).slice(0, 3) : [];
  const remaining = remainingIds(data?.user.submitted, requested);
  const newCount = tab === "hacx" ? pendingSocial.length : pendingItems.filter(item => tab === "replies" ? item.type === "comment" : item.type !== "comment").length;
  return (
    <>
      {editing && <ProfileEditor username={name} initial={custom ?? emptyProfile} close={() => setEditing(false)} saved={setCustom} />}
      <header className={`x-profile-collapse${profileScrolled ? " is-visible" : ""}`} aria-hidden={!profileScrolled}>
        <button className="icon-button" data-back aria-label="Go back" tabIndex={profileScrolled ? 0 : -1} onClick={() => goBack()}>
          <ArrowLeft size={21} />
        </button>
        <div><strong>{name}</strong><span>{(data?.user.submitted || []).length.toLocaleString()} submissions</span></div>
      </header>
      {error ? (
        <Failure message={error} retry={() => setAttempt((x) => x + 1)} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <section className="x-profile" aria-label={`${name}'s profile`}>
            <div className="x-profile-banner">
              <HacxWordmark className="x-profile-mark" cap={64} title="hacx" />
              <button className="x-profile-round x-profile-back" data-back aria-label="Go back" onClick={() => goBack()}><ArrowLeft size={20} /></button>
              <div className="x-profile-tools">
                <button className="x-profile-round" aria-label="Search Hacker News" onClick={() => nav({ screen: "explore" })}><Search size={19} /></button>
                <div className="x-profile-menu-wrap">
                  <button className="x-profile-round" aria-label="More profile options" aria-expanded={profileMenu} onClick={() => setProfileMenu(value => !value)}><MoreHorizontal size={21} /></button>
                  {profileMenu && <div className="x-profile-menu">
                    <a href={`https://news.ycombinator.com/user?id=${encodeURIComponent(name)}`} target="_blank" rel="noopener noreferrer" onClick={() => setProfileMenu(false)}>View on Hacker News <ArrowUpRight size={16} /></a>
                    <button onClick={() => { setProfileMenu(false); if (navigator.share) void navigator.share({ title: name, url: location.href }).catch(() => {}); else void navigator.clipboard?.writeText(location.href); }}>Share profile <Share2 size={16} /></button>
                  </div>}
                </div>
              </div>
            </div>
            <div className="profile-info">
              <div className="profile-top">
                <Avatar name={name} size={80} />
                {own ? <button className="outline" onClick={() => setEditing(true)}>Edit profile</button> : <button className={following ? "outline" : "primary"} onClick={() => follow(name)}>{following ? <><Check size={16} />Following</> : "Follow"}</button>}
              </div>
              <h2>{custom?.display_name || name}</h2>
              <p className="muted profile-handle">
                <HacxName username={name}>@{name}</HacxName>
                <span>· <strong>{data.user.karma.toLocaleString()}</strong> karma</span>
                {data.user.created * 1000 >= Date.UTC(2007, 0, 1) && data.user.created * 1000 <= Date.now() && <span>· Joined <JoinedDate time={data.user.created} /></span>}
              </p>
              {custom?.building && <p className="profile-building">{custom.building}</p>}
              {!!custom?.tags.length && <div className="profile-chips">{custom.tags.map((tag) => <span className="profile-chip" key={tag}>{PROFILE_TAG_LABELS[tag]}</span>)}</div>}
              {custom?.bio ? <div className="x-profile-bio">{custom.bio}</div> : data.user.about && <div className="x-profile-bio"><Rich html={data.user.about} /></div>}
              {custom && (custom.x || custom.github || custom.linkedin || custom.website || custom.email || custom.phone) && <div className="profile-badges">
                {custom.x && <a className="profile-badge" href={`https://x.com/${encodeURIComponent(custom.x)}`} target="_blank" rel="nofollow noopener noreferrer"><b>X</b>@{custom.x}</a>}
                {custom.github && <a className="profile-badge" href={`https://github.com/${encodeURIComponent(custom.github)}`} target="_blank" rel="nofollow noopener noreferrer"><b>GitHub</b>@{custom.github}</a>}
                {custom.linkedin && <a className="profile-badge" href={`https://www.linkedin.com/in/${encodeURIComponent(custom.linkedin)}`} target="_blank" rel="nofollow noopener noreferrer"><b>LinkedIn</b>{custom.linkedin}</a>}
                {custom.website && <a className="profile-badge" href={custom.website} target="_blank" rel="nofollow noopener noreferrer"><b>Web</b>{websiteLabel(custom.website)}</a>}
                {custom.email && <button type="button" className="profile-badge" aria-label="Email" onClick={() => { location.href = `mailto:${custom.email}`; }}><Mail size={14} /><span>{custom.email.split("@")[0]}<i>@</i>{custom.email.split("@")[1]}</span></button>}
                {custom.phone && <button type="button" className="profile-badge" aria-label="Phone" onClick={() => { location.href = `tel:${custom.phone}`; }}><Phone size={14} />{custom.phone}</button>}
              </div>}
            </div>
          </section>
          <div ref={profileTabs} className="feed-tabs profile-tabs" role="tablist" aria-label={`${name}'s activity`} onKeyDown={event => {
            const tabs = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
            const index = tabs.indexOf(event.target as HTMLButtonElement);
            const next = event.key === "ArrowRight" ? (index + 1) % tabs.length : event.key === "ArrowLeft" ? (index - 1 + tabs.length) % tabs.length : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : -1;
            if (next >= 0) { event.preventDefault(); tabs[next].focus(); tabs[next].click(); }
          }}>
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
        <button className="primary" onClick={login}>Sign in</button>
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
  const itemsFor = (kind: string) => saved
    .filter((s) => s.kind === kind)
    .map((s) => s.data as Item)
    .filter(
      (i) =>
        i?.id &&
        plain(i.title || i.text || "")
          .toLowerCase()
          .includes(filter.toLowerCase()),
    );
  return (
    <>
      <header className="page-header">
        <div>
          <h1>Your library</h1>
        </div>
      </header>
      <div ref={libraryTabs} className="feed-tabs" role="tablist" aria-label="Library">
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
            aria-label="Search your library"
            placeholder="Find something you saved"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
          />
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
              icon={Bookmark}
              title={kind === "bookmark" ? "No bookmarks yet" : "No reading history"}
              action={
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
