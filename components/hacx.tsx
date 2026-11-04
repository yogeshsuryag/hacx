"use client";
import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  createContext,
  useContext,
} from "react";
import {
  Home,
  Search,
  Bell,
  Bookmark,
  UserRound,
  MoreHorizontal,
  ArrowLeft,
  ArrowUpRight,
  MessageCircle,
  Repeat2,
  Heart,
  Share2,
  SlidersHorizontal,
  Plus,
  X,
  Check,
  ChevronRight,
  ChevronDown,
  ExternalLink,
  RefreshCw,
  WifiOff,
  Download,
  Settings,
  LogOut,
  Sun,
  Moon,
  Monitor,
  PenLine,
  Sparkles,
  Flame,
  Clock,
  Globe,
  ArrowUp,
  Link2,
  Hash,
  Keyboard,
  CheckCheck,
  Trash2,
  Quote,
  Rss,
  LoaderCircle,
  EyeOff,
  Menu,
} from "lucide-react";
import {
  type Item,
  age,
  category,
  domain,
  plain,
  safeUrl,
  topics,
  topicQuery,
} from "@/lib/hn";

type Saved = { kind: string; target: string; data: unknown; created: number };
type Preferences = {
  theme: "light" | "dark" | "system";
  interests: string[];
  compact: boolean;
  hideRead: boolean;
  notifications: boolean;
};
type View = { screen: string; id?: number; name?: string; q?: string };
type HNUser = {
  id: string;
  created: number;
  karma: number;
  about?: string;
  submitted: number[];
};
type FeedResponse = {
  items: Item[];
  more?: boolean;
  pages?: number;
  total?: number;
};
const defaults: Preferences = {
  theme: "light",
  interests: [],
  compact: false,
  hideRead: false,
  notifications: false,
};
const memory = new Map<string, {data:unknown;time:number}>();
const pending = new Map<string,Promise<unknown>>();
async function api<T>(url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, {
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const data = (await r.json()) as T & { error?: string };
  if (!r.ok)
    throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}
async function read<T>(url: string, force = false): Promise<T> {
  const hit=memory.get(url);
  if(!force&&hit&&(Date.now()-hit.time<60000||!navigator.onLine))return hit.data as T;
  if(pending.has(url))return pending.get(url) as Promise<T>;
  const task=api<T>(url).then(data=>{if(memory.size>500)memory.clear();memory.set(url,{data,time:Date.now()});return data;}).finally(()=>pending.delete(url));
  pending.set(url,task);return task;
}
function stored<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
  } catch {
    return fallback;
  }
}
function saveLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Browser storage may be disabled. */
  }
}
type SyncEntry={id:string;body:unknown};
const syncing=new Map<string,Promise<void>>();
function queueSync(username:string,body:Record<string,unknown>){const key=`hacx-sync-${username}`;const prior=stored<SyncEntry[]>(key,[]).filter(e=>{const b=e.body as Record<string,unknown>;return body.action==='preferences'?b.action!=='preferences':!(b.kind===body.kind&&b.target===body.target);});saveLocal(key,[...prior,{id:crypto.randomUUID(),body:{...body,owner:username}}]);}
function flushSyncQueue(username:string):Promise<void>{
  const running=syncing.get(username);if(running)return running;
  const key=`hacx-sync-${username}`;
  const task=(async()=>{while(navigator.onLine){const entry=stored<SyncEntry[]>(key,[])[0];if(!entry)return;await api('/api/social',entry.body);saveLocal(key,stored<SyncEntry[]>(key,[]).filter(i=>i.id!==entry.id));}})().finally(()=>syncing.delete(username));
  syncing.set(username,task);return task;
}
function viewFromURL(): View {
  const p = new URLSearchParams(location.search);
  if (p.has("post")) return { screen: "post", id: Number(p.get("post")) };
  if (p.has("user")) return { screen: "profile", name: p.get("user")! };
  return { screen: p.get("view") || "home", q: p.get("q") || "" };
}
function viewURL(v: View) {
  const p = new URLSearchParams();
  if (v.screen === "post") p.set("post", String(v.id));
  else if (v.screen === "profile" && v.name) p.set("user", v.name);
  else if (v.screen !== "home") p.set("view", v.screen);
  if (v.q) p.set("q", v.q);
  return p.size ? `/?${p}` : "/";
}
function Avatar({
  name = "hn",
  size = 40,
  onClick,
}: {
  name?: string;
  size?: number;
  onClick?: () => void;
}) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) | 0;
  const Tag = onClick ? "button" : "span";
  return (
    <Tag
      className="avatar"
      style={
        {
          width: size,
          height: size,
          "--hue": Math.abs(h) % 360,
        } as React.CSSProperties
      }
      onClick={onClick}
      aria-label={`View ${name}'s profile`}
    >
      <span>{name.slice(0, 2).toUpperCase()}</span>
    </Tag>
  );
}
function Rich({ html, className = "" }: { html?: string; className?: string }) {
  const [nodes, setNodes] = useState<React.ReactNode>(plain(html || ""));
  useEffect(() => {
    const doc = new DOMParser().parseFromString(html || "", "text/html");
    function render(n: Node, key: number): React.ReactNode {
      if (n.nodeType === 3) return n.textContent;
      if (n.nodeType !== 1) return null;
      const el = n as Element,
        tag = el.tagName.toLowerCase(),
        children = Array.from(el.childNodes).map((c, i) => render(c, i));
      if (["script", "style", "iframe", "object", "svg", "img"].includes(tag))
        return null;
      if (tag === "a") {
        const href = safeUrl(el.getAttribute("href") || "");
        return href ? (
          <a
            key={key}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
          >
            {children}
          </a>
        ) : (
          children
        );
      }
      if(tag==='br')return <br key={key}/>;
      if (
        [
          "p",
          "i",
          "em",
          "b",
          "strong",
          "pre",
          "code",
          "blockquote",
          "br",
          "ul",
          "ol",
          "li",
        ].includes(tag)
      )
        return React.createElement(tag, { key }, children);
      return <React.Fragment key={key}>{children}</React.Fragment>;
    }
    setNodes(Array.from(doc.body.childNodes).map((n, i) => render(n, i)));
  }, [html]);
  return <div className={`rich ${className}`}>{nodes}</div>;
}
function Empty({
  icon: Icon = Search,
  title,
  children,
  action,
}: {
  icon?: typeof Search;
  title: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Icon size={30} />
      </div>
      <h2>{title}</h2>
      <p>{children}</p>
      {action}
    </div>
  );
}
function Loading() {
  return (
    <div className="skeletons" aria-label="Loading stories" role="status">
      {[1, 2, 3, 4].map((n) => (
        <div className="skeleton" key={n}>
          <i />
          <div>
            <b />
            <b />
            <b />
            <em />
          </div>
        </div>
      ))}
    </div>
  );
}
function Failure({ message, retry }: { message: string; retry: () => void }) {
  return (
    <Empty
      icon={WifiOff}
      title="Couldn’t load this just yet"
      action={
        <button className="outline" onClick={retry}>
          <RefreshCw size={16} />
          Try again
        </button>
      }
    >
      {message}
    </Empty>
  );
}

