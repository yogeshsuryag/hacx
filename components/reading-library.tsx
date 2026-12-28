"use client";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Bookmark, History, Search, X } from "lucide-react";
import { type Item, plain } from "@/lib/hn";
import { highlightsStorageKey, type ReaderHighlight } from "@/lib/reader-highlights";
import { setPendingHighlight } from "@/lib/pending-highlight";
import { useApp } from "@/components/app-context";
import { useTabIndicator } from "@/components/tab-indicator";
import { TabPager } from "@/components/tab-pager";
import { Empty } from "@/components/common";
import { Story } from "@/components/stories";
import { OfflineReadingQueue } from "@/components/offline-reading";
import { HighlightsLibrary } from "@/components/reader-highlights";
import "./reading-library.css";

const libraryTabKeys = ["bookmark", "read", "offline", "highlights"] as const;
type LibraryTab = typeof libraryTabKeys[number];

const TAB_LABELS: Record<LibraryTab, string> = {
  bookmark: "Bookmarks",
  read: "Reading history",
  offline: "Offline",
  highlights: "Highlights",
};

type SavedLibraryState = { tab: LibraryTab; filter: string };
const viewStateByOwner = new Map<string, SavedLibraryState>();

function getSavedState(ownerKey: string): SavedLibraryState {
  return viewStateByOwner.get(ownerKey) ?? { tab: "bookmark", filter: "" };
}

function readHighlightsRaw(ownerKey: string): string | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage.getItem(ownerKey);
  } catch {
    return null;
  }
}

function navigateTabs(event: React.KeyboardEvent<HTMLDivElement>) {
  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const index = tabs.indexOf(event.target as HTMLButtonElement);
  if (index < 0) return;
  const destinations: Record<string, number> = {
    ArrowRight: (index + 1) % tabs.length,
    ArrowLeft: (index - 1 + tabs.length) % tabs.length,
    Home: 0,
    End: tabs.length - 1,
  };
  const target = tabs[destinations[event.key]];
  if (!target) return;
  event.preventDefault();
  target.focus();
  target.click();
}

export function ReadingLibrary() {
  const { saved, nav, user } = useApp();
  const owner = user?.id ?? null;
  const ownerKey = highlightsStorageKey(owner);
  const [state, setState] = useState<{ ownerKey: string } & SavedLibraryState>(() => ({
    ownerKey,
    ...getSavedState(ownerKey),
  }));
  const rootRef = useRef<HTMLDivElement>(null);
  const libraryTabs = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const lastHighlightsRaw = useRef<string | null | undefined>(undefined);
  const [highlightsVersion, setHighlightsVersion] = useState(0);

  if (state.ownerKey !== ownerKey) {
    setState({ ownerKey, ...getSavedState(ownerKey) });
  }

  const tab = state.ownerKey === ownerKey ? state.tab : getSavedState(ownerKey).tab;
  const filter = state.ownerKey === ownerKey ? state.filter : getSavedState(ownerKey).filter;
  const showSearch = tab === "bookmark" || tab === "read";

  useTabIndicator(libraryTabs, tab, { reveal: true });

  const setTab = useCallback((nextTab: LibraryTab) => {
    setState((prev) => {
      const currentFilter = prev.ownerKey === ownerKey ? prev.filter : getSavedState(ownerKey).filter;
      const next: SavedLibraryState = { tab: nextTab, filter: currentFilter };
      viewStateByOwner.set(ownerKey, next);
      return { ownerKey, ...next };
    });
  }, [ownerKey]);

  const setFilter = useCallback((nextFilter: string) => {
    setState((prev) => {
      const currentTab = prev.ownerKey === ownerKey ? prev.tab : getSavedState(ownerKey).tab;
      const next: SavedLibraryState = { tab: currentTab, filter: nextFilter };
      viewStateByOwner.set(ownerKey, next);
      return { ownerKey, ...next };
    });
  }, [ownerKey]);

  const syncHighlights = useCallback(() => {
    const next = readHighlightsRaw(ownerKey);
    if (lastHighlightsRaw.current !== next) {
      lastHighlightsRaw.current = next;
      setHighlightsVersion((v) => v + 1);
    }
  }, [ownerKey]);

  useEffect(() => {
    lastHighlightsRaw.current = readHighlightsRaw(ownerKey);
  }, [ownerKey]);

  useEffect(() => {
    if (tab === "highlights") syncHighlights();
  }, [tab, syncHighlights]);

  useEffect(() => {
    const screen = rootRef.current?.closest<HTMLElement>(".screen-motion");
    if (!screen || typeof MutationObserver === "undefined") return;
    let wasActive = screen.dataset.active === "true";
    const observer = new MutationObserver(() => {
      const isActive = screen.dataset.active === "true";
      if (!wasActive && isActive) syncHighlights();
      wasActive = isActive;
    });
    observer.observe(screen, { attributes: true, attributeFilter: ["data-active"] });
    return () => observer.disconnect();
  }, [syncHighlights]);

  const query = filter.trim().toLowerCase();
  const clear = () => {
    setFilter("");
    search.current?.focus({ preventScroll: true });
  };
  const itemsFor = (kind: "bookmark" | "read") => saved
    .filter(s => s.kind === kind)
    .map(s => s.data as Item)
    .filter(item => item?.id && (!query ||
      [plain(item.title), plain(item.text), item.by, item.url].some(value => value?.toLowerCase().includes(query))));

  const handleOpenOffline = useCallback((entry: { id: number }) => {
    nav({ screen: "reader", id: entry.id });
  }, [nav]);

  const handleJumpHighlight = useCallback((highlight: ReaderHighlight) => {
    setPendingHighlight(highlight, owner);
    nav({ screen: "reader", id: highlight.storyId });
  }, [nav, owner]);

  return (
    <div ref={rootRef} className="reading-library">
      <header className="page-header">
        <div>
          <h1>Your library</h1>
        </div>
      </header>
      <div
        ref={libraryTabs}
        className="feed-tabs library-tabs"
        role="tablist"
        aria-label="Library"
        onKeyDown={navigateTabs}
      >
        {libraryTabKeys.map((key) => (
          <button
            key={key}
            id={`library-tab-${key}`}
            role="tab"
            aria-selected={tab === key}
            aria-controls={`library-panel-${key}`}
            tabIndex={tab === key ? 0 : -1}
            className={tab === key ? "active" : ""}
            onClick={() => setTab(key)}
          >
            <span className="tab-label">{TAB_LABELS[key]}</span>
          </button>
        ))}
        <span className="tab-indicator" aria-hidden="true" />
      </div>
      {showSearch && (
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
            {filter && (
              <button type="button" aria-label="Clear library search" className="library-clear" onClick={clear}>
                <X size={17} aria-hidden />
              </button>
            )}
          </div>
        </div>
      )}
      <TabPager
        tabs={libraryTabKeys}
        current={tab}
        onSelect={setTab}
        stripRef={libraryTabs}
        panelClassName="library-panel"
        panelProps={(key) => ({
          role: "tabpanel",
          id: `library-panel-${key}`,
          "aria-labelledby": `library-tab-${key}`,
        })}
        render={(kind) => {
          if (kind === "offline") {
            return <OfflineReadingQueue onOpen={handleOpenOffline} />;
          }
          if (kind === "highlights") {
            return (
              <HighlightsLibrary
                key={`${ownerKey}:${highlightsVersion}`}
                owner={owner}
                onJump={handleJumpHighlight}
              />
            );
          }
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
    </div>
  );
}
