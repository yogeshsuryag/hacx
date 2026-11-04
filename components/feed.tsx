"use client";
import { useState, useEffect, useRef } from "react";
import {
  Search,
  UserRound,
  ArrowUpRight,
  SlidersHorizontal,
  ChevronDown,
  Download,
  Sparkles,
  Flame,
  ArrowUp,
  Hash,
  Rss,
  EyeOff,
} from "lucide-react";
import { type Item, category, plain, topics, topicQuery } from "@/lib/hn";
import { FeedResponse, HacxPost, api, read } from "@/lib/client";
import { useApp } from "@/components/app-context";
import { Empty, Loading, Failure } from "@/components/common";
import { Story, Comment, SocialPost } from "@/components/stories";

export function Feed({
  feed,
  setFeed,
  initialItems = [],
}: {
  feed: string;
  setFeed: (v: string) => void;
  initialItems?: Item[];
}) {
  const { prefs, saved, nav, user } = useApp();
  const [data, setData] = useState<Item[]>(initialItems),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [page, setPage] = useState(0),
    [more, setMore] = useState(true),
    [refresh, setRefresh] = useState(0),
    [newCount, setNewCount] = useState(0),
    [social, setSocial] = useState<HacxPost[]>([]);
  const followed = [
    ...new Set([
      ...saved.filter((s) => s.kind === "follow").map((s) => s.target),
      ...(user ? [user.id] : []),
    ]),
  ];
  const firstLoad = useRef(true),
    previousFeed = useRef(feed);
  useEffect(() => {
    let active = true;
    const keepInitial =
      firstLoad.current && initialItems.length > 0 && feed === "foryou";
    firstLoad.current = false;
    const sameFeed = previousFeed.current === feed;
    previousFeed.current = feed;
    setLoading(true);
    setError("");
    if (page === 0) {
      if (!keepInitial && !sameFeed) setData([]);
      setSocial([]);
    }
    const load = async (): Promise<FeedResponse & { posts?: HacxPost[] }> => {
      if (feed === "following") {
        if (!followed.length) return { items: [], more: false };
        const [d, quotes] = await Promise.all([
          read<FeedResponse>(
            `/api/hn?action=following&names=${encodeURIComponent(followed.join(","))}&page=${page}`,
            refresh > 0,
          ),
          api<{ posts: HacxPost[]; more: boolean }>(
            `/api/social?authors=${encodeURIComponent(followed.join(","))}&page=${page}`,
          ),
        ]);
        return { ...d, posts: quotes.posts, more: d.more || quotes.more };
      }
      if (feed === "foryou") {
        const live = await read<FeedResponse>(
          `/api/hn?feed=top&page=${page}`,
          refresh > 0,
        );
        const interest =
          prefs.interests[page % Math.max(1, prefs.interests.length)];
        const archive = await read<FeedResponse>(
          `/api/hn?action=search&q=${encodeURIComponent(interest ? topicQuery[interest] : "programming")}&page=${page}`,
        ).catch(() => ({ items: [] }));
        const seen = new Set<number>();
        const mixed: Item[] = [];
        const ranked = [...live.items].sort(
          (a, b) =>
            (prefs.interests.includes(category(b)) ? 1 : 0) -
            (prefs.interests.includes(category(a)) ? 1 : 0),
        );
        ranked.forEach((i, n) => {
          if (!seen.has(i.id)) {
            mixed.push(i);
            seen.add(i.id);
          }
          if (n % 5 === 4) {
            const old = archive.items[Math.floor(n / 5)];
            if (old && !seen.has(old.id)) {
              mixed.push(old);
              seen.add(old.id);
            }
          }
        });
        return { items: mixed, more: live.more };
      }
      return read<FeedResponse>(
        `/api/hn?feed=${feed}&page=${page}`,
        refresh > 0,
      );
    };
    void load()
      .then((d) => {
        if (!active) return;
        setSocial((prev) =>
          page === 0
            ? d.posts || []
            : [
                ...prev,
                ...(d.posts || []).filter(
                  (p) => !prev.some((old) => old.id === p.id),
                ),
              ],
        );
        setData((prev) =>
          page === 0
            ? d.items
            : [
                ...prev,
                ...d.items.filter((i) => !prev.some((p) => p.id === i.id)),
              ],
        );
        setMore(Boolean(d.more));
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [feed, page, refresh, prefs.interests.join(","), followed.join(",")]);
  useEffect(() => {
    setPage(0);
    setNewCount(0);
  }, [feed]);
  useEffect(() => {
    const timer = setInterval(() => {
      if (feed === "foryou" || feed === "top")
        void read<FeedResponse>("/api/hn?feed=top", true)
          .then((r) =>
            setNewCount(
              r.items.filter((i) => !data.some((d) => d.id === i.id)).length,
            ),
          )
          .catch(() => {});
    }, 120000);
    return () => clearInterval(timer);
  }, [feed, data]);
  const items = data.filter(
    (i) =>
      !saved.some((s) => s.kind === "hidden" && s.target === String(i.id)) &&
      (!prefs.hideRead ||
        !saved.some((s) => s.kind === "read" && s.target === String(i.id))),
  );
  return (
    <>
      <header className="page-header">
        <h1>Home</h1>
        <div className="header-status">
          <span />
          Live from HN
        </div>
        <button
          className="icon-button"
          aria-label="Feed preferences"
          onClick={() => nav({ screen: "settings" })}
        >
          <SlidersHorizontal size={19} />
        </button>
      </header>
      <div className="feed-tabs" role="tablist" aria-label="Feed">
        {[
          ["foryou", "For you"],
          ["following", "Following"],
          ["top", "Top"],
          ["new", "Latest"],
          ["best", "Best"],
          ["ask", "Ask HN"],
          ["show", "Show HN"],
          ["job", "Jobs"],
        ].map(([key, label]) => (
          <button
            role="tab"
            aria-selected={feed === key}
            className={feed === key ? "active" : ""}
            key={key}
            onClick={() => {
              setPage(0);
              setFeed(key);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {feed === "foryou" && (
        <div className="welcome">
          <div className="welcome-copy">
            <span className="eyebrow">YOUR DAILY DOSE OF CURIOSITY</span>
            <h2>
              Less noise. More signal<span>.</span>
            </h2>
            <p>The depth of Hacker News. A feed that feels like home.</p>
          </div>
          <div className="signal-art" aria-hidden="true">
            <i />
            <i />
            <i />
            <span>
              h<span>↗</span>
            </span>
          </div>
        </div>
      )}
      <div className="feed-context">
        <span>
          {feed === "foryou" ? (
            <>
              <Sparkles size={14} /> Curated for the curious
            </>
          ) : feed === "following" ? (
            <>
              <UserRound size={14} /> People you follow
            </>
          ) : (
            <>
              <Rss size={14} />{" "}
              {feed === "new"
                ? "Fresh off the keyboard"
                : feed === "best"
                  ? "The conversations worth your time"
                  : "From the Hacker News community"}
            </>
          )}
        </span>
        {feed === "foryou" && (
          <button onClick={() => nav({ screen: "settings" })}>
            Tune your feed
            <SlidersHorizontal size={13} />
          </button>
        )}
      </div>
      {newCount > 0 && (
        <button
          className="new-posts"
          onClick={() => {
            setPage(0);
            setRefresh((x) => x + 1);
            setNewCount(0);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        >
          <ArrowUp size={15} />
          {newCount} new stories
        </button>
      )}
      {error ? (
        <Failure message={error} retry={() => setRefresh((x) => x + 1)} />
      ) : (
        <>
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
          {items.map((i, n) =>
            i.type === "comment" ? (
              <Comment key={i.id} item={i} />
            ) : (
              <Story
                key={i.id}
                item={i}
                reason={
                  feed === "foryou" && Date.now() / 1000 - i.time > 604800
                    ? "From the archive · worth another look"
                    : feed === "foryou" &&
                        prefs.interests.includes(category(i)) &&
                        n % 3 === 0
                      ? `Because you’re into ${category(i)}`
                      : undefined
                }
              />
            ),
          )}
          {loading && <Loading />}
          {!loading && !items.length && !social.length && (
            <Empty
              icon={feed === "following" ? UserRound : EyeOff}
              title={
                feed === "following"
                  ? "Good people. Better conversations."
                  : "You’re all caught up"
              }
              action={
                <button
                  className="primary"
                  onClick={() => nav({ screen: "explore" })}
                >
                  Explore Hacker News
                </button>
              }
            >
              {feed === "following"
                ? "Follow authors from their profiles to see their latest stories and comments here."
                : "Try another feed or explore something new."}
            </Empty>
          )}
          {!loading && more && (
            <button className="load-more" onClick={() => setPage((x) => x + 1)}>
              Show more stories
              <ChevronDown size={16} />
            </button>
          )}
        </>
      )}
    </>
  );
}

export function RightRail({
  onInstall,
  onLogin,
}: {
  onInstall: () => void;
  onLogin: () => void;
}) {
  const { nav, user, prefs } = useApp();
  const [q, setQ] = useState(""),
    [trending, setTrending] = useState<Item[]>([]);
  useEffect(() => {
    void read<FeedResponse>("/api/hn?feed=top")
      .then((d) => setTrending(d.items.slice(0, 4)))
      .catch(() => {});
  }, []);
  return (
    <aside className="right-rail">
      <form
        className="rail-search search-field"
        onSubmit={(e) => {
          e.preventDefault();
          nav({ screen: "explore", q });
        }}
      >
        <Search size={19} />
        <input
          aria-label="Search Hacx"
          placeholder="Search Hacx"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <kbd>/</kbd>
      </form>
      {!user && (
        <section className="rail-card join-card">
          <div className="tiny-label">
            <span className="orange-dot" />
            GOOD COMPANY. GREAT IDEAS.
          </div>
          <h2>
            Your people.
            <br />
            Your kind of curious.
          </h2>
          <p>Join the conversation with your Hacker News account.</p>
          <button className="primary" onClick={onLogin}>
            Find your signal
            <ArrowUpRight size={16} />
          </button>
          <small>No new account needed.</small>
        </section>
      )}
      <section className="rail-card trends">
        <div className="rail-card-heading">
          <h2>In the conversation</h2>
          <Flame size={19} />
        </div>
        {trending.length ? (
          trending.map((i, n) => (
            <button
              key={i.id}
              className="trend"
              onClick={() => nav({ screen: "post", id: i.id })}
            >
              <span className="trend-index">0{n + 1}</span>
              <span>
                <small>{category(i)} · Trending</small>
                <strong>{plain(i.title)}</strong>
                <small>
                  {i.descendants || 0} replies · {i.score || 0} points
                </small>
              </span>
            </button>
          ))
        ) : (
          <p className="rail-loading">Finding the conversations…</p>
        )}
        <button
          className="rail-more"
          onClick={() => nav({ screen: "explore" })}
        >
          Explore more
          <ArrowUpRight size={15} />
        </button>
      </section>
      <section className="rail-card topic-card">
        <div className="rail-card-heading">
          <h2>Go down a rabbit hole</h2>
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
      <button className="install-card" onClick={onInstall}>
        <div className="install-logo">h↗</div>
        <span>
          <strong>Make yourself at home</strong>
          <small>Install the Hacx app</small>
        </span>
        <Download size={19} />
      </button>
      <footer className="rail-footer">
        <button onClick={() => nav({ screen: "about" })}>About</button>
        <a
          href="https://news.ycombinator.com/newsguidelines.html"
          target="_blank"
          rel="noopener noreferrer"
        >
          Community guidelines
        </a>
        <button onClick={() => nav({ screen: "settings" })}>Preferences</button>
        <span>Independent by design. Built on Hacker News.</span>
        <span>© {new Date().getFullYear()} Hacx</span>
      </footer>
    </aside>
  );
}
