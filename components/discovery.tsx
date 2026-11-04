"use client";
import React, { useState, useEffect } from "react";
import {
  Search,
  Bell,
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
  RefreshCw,
  PenLine,
  Sparkles,
  Clock,
  CheckCheck,
} from "lucide-react";
import { type Item, age, plain, topics, topicQuery } from "@/lib/hn";
import {
  HNUser,
  FeedResponse,
  HacxPost,
  api,
  read,
  saveLocal,
} from "@/lib/client";
import { useApp } from "@/components/app-context";
import { Avatar, Rich, Empty, Loading, Failure } from "@/components/common";
import { Story, Comment, SocialPost } from "@/components/stories";

export function Explore({ initialQuery = "" }: { initialQuery?: string }) {
  const { nav, saved, notice, user } = useApp();
  const [query, setQuery] = useState(initialQuery),
    [search, setSearch] = useState(initialQuery),
    [type, setType] = useState("story"),
    [sort, setSort] = useState("relevance"),
    [period, setPeriod] = useState("all"),
    [items, setItems] = useState<Item[]>([]),
    [page, setPage] = useState(0),
    [pages, setPages] = useState(0),
    [total, setTotal] = useState(0),
    [loading, setLoading] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    setQuery(initialQuery);
    setSearch(initialQuery);
    setPage(0);
  }, [initialQuery]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    if (page === 0) setItems([]);
    void read<FeedResponse>(
      `/api/hn?action=search&q=${encodeURIComponent(search)}&type=${type}&sort=${sort}&period=${period}&page=${page}`,
    )
      .then((d) => {
        if (!active) return;
        setItems((prev) => (page === 0 ? d.items : [...prev, ...d.items]));
        setPages(d.pages || 0);
        setTotal(d.total || 0);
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
  }, [search, type, sort, period, page]);
  function submit(e: React.FormEvent) {
    e.preventDefault();
    setSearch(query.trim());
    setPage(0);
    nav({ screen: "explore", q: query.trim() });
  }
  return (
    <>
      <header className="page-header">
        <h1>Explore</h1>
        <span className="muted">Follow your curiosity</span>
      </header>
      <div className="explore-search">
        <form className="search-field" onSubmit={submit}>
          <Search size={20} />
          <input
            aria-label="Search Hacker News"
            placeholder="Search stories, ideas, conversations"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              className="icon-button"
              aria-label="Clear search"
              onClick={() => {
                setQuery("");
                setSearch("");
                setPage(0);
              }}
            >
              <X size={17} />
            </button>
          )}
        </form>
      </div>
      <div className="topic-pills">
        {topics.map((t) => (
          <button
            className={search === topicQuery[t] ? "selected" : ""}
            key={t}
            onClick={() => {
              setQuery(topicQuery[t]);
              setSearch(topicQuery[t]);
              setPage(0);
            }}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="search-controls">
        <div className="segmented">
          {["story", "comment"].map((t) => (
            <button
              className={type === t ? "active" : ""}
              key={t}
              onClick={() => {
                setType(t);
                setPage(0);
              }}
            >
              {t === "story" ? "Stories" : "Comments"}
            </button>
          ))}
        </div>
        <select
          aria-label="Search ordering"
          value={sort}
          onChange={(e) => {
            setSort(e.target.value);
            setPage(0);
          }}
        >
          <option value="relevance">Most relevant</option>
          <option value="new">Most recent</option>
        </select>
        <select
          aria-label="Search period"
          value={period}
          onChange={(e) => {
            setPeriod(e.target.value);
            setPage(0);
          }}
        >
          <option value="all">All time</option>
          <option value="day">24 hours</option>
          <option value="week">This week</option>
          <option value="year">This year</option>
        </select>
      </div>
      <div className="section-label">
        <span>
          {search
            ? loading
              ? "Searching the archive…"
              : `${total.toLocaleString()} results for “${search}”`
            : "Popular across the archive"}
        </span>
        {search && (
          <button
            onClick={async () => {
              if (!user) {
                notice("Sign in to save searches across devices");
                return;
              }
              try {
                await api("/api/social", {
                  kind: "search",
                  target: search,
                  data: { query: search },
                });
                notice("Search saved");
              } catch (e) {
                notice((e as Error).message);
              }
            }}
          >
            <Plus size={14} />
            Save search
          </button>
        )}
      </div>
      {!search && saved.some((s) => s.kind === "search") && (
        <div className="topic-pills">
          {saved
            .filter((s) => s.kind === "search")
            .map((s) => (
              <button
                key={s.target}
                onClick={() => {
                  setQuery(s.target);
                  setSearch(s.target);
                  setPage(0);
                }}
              >
                <Clock size={13} />
                {s.target}
              </button>
            ))}
        </div>
      )}
      {error ? (
        <Failure
          message={error}
          retry={() => {
            setSearch(query);
            setPage(0);
          }}
        />
      ) : (
        <>
          {items.map((i) =>
            i.type === "comment" ? (
              <div className="search-comment" key={i.id}>
                <button onClick={() => nav({ screen: "post", id: i.id })}>
                  {plain(i.title || "Discussion")}
                </button>
                <Comment item={i} />
              </div>
            ) : (
              <Story key={i.id} item={i} />
            ),
          )}
          {loading && <Loading />}
          {!loading && !items.length && (
            <Empty title="Nothing here just yet">
              Try a different phrase or a wider time range.
            </Empty>
          )}
          {!loading && page + 1 < pages && (
            <button className="load-more" onClick={() => setPage((x) => x + 1)}>
              More results
              <ChevronDown size={16} />
            </button>
          )}
        </>
      )}
    </>
  );
}

export function Profile({ name }: { name: string }) {
  const { user, nav, saved, follow, notice } = useApp();
  const [data, setData] = useState<{
      user: HNUser;
      items: Item[];
      more?: boolean;
    } | null>(null),
    [error, setError] = useState(""),
    [tab, setTab] = useState("posts"),
    [attempt, setAttempt] = useState(0),
    [social, setSocial] = useState<HacxPost[]>([]),
    [page, setPage] = useState(0),
    [loadingMore, setLoadingMore] = useState(false);
  useEffect(() => {
    let active = true;
    setData(null);
    setError("");
    void read<{ user: HNUser; items: Item[]; more?: boolean }>(
      `/api/hn?action=user&name=${encodeURIComponent(name)}`,
      attempt > 0,
    )
      .then((d) => {
        if (active) setData(d);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [name, attempt]);
  useEffect(() => {
    void api<{ posts: HacxPost[] }>(
      `/api/social?profile=${encodeURIComponent(name)}`,
    )
      .then((d) => setSocial(d.posts))
      .catch(() => {});
  }, [name, attempt]);
  const following = saved.some((s) => s.kind === "follow" && s.target === name),
    own = user?.id === name;
  return (
    <>
      <header className="page-header">
        <button
          className="icon-button"
          aria-label="Go back"
          onClick={() => nav({ screen: "home" })}
        >
          <ArrowLeft size={21} />
        </button>
        <div>
          <h1>{name}</h1>
          <small className="muted">Hacker News profile</small>
        </div>
      </header>
      {error ? (
        <Failure message={error} retry={() => setAttempt((x) => x + 1)} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <div className="profile-cover">
            <span>
              Stay curious<span>↗</span>
            </span>
            <div className="cover-grid" />
          </div>
          <div className="profile-info">
            <div className="profile-top">
              <Avatar name={name} size={80} />
              {own ? (
                <button
                  className="outline"
                  onClick={() => nav({ screen: "settings" })}
                >
                  Edit preferences
                </button>
              ) : (
                <button
                  className={following ? "outline" : "primary"}
                  onClick={() => follow(name)}
                >
                  {following ? (
                    <>
                      <Check size={16} />
                      Following
                    </>
                  ) : (
                    "Follow"
                  )}
                </button>
              )}
            </div>
            <h2>{name}</h2>
            <p className="muted">@{name}</p>
            <Rich html={data.user.about} />
            <div className="profile-facts">
              <span>
                <Sparkles size={15} />
                <strong>{data.user.karma.toLocaleString()}</strong> karma
              </span>
              <span>
                <Clock size={15} />
                Joined{" "}
                {new Date(data.user.created * 1000).toLocaleDateString("en", {
                  month: "long",
                  year: "numeric",
                })}
              </span>
            </div>
            <a
              className="text-link"
              href={`https://news.ycombinator.com/user?id=${encodeURIComponent(name)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              View on Hacker News
              <ArrowUpRight size={14} />
            </a>
          </div>
          <div className="feed-tabs profile-tabs">
            {["posts", "replies", "hacx"].map((t) => (
              <button
                className={tab === t ? "active" : ""}
                key={t}
                onClick={() => setTab(t)}
              >
                {t === "posts"
                  ? "Posts"
                  : t === "replies"
                    ? "Replies"
                    : "Reposts & quotes"}
              </button>
            ))}
          </div>
          {tab === "hacx"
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
            <Empty icon={Repeat2} title="Your perspective belongs here">
              Reposts and quotes shared on Hacx will appear here.
            </Empty>
          )}
          {tab !== "hacx" &&
            !data.items.some((i) =>
              tab === "replies" ? i.type === "comment" : i.type !== "comment",
            ) && (
              <Empty icon={PenLine} title="No recent activity here">
                Switch tabs to explore their recent contributions.
              </Empty>
            )}
          {tab !== "hacx" && data.more && (
            <button
              className="load-more"
              disabled={loadingMore}
              onClick={async () => {
                setLoadingMore(true);
                try {
                  const next = await read<{ items: Item[]; more: boolean }>(
                    `/api/hn?action=user&name=${encodeURIComponent(name)}&page=${page + 1}`,
                  );
                  setData((d) =>
                    d
                      ? {
                          ...d,
                          items: [...d.items, ...next.items],
                          more: next.more,
                        }
                      : d,
                  );
                  setPage((p) => p + 1);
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
          <div className="end-note">Public activity from Hacker News</div>
        </>
      )}
    </>
  );
}

export function Library() {
  const { saved, nav } = useApp();
  const [tab, setTab] = useState("bookmark"),
    [filter, setFilter] = useState("");
  const items = saved
    .filter((s) => s.kind === tab)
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
          <small className="muted">Good ideas, kept close.</small>
        </div>
      </header>
      <div className="feed-tabs">
        <button
          className={tab === "bookmark" ? "active" : ""}
          onClick={() => setTab("bookmark")}
        >
          Bookmarks
        </button>
        <button
          className={tab === "read" ? "active" : ""}
          onClick={() => setTab("read")}
        >
          Reading history
        </button>
      </div>
      <div className="explore-search">
        <div className="search-field">
          <Search size={18} />
          <input
            aria-label="Search your library"
            placeholder="Find something you saved"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
      </div>
      {items.length ? (
        items.map((i) => <Story key={i.id} item={i} />)
      ) : (
        <Empty
          icon={Bookmark}
          title={
            tab === "bookmark"
              ? "Build a collection worth keeping"
              : "Your next rabbit hole awaits"
          }
          action={
            <button className="primary" onClick={() => nav({ screen: "home" })}>
              Discover stories
            </button>
          }
        >
          {tab === "bookmark"
            ? "Tap the bookmark on any post. Your saved stories are available offline on this device."
            : "Stories you open will appear here so you can pick up where you left off."}
        </Empty>
      )}
    </>
  );
}

export function Notifications() {
  const { user, nav, login } = useApp();
  const [items, setItems] = useState<Item[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [refresh, setRefresh] = useState(0);
  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void read<{ items: Item[] }>(
      `/api/hn?action=notifications&name=${encodeURIComponent(user.id)}`,
      true,
    )
      .then((d) => {
        if (active) {
          setItems(d.items);
          saveLocal("hacx-notifications-checked", Date.now());
        }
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
  }, [user, refresh]);
  return (
    <>
      <header className="page-header">
        <h1>Notifications</h1>
        <button
          className="icon-button"
          aria-label="Refresh notifications"
          onClick={() => setRefresh((x) => x + 1)}
        >
          <RefreshCw size={18} />
        </button>
      </header>
      {!user ? (
        <Empty
          icon={Bell}
          title="Keep the conversation going"
          action={
            <button className="primary" onClick={login}>
              Sign in with Hacker News
            </button>
          }
        >
          Sign in to see replies to your stories and comments.
        </Empty>
      ) : error ? (
        <Failure message={error} retry={() => setRefresh((x) => x + 1)} />
      ) : loading ? (
        <Loading />
      ) : items.length ? (
        items.map((i) => (
          <button
            className="notification"
            key={i.id}
            onClick={() => nav({ screen: "post", id: i.id })}
          >
            <MessageCircle size={23} />
            <div>
              <Avatar name={i.by} size={32} />
              <p>
                <strong>{i.by}</strong> replied to your conversation{" "}
                <span>· {age(i.time)}</span>
              </p>
              <p className="muted">{plain(i.text).slice(0, 220)}</p>
            </div>
            <ChevronRight size={17} />
          </button>
        ))
      ) : (
        <Empty icon={CheckCheck} title="You’re all caught up">
          Replies to your recent HN activity will appear here.
        </Empty>
      )}
    </>
  );
}
