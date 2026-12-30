"use client";
import { useState, useEffect, useLayoutEffect, useRef, useId, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  MessageCircle,
  ChevronDown,
  Check,
  Sparkles,
} from "lucide-react";
import { type Item, type ThreadTree, plain } from "@/lib/hn";
import { ChildrenResponse, SearchResponse, cached, read, displayedItem, prefetchProfile } from "@/lib/client";
import { trackSignal } from "@/lib/foryou/client";
import { useApp } from "@/components/app-context";
import { Avatar, Loading, Failure } from "@/components/common";
import { CompareNotes } from "@/components/compare-notes";
import { Story, Comment, Poll, rememberedStory } from "@/components/stories";
import dynamic from "next/dynamic";

const Compose = dynamic(() => import("@/components/dialogs").then((m) => m.Compose));
import { mergeRetainedItems, remainingIds } from "@/lib/retained-items";
import { captureScroll, restoreScroll, type ScrollPosition, getDiscussionUI, setDiscussionUI } from "@/lib/screen-cache";

const SORT_OPTIONS = [["ranked", "HN ranking"], ["new", "Newest"], ["old", "Oldest"]] as const;
const SORT_LABELS = { ranked: "Relevant", new: "Newest", old: "Oldest" } as const;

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
  const sortWrapRef = useRef<HTMLDivElement>(null), sortTriggerRef = useRef<HTMLButtonElement>(null), sortMenuRef = useRef<HTMLDivElement>(null);
  const sortFocus = useRef<"selected" | "first" | "last">("selected");
  const sortMenuId = useId();
  const visible = useRef(active), anchor = useRef<ScrollPosition | null>(null);
  useLayoutEffect(() => {
    visible.current = active;
  }, [active]);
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
    [errorState, setErrorState] = useState<{ key: string; message: string } | null>(null),
    [settledKey, setSettledKey] = useState<string | null>(() => cached(`/api/hn?action=thread&id=${id}`) ? `${id}:0` : null),
    [attempt, setAttempt] = useState(0),
    [related, setRelated] = useState<Item[]>([]),
    [requested, setRequested] = useState<number[]>(() => getDiscussionUI(id).requested),
    [sort, setSort] = useState<keyof typeof SORT_LABELS>("ranked"),
    [extra, setExtra] = useState(false),
    [inlineReply, setInlineReply] = useState(false),
    [sortMenu, setSortMenu] = useState(false),
    [prevActive, setPrevActive] = useState(active);
  const requestKey = `${id}:${attempt}`;
  const error = errorState?.key === requestKey ? errorState.message : "";
  const loading = settledKey !== requestKey;
  const retry = () => {
    const nextAttempt = attempt + 1;
    setErrorState(null);
    if (cached(`/api/hn?action=thread&id=${id}`)) setSettledKey(`${id}:${nextAttempt}`);
    setAttempt(nextAttempt);
  };
  useEffect(() => {
    let active = true;
    const requestKey = `${id}:${attempt}`;
    const threadUrl = `/api/hn?action=thread&id=${id}`;
    if (seed?.by) prefetchProfile(seed.by);
    const relatedFrom = (title?: string) => {
      const words = plain(title || "")
        .replace(/^(Show|Ask) HN:\s*/, "")
        .split(" ")
        .filter((w) => w.length > 3)
        .slice(0, 4)
        .join(" ");
      if (!words) return;
      void read<SearchResponse>(`/api/hn?action=search&q=${encodeURIComponent(words)}`)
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
        if (active) setErrorState({ key: requestKey, message: e.message });
      })
      .finally(() => {
        if (active) setSettledKey(requestKey);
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
  // The reply-sort menu belongs to the visible screen only: a cached post is
  // kept mounted, so leaving it must dismiss the menu instead of restoring it.
  if (prevActive !== active) {
    setPrevActive(active);
    if (!active && sortMenu) setSortMenu(false);
  }
  useEffect(() => {
    if (!sortMenu) return;
    const closeOutside = (event: Event) => {
      if (!sortWrapRef.current?.contains(event.target as Node)) setSortMenu(false);
    };
    document.addEventListener("pointerdown", closeOutside, true);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside, true);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [sortMenu]);
  useLayoutEffect(() => {
    if (!sortMenu) return;
    const options = Array.from(sortMenuRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') || []);
    if (!options.length) return;
    const checked = options.findIndex(option => option.getAttribute("aria-checked") === "true");
    const index = sortFocus.current === "first" ? 0 : sortFocus.current === "last" ? options.length - 1 : Math.max(checked, 0);
    options[index].focus({ preventScroll: true });
  }, [sortMenu]);
  const openSortMenu = (focus: "selected" | "first" | "last" = "selected") => {
    sortFocus.current = focus;
    setSortMenu(true);
  };
  const closeSortMenu = (restoreFocus: boolean) => {
    setSortMenu(false);
    if (restoreFocus) sortTriggerRef.current?.focus({ preventScroll: true });
  };
  const onSortMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const options = Array.from(sortMenuRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') || []);
    if (!options.length) return;
    const current = options.indexOf(document.activeElement as HTMLElement);
    const moveTo = (index: number) => options[(index + options.length) % options.length].focus();
    if (event.key === "ArrowDown") { event.preventDefault(); moveTo(current < 0 ? 0 : current + 1); }
    else if (event.key === "ArrowUp") { event.preventDefault(); moveTo(current < 0 ? options.length - 1 : current - 1); }
    else if (event.key === "Home") { event.preventDefault(); moveTo(0); }
    else if (event.key === "End") { event.preventDefault(); moveTo(options.length - 1); }
    else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeSortMenu(true);
    } else if (event.key === "Tab") {
      // Focus the trigger before the menu unmounts so Tab continues from the
      // trigger to the next control instead of falling back to the page top.
      sortTriggerRef.current?.focus({ preventScroll: true });
      setSortMenu(false);
    }
  };
  return (
    <div className={`x-detail${embedded ? " is-embedded" : ""}`} onClick={trackExpand}>
      {!embedded && <header className="page-header">
        <button
          className="icon-button"
          data-back
          aria-label="Go back"
          onClick={() => goBack()}
        >
          <ArrowLeft size={20} />
        </button>
        <h1>Post</h1>
      </header>}
      {error && !data ? (
        <Failure title="Discussion unavailable" retryLabel="Retry discussion" message={error} retry={retry} />
      ) : !data ? (
        <Loading label="Loading this discussion" />
      ) : (
        <div>
          {item?.type === "comment" ? (
            <>
              <div className="context-note">
                <MessageCircle size={14} /> A reply in a Hacker News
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
          <div className="section-label">
            <div className="detail-sort" ref={sortWrapRef}>
              <button
                ref={sortTriggerRef}
                type="button"
                className="pressable"
                aria-label={`Sort replies: ${SORT_LABELS[sort]}`}
                aria-haspopup="menu"
                aria-expanded={sortMenu}
                aria-controls={sortMenu ? sortMenuId : undefined}
                onClick={() => (sortMenu ? closeSortMenu(false) : openSortMenu("selected"))}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
                  event.preventDefault();
                  openSortMenu(event.key === "ArrowDown" ? "first" : "last");
                }}
              >
                {SORT_LABELS[sort]}<ChevronDown size={18} aria-hidden="true" />
              </button>
              {sortMenu && (
                <div
                  ref={sortMenuRef}
                  id={sortMenuId}
                  className="popover"
                  role="menu"
                  aria-label="Sort replies"
                  onKeyDown={onSortMenuKeyDown}
                >
                  {SORT_OPTIONS.map(([value, label]) => (
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={sort === value}
                      tabIndex={-1}
                      key={value}
                      onClick={() => { setSort(value); closeSortMenu(true); }}
                    >
                      <span>{label}</span>
                      {sort === value && <Check size={18} aria-hidden="true" />}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {item?.type === "story" && item.title && !item.dead && !item.deleted && (!embedded || showDock) &&
              <CompareNotes key={id} story={id} title={plain(item.title)} />}
          </div>
          {loading && !data.comments.length && (item?.descendants ?? 0) > 0 ? (
            <ReplySkeletons />
          ) : data.comments.length ? (
            [...data.comments]
              .sort((a, b) => sort === "new" ? (b.time || 0) - (a.time || 0) : sort === "old" ? (a.time || 0) - (b.time || 0) : 0)
              .map((c) => <Comment key={c.id} item={c} postId={id} initialThread={data.thread?.children.find(node => node.item.id === c.id)} />)
          ) : !error && !loading && !remaining.length && !data.thread?.more ? (
            <div className="discussion-empty">{item?.descendants ? "No visible replies" : "No replies yet"}</div>
          ) : null}
          {error && <Failure message={error} retry={retry} />}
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
                    const r = await read<ChildrenResponse>(`/api/hn?action=children&ids=${ids.join(",")}`);
                    loaded = r.items;
                    setData(d => d ? { ...d, comments: mergeRetainedItems(d.comments, loaded) } : d);
                    setRequested(previous => [...new Set([...previous, ...ids])]);
                  }
                  setRequested(previous => [...new Set([...previous, ...loaded.map(comment => comment.id)])]);
                  setErrorState(null);
                } catch (e) {
                  setErrorState({ key: requestKey, message: (e as Error).message });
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
