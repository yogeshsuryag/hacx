"use client";
import { SourcePreview } from "./source-preview";
import { useState, useEffect } from "react";
import {
  Bookmark,
  MoreHorizontal,
  ArrowUpRight,
  MessageCircle,
  Repeat2,
  Heart,
  Share2,
  Check,
  ExternalLink,
  Sparkles,
  Link2,
  Trash2,
  LoaderCircle,
} from "lucide-react";
import { type Item, age, plain, safeUrl } from "@/lib/hn";
import { HacxPost, api, read } from "@/lib/client";
import { useApp } from "@/components/app-context";
import { Avatar, Rich } from "@/components/common";

export function Story({
  item,
  detail = false,
  reason,
}: {
  item: Item;
  detail?: boolean;
  reason?: string;
}) {
  const { nav, saved, bookmark, vote, compose, notice, votes } = useApp();
  const liked = votes[item.id]?.liked || false;
  const [voting, setVoting] = useState(false),
    [more, setMore] = useState(false);
  const isSaved = saved.some(
    (s) => s.kind === "bookmark" && s.target === String(item.id),
  );
  const open = () => nav({ screen: "post", id: item.id });
  const url = safeUrl(item.url);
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
          {url && <SourcePreview item={item} />}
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

export function Comment({ item, depth = 0 }: { item: Item; depth?: number }) {
  const { nav, vote, compose, votes } = useApp();
  const liked = votes[item.id]?.liked || false;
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

export function Poll({ ids }: { ids: number[] }) {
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

export function SocialPost({
  post,
  remove,
}: {
  post: HacxPost;
  remove: () => void;
}) {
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
                await api("/api/social", {
                  action: "deletePost",
                  id: post.id,
                  owner: user?.id,
                });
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