type AppContext = {
  user: { id: string } | null;
  saved: Saved[];
  prefs: Preferences;
  nav: (v: View) => void;
  notice: (s: string) => void;
  login: () => void;
  bookmark: (item: Item) => void;
  follow: (name: string) => void;
  vote: (item: Item, undo?: boolean) => Promise<boolean>;
  compose: (item?: Item, quote?: boolean) => void;
  markRead: (item: Item, scroll?:number) => void;
  votes: Record<number,{liked:boolean;score?:number}>;
  loadVotes: (id:number)=>void;
};
const Context = createContext<AppContext>(null!);
const useApp = () => useContext(Context);

function Story({
  item,
  detail = false,
  reason,
}: {
  item: Item;
  detail?: boolean;
  reason?: string;
}) {
  const { nav, saved, bookmark, vote, compose, notice, votes } = useApp();
  const liked=votes[item.id]?.liked||false;
  const [voting, setVoting] = useState(false),
    [more, setMore] = useState(false);
  const isSaved = saved.some(
    (s) => s.kind === "bookmark" && s.target === String(item.id),
  );
  const open = () => nav({ screen: "post", id: item.id });
  const url = safeUrl(item.url),
    site = domain(url),
    cat = category(item);
  const prefetch = () => {
    void read(`/api/hn?action=item&id=${item.id}`).catch(() => {});
  };
  async function like() {
    if (voting) return;
    setVoting(true);
    await vote(item, liked);
    setVoting(false);
  }
  async function share() {
    const url = `${location.origin}/?post=${item.id}`;
    try {
      if (navigator.share)
        await navigator.share({
          title: plain(item.title || "HN discussion"),
          url,
        });
      else {
        await navigator.clipboard.writeText(url);
        notice("Link copied");
      }
    } catch {}
  }
  return (
    <article className={`story ${detail ? "story-detail" : ""}`}>
      {reason && (
        <div className="story-reason">
          <Sparkles size={12} />
          {reason}
        </div>
      )}
      <div className="story-layout">
        <Avatar
          name={item.by}
          onClick={() => nav({ screen: "profile", name: item.by })}
        />
        <div className="story-main">
          <div className="story-meta">
            <button
              className="author"
              onClick={() => nav({ screen: "profile", name: item.by })}
            >
              {item.by || "Hacker News"}
            </button>
            <span className="handle">@{item.by || "hn"}</span>
            <span>·</span>
            <time title={new Date(item.time * 1000).toLocaleString()}>
              {age(item.time)}
            </time>
            <div className="story-menu">
              <button
                className="icon-button"
                aria-label="Post options"
                aria-expanded={more}
                onClick={() => setMore(!more)}
              >
                <MoreHorizontal size={19} />
              </button>
              {more && (
                <div className="popover">
                  <button
                    onClick={() => {
                      bookmark(item);
                      setMore(false);
                    }}
                  >
                    <Bookmark size={16} />
                    {isSaved ? "Remove bookmark" : "Bookmark"}
                  </button>
                  <a
                    href={`https://news.ycombinator.com/item?id=${item.id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink size={16} />
                    View on Hacker News
                  </a>
                  <button
                    onClick={() => {
                      void share();
                      setMore(false);
                    }}
                  >
                    <Link2 size={16} />
                    Share post
                  </button>
                </div>
              )}
            </div>
          </div>
          <button
            className="story-title"
            onClick={open}
            onMouseEnter={prefetch}
          >
            {plain(item.title || "Comment")}
          </button>
          {item.text && (
            <Rich html={item.text} className={detail ? "" : "story-excerpt"} />
          )}
          {url && (
            <a
              className={`link-card link-${cat.replace(/[^a-z]/gi, "").toLowerCase()}`}
              href={url}
              target="_blank"
              rel="noopener noreferrer"
            >
              <div className="link-art" aria-hidden="true">
                <span className="art-grid" />
                <div className="art-top">
                  <span>{site}</span>
                  <ArrowUpRight size={18} />
                </div>
                <strong>{plain(item.title || site)}</strong>
                <span className="art-bottom">
                  <span className="source-dot" />
                  {cat}
                  <span>↗</span>
                </span>
              </div>
              <div className="link-footer">
                <Globe size={13} />
                <span>{site}</span>
                <ExternalLink size={13} />
              </div>
            </a>
          )}
          {detail && (
            <div className="detail-timestamp">
              {new Date(item.time * 1000).toLocaleString("en", {
                hour: "numeric",
                minute: "2-digit",
                month: "short",
                day: "numeric",
                year: "numeric",
              })}{" "}
              ·{" "}
              <a
                href={`https://news.ycombinator.com/item?id=${item.id}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Hacker News
              </a>
            </div>
          )}
          <div className="story-actions">
            <button
              aria-label={`${item.descendants || 0} replies. Open discussion`}
              onClick={open}
            >
              <MessageCircle size={18} />
              <span>{item.descendants ?? (item.kids?.length || "")}</span>
            </button>
            <button
              aria-label="Repost or quote"
              onClick={() => compose(item, true)}
            >
              <Repeat2 size={18} />
            </button>
            <button
              className={liked ? "liked" : ""}
              disabled={voting}
              aria-pressed={liked}
              aria-label={liked ? "Undo upvote" : "Upvote on Hacker News"}
              onClick={() => void like()}
            >
              {voting ? (
                <LoaderCircle size={18} className="spin" />
              ) : (
                <Heart size={18} fill={liked ? "currentColor" : "none"} />
              )}
              <span>{(votes[item.id]?.score ?? item.score ?? 0) || ""}</span>
            </button>
            <button
              className={isSaved ? "bookmarked" : ""}
              aria-label={isSaved ? "Remove bookmark" : "Bookmark post"}
              aria-pressed={isSaved}
              onClick={() => bookmark(item)}
            >
              <Bookmark size={18} fill={isSaved ? "currentColor" : "none"} />
            </button>
            <button aria-label="Share post" onClick={() => void share()}>
              <Share2 size={17} />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
function Comment({ item, depth = 0 }: { item: Item; depth?: number }) {
  const { nav, vote, compose, votes } = useApp();
  const liked=votes[item.id]?.liked||false;
  const [collapsed, setCollapsed] = useState(false),
    [children, setChildren] = useState<Item[]>([]),
    [loaded, setLoaded] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function load() {
    setBusy(true);
    setError("");
    try {
      const ids = (item.kids || []).slice(loaded, loaded + 15);
      const d = await read<{ items: Item[] }>(
        `/api/hn?action=children&ids=${ids.join(",")}`,
      );
      setChildren((x) => [...x, ...d.items]);
      setLoaded((x) => x + ids.length);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }
  return (
    <div className={`comment depth-${Math.min(depth, 4)}`}>
      <div className="comment-head">
        <Avatar
          name={item.by}
          size={28}
          onClick={() => nav({ screen: "profile", name: item.by })}
        />
        <button
          className="author"
          onClick={() => nav({ screen: "profile", name: item.by })}
        >
          {item.by || "[deleted]"}
        </button>
        <span>· {age(item.time)}</span>
        <button
          className="collapse"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed(!collapsed)}
        >
          {collapsed ? `+ ${item.kids?.length || ""}` : "−"}
        </button>
      </div>
      {!collapsed && (
        <>
          <Rich html={item.text} />
          <div className="comment-actions">
            <button onClick={() => compose(item)}>
              <MessageCircle size={14} />
              Reply
            </button>
            <button
              aria-pressed={liked}
              className={liked ? "liked" : ""}
              onClick={async () => {
                await vote(item, liked);
              }}
            >
              <Heart size={14} fill={liked ? "currentColor" : "none"} />
              {liked ? "Upvoted" : "Upvote"}
            </button>
            <button onClick={() => nav({ screen: "post", id: item.id })}>
              <ArrowUpRight size={14} />
              Thread
            </button>
          </div>
          {children.length > 0 && (
            <div className="comment-children">
              {children.map((c) => (
                <Comment key={c.id} item={c} depth={depth + 1} />
              ))}
            </div>
          )}
          {(item.kids?.length || 0) > loaded && (
            <button
              className="load-replies"
              onClick={() => void load()}
              disabled={busy}
            >
              {busy ? (
                <LoaderCircle size={14} className="spin" />
              ) : (
                <span className="thread-line" />
              )}
              {busy
                ? "Loading…"
                : `Show ${(item.kids?.length || 0) - loaded} ${loaded ? "more " : ""}replies`}
            </button>
          )}
          {error && <p className="inline-error">{error}</p>}
        </>
      )}
    </div>
  );
}
function Discussion({ id }: { id: number }) {
  const { nav, compose, markRead, loadVotes, saved } = useApp();
  const resume=useRef((saved.find(s=>s.kind==='read'&&s.target===String(id))?.data as {scroll?:number}|undefined)?.scroll||0);
  const [data, setData] = useState<{ item: Item; comments: Item[] } | null>(
      null,
    ),
    [error, setError] = useState(""),
    [attempt, setAttempt] = useState(0),
    [related, setRelated] = useState<Item[]>([]),
    [sort, setSort] = useState("ranked"),
    [extra, setExtra] = useState(false);
  useEffect(() => {
    let active = true;
    setData(null);
    setError("");
    setRelated([]);
    read<{ item: Item; comments: Item[] }>(
      `/api/hn?action=item&id=${id}`,
      attempt > 0,
    )
      .then((d) => {
        if (!active) return;
        setData(d);
        markRead(d.item);
        const words = plain(d.item.title || "")
          .replace(/^(Show|Ask) HN:\s*/, "")
          .split(" ")
          .filter((w) => w.length > 3)
          .slice(0, 4)
          .join(" ");
        if (words)
          void read<FeedResponse>(
            `/api/hn?action=search&q=${encodeURIComponent(words)}`,
          )
            .then((r) => {
              if (active)
                setRelated(r.items.filter((i) => i.id !== id).slice(0, 4));
            })
            .catch(() => {});
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [id, attempt]);
  useEffect(()=>{loadVotes(id);},[id,loadVotes]);
  useEffect(()=>{
    if(!data)return;
    const frame=requestAnimationFrame(()=>{if(resume.current>0)window.scrollTo({top:resume.current});resume.current=0;});
    let timer:ReturnType<typeof setTimeout>;
    const onScroll=()=>{clearTimeout(timer);timer=setTimeout(()=>markRead(data.item,window.scrollY),1500);};
    addEventListener('scroll',onScroll,{passive:true});
    return()=>{cancelAnimationFrame(frame);clearTimeout(timer);removeEventListener('scroll',onScroll);};
  },[data,markRead]);
  const item = data?.item;
  return (
    <>
      <header className="page-header">
        <button
          className="icon-button"
          aria-label="Go back"
          onClick={() => {
            if (history.state?.hacx) history.back();
            else nav({ screen: "home" });
          }}
        >
          <ArrowLeft size={21} />
        </button>
        <h1>Post</h1>
        <button
          className="icon-button"
          aria-label="Refresh discussion"
          onClick={() => setAttempt((x) => x + 1)}
        >
          <RefreshCw size={18} />
        </button>
      </header>
      {error ? (
        <Failure message={error} retry={() => setAttempt((x) => x + 1)} />
      ) : !data ? (
        <Loading />
      ) : (
        <div className="screen-enter">
          {item?.type === "comment" ? (
            <>
              <div className="context-note">
                <MessageCircle size={15} /> A reply in a Hacker News
                conversation{" "}
                {item.parent && (
                  <button
                    onClick={() => nav({ screen: "post", id: item.parent })}
                  >
                    View parent
                    <ArrowUpRight size={14} />
                  </button>
                )}
              </div>
              <Comment item={item} />
            </>
          ) : (
            <Story item={item!} detail />
          )}
          {!!item?.parts?.length && <Poll ids={item.parts} />}
          <button className="reply-prompt" onClick={() => compose(item)}>
            <span>Join the conversation</span>
            <span className="small-primary">Reply</span>
          </button>
          <div className="section-label">
            <strong>{item?.descendants ?? data.comments.length} replies</strong>
            <select
              aria-label="Sort replies"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              <option value="ranked">HN ranking</option>
              <option value="new">Newest first</option>
            </select>
          </div>
          {data.comments.length ? (
            [...data.comments]
              .sort((a, b) => (sort === "new" ? b.time - a.time : 0))
              .map((c) => <Comment key={c.id} item={c} />)
          ) : (
            <Empty icon={MessageCircle} title="Start the conversation">
              A thoughtful reply can be the beginning of a great discussion.
            </Empty>
          )}
          {(item?.kids?.length || 0) > data.comments.length && (
            <button
              className="load-more"
              disabled={extra}
              onClick={async () => {
                setExtra(true);
                try {
                  const r = await read<{ items: Item[] }>(
                    `/api/hn?action=children&ids=${item!.kids!.slice(data.comments.length, data.comments.length + 30).join(",")}`,
                  );
                  setData((d) =>
                    d ? { ...d, comments: [...d.comments, ...r.items] } : d,
                  );
                } catch (e) {
                  setError((e as Error).message);
                }
                setExtra(false);
              }}
            >
              Load more replies
            </button>
          )}
          {related.length > 0 && (
            <>
              <div className="related-heading">
                <Sparkles size={18} />
                <div>
                  <h2>Keep exploring</h2>
                  <p>Related conversations from the archive</p>
                </div>
              </div>
              {related.map((i) => (
                <Story key={i.id} item={i} />
              ))}
            </>
          )}
        </div>
      )}
    </>
  );
}
function Poll({ ids }: { ids: number[] }) {
  const { vote } = useApp();
  const [items, setItems] = useState<Item[]>([]),
    [done, setDone] = useState<number>();
  useEffect(() => {
    void read<{ items: Item[] }>(`/api/hn?action=children&ids=${ids.join(",")}`)
      .then((d) => setItems(d.items))
      .catch(() => {});
  }, [ids]);
  const total = items.reduce((n, i) => n + (i.score || 0), 0);
  return (
    <div className="poll">
      {items.map((i) => (
        <button
          key={i.id}
          onClick={async () => {
            if (await vote(i)) {
              setDone(i.id);
            }
          }}
        >
          <span
            className="poll-bar"
            style={{ width: `${total ? ((i.score || 0) / total) * 100 : 0}%` }}
          />
          <span>
            {plain(i.text)} {done === i.id && <Check size={14} />}
          </span>
          <b>{i.score || 0}</b>
        </button>
      ))}
      <small>{total} votes on Hacker News</small>
    </div>
  );
}
function Feed({
  feed,
  setFeed,
}: {
  feed: string;
  setFeed: (v: string) => void;
}) {
  const { prefs, saved, nav } = useApp();
  const [data, setData] = useState<Item[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [page, setPage] = useState(0),
    [more, setMore] = useState(true),
    [refresh, setRefresh] = useState(0),
    [newCount, setNewCount] = useState(0);
  const followed = saved
    .filter((s) => s.kind === "follow")
    .map((s) => s.target);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    if (page === 0) setData([]);
    const load = async () => {
      if (feed === "following") {
        if (!followed.length) return { items: [], more: false };
        const d = await read<FeedResponse>(
          `/api/hn?action=following&names=${encodeURIComponent(followed.join(","))}&page=${page}`,
          refresh > 0,
        );
        return d;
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
          {!loading && !items.length && (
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
function Explore({ initialQuery = "" }: { initialQuery?: string }) {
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
    nav({screen:"explore",q:query.trim()});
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
            ? (loading ? "Searching the archive…" : `${total.toLocaleString()} results for “${search}”`)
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
function Profile({ name }: { name: string }) {
  const { user, nav, saved, follow, notice } = useApp();
  const [data, setData] = useState<{ user: HNUser; items: Item[];more?:boolean } | null>(
      null,
    ),
    [error, setError] = useState(""),
    [tab, setTab] = useState("posts"),
    [attempt, setAttempt] = useState(0),
    [social, setSocial] = useState<HacxPost[]>([]),
    [page,setPage]=useState(0),[loadingMore,setLoadingMore]=useState(false);
  useEffect(() => {
    let active = true;
    setData(null);
    setError("");
    void read<{ user: HNUser; items: Item[];more?:boolean }>(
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
          {tab!=='hacx'&&data.more&&<button className="load-more" disabled={loadingMore} onClick={async()=>{setLoadingMore(true);try{const next=await read<{items:Item[];more:boolean}>(`/api/hn?action=user&name=${encodeURIComponent(name)}&page=${page+1}`);setData(d=>d?{...d,items:[...d.items,...next.items],more:next.more}:d);setPage(p=>p+1);}catch(e){notice((e as Error).message);}setLoadingMore(false);}}>{loadingMore?'Loading…':'More activity'}<ChevronDown size={16}/></button>}
          <div className="end-note">Public activity from Hacker News</div>
        </>
      )}
    </>
  );
}
function Library() {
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
function Notifications() {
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
function PreferencesScreen({
  update,
  install,
}: {
  update: (p: Partial<Preferences>) => void;
  install: () => void;
}) {
  const { prefs, user, nav, saved, notice } = useApp();
  function exportData() {
    const data = {
      version: 1,
      exported: new Date().toISOString(),
      preferences: prefs,
      library: saved,
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "hacx-library.json";
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <>
      <header className="page-header">
        <h1>Make it yours</h1>
        <Settings size={19} />
      </header>
      <section className="settings-section">
        <div className="setting-title">
          <Sparkles size={20} />
          <div>
            <h2>Your interests</h2>
            <p>More of what makes you curious. Always room for discovery.</p>
          </div>
        </div>
        <div className="interest-grid">
          {topics.map((t) => (
            <button
              aria-pressed={prefs.interests.includes(t)}
              className={prefs.interests.includes(t) ? "selected" : ""}
              key={t}
              onClick={() =>
                update({
                  interests: prefs.interests.includes(t)
                    ? prefs.interests.filter((i) => i !== t)
                    : [...prefs.interests, t],
                })
              }
            >
              <Hash size={16} />
              {t}
              {prefs.interests.includes(t) && <Check size={15} />}
            </button>
          ))}
        </div>
      </section>
      <section className="settings-section">
        <div className="setting-title">
          <Sun size={20} />
          <div>
            <h2>Appearance</h2>
            <p>Find your comfort zone.</p>
          </div>
        </div>
        <div className="theme-options">
          {[
            ["light", Sun, "Light"],
            ["dark", Moon, "Dark"],
            ["system", Monitor, "Device"],
          ].map(([id, Icon, label]) => {
            const Component = Icon as typeof Sun;
            return (
              <button
                key={id as string}
                className={prefs.theme === id ? "selected" : ""}
                onClick={() => update({ theme: id as Preferences["theme"] })}
              >
                <Component size={23} />
                <span>{label as string}</span>
                {prefs.theme === id && <Check size={15} />}
              </button>
            );
          })}
        </div>
        <Toggle
          checked={prefs.compact}
          onChange={(v) => update({ compact: v })}
          title="Compact feed"
          description="Smaller previews. More stories in view."
        />
        <Toggle
          checked={prefs.hideRead}
          onChange={(v) => update({ hideRead: v })}
          title="Hide stories you’ve read"
          description="Keep your home feed fresh."
        />
      </section>
      <section className="settings-section">
        <div className="setting-title">
          <Download size={20} />
          <div>
            <h2>At home on your device</h2>
            <p>Install Hacx for a focused, app-like experience.</p>
          </div>
        </div>
        <button className="outline" onClick={install}>
          <Plus size={16} />
          Install Hacx
        </button>
        <p className="setting-note">
          Saved posts and recently opened discussions stay available offline on
          this device. Account actions require a connection.
        </p>
        <Toggle
          checked={prefs.notifications}
          onChange={async (v) => {
            if (v) {
              if (!("Notification" in window)) {
                notice("Notifications aren’t supported in this browser");
                return;
              }
              const result = await Notification.requestPermission();
              if (result !== "granted") {
                notice(
                  "Notifications weren’t enabled. You can change this in browser settings.",
                );
                return;
              }
            }
            update({ notifications: v });
          }}
          title="Reply alerts while Hacx is open"
          description="A desktop alert when a new reply arrives. Background push is not enabled."
        />
      </section>
      <section className="settings-section">
        <div className="setting-title">
          <Bookmark size={20} />
          <div>
            <h2>Your data, your choice</h2>
            <p>
              {user
                ? "Your library and preferences sync with your Hacx account."
                : "Saved on this device. Sign in to sync across devices."}
            </p>
          </div>
        </div>
        <button className="outline" onClick={exportData}>
          <Download size={16} />
          Export library
        </button>
        <p className="setting-note">
          HN content belongs to its authors. Hacx is an independent client,
          unaffiliated with Hacker News, Y Combinator, or X.
        </p>
        <button className="text-link" onClick={() => nav({ screen: "about" })}>
          About Hacx
          <ArrowUpRight size={14} />
        </button>
      </section>
    </>
  );
}
function Toggle({
  checked,
  onChange,
  title,
  description,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  title: string;
  description: string;
}) {
  return (
    <div className="setting-row">
      <div>
        <strong>{title}</strong>
        <p>{description}</p>
      </div>
      <button
        role="switch"
        aria-checked={checked}
        aria-label={title}
        className={`toggle ${checked ? "on" : ""}`}
        onClick={() => onChange(!checked)}
      >
        <span />
      </button>
    </div>
  );
}
function About() {
  return (
    <>
      <header className="page-header">
        <h1>A better signal.</h1>
      </header>
      <div className="about">
        <div className="brand">
          hacx<span>↗</span>
        </div>
        <h2>
          The internet is still
          <br />
          an interesting place.
        </h2>
        <p>
          Hacx brings the depth and curiosity of Hacker News into a familiar
          social feed. Find something worth reading. Follow a rabbit hole. Have
          a thoughtful conversation.
        </p>
        <h3>Connected to the source</h3>
        <p>
          Stories, authors, comments and votes come from Hacker News. When you
          reply, vote, or submit, you participate on HN using your own account.
          HN’s community rules and account permissions still apply.
        </p>
        <h3>Made for your curiosity</h3>
        <p>
          Discovery blends current stories with the archive. Topic labels and
          recommendations are Hacx’s own; they aren’t endorsements from Hacker
          News. Dates and authorship stay visible.
        </p>
        <h3>Privacy, plainly</h3>
        <p>
          Browsing needs no login. Bookmarks, history and preferences stay on
          this device until you sign in. Signed-in data syncs to Hacx’s
          database. HN passwords are forwarded over HTTPS and are never stored.
          HN session cookies remain on the server behind an HttpOnly Hacx
          session.
        </p>
        <p>
          There are no advertising trackers. External article sites have their
          own privacy practices.
        </p>
        <div className="about-links">
          <a
            href="https://news.ycombinator.com/newsguidelines.html"
            target="_blank"
            rel="noopener noreferrer"
          >
            HN guidelines
            <ArrowUpRight size={15} />
          </a>
          <a
            href="https://github.com/HackerNews/API"
            target="_blank"
            rel="noopener noreferrer"
          >
            HN API
            <ArrowUpRight size={15} />
          </a>
        </div>
      </div>
    </>
  );
}

type Composer = { item?: Item; quote?: boolean };
function Dialog({
  close,
  children,
  label,
}: {
  close: () => void;
  children: React.ReactNode;
  label: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    el?.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="dialog-inner">
        <button
          className="icon-button dialog-close"
          onClick={close}
          aria-label="Close dialog"
        >
          <X size={21} />
        </button>
        {children}
      </div>
    </dialog>
  );
}
function Login({
  close,
  onLogin,
}: {
  close: () => void;
  onLogin: (u: { id: string }) => Promise<void>;
}) {
  const [name, setName] = useState(""),
    [password, setPassword] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const d = await api<{ user: { id: string } }>("/api/account", {
        action: "login",
        username: name.trim(),
        password,
      });
      setPassword("");
      await onLogin(d.user);
      close();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog close={close} label="Sign in to Hacx">
      <div className="login-content">
        <div className="brand">
          hacx<span>↗</span>
        </div>
        <h2>Good to have you here.</h2>
        <p>
          Sign in with your Hacker News account.
          <br />
          One identity. Every conversation.
        </p>
        <form onSubmit={submit}>
          <label>
            Username
            <input
              required
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your HN username"
              autoFocus
            />
          </label>
          <label>
            Password
            <input
              required
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Your HN password"
            />
          </label>
          {error && (
            <p className="inline-error" role="alert">
              {error}
            </p>
          )}
          <button className="primary" disabled={busy}>
            {busy ? (
              <>
                <LoaderCircle size={17} className="spin" />
                Signing in…
              </>
            ) : (
              "Sign in"
            )}
          </button>
        </form>
        <p className="privacy-note">
          Your password is sent securely to Hacker News and never stored by
          Hacx. Your HN session lets you vote and reply here.
        </p>
        <div className="login-links">
          <a
            href="https://news.ycombinator.com/forgot"
            target="_blank"
            rel="noopener noreferrer"
          >
            Forgot password?
          </a>
          <a
            href="https://news.ycombinator.com/login"
            target="_blank"
            rel="noopener noreferrer"
          >
            Create an HN account
            <ArrowUpRight size={13} />
          </a>
        </div>
      </div>
    </Dialog>
  );
}
function Compose({ config, close }: { config: Composer; close: () => void }) {
  const { user, notice } = useApp();
  const { item, quote } = config,
    key = `hacx-draft-${quote ? "quote" : item?.id || "post"}`;
  const [text, setText] = useState(() => stored<string>(key, "")),
    [title, setTitle] = useState(""),
    [url, setUrl] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => saveLocal(key, text), [key, text]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (quote)
        await api("/api/social", {
          action: text.trim() ? "quote" : "repost",
          id: item!.id,
          text,
        });
      else
        await api(
          "/api/account",
          item
            ? { action: "reply", id: item.id, text }
            : { action: "submit", title, url, text },
        );
      saveLocal(key, "");
      notice(
        quote
          ? text.trim()
            ? "Quote posted to Hacx"
            : "Reposted on Hacx"
          : item
            ? "Reply published on Hacker News"
            : "Post submitted to Hacker News",
      );
      if (item) memory.delete(`/api/hn?action=item&id=${item.id}`);
      close();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      close={close}
      label={quote ? "Quote post" : item ? "Write a reply" : "Create a post"}
    >
      <form className="composer" onSubmit={submit}>
        <div className="composer-heading">
          <span>
            {quote
              ? "Add your perspective"
              : item
                ? "Join the conversation"
                : "Something worth sharing?"}
          </span>
          <span className="composer-destination">
            {quote ? "Hacx" : "Hacker News"}
            <ArrowUpRight size={13} />
          </span>
        </div>
        <div className="compose-body">
          <Avatar name={user?.id} />
          <div className="compose-inputs">
            {!item && (
              <>
                <input
                  aria-label="Post title"
                  placeholder="A clear, descriptive title"
                  value={title}
                  maxLength={80}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
                <input
                  aria-label="Article URL"
                  type="url"
                  placeholder="Article URL (optional for a text post)"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                />
              </>
            )}
            <textarea
              aria-label={item ? "Your reply" : "Post text"}
              placeholder={
                quote
                  ? "What’s your take?"
                  : item
                    ? "A thoughtful reply goes a long way…"
                    : "Tell the community more…"
              }
              value={text}
              maxLength={quote ? 5000 : 10000}
              onChange={(e) => setText(e.target.value)}
              required={Boolean(item && !quote)}
              autoFocus
            />
            {item && (
              <div className="quoted-post">
                <strong>{item.by}</strong>
                <p>{plain(item.title || item.text).slice(0, 260)}</p>
                <small>
                  {quote ? "Shared from" : "Replying on"} Hacker News
                </small>
              </div>
            )}
          </div>
        </div>
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        <div className="composer-bottom">
          <small>
            {text.length.toLocaleString()} / {quote ? "5,000" : "10,000"} ·
            Draft saved on this device
          </small>
          <button
            className="primary"
            disabled={
              busy ||
              (!item && !title.trim()) ||
              (Boolean(item && !quote) && !text.trim())
            }
          >
            {busy ? (
              <LoaderCircle size={17} className="spin" />
            ) : quote ? (
              text.trim() ? (
                "Post quote"
              ) : (
                "Repost"
              )
            ) : item ? (
              "Reply"
            ) : (
              "Post"
            )}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export default function Hacx() {
  const [view, setView] = useState<View>({ screen: "home" }),
    [feed, setFeed] = useState("foryou"),
    [user, setUser] = useState<{ id: string } | null>(null),
    [saved, setSaved] = useState<Saved[]>([]),
    [prefs, setPrefs] = useState<Preferences>(defaults),
    [login, setLogin] = useState(false),
    [composer, setComposer] = useState<Composer | null>(null),
    [toast, setToast] = useState(""),
    [online, setOnline] = useState(true),
    [menu, setMenu] = useState(false),
    [installEvent, setInstallEvent] = useState<any>(null),
    [installHelp, setInstallHelp] = useState(false),
    [ready, setReady] = useState(false),
    [votes,setVotes]=useState<Record<number,{liked:boolean;score?:number}>>({});
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
      undefined,
    ),
    positions = useRef<Record<string, number>>({}),
    currentView = useRef(view),
    main = useRef<HTMLElement>(null),
    savedRef = useRef(saved);
  savedRef.current = saved;
  const notice = useCallback((s: string) => {
    setToast(s);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 5000);
  }, []);
  const nav = useCallback((v: View) => {
    positions.current[viewURL(currentView.current)] = window.scrollY;
    history.pushState({ hacx: true }, "", viewURL(v));
    currentView.current = v;
    setView(v);
    setMenu(false);
    requestAnimationFrame(() => {
      window.scrollTo({ top: positions.current[viewURL(v)] || 0 });
      main.current?.focus({ preventScroll: true });
    });
  }, []);
  async function sync(u: { id: string }, importGuest=false) {
    await flushSyncQueue(u.id);
    const remote = await api<{
      saved: Saved[];
      preferences: Partial<Preferences>;
    }>("/api/social");
    const local = [...stored<Saved[]>(`hacx-library-${u.id}`, []),...(importGuest?stored<Saved[]>('hacx-library-guest',[]):[])];
    const merged = [...remote.saved];
    for (const s of local) {
      if (!merged.some((r) => r.kind === s.kind && r.target === s.target)) {
        merged.push(s);
        queueSync(u.id, {
          kind: s.kind,
          target: s.target,
          data: s.data,
        });
      }
    }
    setSaved(merged);
    if (Object.keys(remote.preferences).length)
      setPrefs({ ...defaults, ...remote.preferences });
    saveLocal(`hacx-library-${u.id}`, merged);
    await flushSyncQueue(u.id);
  }
  useEffect(() => {
    setView(viewFromURL());
    currentView.current = viewFromURL();
    setPrefs(stored("hacx-preferences", defaults));
    const previous=stored<{id:string}|null>("hacx-identity",null);
    if(previous){setUser(previous);setSaved(stored(`hacx-library-${previous.id}`,[]));}else setSaved(stored("hacx-library-guest", []));
    setOnline(navigator.onLine);
    setReady(true);
    void api<{ user: { id: string } | null }>("/api/account")
      .then(async (d) => {
        setUser(d.user);
        saveLocal("hacx-identity",d.user);
        if (d.user) {
          setSaved(stored(`hacx-library-${d.user.id}`, []));
          await sync(d.user);
        }
      })
      .catch(() => {});
    const pop = () => {
      const v = viewFromURL();
      currentView.current = v;
      setView(v);
      requestAnimationFrame(() =>
        window.scrollTo({ top: positions.current[viewURL(v)] || 0 }),
      );
    };
    const on = () => setOnline(true),
      off = () => setOnline(false),
      install = (e: Event) => {
        e.preventDefault();
        setInstallEvent(e);
      };
    addEventListener("popstate", pop);
    addEventListener("online", on);
    addEventListener("offline", off);
    addEventListener("beforeinstallprompt", install);
    if ("serviceWorker" in navigator)
      void navigator.serviceWorker.register("/sw.js").catch(() => {});
    return () => {
      removeEventListener("popstate", pop);
      removeEventListener("online", on);
      removeEventListener("offline", off);
      removeEventListener("beforeinstallprompt", install);
    };
  }, []);
  useEffect(() => {
    if (!ready) return;
    saveLocal("hacx-preferences", prefs);
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme =
        prefs.theme === "system"
          ? mq.matches
            ? "dark"
            : "light"
          : prefs.theme;
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute(
          "content",
          document.documentElement.dataset.theme === "dark"
            ? "#101112"
            : "#ffffff",
        );
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [prefs, ready]);
  useEffect(() => {
    if (ready) saveLocal(`hacx-library-${user?.id || "guest"}`, saved);
  }, [saved, user, ready]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        (e.target instanceof HTMLElement &&
          ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) ||
        document.querySelector("dialog[open]")
      )
        return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "/") {
        e.preventDefault();
        nav({ screen: "explore" });
        setTimeout(
          () =>
            document
              .querySelector<HTMLInputElement>(".explore-search input")
              ?.focus(),
          50,
        );
      }
      if (e.key === "n") {
        e.preventDefault();
        if (user) setComposer({});
        else setLogin(true);
      }
      if (e.key === "h") nav({ screen: "home" });
      if (e.key === "b") nav({ screen: "bookmarks" });
    }
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [nav, user]);
  useEffect(() => {
    if (!user || !prefs.notifications) return;
    let last = Date.now() / 1000;
    const check = async () => {
      try {
        const d = await read<{ items: Item[] }>(
          `/api/hn?action=notifications&name=${user.id}`,
          true,
        );
        for (const i of d.items.filter((i) => i.time > last)) {
          if (
            "Notification" in window &&
            Notification.permission === "granted"
          ) {
            const n = new Notification(`${i.by} replied on Hacker News`, {
              body: plain(i.text).slice(0, 180),
              icon: "/icons/icon-192.png",
              tag: String(i.id),
            });
            n.onclick = () => {
              window.focus();
              nav({ screen: "post", id: i.id });
              n.close();
            };
          }
        }
        last = Date.now() / 1000;
      } catch {}
    };
    const t = setInterval(() => void check(), 120000);
    return () => clearInterval(t);
  }, [user, prefs.notifications, nav]);
  useEffect(()=>{if(!user)return;const reconnect=()=>{void sync(user).catch(()=>{});};addEventListener("online",reconnect);return()=>removeEventListener("online",reconnect);},[user]);
  const persist = useCallback(
    (entry: Saved, remove = false) => {
      setSaved((prev) => {
        const next = prev.filter(
          (s) => s.kind !== entry.kind || s.target !== entry.target,
        );
        if (!remove) next.unshift(entry);
        return next.slice(0, 2000);
      });
      if (user){
        queueSync(user.id, {
          kind: entry.kind,
          target: entry.target,
          data: entry.data,
          remove,
        });
        void flushSyncQueue(user.id).catch(()=>{if(entry.kind!=='read')notice('Saved on this device. Sync will resume when you reconnect.');});
      }
    },
    [user, notice],
  );
  const markRead = useCallback(
    (i: Item, scroll?:number) =>
      persist({
        kind: "read",
        target: String(i.id),
        data: {...i,scroll:scroll??(savedRef.current.find(s=>s.kind==='read'&&s.target===String(i.id))?.data as {scroll?:number}|undefined)?.scroll??0},
        created: Date.now(),
      }),
    [persist],
  );
  function bookmark(i: Item) {
    const remove = savedRef.current.some(
      (s) => s.kind === "bookmark" && s.target === String(i.id),
    );
    persist(
      { kind: "bookmark", target: String(i.id), data: i, created: Date.now() },
      remove,
    );
    notice(remove ? "Bookmark removed" : "Saved to your library");
    if (!remove) void read(`/api/hn?action=item&id=${i.id}`).catch(() => {});
  }
  function follow(name: string) {
    const remove = saved.some((s) => s.kind === "follow" && s.target === name);
    persist(
      { kind: "follow", target: name, data: { name }, created: Date.now() },
      remove,
    );
    notice(remove ? `Unfollowed ${name}` : `Following ${name}`);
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
    try {
      const result=await api<{voted:boolean;score?:number}>("/api/account", { action: undo ? "unvote" : "vote", id: i.id });
      setVotes(prev=>({...prev,[i.id]:{liked:result.voted,score:result.score}}));
      notice(undo ? "Upvote removed" : "Upvoted on Hacker News");
      return true;
    } catch (e) {
      notice((e as Error).message);
      return false;
    }
  }
  const loadVotes=useCallback((id:number)=>{if(!user||!navigator.onLine)return;void api<{votes:Record<number,{liked:boolean;score?:number}>}>(`/api/account?item=${id}`).then(d=>setVotes(prev=>({...prev,...d.votes}))).catch(()=>{});},[user]);
  function compose(item?: Item, quote = false) {
    if (!user) {
      setLogin(true);
      return;
    }
    setComposer({ item, quote });
  }
  function update(p: Partial<Preferences>) {
    const next = { ...prefs, ...p };
    setPrefs(next);
    if (user){
      queueSync(user.id, {
        action: "preferences",
        preferences: next,
      });
      void flushSyncQueue(user.id).catch(()=>notice('Preferences saved here. Sync will resume when you reconnect.'));
    }
  }
  async function install() {
    if (installEvent) {
      await installEvent.prompt();
      setInstallEvent(null);
    } else setInstallHelp(true);
  }
  async function logout() {
    try {
      await api("/api/account", { action: "logout" });
      setUser(null);
      saveLocal("hacx-identity",null);
      setVotes({});
      setSaved(stored("hacx-library-guest", []));
      setMenu(false);
      nav({ screen: "home" });
      notice("Signed out");
    } catch (e) {
      notice((e as Error).message);
    }
  }
  const ctx: AppContext = {
    user,
    saved,
    prefs,
    votes,
    loadVotes,
    nav,
    notice,
    login: () => setLogin(true),
    bookmark,
    follow,
    vote,
    compose,
    markRead,
  };
  const links = [
    { id: "home", label: "Home", icon: Home },
    { id: "explore", label: "Explore", icon: Search },
    { id: "notifications", label: "Notifications", icon: Bell },
    { id: "bookmarks", label: "Bookmarks", icon: Bookmark },
    { id: "profile", label: "Profile", icon: UserRound },
  ];
  const lastExplore=useRef<string|null>(null);
  if(view.screen==='explore')lastExplore.current=view.q||'';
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
            hacx<span>↗</span>
          </button>
          <nav aria-label="Main navigation">
            {links.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                aria-label={label}
                className={`nav-item ${view.screen === id ? "active" : ""}`}
                onClick={() =>
                  id === "profile" && !user
                    ? setLogin(true)
                    : nav({
                        screen: id,
                        ...(id === "profile" ? { name: user!.id } : {}),
                      })
                }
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
              </button>
            ))}
            <button
              aria-label="More"
              className={`nav-item ${view.screen === "settings" ? "active" : ""}`}
              onClick={() => nav({ screen: "settings" })}
            >
              <MoreHorizontal size={25} />
              <span>More</span>
            </button>
          </nav>
          <button
            className="post-button"
            aria-label="Create post"
            onClick={() => compose()}
          >
            <span>Post</span>
            <PenLine size={22} />
          </button>
          <div className="sidebar-foot">
            <div className="small-note">
              <span className="hn-badge">Y</span>
              <span>
                Powered by curiosity.
                <br />
                <strong>Connected to Hacker News.</strong>
              </span>
            </div>
            <div className="account-wrap">
              <button
                className="account-button"
                aria-label={
                  user
                    ? `Account menu for ${user.id}`
                    : "Sign in with Hacker News"
                }
                onClick={() => (user ? setMenu(!menu) : setLogin(true))}
              >
                <Avatar name={user?.id || "you"} size={38} />
                <span>
                  <strong>{user?.id || "Your corner of the internet"}</strong>
                  <small>
                    {user ? `@${user.id}` : "Sign in with Hacker News"}
                  </small>
                </span>
                <MoreHorizontal size={19} />
              </button>
              {menu && (
                <div className="popover account-menu">
                  <button onClick={() => nav({ screen: "settings" })}>
                    <Settings size={16} />
                    Settings
                  </button>
                  <button onClick={() => void logout()}>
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
              You’re offline. Previously opened content is still available.
            </div>
          )}
          <div hidden={view.screen !== "home"}>
            <Feed feed={feed} setFeed={setFeed} />
          </div>
          {lastExplore.current!==null&&<div hidden={view.screen!=='explore'}><Explore initialQuery={lastExplore.current}/></div>}
          {view.screen === "home" ? null : view.screen === "post" ? (
            <Discussion key={view.id} id={view.id!} />
          ) : view.screen === "explore" ? null : view.screen === "profile" ? (
            <Profile key={view.name} name={view.name || user?.id || "dang"} />
          ) : view.screen === "bookmarks" ? (
            <Library />
          ) : view.screen === "notifications" ? (
            <Notifications />
          ) : view.screen === "settings" ? (
            <PreferencesScreen update={update} install={() => void install()} />
          ) : (
            <About />
          )}
          <footer className="main-footer">
            <span className="mini-brand">hacx↗</span>
            <span>A little more curious. A little less noisy.</span>
          </footer>
        </main>
        <RightRail
          onInstall={() => void install()}
          onLogin={() => setLogin(true)}
        />
      </div>
      <nav className="mobile-nav" aria-label="Mobile navigation">
        {links
          .filter((l) => l.id !== "profile")
          .map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              aria-label={label}
              aria-current={view.screen === id ? "page" : undefined}
              className={view.screen === id ? "active" : ""}
              onClick={() => nav({ screen: id })}
            >
              <Icon
                size={24}
                fill={
                  view.screen === id && id === "home" ? "currentColor" : "none"
                }
              />
            </button>
          ))}
        <button
          aria-label="Settings"
          onClick={() => nav({ screen: "settings" })}
        >
          <UserRound size={24} />
        </button>
      </nav>
      <button
        className="mobile-compose"
        aria-label="Create post"
        onClick={() => compose()}
      >
        <Plus size={27} />
      </button>
      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          {toast}
          <button aria-label="Dismiss message" onClick={() => setToast("")}>
            <X size={15} />
          </button>
        </div>
      )}
      {login && (
        <Login
          close={() => setLogin(false)}
          onLogin={async (u) => {
            setUser(u);
            setSaved(stored(`hacx-library-${u.id}`, []));
            try {
              saveLocal("hacx-identity",u);
              await sync(u,true);
            } catch {
              notice(
                "Signed in. Library sync will retry when you reopen Hacx.",
              );
            }
            notice(`Welcome, ${u.id}`);
          }}
        />
      )}
      {composer && (
        <Compose config={composer} close={() => setComposer(null)} />
      )}{" "}
      {installHelp && (
        <Dialog close={() => setInstallHelp(false)} label="Install Hacx">
          <div className="install-help">
            <div className="brand">
              hacx<span>↗</span>
            </div>
            <h2>A home on your home screen.</h2>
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
function RightRail({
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
type HacxPost = {
  id: string;
  username: string;
  item_id: number;
  body: string;
  created: number;
  item?: Item;
};
function SocialPost({ post, remove }: { post: HacxPost; remove: () => void }) {
  const { user, nav, notice } = useApp();
  return (
    <article className="social-post">
      <div className="social-by">
        <Repeat2 size={14} />
        <button onClick={() => nav({ screen: "profile", name: post.username })}>
          {post.username}
        </button>
        <span>
          {post.body ? "quoted" : "reposted"} ·{" "}
          {age(Math.floor(post.created / 1000))}
        </span>
        {user?.id === post.username && (
          <button
            aria-label="Delete Hacx post"
            className="icon-button"
            onClick={async () => {
              try {
                await api("/api/social", { action: "deletePost", id: post.id });
                remove();
                notice("Hacx post removed");
              } catch (e) {
                notice((e as Error).message);
              }
            }}
          >
            <Trash2 size={14} />
          </button>
        )}
      </div>
      {post.body && <p className="social-body">{post.body}</p>}
      {post.item ? (
        <Story item={post.item} />
      ) : (
        <button
          className="text-link"
          onClick={() => nav({ screen: "post", id: post.item_id })}
        >
          View original post
          <ArrowUpRight size={15} />
        </button>
      )}
    </article>
  );
}
