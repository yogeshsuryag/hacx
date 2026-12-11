"use client";
import { useState, useEffect, useLayoutEffect, useRef, type MouseEvent as ReactMouseEvent } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Image as ImageIcon,
  MessageCircle,
  ChevronDown,
  Smile,
  Sparkles,
} from "lucide-react";
import { type Item, type ThreadTree, plain } from "@/lib/hn";
import { FeedResponse, cached, read, displayedItem, prefetchProfile } from "@/lib/client";
import { trackSignal } from "@/lib/foryou/client";
import { useApp } from "@/components/app-context";
import { Avatar, Empty, Loading, Failure } from "@/components/common";
import { Story, Comment, Poll, rememberedStory } from "@/components/stories";
import dynamic from "next/dynamic";

const Compose = dynamic(() => import("@/components/dialogs").then((m) => m.Compose));
import { mergeRetainedItems, remainingIds } from "@/lib/retained-items";
import { captureScroll, restoreScroll, type ScrollPosition, getDiscussionUI, setDiscussionUI } from "@/lib/screen-cache";

export function Discussion({
  id,
  initialItem,
  active = true,
  embedded = false,
  showDock = false,
}: {
  id: number;
  initialItem?: Item;
  active?: boolean;
  /** Rendered inside a post sheet: no page header or fixed reply dock. */
  embedded?: boolean;
  /** Show the "Post your reply" dock even when embedded (expanded sheet). */
  showDock?: boolean;
}) {
  const { nav, goBack, compose, user, markRead, loadVotes, saved, publication, publicationParent, itemUpdates } = useApp();
  const lastPublication = useRef(publication);
  const expandTracked = useRef<number | null>(null);
  const pillRef = useRef<HTMLButtonElement>(null), inlineHostRef = useRef<HTMLDivElement>(null);
  const visible = useRef(active), anchor = useRef<ScrollPosition | null>(null);
  visible.current = active;
  const resume = useRef(
    (
      saved.find((s) => s.kind === "read" && s.target === String(id))?.data as
        | { scroll?: number }
        | undefined
    )?.scroll || 0,
  );
  // r23: the tapped post renders at once from the feed it was opened from,
  // so the screen arrives complete; only its replies wait on the network.
  // r24: if the thread was prefetched (Article/Browser swipe-up), paint it
  // immediately and revalidate silently — no skeleton flash.
  const [seed] = useState(() => initialItem ?? rememberedStory(id));
  const [data, setData] = useState<{ item: Item; comments: Item[]; thread?: ThreadTree } | null>(() => {
    const thread = cached<ThreadTree>(`/api/hn?action=thread&id=${id}`);
    if (thread?.item) return { item: thread.item, comments: thread.children.map(child => child.item), thread };
    return seed ? { item: seed, comments: [], thread: { item: seed, children: [] } } : null;
  }),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(() => !cached(`/api/hn?action=thread&id=${id}`)),
    [attempt, setAttempt] = useState(0),
    [related, setRelated] = useState<Item[]>([]),
    [requested, setRequested] = useState<number[]>(() => getDiscussionUI(id).requested),
    [sort, setSort] = useState("ranked"),
    [extra, setExtra] = useState(false),
    [inlineReply, setInlineReply] = useState(false),
    [sortMenu, setSortMenu] = useState(false);
  useEffect(() => {
    let active = true;
    setError("");
    const threadUrl = `/api/hn?action=thread&id=${id}`;
    if (!cached(threadUrl)) setLoading(true);
    if (seed?.by) prefetchProfile(seed.by);
    const relatedFrom = (title?: string) => {
      const words = plain(title || "")
        .replace(/^(Show|Ask) HN:\s*/, "")
        .split(" ")
        .filter((w) => w.length > 3)
        .slice(0, 4)
        .join(" ");
      if (!words) return;
      void read<FeedResponse>(`/api/hn?action=search&q=${encodeURIComponent(words)}`)
        .then((r) => {
          if (active) setRelated(r.items.filter((i) => i.id !== id).slice(0, 4));
        })
        .catch(() => {});
    };
    const knownTitle = seed?.title || cached<ThreadTree>(threadUrl)?.item.title;
    if (knownTitle) relatedFrom(knownTitle);
    read<ThreadTree>(threadUrl, attempt > 0)
      .then((d) => {
        if (!active) return;
        setData(previous => previous ? { item: d.item, thread: d, comments: mergeRetainedItems(previous.comments, d.children.map(child => child.item)) } : { item: d.item, thread: d, comments: d.children.map(child => child.item) });
        setRequested(previous => [...new Set([...previous, ...d.children.map(child => child.item.id)])]);
        markRead(d.item);
        if (!knownTitle) relatedFrom(d.item.title);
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
  }, [id, attempt]);
  useEffect(() => {
    if (lastPublication.current === publication) return;
    lastPublication.current = publication;
    if (!publicationParent) return;
    let active = true;
    void read<ThreadTree>(`/api/hn?action=thread&id=${id}`, true)
      .then(fresh => {
        if (!active) return;
        if (visible.current) anchor.current = captureScroll(document.getElementById("main"));
        setData(previous => previous ? { item: fresh.item, thread: fresh, comments: mergeRetainedItems(previous.comments, fresh.children.map(child => child.item)) } : { item: fresh.item, thread: fresh, comments: fresh.children.map(child => child.item) });
        setRequested(previous => [...new Set([...previous, ...fresh.children.map(child => child.item.id)])]);
      }).catch(() => {});
    return () => { active = false; };
  }, [id, publication, publicationParent]);
  useLayoutEffect(() => {
    if (anchor.current && visible.current) restoreScroll(document.getElementById("main"), anchor.current);
    anchor.current = null;
  }, [data]);
  useEffect(() => {
    const state = getDiscussionUI(id);
    setDiscussionUI(id, { ...state, requested });
  }, [id, requested]);
  useEffect(() => {
    loadVotes(id);
  }, [id, loadVotes]);
  useEffect(() => {
    if (!data || !active) return;
    const frame = requestAnimationFrame(() => {
      // Resume a saved read position only once the thread is in: a seeded
      // post is a single screen tall until its replies arrive.
      if (loading) return;
      if (resume.current > 0) window.scrollTo({ top: resume.current });
      resume.current = 0;
    });
    let timer: ReturnType<typeof setTimeout>;
    const onScroll = () => {
      clearTimeout(timer);
      timer = setTimeout(() => markRead(data.item, window.scrollY), 1500);
    };
    addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      removeEventListener("scroll", onScroll);
    };
  }, [data, markRead, active, loading]);
  // Only the active detail screen watches scroll direction. One passive
  // listener, rAF-batched, toggles a class; CSS does the transform/opacity.
  useEffect(() => {
    if (!active || inlineReply || !data) return;
    // The hide/show pill is the phone layout from the motion spec; desktop
    // keeps the ordinary in-flow-style dock and must not move under the cursor.
    if (!window.matchMedia("(max-width: 600px)").matches) return;
    pillRef.current?.classList.remove("is-hidden");
    let frame = 0, queued = false, lastY = window.scrollY;
    const onScroll = () => {
      if (queued) return;
      queued = true;
      frame = requestAnimationFrame(() => {
        const y = window.scrollY;
        // Near the top, keep the pill put: scroll-into-view and focus handling
        // must not make it disappear from under a tap.
        if (y < 40) pillRef.current?.classList.remove("is-hidden");
        else if (y > lastY + 8) pillRef.current?.classList.add("is-hidden");
        else if (y < lastY - 8) pillRef.current?.classList.remove("is-hidden");
        lastY = y;
        queued = false;
      });
    };
    addEventListener("scroll", onScroll, { passive: true });
    return () => {
      removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [active, inlineReply, data]);
  useEffect(() => {
    if (inlineReply) requestAnimationFrame(() => inlineHostRef.current?.scrollIntoView({ block: "center" }));
  }, [inlineReply]);
  const item = data?.item ? displayedItem(data.item, itemUpdates[data.item.id]) : undefined;
  const remaining = remainingIds(item?.kids, requested);
  // Delegated so every way of opening replies (load more, show replies, expand
  // a collapsed thread) counts once per post view, wherever the button lives.
  const trackExpand = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!item || expandTracked.current === item.id) return;
    if (!(event.target as HTMLElement).closest(".load-replies, .load-more, .comment-collapse")) return;
    expandTracked.current = item.id;
    trackSignal(item, "expand_comments");
  };
  useEffect(() => { expandTracked.current = null; }, [id]);
  return (
    <div className={`x-detail${embedded ? " is-embedded" : ""}`} onClick={trackExpand}>
      {!embedded && <header className="page-header">
        <button
          className="icon-button"
          data-back
          aria-label="Go back"
          onClick={() => goBack()}
        >
          <ArrowLeft size={21} />
        </button>
        <h1>Post</h1>
      </header>}
      {error && !data ? (
        <Failure title="Discussion unavailable" retryLabel="Retry discussion" message={error} retry={() => setAttempt((x) => x + 1)} />
      ) : !data ? (
        <Loading label="Loading this discussion" />
      ) : (
        <div>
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
              <Comment item={item} detail />
            </>
          ) : (
            <Story item={item!} detail />
          )}
          {!!item?.parts?.length && <Poll ids={item.parts} />}
          {/* X (x-article2): "Relevant ⌄" sort on the left, the count on the right. */}
          <div className="section-label">
            <div className="detail-sort">
              <button className="pressable" aria-label="Sort replies" aria-haspopup="menu" aria-expanded={sortMenu} onClick={() => setSortMenu(!sortMenu)}>
                {sort === "ranked" ? "Relevant" : sort === "new" ? "Newest" : "Oldest"}<ChevronDown size={16} />
              </button>
              {sortMenu && <div className="popover" role="menu">
                {[ ["ranked", "HN ranking"], ["new", "Newest"], ["old", "Oldest"] ].map(([value, label]) => <button role="menuitemradio" aria-checked={sort === value} key={value} onClick={() => { setSort(value); setSortMenu(false); }}>{label}</button>)}
              </div>}
            </div>
            <strong>{(loading ? (item?.descendants ?? data.comments.length) : data.comments.length)} {(loading ? (item?.descendants ?? data.comments.length) : data.comments.length) === 1 ? "reply" : "replies"}</strong>
          </div>
          {loading && !data.comments.length && (item?.descendants ?? 0) > 0 ? (
            <ReplySkeletons />
          ) : data.comments.length ? (
            [...data.comments]
              .sort((a, b) => sort === "new" ? (b.time || 0) - (a.time || 0) : sort === "old" ? (a.time || 0) - (b.time || 0) : 0)
              .map((c) => <Comment key={c.id} item={c} postId={id} initialThread={data.thread?.children.find(node => node.item.id === c.id)} />)
          ) : (
            <Empty icon={MessageCircle} title="No replies yet">
              Be the first to reply.
            </Empty>
          )}
          {error && <Failure message={error} retry={() => setAttempt((x) => x + 1)} />}
          {(remaining.length > 0 || data.thread?.more) && (
            <button
              className="load-more"
              disabled={extra}
              onClick={async () => {
                setExtra(true);
                try {
                  let loaded: Item[];
                  if (data.thread?.more) {
                    const branch = await read<ThreadTree>(`/api/hn?action=thread&cursor=${encodeURIComponent(data.thread.more)}`);
                    loaded = branch.children.map(child => child.item);
                    setData(d => d ? { ...d, thread: { ...d.thread!, children: [...d.thread!.children, ...branch.children], more: branch.more }, comments: mergeRetainedItems(d.comments, loaded) } : d);
                  } else {
                    const ids = remaining.slice(0, 30);
                    const r = await read<{ items: Item[] }>(`/api/hn?action=children&ids=${ids.join(",")}`);
                    loaded = r.items;
                    setData(d => d ? { ...d, comments: mergeRetainedItems(d.comments, loaded) } : d);
                    setRequested(previous => [...new Set([...previous, ...ids])]);
                  }
                  setRequested(previous => [...new Set([...previous, ...loaded.map(comment => comment.id)])]);
                  setError("");
                } catch (e) {
                  setError((e as Error).message);
                }
                setExtra(false);
              }}
            >
              {extra ? "Loading…" : "Load more replies"}
            </button>
          )}
          {related.length > 0 && (
            <>
              <div className="related-heading">
                <Sparkles size={18} />
                <div>
                  <h2>Related posts</h2>
                </div>
              </div>
              {related.map((i) => (
                <Story key={i.id} item={i} />
              ))}
            </>
          )}
        </div>
      )}
      {data && !item?.deleted && (!embedded || showDock) && (inlineReply ? (
        <div className="detail-reply-inline" ref={inlineHostRef}><Compose config={{ item }} close={() => setInlineReply(false)} inline /></div>
      ) : (
        <div className="detail-reply-dock">
          <button ref={pillRef} className="reply-prompt" aria-label="Post your reply" onPointerDown={() => { void import("@/components/dialogs"); }} onClick={() => user ? setInlineReply(true) : compose(item)}>
            <Avatar name={user?.id || "you"} size={32} />
            <span className="reply-prompt-text">Post your reply</span>
            <span className="reply-prompt-icons" aria-hidden="true"><ImageIcon size={19} /><Smile size={19} /></span>
          </button>
        </div>
      ))}
    </div>
  );
}

// r23: X's reply placeholders while a thread loads: a 40px avatar disc, a
// name + handle pair, then one to three text bars, divided like real replies.
const REPLY_SKELETON_ROWS = [[100, 50], [100, 75, 50], [50], [100, 50], [100, 50], [100, 75]];
function ReplySkeletons() {
  return (
    <div className="reply-skeletons" role="status" aria-label="Loading replies">
      {REPLY_SKELETON_ROWS.map((lines, row) => (
        <div className="reply-skeleton" key={row} aria-hidden="true">
          <i className="reply-sk-avatar" />
          <span className="reply-sk-body">
            <span className="reply-sk-meta"><i className="reply-sk-name" /><i className="reply-sk-handle" /></span>
            {lines.map((width, line) => <i key={line} className="reply-sk-line" style={{ width: `${width}%` }} />)}
          </span>
        </div>
      ))}
    </div>
  );
}
